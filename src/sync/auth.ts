import { getSupabase } from './client';

// Thin wrappers over Supabase email/password auth. This identity only says
// *whose* encrypted blob it is — the account password is unrelated to the vault
// passphrase, which never leaves the device.

export async function signUp(email: string, password: string): Promise<void> {
  const { error } = await (await getSupabase()).auth.signUp({ email, password });
  if (error) throw error;
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await (await getSupabase()).auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  await (await getSupabase()).auth.signOut();
}

/** Current signed-in email, or null. Throws if the sign-in couldn't be renewed. */
export async function currentEmail(): Promise<string | null> {
  const { data, error } = await (await getSupabase()).auth.getSession();
  if (error) throw error;
  return data.session?.user.email ?? null;
}
