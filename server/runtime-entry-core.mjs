/** Tenant-scoped systemd credential entry. No key arguments or arbitrary filesystem paths. */
import { open, lstat, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname } from 'node:path';
import { protectSocketDirectory } from './socket-path.mjs';
import { validateAuthConfig } from './config-validation.mjs';
import { installedMailEnvironment } from './mail-config.mjs';
import { assertAuthConfigurationStable } from './configuration-transition.mjs';
/** Fixed functions from a profile's reviewed composition, never JSON module paths.
 * loadReadSources is an optional profile-owned hook: when present it is invoked
 * exactly once, after instance/config validation and before any credential byte
 * is read, with the validated tenant, configured origin and systemd credential
 * directory. Profiles that do not pass it keep the previous behaviour. */
export async function runCredentialEntry({ ensureRuntimeCondition, startAuthFromEnvironment, readSources = null, loadReadSources = null, wholeReceipt = null, receiptSourceResolver = null, exactV2 = false }) {
if (typeof ensureRuntimeCondition !== 'function' || typeof startAuthFromEnvironment !== 'function' || typeof exactV2 !== 'boolean' || (receiptSourceResolver !== null && typeof receiptSourceResolver !== 'function') ||
    (loadReadSources !== null && (typeof loadReadSources !== 'function' || readSources !== null))) throw Error('AUTH_RUNTIME_COMPOSITION_REQUIRED');
if (process.argv.length !== 4 || process.argv[2] !== '--tenant' || !/^[a-z][a-z0-9-]{0,47}$/.test(process.argv[3])) throw Error('AUTH_SERVICE_TENANT_REQUIRED');
const tenant = process.argv[3], name = `8415wallet-auth-${tenant}`;
if (process.platform !== 'linux' || process.getuid?.() !== 0 || process.geteuid?.() !== 0) throw Error('AUTH_SERVICE_IDENTITY_REQUIRED');
if (process.env.WALLET_AUTH_STORE_KEY || process.env.WALLET_AUTH_CONFIG || process.env.NODE_OPTIONS || process.env.NODE_PATH ||
    Object.keys(process.env).some(key => key.startsWith('WALLET_AUTH_SMTP_'))) throw Error('AUTH_AMBIENT_CREDENTIAL_REFUSED');
const credentialDirectory = `/run/credentials/${name}.service`, configDirectory = `/etc/${name}`;
if (process.env.CREDENTIALS_DIRECTORY !== credentialDirectory) throw Error('AUTH_CREDENTIAL_DIRECTORY_REFUSED');
async function directory(path, privateMode = false) {
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== 0 || stat.gid !== 0 || (stat.mode & (privateMode ? 0o7077 : 0o7022)) || await realpath(path) !== path) throw Error('AUTH_SERVICE_DIRECTORY_REFUSED');
}
async function privateFile(path, limit) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== 0 || stat.gid !== 0 || (stat.mode & 0o7077) || stat.size > limit) throw Error('AUTH_SERVICE_FILE_REFUSED');
    return await file.readFile();
  } finally { await file.close(); }
}
for (const leaf of [credentialDirectory, configDirectory, `/var/lib/${name}`]) {
  const ancestors = []; for (let path = leaf; ; path = dirname(path)) { ancestors.unshift(path); if (path === dirname(path)) break; }
  for (const path of ancestors) await directory(path, path === leaf);
}
const configPath = `${configDirectory}/auth.json`;
await assertAuthConfigurationStable(configPath);
const config = JSON.parse(await privateFile(configPath, 1_000_000));
validateAuthConfig(config, { exactV2 });
await ensureRuntimeCondition(config.listing);
if (config.tenant !== tenant || config.statePath !== `/var/lib/${name}/credentials.enc` || config.socketPath !== `/run/${name}/auth.sock` || config.port !== undefined) throw Error('AUTH_SERVICE_CONFIG_BINDING_REFUSED');
await protectSocketDirectory(config.socketPath, 0);
// Installed read sources are composed only from the fixed profile hook after
// the validated instance binding. A hook failure stops startup before the
// store key is read; absent policies keep the truthful unavailable default.
const installedReadSources = loadReadSources === null ? readSources :
  await loadReadSources(Object.freeze({ tenant, origin: config.origin, credentialDirectory }));
let key;
try {
  key = await privateFile(`${credentialDirectory}/store-key`, 66);
  const text = key.toString('utf8').trim();
  if (!/^[a-fA-F0-9]{64}$/.test(text)) throw Error('AUTH_CREDENTIAL_FORMAT_REFUSED');
  process.env.WALLET_AUTH_STORE_KEY = text; process.env.WALLET_AUTH_CONFIG = configPath;
  Object.assign(process.env, await installedMailEnvironment(config.mail, credentialDirectory, privateFile));
  await startAuthFromEnvironment({ readSources: installedReadSources, wholeReceipt, ...(receiptSourceResolver === null ? {} : { receiptSourceResolver }) });
} finally {
  key?.fill(0); delete process.env.WALLET_AUTH_STORE_KEY; delete process.env.WALLET_AUTH_CONFIG;
  for (const name of ['WALLET_AUTH_SMTP_PORT', 'WALLET_AUTH_SMTP_USERNAME', 'WALLET_AUTH_SMTP_PASSWORD']) delete process.env[name];
}

}
