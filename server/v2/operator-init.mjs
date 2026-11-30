/** Code-owned V2 operator initialization entry. The validation profile is fixed
 * here in reviewed server code; no HTTP, environment or JSON value selects it.
 * All root, trusted-terminal, private-file and one-time creation safeguards
 * remain in the shared operator tool. Importing this module has no side effects. */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runOperatorInit } from '../operator-init.mjs';
export function runV2OperatorInit(args, input = process.stdin, output = process.stdout) {
  return runOperatorInit(args, input, output, { exactV2: true });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runV2OperatorInit(process.argv.slice(2)).catch(error => {
    process.stderr.write(/^[A-Z0-9_]+$/.test(error.message) ? error.message + '\n' : 'AUTH_OPERATOR_INITIALIZATION_FAILED\n');
    process.exitCode = 1;
  });
}
