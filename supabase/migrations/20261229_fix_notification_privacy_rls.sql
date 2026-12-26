-- Migration: Fix notification recipient privacy leak (RLS) & add fast recipient lookup index
-- Date: 2026-12-29
-- Problem: Previous policies allowed `target_role = current_user_role()` even when `target_user_id`
--          was explicitly set to a different parent/student, exposing individual notices role-wide.

begin;

drop policy if exists "Role-scoped notifications" on public.notifications;
create policy "Role-scoped notifications" on public.notifications
  for select using (
    public.is_school_admin()
    or target_user_id = auth.uid()
    or (
      target_user_id is null
      and (target_role = public.current_user_role() or target_role = 'all')
    )
  );

drop policy if exists "Update own notifications" on public.notifications;
create policy "Update own notifications" on public.notifications
  for update using (
    public.is_school_admin()
    or target_user_id = auth.uid()
    or (
      target_user_id is null
      and (target_role = public.current_user_role() or target_role = 'all')
    )
  )
  with check (
    public.is_school_admin()
    or target_user_id = auth.uid()
    or (
      target_user_id is null
      and (target_role = public.current_user_role() or target_role = 'all')
    )
  );

-- Performance index for high-volume (1,500+ user) notification queries
create index if not exists idx_notifications_recipient_created
  on public.notifications (target_user_id, target_role, created_at desc);

commit;
