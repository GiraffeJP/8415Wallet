export function attachAutoRefresh({read,usable,isPending,hasError,dueAt,login,document,window,now,intervalMs=30000,minMs=15000,maxBackoffMs=300000}) {
  let timer = null;
  let stopped = false;
  let loaded = false;
  let backoff = 0;

  function schedule(delayMs) {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (stopped) return;
    timer = window.setTimeout(() => {
      timer = null;
      tick().catch(() => {});
    }, delayMs);
  }

  function evaluate() {
    if (stopped) return;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (!usable()) return;
    if (isPending()) { schedule(1000); return; }
    let delay;
    if (!loaded && backoff === 0) {
      delay = 0;
    } else if (backoff > 0) {
      delay = backoff;
    } else {
      const due = dueAt() ?? Infinity;
      delay = Math.max(minMs, Math.min(intervalMs, due - now() - 1000));
    }
    schedule(delay);
  }

  async function tick() {
    if (stopped || !usable()) return;
    if (isPending()) { evaluate(); return; }
    let failed = false;
    try {
      await read();
    } catch (err) {
      failed = true;
    }
    if (stopped) return;
    if (hasError() || failed) {
      backoff = backoff ? Math.min(backoff * 2, maxBackoffMs) : minMs;
    } else {
      backoff = 0;
      loaded = true;
    }
    evaluate();
  }

  function trigger() {
    if (stopped) return;
    loaded = false;
    backoff = 0;
    window.setTimeout(() => {
      if (!stopped) evaluate();
    }, 0);
  }

  function onPageHide() {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  }

  if (login && typeof login.subscribe === 'function') {
    login.subscribe(trigger);
  }
  document.addEventListener('wallet:page', trigger);
  document.addEventListener('wallet:account-features', trigger);
  document.addEventListener('visibilitychange', trigger);
  window.addEventListener('pagehide', onPageHide);

  window.setTimeout(() => {
    if (!stopped) evaluate();
  }, 0);

  function stop() {
    stopped = true;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  }

  return {evaluate, stop};
}
