/** Pure password rule for SET/CHANGE only. Never used when verifying an existing password. */
export const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 1024;
const byteLength = value => new TextEncoder().encode(value).length;
/** Returns null when acceptable, otherwise PASSWORD_TOO_SHORT | PASSWORD_TOO_LONG | PASSWORD_CLASSES_REFUSED. */
export function passwordPolicyRefusal(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) return 'PASSWORD_TOO_SHORT';
  if (byteLength(password) > PASSWORD_MAX_BYTES) return 'PASSWORD_TOO_LONG';
  let upper = false, lower = false, digit = false, special = false;
  for (const char of password) {
    if (char >= 'A' && char <= 'Z') upper = true;
    else if (char >= 'a' && char <= 'z') lower = true;
    else if (char >= '0' && char <= '9') digit = true;
    else special = true;
  }
  return [upper, lower, digit, special].filter(Boolean).length >= 2 ? null : 'PASSWORD_CLASSES_REFUSED';
}
