-- All manual fee settlements use one database transaction. Amounts, roles,
-- ownership, outstanding balances and receipt numbers are resolved in PostgreSQL.
begin;
create or replace function public.ris_manual_payment_atomic(
  p_action text, p_source_id text, p_input jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  actor public.profiles%rowtype;
  proof public.payment_submissions%rowtype;
  offline public.offline_payments%rowtype;
  fee public.student_fee_assignments%rowtype;
  receipt public.fee_receipts%rowtype;
  txn public.payment_transactions%rowtype;
  st public.students%rowtype;
  sid uuid;
  sess text;
  total numeric(12,2);
  remaining numeric(12,2);
  previous numeric(12,2);
  allocation numeric(12,2);
  selected jsonb := '[]'::jsonb;
  allocations jsonb := '[]'::jsonb;
  idem text;
  txn_id text;
  receipt_id text := 'r-' || gen_random_uuid()::text;
  receipt_no text := 'RIS-RCP-' || upper(replace(gen_random_uuid()::text,'-',''));
  method text;
  channel_name text;
  reference text;
  paid_date date;
  source_kind text;
  pending boolean := false;
  is_bounced boolean := false;
  fee_label text;
  session_name text;
  class_name text;
  section_name text;
begin
  select * into actor from public.profiles where id=auth.uid() and is_active and account_status='active';
  if not found or actor.role not in ('super_admin','admin','accountant') then raise exception 'Unauthorized finance operator' using errcode='42501'; end if;
  if p_source_id is null or length(trim(p_source_id))=0 then raise exception 'Payment identifier required'; end if;
  if p_action not in ('approve_upi','record_offline','clear_cheque','bounce_cheque') then raise exception 'Invalid action'; end if;

  if p_action='approve_upi' then
    select * into proof from public.payment_submissions where id=p_source_id for update;
    if not found then raise exception 'Payment proof not found'; end if;
    if proof.status='Approved' then
      select * into receipt from public.fee_receipts where payment_source='UPI Submission' and source_id=p_source_id;
      if not found then raise exception 'Previously approved payment requires reconciliation'; end if;
      return jsonb_build_object('receipt',to_jsonb(receipt),'duplicate',true);
    end if;
    if proof.status<>'Pending Verification' then raise exception 'Payment proof is not pending'; end if;
    sid:=proof.student_id; sess:=proof.academic_session_id; total:=proof.amount; paid_date:=proof.payment_date;
    reference:=coalesce(nullif(trim(proof.transaction_id),''),nullif(trim(proof.upi_reference_number),''));
    if reference is null then raise exception 'UPI reference is required'; end if;
    selected:=proof.component_allocations; method:='UPI Transfer'; channel_name:='Online UPI';
    source_kind:='UPI Submission'; idem:='upi:'||p_source_id;
  else
    if p_action='record_offline' then
      -- Serialize a repeated request for the same idempotency token.
      perform pg_advisory_xact_lock(hashtextextended('off:'||p_source_id,0));
      select * into offline from public.offline_payments where id=p_source_id for update;
      if found then
        select * into receipt from public.fee_receipts where payment_source='Offline Payment' and source_id=p_source_id;
        return jsonb_build_object('offlinePayment',to_jsonb(offline),'receipt',case when receipt.id is null then null else to_jsonb(receipt) end,'duplicate',true);
      end if;
      sid:=(p_input->>'student_id')::uuid; sess:=p_input->>'academic_session_id'; total:=(p_input->>'amount')::numeric;
      paid_date:=(p_input->>'payment_date')::date;
      method:=p_input->>'payment_method';
      if method not in ('Cash','UPI','Cheque','Other') then raise exception 'Invalid offline method'; end if;
      pending:=method='Cheque';
      if pending and coalesce(trim(p_input->>'cheque_number'),'')='' then raise exception 'Cheque number is required'; end if;
      reference:=coalesce(trim(p_input->>'reference_number'),'');
      if method='UPI' and reference='' then raise exception 'UPI reference is required'; end if;
      selected:=coalesce(p_input->'component_allocations','[]'::jsonb);
      insert into public.offline_payments(id,student_id,academic_session_id,payment_method,method_label,amount,payment_date,reference_number,cheque_number,bank_name,cheque_status,component_allocations,recorded_by,recorded_by_role,notes,supporting_doc_url,is_locked,confirmed_at)
      values(p_source_id,sid,sess,method,method,total,paid_date,reference,coalesce(p_input->>'cheque_number',''),coalesce(p_input->>'bank_name',''),case when pending then 'Pending Clearance' else 'N/A' end,
        selected,actor.full_name,actor.role,coalesce(p_input->>'notes',''),coalesce(p_input->>'supporting_doc_url',''),false,null)
      returning * into offline;
    else
      select * into offline from public.offline_payments where id=p_source_id for update;
      if not found or offline.payment_method<>'Cheque' or offline.cheque_status<>'Pending Clearance' then raise exception 'Cheque is not pending clearance'; end if;
      sid:=offline.student_id; sess:=offline.academic_session_id; total:=offline.amount; paid_date:=offline.payment_date;
      reference:=offline.reference_number; method:='Cheque'; selected:=offline.component_allocations;
      is_bounced:=p_action='bounce_cheque';
    end if;
    channel_name:=case method when 'Cash' then 'Offline Cash' when 'UPI' then 'Offline UPI' when 'Cheque' then 'Offline Cheque' else 'Offline Other' end;
    source_kind:='Offline Payment'; idem:='offline:'||p_source_id;
  end if;
  if total is null or total<=0 or total<>round(total,2) or paid_date is null then raise exception 'Valid payment amount and date required'; end if;
  select * into st from public.students where id=sid;
  if not found then raise exception 'Student not found'; end if;

  -- All receipts for a student/session use a common transaction lock;
  -- references are additionally serialized across payment sources.
  perform pg_advisory_xact_lock(hashtextextended(sid::text||':'||sess,0));
  if coalesce(reference,'')<>'' then
    perform pg_advisory_xact_lock(hashtextextended('ref:'||lower(reference),0));
    if exists(select 1 from public.payment_transactions where lower(trim(external_reference))=lower(reference) and idempotency_key<>idem and status not in ('failed','rejected','bounced'))
      or exists(select 1 from public.offline_payments where lower(trim(reference_number))=lower(reference) and (source_kind<>'Offline Payment' or id<>p_source_id) and cheque_status<>'Bounced')
      or exists(select 1 from public.payment_submissions where (lower(trim(transaction_id))=lower(reference) or lower(trim(upi_reference_number))=lower(reference)) and (source_kind<>'UPI Submission' or id<>p_source_id) and status<>'Rejected') then
      raise exception 'This transaction reference is already used';
    end if;
  end if;
  select * into txn from public.payment_transactions where idempotency_key=idem for update;
  txn_id:=coalesce(txn.id,'ptx-'||gen_random_uuid()::text);

  if is_bounced then
    update public.offline_payments set cheque_status='Bounced',notes=concat_ws(' · ',nullif(notes,''),nullif(p_input->>'notes','')) where id=p_source_id returning * into offline;
    update public.payment_transactions set status='bounced' where id=txn_id;
    return jsonb_build_object('offlinePayment',to_jsonb(offline),'receipt',null);
  end if;
  if pending then
    insert into public.payment_transactions(id,transaction_number,idempotency_key,student_id,academic_session_id,channel,amount,status,external_reference,payment_date,recorded_by_id,recorded_by_name,recorded_by_role,component_allocations)
    values(txn_id,txn_id,idem,sid::text,sess,channel_name,total,'pending',coalesce(reference,''),paid_date,actor.id::text,actor.full_name,actor.role,selected);
    return jsonb_build_object('offlinePayment',to_jsonb(offline),'receipt',null);
  end if;

  perform 1 from public.student_fee_assignments where student_id=sid and academic_session_id=sess order by id for update;
  select coalesce(sum(greatest(0,base_amount+late_fee_amount-discount_amount-amount_paid)),0) into previous
    from public.student_fee_assignments where student_id=sid and academic_session_id=sess;
  remaining:=total;
  if jsonb_typeof(selected)<>'array' then raise exception 'Invalid fee component selections'; end if;
  for fee in select * from public.student_fee_assignments
      where student_id=sid and academic_session_id=sess and base_amount+late_fee_amount-discount_amount>amount_paid
      order by due_date,id
  loop
    exit when remaining<=0;
    if jsonb_array_length(selected)>0 then
      select coalesce(sum((item->>'allocated_amount')::numeric),0) into allocation
        from jsonb_array_elements(selected) item where item->>'assignment_id'=fee.id;
      if allocation<0 then raise exception 'Invalid component amount'; end if;
    else allocation:=remaining; end if;
    allocation:=least(allocation,remaining,greatest(0,fee.base_amount+fee.late_fee_amount-fee.discount_amount-fee.amount_paid));
    if allocation<=0 then continue; end if;
    update public.student_fee_assignments set amount_paid=amount_paid+allocation,
      status=case when amount_paid+allocation>=greatest(0,base_amount+late_fee_amount-discount_amount) then 'Paid'
        when due_date<current_date then 'Overdue' else 'Partial' end where id=fee.id;
    allocations:=allocations||jsonb_build_array(jsonb_build_object('assignment_id',fee.id,'component_name',fee.component_name,'allocated_amount',allocation));
    remaining:=remaining-allocation;
  end loop;
  if remaining<>0 then raise exception 'Payment cannot be fully allocated to outstanding selected fees. Review the amount and components.'; end if;
  select name into class_name from public.classes where id=st.class_id;
  select name into section_name from public.sections where id=st.section_id;
  select name into session_name from public.academic_sessions where id=sess;
  select string_agg(item->>'component_name',', ') into fee_label from jsonb_array_elements(allocations) item;

  insert into public.fee_receipts(id,receipt_number,student_id,academic_session_id,payment_source,source_id,payment_method,transaction_ref,payment_date,component_breakdown,total_paid,previous_balance,remaining_balance,verified_by,transaction_id,student_name_snapshot,admission_number_snapshot,class_name_snapshot,section_name_snapshot,session_name_snapshot,fee_category_label,confirmed_by_name,confirmed_at,is_locked)
  values(receipt_id,receipt_no,sid,sess,source_kind,p_source_id,method,coalesce(nullif(reference,''),p_source_id),paid_date,allocations,total,previous,previous-total,actor.full_name,txn_id,st.full_name,st.admission_number,coalesce(class_name,''),coalesce(section_name,''),coalesce(session_name,''),coalesce(fee_label,''),actor.full_name,now(),true)
  returning * into receipt;
  if txn.id is null then
    insert into public.payment_transactions(id,transaction_number,idempotency_key,student_id,academic_session_id,channel,fee_category_label,installment_label,amount,status,external_reference,receipt_id,receipt_number,payment_date,recorded_by_id,recorded_by_name,recorded_by_role,confirmed_by_name,confirmed_at,is_locked,component_allocations)
    values(txn_id,txn_id,idem,sid::text,sess,channel_name,coalesce(fee_label,''),coalesce(session_name,''),total,'confirmed',coalesce(reference,''),receipt_id,receipt_no,paid_date,actor.id::text,actor.full_name,actor.role,actor.full_name,now(),true,allocations);
  else
    update public.payment_transactions set status='confirmed',receipt_id=receipt.id,receipt_number=receipt.receipt_number,confirmed_by_name=actor.full_name,confirmed_at=now(),is_locked=true,component_allocations=allocations where id=txn.id;
  end if;
  if source_kind='UPI Submission' then
    update public.payment_submissions set status='Approved',verified_by=actor.full_name,verified_by_role=actor.role,verified_at=now(),confirmed_at=now(),is_locked=true,component_allocations=allocations where id=p_source_id;
  else
    update public.offline_payments set cheque_status=case when method='Cheque' then 'Cleared' else 'N/A' end,
      component_allocations=allocations,is_locked=true,confirmed_at=now(),transaction_id=txn_id where id=p_source_id returning * into offline;
  end if;
  insert into public.accounting_audit_logs(id,actor_id,actor_email,actor_role,action,entity_type,entity_id,updated_value,details)
    values('audit-'||gen_random_uuid()::text,actor.id,actor.email,actor.role,'MANUAL_PAYMENT_SETTLED',source_kind,p_source_id,receipt.receipt_number,'Atomic fee settlement and ledger receipt.');
  insert into public.notifications(target_role,target_user_id,category,title,body,link,is_read)
    select 'parent',p.user_id,'Fees','Fee receipt issued','Payment of ₹'||total||' verified. Receipt '||receipt_no||' is ready.','/portal/parent',false
    from public.parents p join public.student_parents sp on p.id=sp.parent_id where sp.student_id=sid and p.user_id is not null and p.is_active;
  return jsonb_build_object('receipt',to_jsonb(receipt),'offlinePayment',case when offline.id is null then null else to_jsonb(offline) end);
end;
$$;
revoke all on function public.ris_manual_payment_atomic(text,text,jsonb) from public,anon;
grant execute on function public.ris_manual_payment_atomic(text,text,jsonb) to authenticated;

-- Suspended/invited profiles cannot acquire an active role via these ownership helpers.
create or replace function public.current_user_role() returns text language sql stable security definer set search_path=public as $$
  select role from public.profiles where id=auth.uid() and is_active and account_status='active' limit 1;
$$;
create or replace function public.current_student_id() returns text language sql stable security definer set search_path=public as $$
  select s.id::text from public.students s join public.profiles p on p.id=s.user_id where p.id=auth.uid() and p.is_active and p.account_status='active' and s.is_active limit 1;
$$;
create or replace function public.current_teacher_id() returns text language sql stable security definer set search_path=public as $$
  select t.id::text from public.teachers t join public.profiles p on p.id=t.user_id where p.id=auth.uid() and p.is_active and p.account_status='active' and t.is_active limit 1;
$$;
create or replace function public.current_parent_id() returns text language sql stable security definer set search_path=public as $$
  select pr.id::text from public.parents pr join public.profiles p on p.id=pr.user_id where p.id=auth.uid() and p.is_active and p.account_status='active' and pr.is_active limit 1;
$$;
create or replace function public.is_parent_of_student(p_student_id text) returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.student_parents sp where sp.student_id::text=p_student_id and sp.parent_id::text=public.current_parent_id());
$$;
create or replace function public.is_parent_of_student(stu_id uuid) returns boolean language sql stable security definer set search_path=public as $$
  select public.is_parent_of_student(stu_id::text);
$$;
create or replace function public.is_student_self(stu_id uuid) returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(stu_id::text=public.current_student_id(),false);
$$;

-- Enforce role/recipient isolation on broadcasts: read status must not grant users
-- permission to change message content or shared recipient fields.
drop policy if exists "Update own notifications" on public.notifications;
create policy "Update own notifications" on public.notifications for update to authenticated
  using (target_user_id=auth.uid()) with check (target_user_id=auth.uid());
revoke update on public.notifications from authenticated;
grant update(is_read) on public.notifications to authenticated;
commit;
