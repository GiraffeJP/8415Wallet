import { requireLegacyJournalLocation, journalNamespaceForModule, tenantJournalStorageKey } from './tenant-path.mjs';
/** A path tenant module is always namespaced by its own tenant id; the legacy
 * default/v2/v3 module keeps its exact legacy database name and record key. */
const moduleJournalNamespace = journalNamespaceForModule(import.meta.url);
/** Strict-durability IndexedDB transaction is the cross-tab CAS boundary shared by
 * every browser operation journal. Only public unsigned transaction data is stored.
 * No credentials or signatures. Unsupported browser durability is refused, never
 * downgraded to localStorage or a memory journal.
 *
 * Each journal keeps its own database name, record key, exact state codec and
 * revision domain. Nothing here widens a scope, chooses an endpoint or signs.
 */
export function requireBrowserJournal(namespace = moduleJournalNamespace) {
  requireLegacyJournalLocation(import.meta.url, namespace);
  if (!globalThis.indexedDB || !globalThis.isSecureContext) throw new Error('CONTROL_BROWSER_DURABILITY_REQUIRED');
}

/** A configured legacy journal is checked read-only and an uncertain legacy record refuses the new journal. */
export class BrowserJournalStore {
  constructor({ name, key, parse, serialize, nextRevision, legacy = null, tenantJournal = undefined }) {
    // undefined = derive the namespace from the served module URL; null explicitly
    // demands the legacy location, which a path tenant module can never satisfy.
    const namespace = tenantJournal === undefined ? moduleJournalNamespace : tenantJournal;
    requireBrowserJournal(namespace);
    if (namespace) {
      // Only an explicitly fresh namespace may open a tenant journal (never fresh:false or a copied object).
      if (namespace.fresh !== true) throw new Error('CONTROL_TENANT_JOURNAL_MIGRATION_REQUIRED');
      // A fresh tenant has no legacy journal: never read, shadow or hide one.
      if (legacy) throw new Error('CONTROL_TENANT_JOURNAL_MIGRATION_REQUIRED');
      // database name = '8415tenant:' + tenant + ':' + name
      // record key / localStorage probe key = '8415tenant:' + tenant + ':' + key
      // Legacy (namespace === null) strings below stay byte for byte unchanged.
      this.name = tenantJournalStorageKey(name, namespace.tenant);
      this.key = tenantJournalStorageKey(key, namespace.tenant);
    } else { this.name = name; this.key = key; }
    this.parse = parse; this.serialize = serialize; this.nextRevision = nextRevision; this.legacy = legacy;
    this._legacyGuardPromise = null;
  }
  async legacyGuard() {
    if (!this.legacy) return;
    if (!this._legacyGuardPromise) {
      this._legacyGuardPromise = (async () => {
        if (typeof indexedDB.databases === 'function') {
          const dbs = await indexedDB.databases();
          if (!dbs.some(db => db.name === this.legacy.name)) return;
        }
        await new Promise((resolve, reject) => {
          const request = indexedDB.open(this.legacy.name);
          let aborting = false;
          request.onblocked = () => reject(new Error('CONTROL_JOURNAL_OPEN_REFUSED'));
          request.onupgradeneeded = () => {
            aborting = true;
            try { request.transaction.abort(); } catch {}
          };
          request.onerror = () => {
            if (aborting) resolve(); else reject(request.error || new Error('CONTROL_JOURNAL_OPEN_REFUSED'));
          };
          request.onsuccess = () => {
            const db = request.result;
            try {
              if (!db.objectStoreNames.contains('operations')) { db.close(); return resolve(); }
              const tx = db.transaction('operations', 'readonly');
              const get = tx.objectStore('operations').get(this.legacy.key);
              let failure = null;
              get.onsuccess = () => {
                const value = get.result;
                if (value === undefined) return;
                try {
                  const parsed = this.legacy.parse(value);
                  if (parsed?.status !== 'idle') failure = new Error('CONTROL_LEGACY_JOURNAL_RECONCILIATION_REQUIRED');
                } catch { failure = new Error('CONTROL_LEGACY_JOURNAL_RECONCILIATION_REQUIRED'); }
              };
              tx.oncomplete = () => { db.close(); if (failure) reject(failure); else resolve(); };
              tx.onerror = () => { db.close(); reject(tx.error || new Error('CONTROL_JOURNAL_OPEN_REFUSED')); };
            } catch (err) {
              try { db.close(); } catch {}
              reject(err);
            }
          };
        });
      })();
    }
    return this._legacyGuardPromise;
  }
  async database() {
    // Never silently drop an earlier uncertain legacy record. Reconciliation or
    // migration of that record requires a separate explicit recovery procedure.
    if (localStorage.getItem(this.key) !== null) throw new Error('CONTROL_LEGACY_JOURNAL_RECONCILIATION_REQUIRED');
    if (this.legacy && localStorage.getItem(this.legacy.key) !== null) throw new Error('CONTROL_LEGACY_JOURNAL_RECONCILIATION_REQUIRED');
    if (this.legacy) await this.legacyGuard();
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.name, 1);
      let settled = false;
      const fail = () => { settled = true; reject(new Error('CONTROL_JOURNAL_OPEN_REFUSED')); };
      request.onupgradeneeded = () => request.result.createObjectStore('operations');
      request.onerror = fail; request.onblocked = fail;
      request.onsuccess = () => {
        if (settled) { request.result.close(); return; }
        request.result.onversionchange = () => request.result.close(); resolve(request.result);
      };
    });
  }
  async read() {
    const db = await this.database();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('operations', 'readonly');
        let value = null;
        tx.onabort = tx.onerror = () => reject(new Error('CONTROL_JOURNAL_READ_REFUSED'));
        const request = tx.objectStore('operations').get(this.key);
        request.onsuccess = () => {
          try { value = request.result === undefined ? null : this.parse(request.result); }
          catch { tx.abort(); }
        };
        tx.oncomplete = () => resolve(value);
      });
    } finally { db.close(); }
  }
  async compareAndSwap(expected, next) {
    if (next.revision !== this.nextRevision(expected)) throw new Error('CONTROL_JOURNAL_REVISION_REFUSED');
    const text = this.serialize(this.parse(this.serialize(next))), db = await this.database();
    try {
      return await new Promise((resolve, reject) => {
        let tx;
        try {
          tx = db.transaction('operations', 'readwrite', { durability: 'strict' });
          if (tx.durability !== 'strict') { tx.abort(); throw new Error('CONTROL_BROWSER_DURABILITY_REQUIRED'); }
        } catch { reject(new Error('CONTROL_BROWSER_DURABILITY_REQUIRED')); return; }
        let changed = false;
        tx.onabort = tx.onerror = () => reject(new Error('CONTROL_JOURNAL_COMMIT_REFUSED'));
        const store = tx.objectStore('operations'), request = store.get(this.key);
        request.onsuccess = () => {
          try {
            const before = request.result === undefined ? null : this.parse(request.result);
            if ((before?.revision ?? null) !== expected) return;
            store.put(text, this.key); changed = true;
          } catch { tx.abort(); }
        };
        // Request success is not a durable commit. Authorize only after the
        // strict transaction completes; any quota/abort failure prevents send.
        tx.oncomplete = () => resolve(changed);
      });
    } finally { db.close(); }
  }
}
