import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { KdfParams } from '../db/db';
import { encryptVault } from './vaultCrypto';
import {
  syncNow,
  type RemoteVault,
  type SyncDeps,
  type VaultGateway,
} from './vaultSync';

const KDF: KdfParams = { saltB64: 'c2FsdA==', iterations: 600000, hash: 'SHA-256' };

function makeKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** In-memory server enforcing optimistic concurrency by version. */
function fakeGateway(initial: RemoteVault | null = null): VaultGateway & { row: RemoteVault | null } {
  return {
    row: initial,
    async head() {
      return this.row && { version: this.row.version, saltB64: this.row.kdf.saltB64 };
    },
    async fetch() {
      return this.row;
    },
    async push(r) {
      const base = this.row?.version ?? 0;
      if (r.version !== base + 1) return { ok: false };
      this.row = { ciphertext: r.ciphertext, kdf: r.kdf, version: r.version };
      return { ok: true };
    },
  };
}

describe('syncNow', () => {
  let key: CryptoKey;
  let deps: SyncDeps;
  let onVersion: ReturnType<typeof vi.fn>;
  let applyRemote: ReturnType<typeof vi.fn>;
  const LOCAL = JSON.stringify({ tables: { accounts: ['local'] } });
  const REMOTE = JSON.stringify({ tables: { accounts: ['remote'] } });
  const stored = async (json: string, version: number): Promise<RemoteVault> => ({
    ciphertext: await encryptVault(key, json), kdf: KDF, version,
  });

  beforeEach(async () => {
    key = await makeKey();
    onVersion = vi.fn();
    applyRemote = vi.fn(async () => false); // nothing of ours left to upload
    deps = {
      gateway: fakeGateway(),
      sessionKey: key,
      kdf: KDF,
      deviceId: 'dev-A',
      localVersion: 0,
      agreedSalt: KDF.saltB64,
      dirty: true,
      exportBackup: vi.fn(async () => LOCAL),
      applyRemote,
      onVersion,
    };
  });

  test('uploads to an empty server, even with nothing marked unsynced', async () => {
    const gw = deps.gateway as ReturnType<typeof fakeGateway>;
    expect(await syncNow({ ...deps, dirty: false })).toEqual({ action: 'push', version: 1 });
    expect(gw.row?.version).toBe(1);
    expect(onVersion).toHaveBeenCalledWith(1, LOCAL, KDF, false);
  });

  test('uploads changes when the server has nothing new', async () => {
    const gw = fakeGateway(await stored(REMOTE, 4));
    const result = await syncNow({ ...deps, gateway: gw, localVersion: 4 });
    expect(result).toEqual({ action: 'push', version: 5 });
    expect(applyRemote).not.toHaveBeenCalled();
  });

  test('an upload downloads the whole copy only when another device changed it', async () => {
    const gw = fakeGateway(await stored(REMOTE, 4));
    const fetch = vi.spyOn(gw, 'fetch');
    await syncNow({ ...deps, gateway: gw, localVersion: 4 });
    expect(fetch).not.toHaveBeenCalled();

    applyRemote.mockResolvedValue(true);
    await syncNow({ ...deps, gateway: gw, localVersion: 4 }); // now at 5
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('a copy deleted while it is being looked at is uploaded again', async () => {
    const gw = fakeGateway(await stored(REMOTE, 9));
    gw.fetch = async () => (gw.row = null);
    const result = await syncNow({ ...deps, gateway: gw, localVersion: 4 });
    expect(result).toEqual({ action: 'push', version: 1 });
  });

  test('with nothing to do, only the version number is downloaded', async () => {
    const gw = fakeGateway(await stored(REMOTE, 4));
    const fetch = vi.spyOn(gw, 'fetch');
    const result = await syncNow({ ...deps, gateway: gw, localVersion: 4, dirty: false });
    expect(result.action).toBe('noop');
    expect(fetch).not.toHaveBeenCalled();
    expect(onVersion).not.toHaveBeenCalled();
  });

  test('brings in what another device uploaded', async () => {
    const gw = fakeGateway(await stored(REMOTE, 9));
    const result = await syncNow({ ...deps, gateway: gw, localVersion: 2, dirty: false });
    expect(result).toEqual({ action: 'pull', version: 9 });
    expect(applyRemote).toHaveBeenCalledWith(REMOTE);
    expect(onVersion).toHaveBeenCalledWith(9, REMOTE, KDF, false);
    expect(gw.row?.version).toBe(9);
  });

  test('with changes on both sides, merges and uploads the result', async () => {
    const gw = fakeGateway(await stored(REMOTE, 9));
    applyRemote.mockResolvedValue(true);
    const result = await syncNow({ ...deps, gateway: gw, localVersion: 2 });
    expect(result).toEqual({ action: 'merge', version: 10 });
    expect(onVersion.mock.calls).toEqual([[9, REMOTE, KDF, true], [10, LOCAL, KDF, false]]);
  });

  test('an upload that loses a race merges the winner and tries again', async () => {
    const gw = fakeGateway(await stored(LOCAL, 4));
    const push = gw.push.bind(gw);
    let raced = false;
    gw.push = async (row) => {
      if (!raced) {
        raced = true;
        gw.row = await stored(REMOTE, 5); // the other device got there first
      }
      return push(row);
    };
    applyRemote.mockResolvedValue(true);
    const result = await syncNow({ ...deps, gateway: gw, localVersion: 4 });
    expect(result).toEqual({ action: 'merge', version: 6 });
    expect(applyRemote).toHaveBeenCalledWith(REMOTE);
  });

  describe('when the server holds somebody else’s copy', () => {
    const OTHER: KdfParams = { ...KDF, saltB64: 'b3RoZXI=' };
    // Made anew after the old one was deleted, so its version says nothing to us.
    test.each([[1], [4]])('at version %i, it is never uploaded over', async (version) => {
      const gw = fakeGateway({ ...(await stored(REMOTE, version)), kdf: OTHER });
      const otherKey = await makeKey();
      gw.row!.ciphertext = await encryptVault(otherKey, REMOTE);
      const before = gw.row;
      for (const dirty of [true, false]) {
        await expect(
          syncNow({ ...deps, gateway: gw, localVersion: 4, dirty }),
        ).rejects.toThrow();
      }
      expect(gw.row).toBe(before);
    });
  });

  test('after changing the passphrase here, our own copy is still replaced', async () => {
    const gw = fakeGateway(await stored(LOCAL, 4));
    const kdf: KdfParams = { ...KDF, saltB64: 'bmV3' };
    const result = await syncNow({ ...deps, gateway: gw, localVersion: 4, kdf });
    expect(result).toEqual({ action: 'push', version: 5 });
    expect(gw.row?.kdf).toBe(kdf);
  });

  test('gives up on a server that keeps refusing', async () => {
    const gw = fakeGateway(await stored(LOCAL, 4));
    gw.push = async () => ({ ok: false });
    await expect(syncNow({ ...deps, gateway: gw, localVersion: 4 })).rejects.toThrow();
  });
});
