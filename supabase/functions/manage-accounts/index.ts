import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') ?? '';
  const allowList = (Deno.env.get('ALLOWED_ORIGINS') ?? Deno.env.get('SITE_URL') ?? Deno.env.get('APP_URL') ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedOrigin = allowList.includes(origin) ? origin : allowList[0] ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (allowedOrigin) {
    headers['Access-Control-Allow-Origin'] = allowedOrigin;
  }
  return headers;
}

const ROLE_CAN_CREATE: Record<string, string[]> = {
  super_admin: ['super_admin', 'admin', 'principal', 'accountant', 'teacher', 'student', 'parent', 'librarian', 'employee'],
  admin: ['principal', 'accountant', 'teacher', 'student', 'parent', 'librarian', 'employee'],
  principal: ['teacher', 'student', 'parent', 'librarian', 'employee'],
  teacher: ['student'],
};

const ROLE_CAN_RESET: Record<string, string[]> = {
  super_admin: ['super_admin', 'admin', 'principal', 'accountant', 'teacher', 'student', 'parent', 'librarian', 'employee'],
  admin: ['principal', 'accountant', 'teacher', 'student', 'parent', 'librarian', 'employee'],
  principal: ['teacher', 'student', 'parent', 'librarian', 'employee'],
};

function makeJson(req: Request) {
  const cors = getCorsHeaders(req);
  return (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
}

function auditRow(params: {
  actorId: string;
  actorEmail: string;
  actorName: string;
  actorRole: string;
  action: string;
  category?: string;
  entityType: string;
  entityId: string;
  updatedValues?: Record<string, unknown>;
  reason: string;
  operationStatus: 'Success' | 'Denied' | 'Failed';
}) {
  return {
    id: `aud-${crypto.randomUUID()}`,
    actor_user_id: params.actorId,
    actor_email: params.actorEmail,
    actor_name: params.actorName,
    actor_role: params.actorRole,
    action: params.action,
    category: params.category ?? 'Account Management',
    entity_type: params.entityType,
    entity_id: params.entityId,
    updated_values: params.updatedValues ?? null,
    reason: params.reason,
    operation_status: params.operationStatus,
  };
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  const json = makeJson(req);

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json(500, { error: 'Server environment variables are not fully configured.' });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json(401, { error: 'Missing bearer authentication token.' });
  }

  // Verify caller JWT with anon client
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: callerAuth, error: authErr } = await userClient.auth.getUser();
  if (authErr || !callerAuth.user) {
    return json(401, { error: 'Invalid or expired authentication token.' });
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });
  const { data: callerProfile, error: profErr } = await adminClient
    .from('profiles')
    .select('id, role, full_name, email, is_active, account_status')
    .eq('id', callerAuth.user.id)
    .single();

  if (profErr || !callerProfile) {
    return json(403, { error: 'Caller profile not found.' });
  }
  const callerStatus = String(callerProfile.account_status ?? 'active').toLowerCase();


  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'Invalid JSON request payload.' });
  }

  const action = String(body.action ?? '');
  if (action === 'activate_account') {
    if (!callerProfile.is_active || !['active','invited'].includes(callerStatus)) return json(403, {error:'Account is inactive.'});
    const {error} = await adminClient.from('profiles').update({account_status:'active', must_change_password:false}).eq('id', callerProfile.id);
    if (error) return json(500,{error:error.message});
    if (callerProfile.role === 'teacher') {
      const {error: linkedError} = await adminClient.from('teachers').update({account_status:'active'}).eq('user_id',callerProfile.id);
      if (linkedError) return json(500,{error:linkedError.message});
    }
    return json(200,{ok:true});
  }
  if (!callerProfile.is_active || callerStatus !== 'active') return json(403, {error:'Caller account is not active.'});

  if (action === 'list_accounts') {
    const permitted = ROLE_CAN_CREATE[callerProfile.role] || [];
    if (!permitted.length) return json(403,{error:'Unauthorized account directory access.'});
    // Do not disclose student profiles across sections to teachers.
    if (callerProfile.role === 'teacher') return json(200,{ok:true,accounts:[]});
    const accounts=[];
    for(let from=0;;from+=500) {
      const {data:rows,error}=await adminClient.from('profiles').select('id,email,full_name,role,account_status,created_at,created_by_name,created_by_role').in('role',permitted).order('id').range(from,from+499);
      if(error)return json(500,{error:error.message});
      accounts.push(...(rows||[]));
      if((rows||[]).length<500)break;
    }
    return json(200,{ok:true,accounts});
  }

  if (action === 'set_account_status') {
    const targetId = String(body.target_user_id || '');
    const status = String(body.account_status || '');
    if (targetId === callerProfile.id) return json(400,{error:'You cannot suspend or deactivate your own account.'});
    if (!['active','suspended','deactivated'].includes(status)) return json(400,{error:'Invalid status.'});
    const {data:target,error:targetError} = await adminClient.from('profiles').select('id,role,account_status').eq('id',targetId).maybeSingle();
    if (targetError || !target) return json(404,{error:'Target account not found.'});
    if (!(ROLE_CAN_RESET[callerProfile.role] || []).includes(target.role)) return json(403,{error:'Not permitted to manage this account.'});
    if (target.account_status === 'invited' && status === 'active') return json(400,{error:'The account holder must accept their invitation.'});
    const {error} = await adminClient.from('profiles').update({account_status:status, is_active:status === 'active'}).eq('id',targetId);
    if (error) return json(500,{error:error.message});
    await adminClient.from('account_audit_logs').insert(auditRow({actorId:callerProfile.id,actorEmail:callerProfile.email,actorName:callerProfile.full_name,actorRole:callerProfile.role,action:'SET_ACCOUNT_STATUS',entityType:target.role,entityId:targetId,updatedValues:{account_status:status},reason:'Account status changed',operationStatus:'Success'}));
    return json(200,{ok:true});
  }

  if (action === 'initiate_password_reset') {
    const targetEmail = String(body.target_email ?? '').trim().toLowerCase();
    const {data:targetProfile,error:targetProfileError} = await adminClient.from('profiles').select('id,role').eq('email',targetEmail).maybeSingle();
    if (targetProfileError || !targetProfile) return json(404,{error:'No registered account matches that email.'});
    const targetRole = targetProfile.role;
    const allowed = ROLE_CAN_RESET[callerProfile.role] ?? [];
    if (!allowed.includes(targetRole)) {
      await adminClient.from('account_audit_logs').insert(
        auditRow({
          actorId: callerProfile.id,
          actorEmail: callerProfile.email,
          actorName: callerProfile.full_name,
          actorRole: callerProfile.role,
          action: 'PASSWORD_RESET_DENIED',
          entityType: 'auth_user',
          entityId: targetEmail,
          reason: `Role ${callerProfile.role} cannot reset ${targetRole}`,
          operationStatus: 'Denied',
        })
      );
      return json(403, { error: `Role "${callerProfile.role}" is not permitted to reset "${targetRole}" accounts.` });
    }
    if (!targetEmail || !targetEmail.includes('@')) {
      return json(400, { error: 'A valid target email is required.' });
    }

    const { error: resetErr } = await adminClient.auth.resetPasswordForEmail(targetEmail,{redirectTo: (Deno.env.get('SITE_URL')||Deno.env.get('APP_URL')||'').replace(/\/$/,'')+'/login'});
    if (resetErr) {
      return json(400, { error: resetErr.message });
    }

    await adminClient.from('account_audit_logs').insert(
      auditRow({
        actorId: callerProfile.id,
        actorEmail: callerProfile.email,
        actorName: callerProfile.full_name,
        actorRole: callerProfile.role,
        action: 'INITIATE_PASSWORD_RESET',
        entityType: 'auth_user',
        entityId: targetEmail,
        updatedValues: { target_role: targetRole },
        reason: 'Password reset link dispatched via Supabase Auth.',
        operationStatus: 'Success',
      })
    );

    return json(200, { ok: true, message: 'Secure password reset link dispatched.' });
  }

  if (action === 'create_account') {
    const targetRole = String(body.role ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const fullName = String(body.full_name ?? '').trim();
    let sectionId = body.section_id ? String(body.section_id).trim() : null;
    const subjectId = body.subject_id ? String(body.subject_id).trim() : null;
    const phone = String(body.phone ?? '').trim();
    const identifier = String(body.identifier ?? '').trim();
    let dateOfBirth = String(body.date_of_birth ?? '').trim();
    const existingEntityId = String(body.existing_entity_id || '').trim();

    const allowedRoles = ROLE_CAN_CREATE[callerProfile.role] ?? [];
    if (!allowedRoles.includes(targetRole)) {
      await adminClient.from('account_audit_logs').insert(
        auditRow({
          actorId: callerProfile.id,
          actorEmail: callerProfile.email,
          actorName: callerProfile.full_name,
          actorRole: callerProfile.role,
          action: 'CREATE_ACCOUNT_DENIED',
          entityType: 'profile',
          entityId: email,
          reason: `Role ${callerProfile.role} attempted to create ${targetRole}`,
          operationStatus: 'Denied',
        })
      );
      return json(403, { error: `Role "${callerProfile.role}" cannot create "${targetRole}" accounts.` });
    }

    if (!email || !email.includes('@') || !fullName) {
      return json(400, { error: 'Valid email and full_name are required.' });
    }

    let existingTable: string | null = null;
    if (existingEntityId) {
      existingTable = targetRole === 'student' ? 'students' : targetRole === 'parent' ? 'parents' : targetRole === 'teacher' ? 'teachers' : ['employee','librarian'].includes(targetRole) ? 'employees' : null;
      if (!existingTable) return json(400,{error:'This role cannot link an existing entity.'});
      const {data:existing,error:existingError} = await adminClient.from(existingTable).select('*').eq('id',existingEntityId).maybeSingle();
      if (existingError || !existing || existing.user_id || !existing.is_active) return json(400,{error:'Existing record unavailable or already linked.'});
      if (existing.email && String(existing.email).trim().toLowerCase() !== email) return json(400,{error:'Email must match the existing record.'});
      if (targetRole === 'student') { sectionId = existing.section_id; dateOfBirth = existing.date_of_birth; }
    }
    if (targetRole === 'parent' && !existingEntityId && (!Array.isArray(body.child_student_ids) || body.child_student_ids.length === 0)) {
      return json(400,{error:'Select at least one enrolled child for a parent account.'});
    }
    // Pre-validate role-specific required fields BEFORE inviting Auth user
    let sectionRow: { id: string; class_id: string } | null = null;
    if (targetRole === 'student') {
      if (!sectionId) {
        return json(400, { error: 'section_id is required when creating a student account.' });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
        return json(400, { error: 'date_of_birth (YYYY-MM-DD) is required when creating a student account.' });
      }
      const { data: sec } = await adminClient
        .from('sections')
        .select('id, class_id')
        .eq('id', sectionId)
        .maybeSingle();
      if (!sec) {
        return json(400, { error: `Section "${sectionId}" not found.` });
      }
      sectionRow = sec;
    }

    if (targetRole === 'parent' && !phone && !existingEntityId) {
      return json(400, { error: 'phone is required when creating a parent account.' });
    }

    // Teacher scoping check: must be assigned to the target section
    if (callerProfile.role === 'teacher') {
      if (!sectionId) {
        return json(400, { error: 'section_id is required when a teacher creates a student account.' });
      }
      const { data: tch } = await adminClient
        .from('teachers')
        .select('id')
        .eq('user_id', callerProfile.id)
        .maybeSingle();
      if (!tch) {
        return json(403, { error: 'Teacher profile not linked to caller.' });
      }
      const { data: asg } = await adminClient
        .from('teacher_assignments')
        .select('id')
        .eq('teacher_id', tch.id)
        .eq('section_id', sectionId)
        .limit(1);
      if (!asg || asg.length === 0) {
        return json(403, { error: 'Teachers can only create students in their assigned sections.' });
      }
    }

    // Invite user via Supabase Auth (never stores or logs plaintext passwords)
    const siteUrl=(Deno.env.get('SITE_URL')||Deno.env.get('APP_URL')||'').replace(/\/$/,'');
    const { data: invited, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName, role: targetRole, must_change_password: true },
      ...(siteUrl.startsWith('https://') ? {redirectTo:siteUrl+'/login'} : {})
    });
    if (inviteErr || !invited.user) {
      return json(400, { error: inviteErr?.message ?? 'Unable to invite user account.' });
    }

    const newUserId = invited.user.id;
    const { error: profileUpsertErr } = await adminClient.from('profiles').upsert({
      id: newUserId,
      email,
      full_name: fullName,
      role: targetRole,
      is_active: true,
      account_status: 'invited',
      must_change_password: true,
      created_by_id: callerProfile.id,
      created_by_name: callerProfile.full_name,
      created_by_role: callerProfile.role,
    });

    if (profileUpsertErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      return json(500, { error: `Profile creation failed and auth invite rolled back: ${profileUpsertErr.message}` });
    }

    // Create and verify linked role record so resolveAuthenticatedPortalUser() always succeeds
    const rollbackProvisioning = async (reason: string) => {
      await adminClient.from('profiles').delete().eq('id', newUserId);
      await adminClient.auth.admin.deleteUser(newUserId);
      await adminClient.from('account_audit_logs').insert(
        auditRow({
          actorId: callerProfile.id,
          actorEmail: callerProfile.email,
          actorName: callerProfile.full_name,
          actorRole: callerProfile.role,
          action: 'CREATE_ACCOUNT_ROLLED_BACK',
          entityType: targetRole,
          entityId: newUserId,
          reason,
          operationStatus: 'Failed',
        })
      );
    };

    let linkedEntityId: string | null = null;
    let linkedRecord: Record<string, unknown> | null = null;
    if (existingEntityId && existingTable) {
      const {data:linked,error:linkError} = await adminClient.from(existingTable)
        .update({user_id:newUserId,email}).eq('id',existingEntityId).is('user_id',null).select('*').single();
      if (linkError || !linked) {
        await rollbackProvisioning(linkError?.message || 'Existing record could not be linked.');
        return json(500,{error:'Unable to link the existing record.'});
      }
      linkedEntityId = existingEntityId;
      linkedRecord = linked;
    } else if (targetRole === 'student' && sectionRow) {
      const { data: stuRow, error: stuErr } = await adminClient
        .from('students')
        .insert({
          user_id: newUserId,
          admission_number: identifier || `RIS-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
          full_name: fullName,
          date_of_birth: dateOfBirth,
          gender: String(body.gender || ''),
          roll_number: String(body.roll_number || ''),
          guardian_name: String(body.guardian_name || ''),
          address: String(body.address || ''),
          blood_group: String(body.blood_group || ''),
          photo_url: String(body.photo_url || ''),
          academic_session_id: body.academic_session_id || null,
          admission_date: body.admission_date || new Date().toISOString().slice(0,10),
          class_id: sectionRow.class_id,
          section_id: sectionRow.id,
          email,
          phone,
          is_active: true,
          account_status: 'active',
          created_by_name: callerProfile.full_name,
          created_by_role: callerProfile.role,
        })
        .select('*')
        .single();
      if (stuErr || !stuRow) {
        await rollbackProvisioning(`Student row failed: ${stuErr?.message ?? 'unknown'}`);
        return json(500, { error: `Student provisioning failed and account rolled back: ${stuErr?.message}` });
      }
      linkedEntityId = stuRow.id;
      linkedRecord = stuRow;
      let parentId = String(body.parent_id || '');
      let createdParentId: string | null = null;
      if(!parentId && body.guardian_name && body.guardian_phone && body.guardian_email) {
        const guardianEmail=String(body.guardian_email).trim().toLowerCase();
        if(guardianEmail===email) {
          await adminClient.from('students').delete().eq('id',stuRow.id);
          await rollbackProvisioning('Guardian and student emails must differ.');
          return json(400,{error:'Guardian and student emails must differ.'});
        }
        const {data:existingParent}=await adminClient.from('parents').select('id').eq('email',guardianEmail).maybeSingle();
        if(existingParent) {
          await adminClient.from('students').delete().eq('id',stuRow.id);
          await rollbackProvisioning('Select the existing guardian explicitly.');
          return json(400,{error:'A guardian with this email already exists. Select that guardian.'});
        }
        const {data:newParent,error:parentError}=await adminClient.from('parents').insert({full_name:String(body.guardian_name),phone:String(body.guardian_phone),email:guardianEmail,address:String(body.address||'')}).select('id').single();
        if(parentError || !newParent) {
          await adminClient.from('students').delete().eq('id',stuRow.id); await rollbackProvisioning(parentError?.message||'Guardian create failed');
          return json(400,{error:'Guardian creation failed.'});
        }
        parentId=newParent.id;createdParentId=parentId;
      }
      if(parentId) {
        const {error:parentLinkError}=await adminClient.from('student_parents').insert({student_id:stuRow.id,parent_id:parentId,relationship:'Guardian'});
        if(parentLinkError) {
          await adminClient.from('students').delete().eq('id',stuRow.id);
          if(createdParentId) await adminClient.from('parents').delete().eq('id',createdParentId);
          await rollbackProvisioning(parentLinkError.message);
          return json(400,{error:'Guardian link failed; the account was rolled back.'});
        }
      }
    } else if (targetRole === 'teacher') {
      const { data: tchRow, error: tchErr } = await adminClient
        .from('teachers')
        .insert({
          user_id: newUserId,
          employee_id: identifier || `TCH-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
          full_name: fullName,
          email,
          phone,
          qualification: String(body.qualification || ''),
          subjects: Array.isArray(body.subjects) ? body.subjects.map(String) : [],
          joining_date: body.joining_date || null,
          designation: String(body.designation ?? 'Teacher'),
          department: String(body.department ?? 'Academics'),
          is_active: true,
          account_status: 'invited',
          created_by_name: callerProfile.full_name,
          created_by_role: callerProfile.role,
        })
        .select('*')
        .single();
      if (tchErr || !tchRow) {
        await rollbackProvisioning(`Teacher row failed: ${tchErr?.message ?? 'unknown'}`);
        return json(500, { error: `Teacher provisioning failed and account rolled back: ${tchErr?.message}` });
      }
      linkedEntityId = tchRow.id;
      linkedRecord = tchRow;
      const assignments = Array.isArray(body.assignments) ? body.assignments : sectionId && subjectId ? [{section_id:sectionId,subject_id:subjectId}] : [];
      const rows=[];
      for(const assignment of assignments) {
        const {data:sec}=await adminClient.from('sections').select('id,class_id,class_teacher_id').eq('id',String(assignment.section_id||'')).maybeSingle();
        const {data:subject}=await adminClient.from('subjects').select('id,class_id').eq('id',String(assignment.subject_id||'')).maybeSingle();
        if(!sec || !subject || sec.class_id!==subject.class_id || (assignment.is_class_teacher && sec.class_teacher_id)) {
          await adminClient.from('teachers').delete().eq('id',tchRow.id);
          await rollbackProvisioning('Invalid assignment or class teacher already assigned.');
          return json(400,{error:'Choose a subject in the selected class and an available class teacher slot.'});
        }
        rows.push({teacher_id:tchRow.id,class_id:sec.class_id,section_id:sec.id,subject_id:subject.id,is_class_teacher:Boolean(assignment.is_class_teacher)});
      }
      if(rows.length) {
        const {error:asgErr}=await adminClient.from('teacher_assignments').insert(rows);
        if(asgErr) {await adminClient.from('teachers').delete().eq('id',tchRow.id); await rollbackProvisioning(asgErr.message);return json(400,{error:asgErr.message});}
      }
    } else if (targetRole === 'parent') {
      const childIds = Array.isArray(body.child_student_ids) ? body.child_student_ids.map(String) : [];
      const { data: parRow, error: parErr } = await adminClient
        .from('parents')
        .insert({
          user_id: newUserId,
          full_name: fullName,
          email,
          phone,
          address: String(body.address || ''),
          is_active: true,
        })
        .select('*')
        .single();
      if (parErr || !parRow) {
        await rollbackProvisioning(`Parent row failed: ${parErr?.message ?? 'unknown'}`);
        return json(500, { error: `Parent provisioning failed and account rolled back: ${parErr?.message}` });
      }
      linkedEntityId = parRow.id;
      linkedRecord = parRow;
      if (childIds.length > 0) {
        const links = childIds.map((student_id) => ({
          parent_id: parRow.id,
          student_id,
          relationship: String(body.relationship ?? 'Parent'),
        }));
        const { error: linkErr } = await adminClient.from('student_parents').insert(links);
        if (linkErr) {
          await adminClient.from('parents').delete().eq('id', parRow.id);
          await rollbackProvisioning(`Parent-child linking failed: ${linkErr.message}`);
          return json(500, { error: `Parent-child link failed and rolled back: ${linkErr.message}` });
        }
      }
    } else if (['employee', 'librarian'].includes(targetRole)) {
      const deptId = String(body.department_id ?? '').trim();
      let resolvedDeptId = deptId;
      if (!resolvedDeptId) {
        const { data: firstDept } = await adminClient
          .from('departments')
          .select('id')
          .limit(1)
          .maybeSingle();
        if (!firstDept?.id) {
          await rollbackProvisioning('No department record exists for employee provisioning.');
          return json(400, { error: 'department_id is required when creating staff accounts.' });
        }
        resolvedDeptId = firstDept.id;
      }

      const empPk = `emp-${crypto.randomUUID()}`;
      const { data: empRow, error: empErr } = await adminClient
        .from('employees')
        .insert({
          id: empPk,
          user_id: newUserId,
          employee_code: identifier || `EMP-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`,
          full_name: fullName,
          email,
          phone,
          department_id: resolvedDeptId,
          designation: String(body.designation ?? (targetRole === 'librarian' ? 'Librarian' : targetRole === 'accountant' ? 'Accountant' : targetRole === 'principal' ? 'Principal' : 'Staff')),
          is_active: true,
          account_status: 'Pending Activation',
          created_by_id: callerProfile.id,
          created_by_name: callerProfile.full_name,
          created_by_role: callerProfile.role,
        })
        .select('*')
        .single();
      if (empErr || !empRow) {
        await rollbackProvisioning(`Employee row failed: ${empErr?.message ?? 'unknown'}`);
        return json(500, { error: `Employee provisioning failed and account rolled back: ${empErr?.message}` });
      }
      linkedEntityId = empRow.id;
      linkedRecord = empRow;
    }

    await adminClient.from('account_audit_logs').insert(
      auditRow({
        actorId: callerProfile.id,
        actorEmail: callerProfile.email,
        actorName: callerProfile.full_name,
        actorRole: callerProfile.role,
        action: 'CREATE_ACCOUNT_INVITE',
        entityType: targetRole,
        entityId: newUserId,
        updatedValues: { email, full_name: fullName, role: targetRole, identifier, linked_entity_id: linkedEntityId },
        reason: 'Invited account with verified linked school record and mandatory password change on first sign-in.',
        operationStatus: 'Success',
      })
    );

    return json(201, {
      ok: true,
      user_id: newUserId,
      linked_entity_id: linkedEntityId,
      email,
      role: targetRole,
      account_status: 'invited',
      record: linkedRecord,
    });
  }

  return json(400, { error: `Unsupported action: ${action}` });
});
