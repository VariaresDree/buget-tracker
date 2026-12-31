// VaultGateway implemented over Supabase Postgres. Optimistic concurrency: an
// update is guarded by the base version, and an insert is used for the first
// push; either failing to affect a row signals a conflict.

import { getSupabase } from './client';
import type { RemoteVault, VaultGateway } from './vaultSync';

interface VaultRow {
  ciphertext: string;
  kdf: RemoteVault['kdf'];
  version: number;
  updated_at: string;
}

export function supabaseGateway(): VaultGateway {
  return {
    async head() {
      const sb = await getSupabase();
      const { data, error } = await sb.from('vaults').select('version, kdf').maybeSingle<VaultRow>();
      if (error) throw error;
      return data && { version: data.version, saltB64: data.kdf.saltB64 };
    },

    async fetch(): Promise<RemoteVault | null> {
      const sb = await getSupabase();
      const { data, error } = await sb
        .from('vaults')
        .select('ciphertext, kdf, version, updated_at')
        .maybeSingle<VaultRow>();
      if (error) throw error;
      if (!data) return null;
      const { ciphertext, kdf, version, updated_at: updatedAt } = data;
      return { ciphertext, kdf, version, updatedAt };
    },

    async push(row) {
      const sb = await getSupabase();
      // Read on this device. The server checks the owner of every row it is sent anyway.
      const { data: signIn } = await sb.auth.getSession();
      const userId = signIn.session?.user.id;
      if (!userId) throw new Error('Not signed in.');

      if (row.version === 1) {
        const { error } = await sb.from('vaults').insert({
          user_id: userId,
          ciphertext: row.ciphertext,
          kdf: row.kdf,
          version: 1,
          device_id: row.deviceId,
        });
        return { ok: !error };
      }

      const { data, error } = await sb
        .from('vaults')
        .update({
          ciphertext: row.ciphertext,
          kdf: row.kdf,
          version: row.version,
          device_id: row.deviceId,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId)
        .eq('version', row.version - 1)
        .select('version');
      if (error) return { ok: false };
      return { ok: (data?.length ?? 0) > 0 };
    },
  };
}
