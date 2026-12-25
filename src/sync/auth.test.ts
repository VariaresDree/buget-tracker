import { expect, test, vi } from 'vitest';
import { currentEmail } from './auth';

const getSession = vi.hoisted(() => vi.fn());
vi.mock('./client', () => ({ getSupabase: async () => ({ auth: { getSession } }) }));

test('signed in, and signed out', async () => {
  getSession.mockResolvedValueOnce({
    data: { session: { user: { email: 'me@example.test' } } }, error: null,
  });
  expect(await currentEmail()).toBe('me@example.test');
  getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
  expect(await currentEmail()).toBeNull();
});

test('a sign-in the server cannot renew is an error, not signed out', async () => {
  // What the library returns for an expired token while the server is unreachable.
  getSession.mockResolvedValueOnce({ data: { session: null }, error: new Error('Failed to fetch') });
  await expect(currentEmail()).rejects.toThrow('Failed to fetch');
});
