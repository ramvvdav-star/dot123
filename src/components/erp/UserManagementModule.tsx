import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  History,
  KeyRound,
  Plus,
  Search,
  ShieldAlert,
  Upload,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { ALL_ROLES } from '../../shared/rbac';
import { isSupabaseConfigured } from '../../lib/supabase';
import { createDemoLogin, findDemoLogin, inviteAccount, listManagedLogins, changeManagedLoginStatus, type ManagedLogin } from '../../services/accountProvisioning';
import { useSchoolData } from '../../context/SchoolDataContext';
import {
  ROLE_DISPLAY_LABEL,
  canCreateRole,
  canManageTargetAccount,
  canResetPasswordFor,
  generateUniqueEmployeeCode,
  generateUniqueStudentCode,
  getTeacherAssignedSectionIds,
  parseBulkStudentsCsv,
  sanitizeCsvCell,
} from '../../services/rbacEngine';
import { StaffProfileLink, StudentProfileLink } from './ProfileLink';
import type { AccountStatus, ManagedUserAccountView, UserRole } from '../../types/school';

interface UserManagementModuleProps {
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  actorTeacherId?: string | null;
  onInspectStudent?: (studentId: string) => void;
}

const SAMPLE_CSV_TEMPLATE =
  'full_name,admission_number,roll_number,class,section,date_of_birth,gender,guardian_name,phone,email,address,blood_group\nAarav Sharma,RIS-2026-205,21,Class X,A,2011-05-12,Male,Suresh Sharma,9811000205,aarav.sharma@example.invalid,New Delhi,O+';

export const UserManagementModule: React.FC<UserManagementModuleProps> = ({
  actorId,
  actorName,
  actorEmail,
  actorRole,
  actorTeacherId,
  onInspectStudent,
}) => {
  const {
    data,
    createStudentAccount,
    bulkImportStudentsCsv,
    createTeacherAccount,
    updateAccountStatus,
    initiatePasswordReset,
    upsertEmployee, upsertParent, linkParentStudent, syncErpForRole,
  } = useSchoolData();

  const isTeacher = actorRole === 'teacher';
  const teacherSectionIds = useMemo(
    () => (isTeacher ? new Set(getTeacherAssignedSectionIds(actorTeacherId, data.teacherAssignments)) : null),
    [isTeacher, actorTeacherId, data.teacherAssignments]
  );

  const activeSessionId =
    data.academicSessions.find((s) => s.is_current)?.id || data.academicSessions[0]?.id || 'sess-2026-27';

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [sectionFilter, setSectionFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [modalMode, setModalMode] = useState<'none' | 'student' | 'teacher' | 'csv' | 'history' | 'other'>('none');
  const extraRoles = ALL_ROLES.filter(r => r !== 'student' && r !== 'teacher' && canCreateRole(actorRole,r));
  const [managedLogins, setManagedLogins] = useState<ManagedLogin[]>([]);
  const [extraRole, setExtraRole] = useState<UserRole>('accountant');
  const [extraName, setExtraName] = useState('');
  const [extraEmail, setExtraEmail] = useState('');
  const [extraPhone, setExtraPhone] = useState('');
  const [extraDepartment, setExtraDepartment] = useState('');
  const [extraChildren, setExtraChildren] = useState<string[]>([]);
  const [creatingExtra, setCreatingExtra] = useState(false);
  const reloadLogins = async () => setManagedLogins((await listManagedLogins()).filter(l=>canCreateRole(actorRole,l.role)));
  useEffect(() => {
    if (extraRoles.length) void reloadLogins().catch(err => setFeedback({type:'err',text:err.message}));
  }, [actorRole]);
  const [historyTarget, setHistoryTarget] = useState<ManagedUserAccountView | null>(null);

  // Student form state
  const [stuName, setStuName] = useState('');
  const [stuAdmNo, setStuAdmNo] = useState('');
  const [stuRoll, setStuRoll] = useState('');
  const [stuClassId, setStuClassId] = useState(data.classes[0]?.id || '');
  const [stuSectionId, setStuSectionId] = useState(data.sections[0]?.id || '');
  const [stuDob, setStuDob] = useState('');
  const [stuGender, setStuGender] = useState('Unspecified');
  const [stuPhoto, setStuPhoto] = useState('');
  const [stuGuardian, setStuGuardian] = useState('');
  const [stuExistingParentId, setStuExistingParentId] = useState('');
  const [stuPhone, setStuPhone] = useState('');
  const [stuEmail, setStuEmail] = useState('');
  const [guardianEmail,setGuardianEmail]=useState('');
  const [stuAddress, setStuAddress] = useState('');
  const [stuAdmissionDate, setStuAdmissionDate] = useState(new Date().toISOString().slice(0, 10));

  // Teacher form state
  const [tchName, setTchName] = useState('');
  const [tchEmpId, setTchEmpId] = useState('');
  const [tchEmail, setTchEmail] = useState('');
  const [tchPhone, setTchPhone] = useState('');
  const [tchDept, setTchDept] = useState('Academic Faculty');
  const [tchDesignation, setTchDesignation] = useState('TGT');
  const [tchQualification, setTchQualification] = useState('');
  const [tchSubjects, setTchSubjects] = useState('');
  const [tchJoiningDate, setTchJoiningDate] = useState(new Date().toISOString().slice(0, 10));
  const [tchAssignSectionId, setTchAssignSectionId] = useState('');
  const [tchSubjectId,setTchSubjectId]=useState('');
  const [tchIsClassTeacher, setTchIsClassTeacher] = useState(false);

  // CSV bulk import state
  const [csvText, setCsvText] = useState('');
  const [csvReport, setCsvReport] = useState<{
    createdCount: number;
    failed: Array<{ rowNumber: number; admission_number: string; errors: string[] }>;
  } | null>(null);

  const permittedSectionsForStudentCreate = useMemo(() => {
    if (!teacherSectionIds) return data.sections;
    return data.sections.filter((s) => teacherSectionIds.has(s.id));
  }, [data.sections, teacherSectionIds]);

  const unifiedAccounts = useMemo<ManagedUserAccountView[]>(() => {
    const rows: ManagedUserAccountView[] = [];

    for (const s of data.students) {
      if (teacherSectionIds && !teacherSectionIds.has(s.section_id)) continue;
      const cls = data.classes.find((c) => c.id === s.class_id);
      const sec = data.sections.find((x) => x.id === s.section_id);
      rows.push({
        id: s.id,
        entity_kind: 'student',
        role: 'student',
        full_name: s.full_name,
        identifier: s.admission_number,
        email: s.email,
        phone: s.phone,
        class_id: s.class_id,
        section_id: s.section_id,
        class_label: cls?.name || s.class_id,
        section_label: sec?.name || s.section_id,
        status: s.account_status || (s.is_active ? 'Active' : 'Inactive'),
        created_by_name: s.created_by_name || 'School Office',
        created_by_role: s.created_by_role || 'admin',
        created_at: s.created_at,
        updated_at: s.updated_at || s.created_at,
      });
    }

    if (!isTeacher) {
      for (const t of data.teachers) {
        rows.push({
          id: t.id,
          entity_kind: 'teacher',
          role: 'teacher',
          full_name: t.full_name,
          identifier: t.employee_id,
          email: t.email,
          phone: t.phone,
          department: t.department || 'Faculty',
          designation: t.designation,
          status: t.account_status || (t.is_active ? 'Active' : 'Inactive'),
          created_by_name: t.created_by_name || 'School Administration',
          created_by_role: t.created_by_role || 'admin',
          created_at: t.created_at || '2026-04-01T00:00:00Z',
          updated_at: t.updated_at || t.created_at || '2026-04-01T00:00:00Z',
        });
      }

      for (const e of data.employees) {
        const deptName = data.departments.find((d) => d.id === e.department_id)?.name || 'Operations';
        rows.push({
          id: e.id,
          entity_kind: 'employee',
          role: managedLogins.find(l => l.email.toLowerCase() === e.email.toLowerCase())?.role || e.role_override || 'employee',
          full_name: e.full_name,
          identifier: e.employee_code,
          email: e.email,
          phone: e.phone,
          department: deptName,
          designation: e.designation,
          status: e.is_active ? 'Active' : 'Inactive',
          created_by_name: 'HR / Administration',
          created_by_role: 'admin',
          created_at: e.created_at,
          updated_at: e.created_at,
        });
      }

      for (const p of data.parents) {
        rows.push({
          id: p.id,
          entity_kind: 'parent',
          role: 'parent',
          full_name: p.full_name,
          identifier: `PAR-${p.id.slice(-4).toUpperCase()}`,
          email: p.email,
          phone: p.phone,
          status: p.is_active ? 'Active' : 'Inactive',
          created_by_name: 'School Office',
          created_by_role: 'admin',
          created_at: '2026-04-01T00:00:00Z',
          updated_at: '2026-04-01T00:00:00Z',
        });
      }
    }

    for (const account of managedLogins) {
      const match = rows.find(r => r.email.toLowerCase() === account.email.toLowerCase());
      const status: AccountStatus = account.account_status === 'active' ? 'Active' : account.account_status === 'invited' ? 'Invited' : account.account_status === 'suspended' ? 'Suspended' : 'Inactive';
      if (match) { match.role = account.role; match.status = status; continue; }
      rows.push({id: account.id, entity_kind: account.role, role:account.role, full_name:account.full_name, identifier:account.identifier || account.email, email:account.email, phone:account.phone || '', status, created_by_name:account.created_by_name || 'Administration', created_by_role:account.created_by_role || '', created_at:account.created_at, updated_at:account.created_at});
    }
    return rows;
  }, [managedLogins, data.students, data.teachers, data.employees, data.parents, data.classes, data.sections, data.departments, teacherSectionIds, isTeacher]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedAccounts.filter((acc) => {
      if (roleFilter !== 'ALL' && acc.role !== roleFilter) return false;
      if (classFilter !== 'ALL' && acc.class_id !== classFilter) return false;
      if (sectionFilter !== 'ALL' && acc.section_id !== sectionFilter) return false;
      if (statusFilter !== 'ALL' && acc.status !== statusFilter) return false;
      if (!q) return true;
      return (
        acc.full_name.toLowerCase().includes(q) ||
        acc.identifier.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.phone.toLowerCase().includes(q)
      );
    });
  }, [unifiedAccounts, searchQuery, roleFilter, classFilter, sectionFilter, statusFilter]);

  const csvPreviewRows = useMemo(
    () => (csvText.trim() ? parseBulkStudentsCsv(csvText, data.students) : []),
    [csvText, data.students]
  );

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 6000);
  };

  const openStudentModal = () => {
    setStuAdmNo(generateUniqueStudentCode(data.students));
    const firstAllowedSec = permittedSectionsForStudentCreate[0];
    if (firstAllowedSec) {
      setStuClassId(firstAllowedSec.class_id);
      setStuSectionId(firstAllowedSec.id);
    }
    setModalMode('student');
  };

  const openTeacherModal = () => {
    setTchEmpId(generateUniqueEmployeeCode(data.teachers, 'TCH'));
    setModalMode('teacher');
  };

  const openExtraModal = () => {
    setExtraRole(extraRoles.find(r=>r==='accountant') || extraRoles.find(r=>r!=='super_admin') || extraRoles[0] || 'accountant');
    setExtraName(''); setExtraEmail(''); setExtraPhone(''); setExtraDepartment(''); setExtraChildren([]);
    setModalMode('other');
  };
  const handleCreateExtra = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingExtra || !extraRoles.includes(extraRole)) return;
    setCreatingExtra(true);
    try {
      const email = extraEmail.trim().toLowerCase();
      if (managedLogins.some(r => r.email.toLowerCase() === email) || [...data.students,...data.teachers,...data.parents,...data.employees].some(r => r.email?.toLowerCase() === email) || findDemoLogin(email)) throw new Error('Email is already registered. Link the existing record rather than creating a duplicate.');
      const staff = extraRole === 'employee' || extraRole === 'librarian';
      if (staff && !extraDepartment) throw new Error('Select a department.');
      if (extraRole === 'parent' && (!extraPhone.trim() || !extraChildren.length)) throw new Error('Select at least one child and enter the guardian phone.');
      if (isSupabaseConfigured) {
        await inviteAccount({role:extraRole,email,full_name:extraName,phone:extraPhone,department_id:extraDepartment,child_student_ids:extraChildren});
        await syncErpForRole(actorRole);
      } else {
        const entityId = crypto.randomUUID();
        const login = createDemoLogin({role:extraRole,email,full_name:extraName.trim(),phone:extraPhone,linked_entity_id:entityId},actorRole,actorName);
        if (staff) await upsertEmployee({id:entityId,user_id:login.id,employee_code:'EMP-'+entityId.slice(0,8).toUpperCase(),full_name:extraName.trim(),email,phone:extraPhone,department_id:extraDepartment,designation:ROLE_DISPLAY_LABEL[extraRole],employment_type:'Full-Time',join_date:new Date().toISOString().slice(0,10),leave_balance_casual:8,leave_balance_earned:15,leave_balance_sick:6,documents:[],is_active:true,is_sample:true,created_at:new Date().toISOString(),role_override:extraRole});
        if (extraRole === 'parent') {
          await upsertParent({id:entityId,user_id:login.id,full_name:extraName.trim(),email,phone:extraPhone,occupation:'',address:'',can_message_teachers:true,is_active:true,is_sample:true});
          for (const student_id of extraChildren) await linkParentStudent({id:crypto.randomUUID(),student_id,parent_id:entityId,relationship:'Guardian'});
        }
      }
      await reloadLogins();
      setModalMode('none');
      notify('ok',isSupabaseConfigured ? 'Account created and invitation sent. The recipient must set their password.' : 'Demo account created. Sign in with its email and choose a session passphrase.');
    } catch(err) { notify('err',err instanceof Error ? err.message : 'Unable to create account.'); }
    finally {setCreatingExtra(false);}
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await createStudentAccount({
        student: {
          admission_number: stuAdmNo,
          full_name: stuName,
          date_of_birth: stuDob,
          gender: stuGender,
          class_id: stuClassId,
          section_id: stuSectionId,
          roll_number: stuRoll,
          guardian_name:
            stuGuardian ||
            data.parents.find((p) => p.id === stuExistingParentId)?.full_name ||
            '',
          phone: stuPhone,
          email: stuEmail,
          address: stuAddress,
          blood_group: '',
          photo_url: stuPhoto,
          documents: [],
          is_active: true,
          academic_session_id: activeSessionId,
          admission_date: stuAdmissionDate,
          account_status: 'Invited',
        },
        parentId: stuExistingParentId || undefined,
        parentName: !stuExistingParentId ? stuGuardian : undefined,
        parentPhone: !stuExistingParentId ? stuPhone : undefined,
        parentEmail: !stuExistingParentId ? guardianEmail : undefined,
        actorId,
        actorName,
        actorEmail,
        actorRole,
        actorTeacherId,
      });
      void reloadLogins().catch(() => {});
      setStuName('');
      setStuRoll('');
      setStuGuardian('');
      setStuPhone('');
      setStuEmail('');
      setStuAddress('');
      setStuPhoto('');
      setModalMode('none');
      notify('ok', `Student account created for ${created.full_name} (${created.admission_number}). Invite flow requires password setup on first login.`);
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const sec = data.sections.find((s) => s.id === tchAssignSectionId);
      const created = await createTeacherAccount({
        teacher: {
          employee_id: tchEmpId,
          full_name: tchName,
          email: tchEmail,
          phone: tchPhone,
          department: tchDept,
          designation: tchDesignation,
          qualification: tchQualification,
          subjects: tchSubjects
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          can_edit_attendance: true,
          can_message_parents: true,
          joining_date: tchJoiningDate,
          is_class_teacher: tchIsClassTeacher,
          is_active: true,
          account_status: 'Invited',
        },
        assignedSectionIds: sec
          ? [
              {
                class_id: sec.class_id,
                section_id: sec.id,
                subject_id: tchSubjectId,
                is_class_teacher: tchIsClassTeacher,
              },
            ]
          : [],
        actorId,
        actorName,
        actorEmail,
        actorRole,
      });
      void reloadLogins().catch(() => {});
      setTchName('');
      setTchEmail('');
      setTchPhone('');
      setTchQualification('');
      setTchSubjects('');
      setModalMode('none');
      notify('ok', `Teacher account created for ${created.full_name} (${created.employee_id}).`);
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const handleRunCsvImport = async () => {
    try {
      const res = await bulkImportStudentsCsv({
        csvText,
        defaultSessionId: activeSessionId,
        actorId,
        actorName,
        actorEmail,
        actorRole,
        actorTeacherId,
      });
      setCsvReport({ createdCount: res.created.length, failed: res.failed });
      notify('ok', `CSV import complete: ${res.created.length} created, ${res.failed.length} failed.`);
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const handleStatusChange = async (acc: ManagedUserAccountView, nextStatus: AccountStatus) => {
    const login = managedLogins.find(l => l.email.toLowerCase() === acc.email.toLowerCase());
    if (login) {
      try {
        await changeManagedLoginStatus(login,nextStatus === 'Active' ? 'active' : nextStatus === 'Suspended' ? 'suspended' : 'deactivated');
        await reloadLogins();
        notify('ok',`${acc.full_name} marked as ${nextStatus}.`);
      } catch(err) {notify('err',(err as Error).message);}
      return;
    }
    if (acc.entity_kind !== 'student' && acc.entity_kind !== 'teacher' && acc.entity_kind !== 'employee' && acc.entity_kind !== 'parent') {
      return;
    }
    try {
      await updateAccountStatus({
        entityKind: acc.entity_kind,
        entityId: acc.id,
        status: nextStatus,
        reason: `Status updated to ${nextStatus} by ${actorName}. Historical records preserved.`,
        actorId,
        actorName,
        actorEmail,
        actorRole,
      });
      notify('ok', `${acc.full_name} marked as ${nextStatus}.`);
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const handleResetPassword = async (acc: ManagedUserAccountView) => {
    try {
      const res = await initiatePasswordReset({
        targetRole: acc.role,
        targetId: acc.id,
        targetEmail: acc.email,
        targetName: acc.full_name,
        actorId,
        actorName,
        actorEmail,
        actorRole,
      });
      notify('ok', res.message);
    } catch (err) {
      notify('err', (err as Error).message);
    }
  };

  const downloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'royal-school-students-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportAccountsCsv = () => {
    const header = ['Identifier', 'Name', 'Role', 'Email', 'Phone', 'Class', 'Section', 'Status', 'Created By'];
    const lines = filteredAccounts.map((a) =>
      [a.identifier, a.full_name, a.role, a.email, a.phone, a.class_label || '', a.section_label || '', a.status, a.created_by_name]
        .map(sanitizeCsvCell)
        .join(',')
    );
    const blob = new Blob([[header.map(sanitizeCsvCell).join(','), ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'royal-school-accounts.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const presentingOther = () => (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="new-other-account" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-stone-300 bg-white p-6">
        <h3 id="new-other-account" className="font-serif text-xl font-semibold text-[#0F294A]">Create school account</h3>
        <p className="mt-1 text-xs text-stone-600">Select a permitted role. {isSupabaseConfigured ? 'A secure invitation will be emailed.' : 'Demo login only; no email is sent.'}</p>
        <form onSubmit={handleCreateExtra} className="mt-4 grid gap-4 text-sm">
          <label>Account role<select required value={extraRole} onChange={e=>setExtraRole(e.target.value as UserRole)} className="mt-1 w-full border border-stone-300 p-2">{extraRoles.map(r=><option key={r} value={r}>{ROLE_DISPLAY_LABEL[r]}</option>)}</select></label>
          <label>Full name<input required value={extraName} onChange={e=>setExtraName(e.target.value)} className="mt-1 w-full border border-stone-300 p-2" /></label>
          <label>Email address<input required type="email" value={extraEmail} onChange={e=>setExtraEmail(e.target.value)} className="mt-1 w-full border border-stone-300 p-2" /></label>
          <label>Phone<input type="tel" required={extraRole==='parent'} value={extraPhone} onChange={e=>setExtraPhone(e.target.value)} className="mt-1 w-full border border-stone-300 p-2" /></label>
          {(extraRole==='employee'||extraRole==='librarian')&&<label>Department<select required value={extraDepartment} onChange={e=>setExtraDepartment(e.target.value)} className="mt-1 w-full border border-stone-300 p-2"><option value="">Select department</option>{data.departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
          {extraRole==='parent'&&<fieldset><legend>Link enrolled children</legend><div className="max-h-48 overflow-auto border border-stone-200 p-2">{data.students.filter(st=>st.is_active).map(st=><label key={st.id} className="flex gap-2 p-1"><input type="checkbox" checked={extraChildren.includes(st.id)} onChange={e=>setExtraChildren(prev=>e.target.checked?[...prev,st.id]:prev.filter(id=>id!==st.id))}/>{st.full_name} ({st.admission_number})</label>)}</div></fieldset>}
          {feedback?.type==='err'&&<p role="alert" className="text-red-700">{feedback.text}</p>}
          <div className="flex justify-end gap-2"><button type="button" disabled={creatingExtra} onClick={()=>setModalMode('none')} className="border border-stone-300 px-4 py-2">Cancel</button><button type="submit" disabled={creatingExtra} className="bg-[#0F294A] px-4 py-2 font-semibold text-white">{creatingExtra?'Creating…':'Create Account'}</button></div>
        </form>
      </section>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#B68F43]">
            Hierarchical Access Control · {ROLE_DISPLAY_LABEL[actorRole]} View
          </p>
          <h2 className="mt-1 font-serif text-2xl font-semibold text-[#0F294A]">
            {isTeacher ? 'Student Accounts (Assigned Sections Only)' : 'User & Account Management Directory'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportAccountsCsv}
            className="inline-flex items-center gap-1.5 border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-[#0F294A] hover:bg-[#F7F6F1]"
          >
            <Download className="h-3.5 w-3.5" /> Export
          </button>
          {canCreateRole(actorRole, 'student') && (
            <>
              <button
                type="button"
                onClick={() => {
                  setCsvReport(null);
                  setModalMode('csv');
                }}
                className="inline-flex items-center gap-1.5 border border-[#B68F43] bg-[#FDF9F0] px-3 py-2 text-xs font-semibold text-[#0F294A]"
              >
                <Upload className="h-3.5 w-3.5" /> Bulk CSV Import
              </button>
              <button
                type="button"
                onClick={openStudentModal}
                className="inline-flex items-center gap-1.5 bg-[#0F294A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#091B33]"
              >
                <UserPlus className="h-3.5 w-3.5" /> New Student
              </button>
            </>
          )}
          {extraRoles.length > 0 && <button type="button" onClick={openExtraModal} className="inline-flex items-center gap-1.5 border border-[#0F294A] bg-white px-3 py-2 text-xs font-semibold text-[#0F294A] hover:bg-[#F7F6F1]"><UserPlus className="h-3.5 w-3.5" /> New Other Account</button>}
          {canCreateRole(actorRole, 'teacher') && (
            <button
              type="button"
              onClick={openTeacherModal}
              className="inline-flex items-center gap-1.5 border border-[#0F294A] bg-white px-3 py-2 text-xs font-semibold text-[#0F294A] hover:bg-[#F7F6F1]"
            >
              <Plus className="h-3.5 w-3.5" /> New Teacher
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 border px-4 py-2.5 text-sm ${
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {feedback.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <ShieldAlert className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid gap-3 border border-stone-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
          <input
            type="text"
            placeholder="Search by name, admission no., employee ID, or email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full border border-stone-300 py-2 pl-9 pr-3 text-xs"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="border border-stone-300 bg-white px-3 py-2 text-xs"
        >
          <option value="ALL">All Permitted Roles</option>
          <option value="student">Student</option>
          {!isTeacher && ALL_ROLES.filter(r=>r!=='student').map(r=><option key={r} value={r}>{ROLE_DISPLAY_LABEL[r]}</option>)}
        </select>
        <select
          value={classFilter}
          onChange={(e) => {
            setClassFilter(e.target.value);
            setSectionFilter('ALL');
          }}
          className="border border-stone-300 bg-white px-3 py-2 text-xs"
        >
          <option value="ALL">All Classes</option>
          {data.classes.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-stone-300 bg-white px-3 py-2 text-xs"
        >
          <option value="ALL">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Invited">Invited</option>
          <option value="Suspended">Suspended</option>
          <option value="Inactive">Inactive</option>
        </select>
      </div>

      {/* Directory Table */}
      <div className="overflow-x-auto border border-stone-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-stone-200 bg-[#F7F6F1] text-[11px] uppercase tracking-wider text-stone-600">
            <tr>
              <th className="px-4 py-3">ID / Code</th>
              <th className="px-4 py-3">Account Holder</th>
              <th className="px-4 py-3">Role / Scope</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created By & Timestamps</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {filteredAccounts.map((acc) => {
              const canManage = canManageTargetAccount(actorRole, acc.role);
              const canReset = canResetPasswordFor(actorRole, acc.role);
              return (
                <tr key={`${acc.entity_kind}-${acc.id}`} className="hover:bg-[#F7F6F1]/60">
                  <td className="px-4 py-3 font-mono tabular-nums text-[#0F294A]">{acc.identifier}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-[#0F294A]">
                      {acc.entity_kind === 'student' ? (
                        <StudentProfileLink studentId={acc.id} label={acc.full_name} showAvatar />
                      ) : acc.entity_kind === 'teacher' ? (
                        <StaffProfileLink kind="teacher" id={acc.id} label={acc.full_name} showAvatar />
                      ) : acc.entity_kind === 'employee' ? (
                        <StaffProfileLink kind="staff" id={acc.id} label={acc.full_name} showAvatar />
                      ) : (
                        acc.full_name
                      )}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      {acc.email || 'No email'} {acc.phone ? `· ${acc.phone}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-[#0F294A]">{ROLE_DISPLAY_LABEL[acc.role]}</p>
                    <p className="text-[11px] text-stone-500">
                      {acc.class_label
                        ? `${acc.class_label} – Sec ${acc.section_label}`
                        : acc.designation || acc.department || 'Campus'}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block border px-2 py-0.5 text-[11px] font-medium ${
                        acc.status === 'Active'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : acc.status === 'Invited'
                          ? 'border-sky-200 bg-sky-50 text-sky-700'
                          : acc.status === 'Suspended'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-stone-300 bg-stone-100 text-stone-600'
                      }`}
                    >
                      {acc.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[11px] text-stone-500">
                    <p className="font-medium text-stone-700">
                      {acc.created_by_name} {acc.created_by_role ? `(${acc.created_by_role})` : ''}
                    </p>
                    <p>Created: {acc.created_at.slice(0, 10)} · Updated: {acc.updated_at.slice(0, 10)}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {acc.entity_kind === 'student' && onInspectStudent && (
                        <button
                          type="button"
                          onClick={() => onInspectStudent(acc.id)}
                          className="border border-stone-200 px-2 py-1 text-[11px] font-semibold text-[#0F294A] hover:bg-stone-100"
                        >
                          360°
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryTarget(acc);
                          setModalMode('history');
                        }}
                        title="View account activity history"
                        className="border border-stone-200 p-1 text-stone-600 hover:bg-stone-100"
                      >
                        <History className="h-3.5 w-3.5" />
                      </button>
                      {canReset && (
                        <button
                          type="button"
                          onClick={() => handleResetPassword(acc)}
                          title="Initiate secure password reset"
                          className="border border-stone-200 p-1 text-[#0F294A] hover:bg-[#FDF9F0]"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canManage && acc.status !== 'Active' && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(acc, 'Active')}
                          title="Activate account"
                          className="border border-emerald-200 p-1 text-emerald-700 hover:bg-emerald-50"
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {canManage && (acc.status === 'Active' || acc.status === 'Invited') && (
                        <button
                          type="button"
                          onClick={() => handleStatusChange(acc, 'Suspended')}
                          title="Suspend without deleting history"
                          className="border border-amber-200 p-1 text-amber-700 hover:bg-amber-50"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredAccounts.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-stone-500">
                  No accounts match your search and permission filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Create Student Modal */}
      {modalMode === 'student' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto border border-stone-300 bg-white p-6">
            <div className="mb-4 flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#0F294A]">Create Student Account</h3>
                <p className="text-xs text-stone-500">
                  Uses secure invite onboarding with mandatory password setup on first login. No plaintext password is stored.
                </p>
              </div>
              <button type="button" onClick={() => setModalMode('none')}><X className="h-5 w-5 text-stone-500" /></button>
            </div>
            <form onSubmit={handleCreateStudent} className="grid gap-3 sm:grid-cols-2 text-xs">
              <div>
                <label className="font-semibold text-[#0F294A]">Full Name *</label>
                <input required value={stuName} onChange={(e) => setStuName(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Admission Number (Auto Unique) *</label>
                <input required value={stuAdmNo} onChange={(e) => setStuAdmNo(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Roll Number</label>
                <input value={stuRoll} onChange={(e) => setStuRoll(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Assigned Class & Section *</label>
                <select
                  required
                  value={stuSectionId}
                  onChange={(e) => {
                    const sec = data.sections.find((s) => s.id === e.target.value);
                    setStuSectionId(e.target.value);
                    if (sec) setStuClassId(sec.class_id);
                  }}
                  className="mt-1 w-full border border-stone-300 bg-white px-3 py-2"
                >
                  {permittedSectionsForStudentCreate.map((sec) => {
                    const cls = data.classes.find((c) => c.id === sec.class_id);
                    return (
                      <option key={sec.id} value={sec.id}>
                        {cls?.name || sec.class_id} – Section {sec.name}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Date of Birth</label>
                <input required type="date" value={stuDob} onChange={(e) => setStuDob(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Admission Date</label>
                <input type="date" value={stuAdmissionDate} onChange={(e) => setStuAdmissionDate(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Gender</label>
                <select value={stuGender} onChange={(e) => setStuGender(e.target.value)} className="mt-1 w-full border border-stone-300 bg-white px-3 py-2">
                  <option>Unspecified</option>
                  <option>Female</option>
                  <option>Male</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Profile Photo URL</label>
                <input type="url" placeholder="https://..." value={stuPhoto} onChange={(e) => setStuPhoto(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Link Existing Parent (Optional)</label>
                <select value={stuExistingParentId} onChange={(e) => setStuExistingParentId(e.target.value)} className="mt-1 w-full border border-stone-300 bg-white px-3 py-2">
                  <option value="">Create / Enter Guardian Manually</option>
                  {data.parents.map((p) => (
                    <option key={p.id} value={p.id}>{p.full_name} ({p.phone})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Parent / Guardian Name *</label>
                <input required={!stuExistingParentId} value={stuGuardian} onChange={(e) => setStuGuardian(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Guardian Contact Number *</label>
                <input required value={stuPhone} onChange={(e) => setStuPhone(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Email (for invite & login)</label>
                <input required type="email" value={stuEmail} onChange={(e) => setStuEmail(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              {!stuExistingParentId && <div><label className="font-semibold text-[#0F294A]">Guardian email (different from student)</label><input required={isSupabaseConfigured} type="email" value={guardianEmail} onChange={e=>setGuardianEmail(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2"/></div>}
              <div className="sm:col-span-2">
                <label className="font-semibold text-[#0F294A]">Residential Address</label>
                <input value={stuAddress} onChange={(e) => setStuAddress(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
                <button type="button" onClick={() => setModalMode('none')} className="border border-stone-300 px-4 py-2 font-semibold text-stone-700">Cancel</button>
                <button type="submit" className="bg-[#0F294A] px-5 py-2 font-semibold text-white">Create Student Account</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Teacher Modal */}
      {modalMode === 'teacher' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto border border-stone-300 bg-white p-6">
            <div className="mb-4 flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="font-serif text-xl font-semibold text-[#0F294A]">Create Teacher Account</h3>
              <button type="button" onClick={() => setModalMode('none')}><X className="h-5 w-5 text-stone-500" /></button>
            </div>
            <form onSubmit={handleCreateTeacher} className="grid gap-3 sm:grid-cols-2 text-xs">
              <div>
                <label className="font-semibold text-[#0F294A]">Full Name *</label>
                <input required value={tchName} onChange={(e) => setTchName(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Employee ID *</label>
                <input required value={tchEmpId} onChange={(e) => setTchEmpId(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Official Email *</label>
                <input required type="email" value={tchEmail} onChange={(e) => setTchEmail(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Phone *</label>
                <input required value={tchPhone} onChange={(e) => setTchPhone(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Department</label>
                <input value={tchDept} onChange={(e) => setTchDept(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Designation</label>
                <input value={tchDesignation} onChange={(e) => setTchDesignation(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Qualification</label>
                <input value={tchQualification} onChange={(e) => setTchQualification(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Joining Date</label>
                <input type="date" value={tchJoiningDate} onChange={(e) => setTchJoiningDate(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div className="sm:col-span-2">
                <label className="font-semibold text-[#0F294A]">Subjects (comma-separated)</label>
                <input placeholder="Mathematics, Physics" value={tchSubjects} onChange={(e) => setTchSubjects(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2" />
              </div>
              <div>
                <label className="font-semibold text-[#0F294A]">Initial Section Assignment</label>
                <select value={tchAssignSectionId} onChange={(e) => {setTchAssignSectionId(e.target.value);setTchSubjectId('');setTchIsClassTeacher(false);}} className="mt-1 w-full border border-stone-300 bg-white px-3 py-2">
                  <option value="">Assign Later</option>
                  {data.sections.map((sec) => {
                    const cls = data.classes.find((c) => c.id === sec.class_id);
                    return <option key={sec.id} value={sec.id}>{cls?.name} – Section {sec.name}</option>;
                  })}
                </select>
              </div>
              {tchAssignSectionId && <label className="font-semibold text-[#0F294A]">Subject<select required value={tchSubjectId} onChange={e=>setTchSubjectId(e.target.value)} className="mt-1 w-full border border-stone-300 px-3 py-2"><option value="">Select subject</option>{data.subjects.filter(s=>s.class_id===data.sections.find(x=>x.id===tchAssignSectionId)?.class_id).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
              <label className="flex items-center gap-2 pt-5 text-[#0F294A]">
                <input type="checkbox" disabled={!tchAssignSectionId} checked={tchIsClassTeacher} onChange={(e) => setTchIsClassTeacher(e.target.checked)} />
                Appoint as Class Teacher
              </label>
              <div className="mt-2 flex justify-end gap-2 sm:col-span-2">
                <button type="button" onClick={() => setModalMode('none')} className="border border-stone-300 px-4 py-2 font-semibold text-stone-700">Cancel</button>
                <button type="submit" className="bg-[#0F294A] px-5 py-2 font-semibold text-white">Create Teacher Account</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalMode === 'other' && presentingOther()}
      {/* Bulk CSV Import Modal */}
      {modalMode === 'csv' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto border border-stone-300 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="font-serif text-xl font-semibold text-[#0F294A]">Bulk Student CSV Import</h3>
                <p className="text-xs text-stone-500">Validates duplicates, email/phone format, class/section matching, and teacher scope.</p>
              </div>
              <button type="button" onClick={() => setModalMode('none')}><X className="h-5 w-5 text-stone-500" /></button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <button type="button" onClick={downloadSampleCsv} className="inline-flex items-center gap-1 font-semibold text-[#0F294A] underline">
                <Download className="h-3.5 w-3.5" /> Download Sample CSV Template
              </button>
              <span className="text-stone-500">{csvPreviewRows.length} row(s) detected</span>
            </div>
            <textarea
              rows={7}
              placeholder="Paste CSV rows including header line..."
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full border border-stone-300 p-3 font-mono text-xs"
            />
            {csvReport && (
              <div className="border border-stone-200 bg-[#F7F6F1] p-3 text-xs space-y-1">
                <p className="font-semibold text-[#0F294A]">
                  Import Summary: {csvReport.createdCount} created · {csvReport.failed.length} failed
                </p>
                {csvReport.failed.map((f) => (
                  <p key={f.rowNumber} className="text-red-700">
                    Row {f.rowNumber} ({f.admission_number}): {f.errors.join('; ')}
                  </p>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalMode('none')} className="border border-stone-300 px-4 py-2 text-xs font-semibold">Close</button>
              <button type="button" disabled={!csvText.trim()} onClick={handleRunCsvImport} className="bg-[#0F294A] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50">
                Validate & Import Students
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Account Activity History Modal */}
      {modalMode === 'history' && historyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto border border-stone-300 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <div>
                <h3 className="font-serif text-lg font-semibold text-[#0F294A]">Account Activity History</h3>
                <p className="text-xs text-stone-500">{historyTarget.full_name} ({historyTarget.identifier})</p>
              </div>
              <button type="button" onClick={() => setModalMode('none')}><X className="h-5 w-5 text-stone-500" /></button>
            </div>
            <div className="divide-y divide-stone-100 text-xs">
              {data.accountAuditLogs
                .filter((l) => l.entity_id === historyTarget.id || l.new_value.includes(historyTarget.identifier))
                .map((log) => (
                  <div key={log.id} className="py-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#0F294A]">{log.action.replace(/_/g, ' ')}</span>
                      <span className="font-mono text-[11px] text-stone-500">{log.created_at.slice(0, 16).replace('T', ' ')}</span>
                    </div>
                    <p className="mt-0.5 text-stone-600">{log.new_value || log.reason}</p>
                    <p className="mt-0.5 text-[11px] text-stone-400">By {log.actor_name} ({log.actor_role}) · {log.status}</p>
                  </div>
                ))}
              {data.accountAuditLogs.filter((l) => l.entity_id === historyTarget.id || l.new_value.includes(historyTarget.identifier)).length === 0 && (
                <p className="py-4 text-center text-stone-500">
                  Account created by {historyTarget.created_by_name} on {historyTarget.created_at.slice(0, 10)}. No additional events recorded yet.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
