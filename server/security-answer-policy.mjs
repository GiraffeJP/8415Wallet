/** Pure security-answer rule. Answers are not passwords: no character-class rule applies. */
export const SECURITY_ANSWER_MIN_LENGTH = 4;
const byteLength = value => new TextEncoder().encode(value).length;
/** Returns the normalized answer, or null when refused. Guards: 1024-byte input, 512-byte normalized, no control characters. */
export function securityAnswerText(value) {
  if (typeof value !== 'string' || byteLength(value) > 1024) return null;
  const text = value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
  return text.length >= SECURITY_ANSWER_MIN_LENGTH && byteLength(text) <= 512 && !/[\u0000-\u001f\u007f]/u.test(text) ? text : null;
}
