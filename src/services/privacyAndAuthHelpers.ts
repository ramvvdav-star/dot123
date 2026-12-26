export interface NotificationPrivacyTarget {
  target_role: string;
  target_user_id?: string | null;
}

/**
 * Enforces strict recipient privacy on notifications:
 * - School admins & super admins can view institutional feeds.
 * - Notifications with an explicit `target_user_id` are visible ONLY to that recipient
 *   (matching auth user ID or linked entity ID) — never leaked role-wide to other parents/students.
 * - Broadcast notifications (`target_user_id` null/empty) are visible to matching `target_role` or `'all'`.
 */
export function isNotificationVisibleToUser(
  note: NotificationPrivacyTarget,
  viewer: {
    role: string;
    userId?: string | null;
    linkedEntityId?: string | null;
  }
): boolean {
  if (viewer.role === 'super_admin' || viewer.role === 'admin') {
    return true;
  }
  const targetUser = (note.target_user_id || '').trim();
  if (targetUser) {
    const matchesUserId = Boolean(viewer.userId && targetUser === viewer.userId);
    const matchesLinked = Boolean(viewer.linkedEntityId && targetUser === viewer.linkedEntityId);
    return matchesUserId || matchesLinked;
  }
  return note.target_role === 'all' || note.target_role === viewer.role;
}

export type AuthFailureKind =
  | 'invalid_credentials'
  | 'suspended'
  | 'unlinked'
  | 'access_denied'
  | 'generic';

export function classifyAuthErrorMessage(message: string): AuthFailureKind {
  const m = message.toLowerCase();
  if (m.includes('deactivated') || m.includes('suspended') || m.includes('inactive') || m.includes('terminated') || m.includes('withdrawn') || m.includes('transferred')) {
    return 'suspended';
  }
  if (m.includes('not linked') || m.includes('no active') || m.includes('profile not found') || m.includes('linkage')) {
    return 'unlinked';
  }
  if (m.includes('belongs to the') || m.includes('access denied') || m.includes('not authorized') || m.includes('permission')) {
    return 'access_denied';
  }
  if (m.includes('invalid login') || m.includes('invalid email') || m.includes('incorrect') || m.includes('wrong password')) {
    return 'invalid_credentials';
  }
  return 'generic';
}
