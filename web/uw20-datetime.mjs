import { msg, paint } from './i18n.mjs';

export const UW20_UINT64_MAX = (1n << 64n) - 1n;
export const UW20_MAX_CALENDAR_SECONDS = 253402300799n;
const DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function parseUw20DateTime(value) {
  if (typeof value !== 'string') return { ok: false, error: 'invalid' };
  const match = DATE_TIME_RE.exec(value.trim());
  if (!match) return { ok: false, error: 'invalid' };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] === undefined ? 0 : Number(match[6]);
  if (year < 1970 || year > 9999) return { ok: false, error: 'bounds' };
  if (month < 1 || month > 12) return { ok: false, error: 'invalid' };
  if (day < 1 || day > daysInMonth(year, month)) return { ok: false, error: 'invalid' };
  if (hour > 23 || minute > 59 || second > 59) return { ok: false, error: 'invalid' };
  const ms = Date.UTC(year, month - 1, day, hour, minute, second, 0);
  if (!Number.isFinite(ms)) return { ok: false, error: 'bounds' };
  const date = new Date(ms);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day ||
      date.getUTCHours() !== hour || date.getUTCMinutes() !== minute || date.getUTCSeconds() !== second) {
    return { ok: false, error: 'invalid' };
  }
  const seconds = BigInt(Math.floor(ms / 1000));
  if (seconds < 0n || seconds > UW20_MAX_CALENDAR_SECONDS) return { ok: false, error: 'bounds' };
  return { ok: true, seconds };
}

export function parseUw20WireSeconds(value) {
  if (typeof value !== 'string') return { ok: false, error: 'invalid' };
  const trimmed = value.trim();
  if (trimmed === '') return { ok: false, error: 'empty' };
  if (!/^(0|[1-9][0-9]*)$/.test(trimmed)) return { ok: false, error: 'invalid' };
  if (trimmed.length > 20) return { ok: false, error: 'bounds' };
  let seconds;
  try { seconds = BigInt(trimmed); } catch { return { ok: false, error: 'invalid' }; }
  if (seconds > UW20_UINT64_MAX) return { ok: false, error: 'bounds' };
  return { ok: true, seconds };
}

export function formatUw20Utc(seconds) {
  if (typeof seconds !== 'bigint' || seconds < 0n || seconds > UW20_UINT64_MAX) return null;
  const value = seconds.toString();
  if (seconds <= UW20_MAX_CALENDAR_SECONDS) {
    const date = new Date(Number(seconds) * 1000);
    const utc = `${date.getUTCFullYear().toString().padStart(4, '0')}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())} UTC`;
    return { calendar: true, supportedCalendar: true, utc, seconds: value };
  }
  return { calendar: false, supportedCalendar: false, utc: '', seconds: value };
}

export function toUw20DateTimeValue(seconds) {
  if (typeof seconds !== 'bigint' || seconds < 0n || seconds > UW20_MAX_CALENDAR_SECONDS) return '';
  const date = new Date(Number(seconds) * 1000);
  return `${date.getUTCFullYear().toString().padStart(4, '0')}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())}`;
}

export function mountUw20DateTimeControls({ document: doc = globalThis.document } = {}) {
  const controls = [];
  if (!doc?.getElementById || !doc?.createElement) return controls;
  const configs = [
    { wire: 'instant', dt: 'instant-datetime', display: 'instant-utc', error: 'instant-error' },
    { wire: 'settlement-deadline', dt: 'settlement-deadline-datetime', display: 'settlement-deadline-utc', error: 'settlement-deadline-error' },
    { wire: 'settlement-effective', dt: 'settlement-effective-datetime', display: 'settlement-effective-utc', error: 'settlement-effective-error' }
  ];
  const dispatch = (element, type) => {
    if (!element?.dispatchEvent) return;
    try {
      if (typeof Event === 'function') element.dispatchEvent(new Event(type, { bubbles: true }));
      else element.dispatchEvent({ type, bubbles: true });
    } catch { /* Event dispatch is best-effort only. */ }
  };
  const isLocked = wire => wire.disabled === true || wire.readOnly === true || wire.getAttribute?.('aria-disabled') === 'true';
  for (const cfg of configs) {
    if (doc.getElementById(cfg.dt)) continue;
    const wire = doc.getElementById(cfg.wire);
    if (!wire) continue;
    // A historical instant must never default to the epoch: that reads as a real
    // query instant. Only the pristine mount default is cleared; empty means
    // "current". An instant the user picks later is always kept exactly.
    if (cfg.wire === 'instant' && typeof wire.value === 'string' && wire.value.trim() === '0') wire.value = '';
    const dt = doc.createElement('input');
    dt.type = 'datetime-local';
    dt.id = cfg.dt;
    dt.step = '1';
    dt.min = '1970-01-01T00:00:00';
    dt.max = '9999-12-31T23:59:59';
    dt.autocomplete = 'off';
    const display = doc.createElement('p');
    display.id = cfg.display;
    display.className = 'muted';
    display.setAttribute?.('role', 'status');
    const error = doc.createElement('p');
    error.id = cfg.error;
    error.className = 'release-notice';
    error.setAttribute?.('role', 'status');
    error.hidden = true;
    wire.type = 'hidden';
    wire.hidden = true;
    wire.setAttribute?.('aria-hidden', 'true');
    if ('tabIndex' in wire) wire.tabIndex = -1;
    const label = wire.closest?.('label') ?? doc.querySelector?.('label[for="' + wire.id + '"]') ?? null;
    if (label) {
      if ('htmlFor' in label) label.htmlFor = dt.id;
      else label.setAttribute?.('for', dt.id);
    }
    const insert = (node, reference) => {
      if (reference?.insertAdjacentElement) reference.insertAdjacentElement('afterend', node);
      else if (reference?.parentNode?.insertBefore) reference.parentNode.insertBefore(node, reference.nextSibling ?? null);
      else if (reference?.appendChild) reference.appendChild(node);
    };
    insert(dt, wire);
    insert(display, dt);
    insert(error, display);
    dt.setAttribute?.('aria-describedby', cfg.display + ' ' + cfg.error);
    if (wire.getAttribute?.('data-foundation-placeholder') === 'true') dt.setAttribute?.('data-foundation-placeholder', 'true');
    const state = { wire, dt, display, error, selfDispatch: false, invalid: false };
    const syncEnabled = () => {
      const locked = isLocked(wire);
      dt.disabled = locked;
      if (locked) dt.setAttribute?.('aria-disabled', 'true');
      else dt.removeAttribute?.('aria-disabled');
      dt.readOnly = wire.readOnly === true;
    };
    const dispatchWire = type => {
      state.selfDispatch = true;
      try { dispatch(wire, type); } finally { state.selfDispatch = false; }
    };
    const renderWire = () => {
      if (state.selfDispatch) return;
      syncEnabled();
      const raw = typeof wire.value === 'string' ? wire.value.trim() : '';
      if (raw === '') {
        state.invalid = false;
        dt.value = '';
        paint(display, msg('uw20.datetimeEmpty'));
        paint(error, '');
        error.hidden = true;
        dt.removeAttribute?.('aria-invalid');
        return;
      }
      const parsed = parseUw20WireSeconds(raw);
      if (!parsed.ok) {
        state.invalid = true;
        dt.value = '';
        paint(display, '');
        paint(error, msg(parsed.error === 'bounds' ? 'uw20.datetimeBounds' : 'uw20.datetimeInvalid'));
        error.hidden = false;
        dt.setAttribute?.('aria-invalid', 'true');
        return;
      }
      state.invalid = false;
      const seconds = parsed.seconds;
      dt.value = toUw20DateTimeValue(seconds);
      const formatted = formatUw20Utc(seconds);
      if (formatted.supportedCalendar) paint(display, msg('uw20.datetimeUtc', { utc: formatted.utc, seconds: formatted.seconds }));
      else paint(display, msg('uw20.datetimeUnsupportedCalendar', { seconds: formatted.seconds }));
      paint(error, '');
      error.hidden = true;
      dt.removeAttribute?.('aria-invalid');
    };
    const syncDatetime = () => {
      if (state.selfDispatch) return;
      syncEnabled();
      if (isLocked(wire)) {
        renderWire();
        return;
      }
      const value = typeof dt.value === 'string' ? dt.value : '';
      const badInput = dt.validity?.badInput === true;
      if (value === '' && !badInput) {
        state.invalid = false;
        wire.value = '';
        paint(display, msg('uw20.datetimeEmpty'));
        paint(error, '');
        error.hidden = true;
        dt.removeAttribute?.('aria-invalid');
        dispatchWire('input');
        dispatchWire('change');
        return;
      }
      const parsed = value === '' && badInput ? { ok: false, error: 'invalid' } : parseUw20DateTime(value);
      if (!parsed.ok) {
        state.invalid = true;
        wire.value = '';
        paint(display, '');
        paint(error, msg(parsed.error === 'bounds' ? 'uw20.datetimeBounds' : 'uw20.datetimeInvalid'));
        error.hidden = false;
        dt.setAttribute?.('aria-invalid', 'true');
        dispatchWire('input');
        dispatchWire('change');
        return;
      }
      state.invalid = false;
      wire.value = parsed.seconds.toString();
      renderWire();
      dispatchWire('input');
      dispatchWire('change');
    };
    state.refresh = () => {
      syncEnabled();
      renderWire();
    };
    dt.addEventListener?.('input', syncDatetime);
    dt.addEventListener?.('change', syncDatetime);
    wire.addEventListener?.('input', renderWire);
    wire.addEventListener?.('change', renderWire);
    const MO = doc.defaultView?.MutationObserver ?? globalThis.MutationObserver;
    if (typeof MO === 'function') {
      try {
        const observer = new MO(() => { syncEnabled(); });
        observer.observe(wire, { attributes: true, attributeFilter: ['disabled', 'readonly', 'aria-disabled'] });
        state.observer = observer;
      } catch { /* Observer is optional. */ }
    }
    syncEnabled();
    renderWire();
    controls.push(state);
  }
  return controls;
}
