import { mountObservationDetails } from './observation-details-ui.mjs';
import { msg, paint, t } from './i18n.mjs';
import { TaskActivityReader, taskActivity } from './task-activity.mjs';
import { TaskAuthorizationClient } from './task-authorization.mjs';
/** An explicit-read cockpit beside, not inside, the authorization/continuation flow. */
export function mountTaskActivity({ document, window, walletLogin, getClient, observationDetailsClientFor = () => null, hostId = 'task-page', host = null, route = 'tasks', open = false, autoOpenObservation = false }) {
  const hostNode = host ?? document.getElementById(hostId);
  if (!hostNode) return;
  const panel = document.createElement('details');
  if (open) panel.open = true;
  const title = document.createElement('summary'); paint(title, msg('task.activityTitle'));
  const notice = document.createElement('p');
  paint(notice, msg('task.activityNotice'));
  const refresh = document.createElement('button'); refresh.type = 'button'; paint(refresh, msg('task.refresh'));
  const next = document.createElement('button'); next.type = 'button'; paint(next, msg('task.activityNext')); next.disabled = true;
  // A4: a disabled control always states why, bound by aria-describedby. It is a
  // description, not a second live status region.
  const nextReason = document.createElement('p');
  nextReason.id = route === 'tasks' ? 'task-activity-next-reason' : 'wallet-activity-next-reason';
  nextReason.className = 'muted'; nextReason.hidden = true;
  const filter = document.createElement('select'); filter.setAttribute('aria-label', t('task.activityFilter'));
  filter.setAttribute('data-i18n-aria', 'task.activityFilter');
  for (const value of ['all','pending','authorized','suspended','revoked','expired']) {
    const option = document.createElement('option'); option.value = value;
    paint(option, msg(value === 'all' ? 'task.activityAll' : `task.${value}`)); filter.append(option);
  }
  filter.value = 'all';
  const status = document.createElement('p'); status.setAttribute('role','status');
  const list = document.createElement('div'), detail = document.createElement('pre'), operations = document.createElement('div');
  detail.tabIndex = -1;
  const empty = document.createElement('p'); empty.hidden = true; paint(empty, msg('task.activityEmpty'));
  panel.append(title, notice, refresh, next, nextReason, filter, status, list, detail, empty, operations); hostNode.append(panel);
  const observations = mountObservationDetails({ root: panel, document, window, walletLogin,
    clientFor: observationDetailsClientFor, pageRoute: route, onBack: () => { (route === 'tasks' ? detail : refresh).focus?.(); } });
  let epoch = 0, selectionGeneration = 0, visible = false, busy = false, page = null, reader = null, binding = null;
  let autoReadDone = false, loginBlocked = false, readFailed = false;
  function clear() {
    epoch++; selectionGeneration++; page = null; reader = null; binding = null; busy = false;
    autoReadDone = false; loginBlocked = false; readFailed = false;
    list.replaceChildren(); detail.textContent = ''; paint(status, ''); operations.replaceChildren(); observations?.close();
    empty.hidden = true;
    refresh.disabled = false; next.disabled = true; updateNextReason();
  }
  function updateNextReason() {
    if (!next.disabled) { nextReason.hidden = true; paint(nextReason, ''); next.removeAttribute?.('aria-describedby'); return; }
    const key = busy ? 'task.activityNextReasonBusy'
      : loginBlocked ? 'task.activityNextReasonSession'
      : readFailed ? 'task.activityNextReasonUnavailable'
      : !page ? 'task.activityNextReasonNotLoaded'
      : 'task.activityNextReasonNoPage';
    paint(nextReason, msg(key)); nextReason.hidden = false;
    next.setAttribute?.('aria-describedby', nextReason.id);
  }
  // A5: saved activity reads itself once per page visit/session, on the same
  // triggers as the funds panel. At most one read is in flight and there is no
  // polling loop; a failed attempt is reported, never silently retried.
  function autoRead() {
    if (route === 'tasks' || autoReadDone || busy || page || !visible || document.visibilityState === 'hidden') return;
    try { walletLogin.assert(); } catch {
      loginBlocked = true; paint(status, msg('task.activityLoginRequired')); updateNextReason(); return;
    }
    autoReadDone = true;
    void readPage(true);
  }
  // A signed-in reader is never told to log in again; only a session that cannot
  // read at all keeps the login wording.
  function signedIn() { try { walletLogin.assert(); return true; } catch { return false; } }
  function assertCurrent(ticket) {
    if (ticket !== epoch || !visible || document.visibilityState === 'hidden') throw new Error('TASK_ACTIVITY_STALE');
    walletLogin.assert(binding);
  }
  async function connect(ticket) {
    await walletLogin.check();
    if (ticket !== epoch || !visible) throw new Error('TASK_ACTIVITY_STALE');
    const session = walletLogin.assert(), client = getClient();
    if (!session.serverId || !client) throw new Error('TASK_ACTIVITY_LOGIN_REQUIRED');
    binding = walletLogin.capture();
    const request = async (path, body) => {
      assertCurrent(ticket); await walletLogin.check(); assertCurrent(ticket);
      const result = await client.request(path, body);
      await walletLogin.check(); assertCurrent(ticket); return result;
    };
    const decoder = new TaskAuthorizationClient({ context: session, request });
    reader = new TaskActivityReader({ request,
      decode: raw => decoder.view(raw, { allowFresh: raw?.valuationPolicy !== undefined }) });
  }
  function render() {
    list.replaceChildren();
    let shown = 0;
    for (const task of page?.tasks ?? []) {
      if (filter.value !== 'all' && task.status !== filter.value) continue;
      shown += 1;
      const button = document.createElement('button'); button.type = 'button';
      const digest = document.createElement('strong'), state = document.createElement('span'), unknown = document.createElement('span');
      digest.textContent = task.taskDigest; paint(state, msg(`task.${task.status}`));
      paint(unknown, msg('task.activityUnknown', { count: task.unknownCount })); button.append(digest, state, unknown);
      button.disabled = busy;
      button.addEventListener('click', () => { void readDetail(task.taskDigest); });
      list.append(button);
    }
    if (page && shown === 0) {
      empty.hidden = false;
      paint(empty, msg(page.tasks.length === 0 ? 'task.activityEmpty' : 'task.activityFilterEmpty'));
    } else empty.hidden = true;
  }
  async function run(action) {
    if (busy || !visible || document.visibilityState === 'hidden') return;
    const ticket = epoch; selectionGeneration++; busy = true; refresh.disabled = true; next.disabled = true;
    loginBlocked = false; readFailed = false; updateNextReason();
    detail.textContent = ''; operations.replaceChildren(); observations?.close();
    paint(status, msg('task.detailsLoading')); render();
    try {
      if (!reader) await connect(ticket);
      assertCurrent(ticket); await action(ticket); assertCurrent(ticket);
    } catch (error) {
      if (ticket === epoch) { page = null; list.replaceChildren(); detail.textContent = '';
        reader = null; binding = null;
        const code = typeof error?.code === 'string' ? error.code : error instanceof Error ? error.message : '';
        loginBlocked = code === 'TASK_ACTIVITY_LOGIN_REQUIRED';
        readFailed = !loginBlocked;
        paint(status, msg(loginBlocked ? 'task.activityLoginRequired' : signedIn() ? 'task.activityUnavailableSignedIn' : 'task.activityUnavailable')); }
    } finally {
      if (ticket === epoch) { busy = false; refresh.disabled = false; next.disabled = !page?.nextCursor; updateNextReason(); render(); }
    }
  }
  function readPage(first) {
    return run(async ticket => {
      const result = await reader.page(first ? null : page?.nextCursor, first ? null : page?.revision);
      assertCurrent(ticket); page = result;
      paint(status, msg('task.activityRevision', { revision: result.revision, count: result.tasks.length }));
    });
  }
  function readDetail(taskDigest) {
    return run(async ticket => {
      const view = await reader.detail(taskDigest); assertCurrent(ticket);
      const result = taskActivity(view); detail.textContent = JSON.stringify(result, null, 2);
      const selected = selectionGeneration;
      let autoOpened = false;
      if (view.task.policy.intent.kind === 'exact-operation') for (const op of result.operations) {
        if (op.status !== 'submitted' || !op.transactionHash) continue;
        const open = document.createElement('button'); open.type = 'button'; paint(open, msg('task.detailsOpen'));
        open.addEventListener('click', () => {
          try { assertCurrent(ticket); if (selected !== selectionGeneration) return;
            void observations?.open({ taskDigest, operationId: op.operationId,
            childDigest: op.childDigest, transactionHash: op.transactionHash,
            approvedVerifier: view.receiptVerifier, grantState: view.effectiveStatus }).catch(() => {
              observations?.close(); paint(status, msg('task.detailsUnsupported'));
            }); } catch { observations?.close(); }
        });
        operations.append(open);
        if (autoOpenObservation && !autoOpened) { autoOpened = true; open.click(); }
      }
      paint(status, msg('task.activityDetail'));
    });
  }
  refresh.addEventListener('click', () => { void readPage(true); });
  next.addEventListener('click', () => { if (page?.nextCursor) void readPage(false); });
  filter.addEventListener('change', render);
  document.addEventListener('wallet:page', event => {
    visible = event.detail === route;
    if (!visible) clear(); else autoRead();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') clear(); else autoRead(); });
  window.addEventListener('pagehide', clear);
  walletLogin.subscribe(() => { clear(); autoRead(); });
  updateNextReason();
  // The shell may have routed before this panel mounted; adopt that one visit.
  if (route !== 'tasks' && window?.history?.state?.walletPage === route) {
    const section = hostNode.closest?.('[data-page]') ?? null;
    if (section && section.hidden === false) { visible = true; autoRead(); }
  }
  return Object.freeze({ readPage, readDetail, clear, observations, autoRead });
}
