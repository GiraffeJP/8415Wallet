/** Persistent demo banner wiring for the v3 entry and the signed-in shell.
 * Config-only: the release profile decides; nothing here chooses an endpoint,
 * a tenant path or any authority. A production profile leaves the DOM hidden. */
import { getReleaseProfile } from './release-profile.mjs';
import { applyDemoNotice, demoNoticeLocale } from './locales/demo-notice.mjs';

const select = document.getElementById('ui-locale');
const currentLocale = () => demoNoticeLocale(select?.value || document.documentElement.lang || globalThis.navigator?.language);
let profile = null;
const render = () => { if (profile) applyDemoNotice(profile, { document, locale: currentLocale() }); };

try { profile = await getReleaseProfile(); } catch { profile = null; }
render();
// The banner is outside every routed panel, so it persists across sign-in,
// route changes and shell re-renders; only the language may change.
select?.addEventListener('change', render);
if (globalThis.MutationObserver) {
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
}
