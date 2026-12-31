import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { getSupabase } from './client';
import { supabaseGateway } from './gateway';

const KDF = { saltB64: 'c2FsdA==', iterations: 600000, hash: 'SHA-256' as const };
const row = { ciphertext: 'sealed', kdf: KDF, version: 2, deviceId: 'dev-A' };
const reply = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
const requests: string[] = [];

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://sync.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test');
  requests.length = 0;
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const { pathname, search } = new URL(input);
    requests.push(`${init?.method ?? 'GET'} ${pathname}`);
    if (pathname.endsWith('/token')) {
      return reply({
        access_token: 'a.b.c', refresh_token: 'r', token_type: 'bearer', expires_in: 3600,
        user: { id: 'user-1', email: 'test@example.test' },
      });
    }
    return reply(search.includes('user_id=eq.user-1') ? [{ version: 2 }] : []);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test('an upload is one request, for the user signed in here', async () => {
  await expect(supabaseGateway().push(row)).rejects.toThrow('Not signed in.');

  const sb = await getSupabase();
  await sb.auth.signInWithPassword({ email: 'test@example.test', password: 'local' });
  requests.length = 0;
  expect(await supabaseGateway().push(row)).toEqual({ ok: true });
  expect(requests).toEqual(['PATCH /rest/v1/vaults']);
});
