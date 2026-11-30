import { parseAssetState as parseOperation } from '../dist/browser/browser.js';
import { BrowserJournalStore } from './browser-journal-store.mjs';

/** Public asset-operation journal. The shared strict-durability CAS boundary,
 * refusal codes and legacy-record reconciliation live in the journal base.
 */
export class BrowserExternalAssetStore extends BrowserJournalStore {
  constructor(chainId, actor, legacyPrefix = null) {
    let legacy = null;
    if (legacyPrefix !== null) {
      if (!/^[a-z][a-z0-9-]{0,47}$/.test(legacyPrefix)) throw new Error('CONTROL_LEGACY_PREFIX_REFUSED');
      legacy = { name: `${legacyPrefix}-public-assets-v1`, key: `${legacyPrefix}-asset-v1:${chainId}:${actor.toLowerCase()}`,
        parse: text => parseOperation(text, `${legacyPrefix}-asset-operation/1`) };
    }
    super({ name: 'wallet-public-assets-v1', key: `wallet-asset-v1:${chainId}:${actor.toLowerCase()}`,
      parse: parseOperation, serialize: JSON.stringify,
      nextRevision: expected => expected === null ? 0 : expected + 1, legacy });
  }
}
