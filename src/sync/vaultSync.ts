// Sync orchestration: one encrypted blob per user, guarded by a version number.
// When both sides changed, the server's copy is merged into this device's and the
// result uploaded. Pure of I/O — the gateway and side effects are injected, so the
// decision logic is fully unit-testable without a network or the store.

import type { KdfParams } from '../db/db';
import { decryptVault, encryptVault } from './vaultCrypto';

export interface RemoteVault {
  ciphertext: string;
  kdf: KdfParams;
  version: number;
  /** When it was uploaded, by the server's clock. */
  updatedAt?: string;
}

export interface VaultGateway {
  /** The server's version alone, to see cheaply whether there is anything to fetch. */
  version(): Promise<number | null>;
  fetch(): Promise<RemoteVault | null>;
  /** Push a new version; `ok: false` signals a version conflict. */
  push(row: {
    ciphertext: string;
    kdf: KdfParams;
    version: number;
    deviceId: string;
  }): Promise<{ ok: boolean }>;
}

export type SyncAction = 'push' | 'pull' | 'merge' | 'noop';

export interface SyncDeps {
  gateway: VaultGateway;
  sessionKey: CryptoKey;
  kdf: KdfParams;
  deviceId: string;
  localVersion: number;
  dirty: boolean;
  exportBackup: () => Promise<string>;
  /** Bring the server's data in; true if this device still has changes it lacks. */
  applyRemote: (json: string) => Promise<boolean>;
  /** The server holds `json` as `version`; `ahead` = there is more to upload. */
  onVersion: (version: number, json: string, ahead: boolean) => void | Promise<void>;
}

export interface SyncResult {
  action: SyncAction;
  version: number;
}

const ATTEMPTS = 4;

export async function syncNow(deps: SyncDeps): Promise<SyncResult> {
  const { gateway, sessionKey } = deps;
  let { localVersion, dirty } = deps;
  let action: SyncAction = 'push';

  if (!dirty && (await gateway.version()) === localVersion) {
    return { action: 'noop', version: localVersion };
  }

  // Each failed upload means another device got in first: merge that, and retry.
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const remote = await gateway.fetch();
    if (remote && remote.version > localVersion) {
      const json = await decryptVault(sessionKey, remote.ciphertext);
      dirty = await deps.applyRemote(json);
      localVersion = remote.version;
      await deps.onVersion(localVersion, json, dirty);
      if (!dirty) return { action: 'pull', version: localVersion };
      action = 'merge';
    }

    const json = await deps.exportBackup();
    const version = (remote?.version ?? 0) + 1;
    const { ok } = await gateway.push({
      ciphertext: await encryptVault(sessionKey, json),
      kdf: deps.kdf,
      version,
      deviceId: deps.deviceId,
    });
    if (ok) {
      await deps.onVersion(version, json, false);
      return { action, version };
    }
  }
  throw new Error('Sync conflict could not be resolved.');
}
