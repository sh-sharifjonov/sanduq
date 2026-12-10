import _sodium from 'libsodium-wrappers-sumo';
import type { Sodium } from 'sanduq-core/src/sanduq';
import { runVaultJob, type VaultJob } from './vaultJob';

self.onmessage = async (ev: MessageEvent<VaultJob>) => {
  await _sodium.ready;
  const res = runVaultJob(_sodium as unknown as Sodium, ev.data);
  if (res.ok) self.postMessage(res, { transfer: [res.key.buffer] });
  else self.postMessage(res);
};
