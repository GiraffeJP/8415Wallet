/** Code-owned V2 first-activation entry. The validation profile is fixed here in
 * reviewed server code; no HTTP, environment or JSON value selects it. All root,
 * trusted-terminal, private-file, one-time key and credential safeguards remain
 * in the shared operator tool. Importing this module has no side effects. */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runOperatorActivate } from '../operator-activate.mjs';
export function runV2OperatorActivate(args, input = process.stdin, output = process.stdout) {
  return runOperatorActivate(args, input, output, {}, { exactV2: true });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runV2OperatorActivate(process.argv.slice(2)).catch(error => {
    process.stderr.write(/^[A-Z0-9_]+$/.test(error.message) ? error.message + '\n' : 'AUTH_OPERATOR_ACTIVATION_FAILED\n');
    process.exitCode = 1;
  });
}
