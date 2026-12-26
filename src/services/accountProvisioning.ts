import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { ALL_ROLES, canCreateRole } from '../shared/rbac';
import type { UserRole } from '../types/school';

export interface ManagedLogin {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  linked_entity_id?: string | null;
  account_status: 'active' | 'invited' | 'suspended' | 'deactivated';
  created_at: string;
  created_by_role?: UserRole;
  created_by_name?: string;
  identifier?: string;
  phone?: string;
}
const DEMO_LOGIN_KEY = 'ris_demo_managed_logins_v2';

function readDemoLogins(): ManagedLogin[] {
  if (isSupabaseConfigured) return [];
  try { return JSON.parse(localStorage.getItem(DEMO_LOGIN_KEY) || '[]') as ManagedLogin[]; }
  catch { return []; }
}
function saveDemoLogins(rows: ManagedLogin[]) {
  if (isSupabaseConfigured) throw new Error('Demo accounts are disabled in live mode.');
  localStorage.setItem(DEMO_LOGIN_KEY, JSON.stringify(rows));
}
export function findDemoLogin(identifier: string): ManagedLogin | undefined {
  const key = identifier.trim().toLowerCase();
  return readDemoLogins().find(r => [r.email, r.identifier, r.id].some(v => v && v.toLowerCase() === key));
}
export function createDemoLogin(input: { role: UserRole; email: string; full_name: string; identifier?: string; phone?: string; linked_entity_id?: string | null }, actorRole: UserRole, actorName: string): ManagedLogin {
  if (!canCreateRole(actorRole, input.role) || !ALL_ROLES.includes(input.role)) throw new Error('Role not authorized.');
  const email = input.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !input.full_name.trim()) throw new Error('Valid email and name are required.');
  if (findDemoLogin(email) || (input.identifier && findDemoLogin(input.identifier))) throw new Error('This email or login ID is already registered.');
  const row: ManagedLogin = { ...input, email, id: crypto.randomUUID(), account_status: 'active', created_at: new Date().toISOString(), created_by_role: actorRole, created_by_name: actorName };
  saveDemoLogins([...readDemoLogins(), row]);
  return row;
}

export async function manageAccounts<T>(body: Record<string, unknown>): Promise<T> {
  if (!isSupabaseConfigured || !supabase) throw new Error('Account service requires live Supabase.');
  const { data, error } = await supabase.functions.invoke('manage-accounts', { body });
  if (error) {
    let detail = error.message;
    try { const result = await error.context?.json(); detail = result?.error || detail; } catch { /* default */ }
    throw new Error(detail);
  }
  if (!data?.ok) throw new Error(data?.error || 'Account service returned an invalid response.');
  return data as T;
}
export async function listManagedLogins(): Promise<ManagedLogin[]> {
  if (!isSupabaseConfigured) return readDemoLogins();
  const result = await manageAccounts<{ accounts: ManagedLogin[] }>({ action: 'list_accounts' });
  return result.accounts;
}
export async function changeManagedLoginStatus(row: ManagedLogin, status: ManagedLogin['account_status']) {
  if (isSupabaseConfigured) {
    await manageAccounts({action:'set_account_status', target_user_id:row.id, account_status:status});
  } else {
    saveDemoLogins(readDemoLogins().map(r => r.id === row.id ? {...r, account_status:status} : r));
  }
}

export type ProvisionResult = { user_id: string; linked_entity_id: string | null; record?: Record<string, unknown> };
export function inviteAccount(input: Record<string, unknown>): Promise<ProvisionResult> {
  return manageAccounts<ProvisionResult>({ action: 'create_account', ...input });
}
