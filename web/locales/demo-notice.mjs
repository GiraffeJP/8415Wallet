/** Config-only demo notice strings. Presentation only: no routing, no endpoint,
 * no signing authority. The banner appears exclusively when the release profile
 * tenant object carries the strictly boolean marker demo === true. */
export const DEMO_NOTICE_LOCALES = Object.freeze(['en', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'ja']);
export const DEMO_NOTICE = Object.freeze({
  en: 'DEMO — test assets only (testnet). No real funds.',
  'zh-Hans': '演示 — 仅测试资产（测试网）。无真实资金。',
  'zh-Hant': '示範 — 僅測試資產（測試網）。無真實資金。',
  fr: 'DÉMO — actifs de test uniquement (testnet). Aucun fonds réel.',
  es: 'DEMO — solo activos de prueba (testnet). Sin fondos reales.',
  ja: 'デモ — テスト資産のみ（テストネット）。実際の資金はありません。'
});
/** Normalize a UI locale to one of the six supported locales; unknown falls back to en. */
export function demoNoticeLocale(value) {
  if (typeof value !== 'string') return 'en';
  const raw = value.trim();
  if (Object.hasOwn(DEMO_NOTICE, raw)) return raw;
  const lower = raw.toLowerCase();
  if (lower.startsWith('zh')) {
    if (/(hant|tw|hk|mo)/.test(lower)) return 'zh-Hant';
    return 'zh-Hans';
  }
  const base = lower.split(/[-_]/)[0];
  return Object.hasOwn(DEMO_NOTICE, base) ? base : 'en';
}
export function demoNoticeEnabled(profile) {
  return profile?.tenant?.demo === true;
}
/** Static markup helper (tests / server-side rendering). Empty string for production. */
export function demoNoticeMarkup(profile, locale = 'en') {
  if (!demoNoticeEnabled(profile)) return '';
  const resolved = demoNoticeLocale(locale);
  return `<p id="demo-notice" class="demo-notice" role="note" lang="${resolved}" data-demo-notice><strong data-demo-notice-text>${DEMO_NOTICE[resolved]}</strong></p>`;
}
/** Reveal the already-present hidden banner only for a demo profile. Production
 * keeps the banner hidden and its text untouched. Returns true when shown. */
export function applyDemoNotice(profile, { document: doc = globalThis.document, locale = 'en' } = {}) {
  const banner = doc?.querySelector?.('[data-demo-notice]');
  if (!banner) return false;
  // Layout hook: demo-notice.css offsets fixed chrome only while this attribute
  // is present on <html>. Production removes it, so layout stays unchanged.
  const root = doc?.documentElement;
  if (!demoNoticeEnabled(profile)) { banner.hidden = true; root?.removeAttribute?.('data-demo-notice-visible'); return false; }
  const resolved = demoNoticeLocale(locale);
  const text = banner.querySelector?.('[data-demo-notice-text]') ?? banner;
  text.textContent = DEMO_NOTICE[resolved];
  banner.setAttribute('lang', resolved);
  banner.hidden = false;
  root?.setAttribute?.('data-demo-notice-visible', '');
  return true;
}
