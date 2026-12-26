-- Core portal access. RLS policies are additive; replace older broad grants,
-- and supply explicit policies for tables which had RLS but no grants.
begin;
create or replace function public.is_teacher_for_section(sec_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.teacher_assignments ta
    where ta.teacher_id::text=public.current_teacher_id() and ta.section_id=sec_id);
$$;

create or replace function public.ris_teacher_student(p_student uuid,p_subject uuid default null)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.students s join public.teacher_assignments ta on ta.section_id=s.section_id and ta.class_id=s.class_id
    where s.id=p_student and ta.teacher_id::text=public.current_teacher_id() and (p_subject is null or ta.subject_id=p_subject));
$$;

create or replace function public.ris_scope_class_section(p_class uuid,p_section uuid default null)
returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(public.current_user_role() in ('super_admin','admin','principal'),false)
    or exists(select 1 from public.teacher_assignments ta where ta.teacher_id::text=public.current_teacher_id() and ta.class_id=p_class and (p_section is null or ta.section_id=p_section))
    or exists(select 1 from public.students s where s.class_id=p_class and (p_section is null or s.section_id=p_section)
      and (s.id::text=public.current_student_id() or public.is_parent_of_student(s.id)));
$$;

drop policy if exists "Role-scoped student read" on public.students;
create policy "Role-scoped student read" on public.students for select to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal','accountant')
  or public.is_student_self(id) or public.is_parent_of_student(id) or public.ris_teacher_student(id)
);
drop policy if exists "Role-scoped parent read" on public.parents;
create policy "Role-scoped parent read" on public.parents for select to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal','accountant')
  or id::text=public.current_parent_id()
  or exists(select 1 from public.student_parents sp where sp.parent_id=parents.id and public.ris_teacher_student(sp.student_id))
);
create policy student_parent_link_read on public.student_parents for select to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal','accountant') or parent_id::text=public.current_parent_id()
  or student_id::text=public.current_student_id() or public.ris_teacher_student(student_id)
);
create policy student_parent_link_admin_write on public.student_parents for all to authenticated using (public.is_school_admin()) with check(public.is_school_admin());

create policy teacher_assignment_scoped_read on public.teacher_assignments for select to authenticated using (
  public.ris_scope_class_section(class_id,section_id)
);
create policy teacher_assignment_leadership_write on public.teacher_assignments for all to authenticated
  using(public.current_user_role() in ('super_admin','admin','principal')) with check(public.current_user_role() in ('super_admin','admin','principal'));

create policy timetable_section_read on public.timetable for select to authenticated using(public.ris_scope_class_section(class_id,section_id));
create policy timetable_leadership_write on public.timetable for all to authenticated
  using(public.current_user_role() in ('super_admin','admin','principal')) with check(public.current_user_role() in ('super_admin','admin','principal'));

drop policy if exists "Role-scoped homework read" on public.homework;
create policy homework_scoped_read on public.homework for select to authenticated using(public.ris_scope_class_section(class_id,section_id));
create policy materials_scoped_read on public.study_materials for select to authenticated using(public.ris_scope_class_section(class_id,section_id));
create policy materials_staff_write on public.study_materials for all to authenticated using(
  public.current_user_role() in ('super_admin','admin','principal') or (teacher_id::text=public.current_teacher_id() and public.ris_scope_class_section(class_id,section_id))
) with check (
  public.current_user_role() in ('super_admin','admin','principal') or (teacher_id::text=public.current_teacher_id() and public.ris_scope_class_section(class_id,section_id))
);
drop policy if exists "Role-scoped homework submissions" on public.homework_submissions;
create policy homework_submission_scoped_read on public.homework_submissions for select to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal') or public.is_student_self(student_id) or public.is_parent_of_student(student_id)
  or exists(select 1 from public.homework h where h.id=homework_id and h.teacher_id::text=public.current_teacher_id() and public.ris_teacher_student(student_id,h.subject_id))
);
drop policy if exists "Teacher/Admin grade homework" on public.homework_submissions;
create policy homework_submission_staff_grade on public.homework_submissions for update to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal') or exists(select 1 from public.homework h where h.id=homework_id and h.teacher_id::text=public.current_teacher_id() and public.ris_teacher_student(student_id,h.subject_id))
) with check (
  public.current_user_role() in ('super_admin','admin','principal') or exists(select 1 from public.homework h where h.id=homework_id and h.teacher_id::text=public.current_teacher_id() and public.ris_teacher_student(student_id,h.subject_id))
);
drop policy if exists "Student submit own homework" on public.homework_submissions;
create policy homework_submission_self_insert on public.homework_submissions for insert to authenticated with check (
  public.is_student_self(student_id) and status='Submitted' and marks_obtained is null
  and exists(select 1 from public.homework h where h.id=homework_id and public.ris_scope_class_section(h.class_id,h.section_id))
);

create policy exam_catalog_read on public.examinations for select to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal','teacher') or (public.current_user_role() in ('student','parent') and is_published)
);
create policy exam_catalog_leadership_write on public.examinations for all to authenticated
  using(public.current_user_role() in ('super_admin','admin','principal')) with check(public.current_user_role() in ('super_admin','admin','principal'));
create policy exam_schedule_scoped_read on public.exam_subjects for select to authenticated using(public.ris_scope_class_section(class_id,null) and exists(select 1 from public.examinations e where e.id=examination_id));
create policy exam_schedule_leadership_write on public.exam_subjects for all to authenticated
  using(public.current_user_role() in ('super_admin','admin','principal')) with check(public.current_user_role() in ('super_admin','admin','principal'));

drop policy if exists "Role-scoped marks" on public.marks;
drop policy if exists "Teacher/Admin write marks" on public.marks;
drop policy if exists marks_scoped_read on public.marks;
drop policy if exists marks_scoped_teacher_write on public.marks;
create policy marks_scoped_read on public.marks for select to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal') or public.ris_teacher_student(student_id,subject_id)
  or ((public.is_student_self(student_id) or public.is_parent_of_student(student_id)) and exists(select 1 from public.examinations e where e.id=examination_id and is_published))
);
create policy marks_scoped_teacher_write on public.marks for all to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal') or public.ris_teacher_student(student_id,subject_id)
) with check (
  public.current_user_role() in ('super_admin','admin','principal') or public.ris_teacher_student(student_id,subject_id)
);
create policy report_cards_scoped_read on public.report_cards for select to authenticated using (
  public.current_user_role() in ('super_admin','admin','principal') or public.ris_teacher_student(student_id)
  or public.is_student_self(student_id) or public.is_parent_of_student(student_id)
);
create policy report_cards_leadership_write on public.report_cards for all to authenticated
  using(public.current_user_role() in ('super_admin','admin','principal')) with check(public.current_user_role() in ('super_admin','admin','principal'));

-- Remove broad period attendance access to unrelated sections.
drop policy if exists "Staff manage period attendance" on public.period_attendance;

-- Only targeted, authenticated notifications are visible; the school may
-- see institutional feeds. Anonymous/suspended sessions cannot read broadcasts.
drop policy if exists "Role-scoped notifications" on public.notifications;
create policy "Role-scoped notifications" on public.notifications for select to authenticated using (
  public.current_user_role() is not null
  and (public.is_school_admin() or target_user_id=auth.uid() or (target_user_id is null and target_role in (public.current_user_role(),'all')))
);
commit;
