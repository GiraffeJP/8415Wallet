/** Standalone systemd credential entry; no private vendor or linked imports. */
import { runCredentialEntry } from '../runtime-entry-core.mjs';
import { ensureStandaloneListingCondition } from './listing-binding.mjs';
import { startAuthFromEnvironment } from './main.mjs';
import { loadV2InstalledReadSources } from './installed-read-sources.mjs';
// Fixed code-owned composition: the V2-owned loader reads the protected root
// read policy once, selects only the known /1 or /2 schema and composes the
// matching ledger profile after the shared entry validated tenant, origin and
// credential directory. No HTTP, configuration JSON or environment value can
// select a source, schema or module path.
await runCredentialEntry({
  ensureRuntimeCondition: ensureStandaloneListingCondition,
  startAuthFromEnvironment,
  loadReadSources: context => loadV2InstalledReadSources(context),
  exactV2: true,
});
