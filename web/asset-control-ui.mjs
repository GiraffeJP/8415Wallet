/** Human settings view. Only a source-bound client can read/save a single field.
 * UI drafts never write, sign transactions, grant Agent authority or reset state.
 */
import { paint, presentation } from './i18n.mjs';
import { policyText } from './locales/task-verification-policy.mjs';
const words = {
  en: { title: 'Agent and asset authorization', read: 'Read saved settings', allow: 'Allow Agent', all: 'ALL assets', fungible: 'Fungible assets', nonfungible: 'NFTs', incomplete: 'Asset inventory is incomplete. Only returned asset identities are listed; no balance or ownership is inferred.', note: 'Every save requires two established human factors. Asset ON includes descendants; asset OFF expands child choices. Operation overrides remain separate. Draft changes do not take effect.', operations: 'Operation permission', inherited: 'Inherited / default', saved: 'Owner-saved', field: 'Field revision' },
  'zh-Hans': { title: 'Agent 与资产授权', read: '读取已保存设置', allow: '允许 Agent', all: '全部资产', fungible: '同质化资产', nonfungible: 'NFT', incomplete: '资产清单不完整。仅列出已返回的资产标识，不推断余额或所有权。', note: '每次保存均需两个已建立的人工验证因素。资产 ON 覆盖下级；资产 OFF 展开下级选择。操作权限的覆盖设置另行保留。草稿不会生效。', operations: '操作权限', inherited: '继承／默认', saved: '所有者已保存', field: '字段版本' },
  'zh-Hant': { title: 'Agent 與資產授權', read: '讀取已儲存設定', allow: '允許 Agent', all: '全部資產', fungible: '同質化資產', nonfungible: 'NFT', incomplete: '資產清單不完整。僅列出已返回的資產識別，不推斷餘額或所有權。', note: '每次儲存均須兩個已建立的人工驗證因素。資產 ON 涵蓋下級；資產 OFF 展開下級選擇。操作權限覆寫另行保留。草稿不會生效。', operations: '操作權限', inherited: '繼承／預設', saved: '所有者已儲存', field: '欄位版本' },
  fr: { title: 'Autorisation des agents et actifs', read: 'Lire les paramètres enregistrés', allow: 'Autoriser l’agent', all: 'TOUS les actifs', fungible: 'Actifs fongibles', nonfungible: 'NFT', incomplete: 'Inventaire incomplet. Seuls les identifiants reçus sont affichés ; aucun solde ni titre de propriété n’est déduit.', note: 'Chaque enregistrement exige deux facteurs humains établis. ON couvre les descendants ; OFF développe leurs choix. Les dérogations par opération restent distinctes. Un brouillon ne prend pas effet.', operations: 'Permission d’opération', inherited: 'Hérité / défaut', saved: 'Enregistré par le propriétaire', field: 'Révision du champ' },
  es: { title: 'Autorización de agentes y activos', read: 'Leer ajustes guardados', allow: 'Permitir agente', all: 'TODOS los activos', fungible: 'Activos fungibles', nonfungible: 'NFT', incomplete: 'Inventario incompleto. Solo se muestran identidades recibidas; no se infieren saldos ni propiedad.', note: 'Cada guardado exige dos factores humanos establecidos. ON incluye descendientes; OFF despliega sus opciones. Las excepciones de operación son independientes. Los borradores no surten efecto.', operations: 'Permiso de operación', inherited: 'Heredado / predeterminado', saved: 'Guardado por el propietario', field: 'Revisión del campo' },
  ja: { title: 'Agent と資産の権限', read: '保存済み設定を読む', allow: 'Agent を許可', all: '全資産', fungible: '代替可能な資産', nonfungible: 'NFT', incomplete: '資産一覧は未完です。取得した資産識別子のみ表示し、残高や所有権を推定しません。', note: '保存ごとに既存の本人確認要素が2つ必要です。資産 ON は下位を含み、OFF は下位の選択を展開します。操作別の上書きは別です。下書きは反映されません。', operations: '操作権限', inherited: '継承／初期値', saved: '所有者が保存済み', field: '項目の版' },
};
/** New presentation strings for the always-visible Agent controls. Every string
 * exists in all six locales; nothing here grants authority or claims a saving. */
export const assetControlText = {
  en: { expand: 'Expand', collapse: 'Collapse', effective: 'Effective state', defaultSource: 'Default (not saved)',
    reasonReady: 'Saved settings are shown. Every save needs human secondary verification bound to this exact revision; drafts do not take effect.',
    reasonReadOnly: 'This authenticated session is read-only, so these settings cannot be changed here. The saved effective state stays visible.',
    reasonReadOnlyDefaults: 'This test session is read-only, so the saved settings can be neither read nor changed here. The values below are the ON defaults, not saved settings.',
    reasonUnconnected: 'The server policy is not connected in this session. The values below are the unlocked ON defaults, not saved settings, and cannot be saved here.',
    reasonUnavailable: 'The saved settings could not be read: the read timed out or the service is unavailable. The values below remain the ON defaults, not saved settings. Use “Read saved settings” to retry.',
    reasonUnknown: 'A previous change is unresolved. Changes stay blocked until the server reconciles it; the displayed value is not a confirmation.' },
  'zh-Hans': { expand: '展开', collapse: '收起', effective: '当前生效状态', defaultSource: '默认值（未保存）',
    reasonReady: '当前显示已保存的设置。每次保存都需要绑定该确切版本的人工二次验证；草稿不会生效。',
    reasonReadOnly: '此已认证会话为只读，无法在此更改这些设置。已保存的生效状态仍会显示。',
    reasonReadOnlyDefaults: '此测试会话为只读，无法在此读取或更改已保存的设置。下方是 ON 默认值，不是已保存的设置。',
    reasonUnconnected: '此会话尚未接通服务器策略。下方数值是未锁定的 ON 默认值，不是已保存的设置，也无法在此保存。',
    reasonUnavailable: '无法读取已保存的设置：读取超时或服务不可用。下方仍是 ON 默认值，不是已保存的设置。请点击“读取已保存设置”重试。',
    reasonUnknown: '上一次更改的结果尚未确定。在服务器完成核对前禁止更改；显示的数值不代表更改已完成。' },
  'zh-Hant': { expand: '展開', collapse: '收合', effective: '目前生效狀態', defaultSource: '預設值（未儲存）',
    reasonReady: '目前顯示已儲存的設定。每次儲存都需要綁定該確切版本的人工二次驗證；草稿不會生效。',
    reasonReadOnly: '此已驗證工作階段為唯讀，無法在此變更這些設定。已儲存的生效狀態仍會顯示。',
    reasonReadOnlyDefaults: '此測試工作階段為唯讀，無法在此讀取或變更已儲存的設定。下方是 ON 預設值，不是已儲存的設定。',
    reasonUnconnected: '此工作階段尚未接通伺服器策略。下方數值是未鎖定的 ON 預設值，不是已儲存的設定，也無法在此儲存。',
    reasonUnavailable: '無法讀取已儲存的設定：讀取逾時或服務不可用。下方仍是 ON 預設值，不是已儲存的設定。請按「讀取已儲存設定」重試。',
    reasonUnknown: '上一次變更的結果尚未確定。在伺服器完成核對前禁止變更；顯示的數值不代表變更已完成。' },
  fr: { expand: 'Développer', collapse: 'Réduire', effective: 'État effectif', defaultSource: 'Défaut (non enregistré)',
    reasonReady: 'Les paramètres enregistrés sont affichés. Chaque enregistrement exige une vérification humaine secondaire liée à cette révision exacte ; les brouillons ne prennent pas effet.',
    reasonReadOnly: 'Cette session authentifiée est en lecture seule : ces paramètres ne peuvent pas être modifiés ici. L’état effectif enregistré reste affiché.',
    reasonReadOnlyDefaults: 'Cette session de test est en lecture seule : les paramètres enregistrés ne peuvent être ni lus ni modifiés ici. Les valeurs ci-dessous sont les défauts ON, et non des paramètres enregistrés.',
    reasonUnconnected: 'La règle du serveur n’est pas connectée dans cette session. Les valeurs ci-dessous sont les défauts ON non verrouillés, et non des paramètres enregistrés ; elles ne peuvent pas être enregistrées ici.',
    reasonUnavailable: 'Les paramètres enregistrés n’ont pas pu être lus : délai dépassé ou service indisponible. Les valeurs ci-dessous restent les défauts ON, et non des paramètres enregistrés. Utilisez « Lire les paramètres enregistrés » pour réessayer.',
    reasonUnknown: 'Une modification précédente reste irrésolue. Les modifications sont bloquées jusqu’au rapprochement par le serveur ; la valeur affichée n’est pas une confirmation.' },
  es: { expand: 'Desplegar', collapse: 'Contraer', effective: 'Estado efectivo', defaultSource: 'Predeterminado (no guardado)',
    reasonReady: 'Se muestran los ajustes guardados. Cada guardado exige verificación humana secundaria vinculada a esta revisión exacta; los borradores no surten efecto.',
    reasonReadOnly: 'Esta sesión autenticada es de solo lectura, por lo que estos ajustes no se pueden cambiar aquí. El estado efectivo guardado sigue visible.',
    reasonReadOnlyDefaults: 'Esta sesión de prueba es de solo lectura, por lo que los ajustes guardados no se pueden leer ni cambiar aquí. Los valores siguientes son los predeterminados ON, no ajustes guardados.',
    reasonUnconnected: 'La política del servidor no está conectada en esta sesión. Los valores siguientes son los predeterminados ON desbloqueados, no ajustes guardados, y no se pueden guardar aquí.',
    reasonUnavailable: 'No se pudieron leer los ajustes guardados: la lectura agotó el tiempo o el servicio no está disponible. Los valores siguientes siguen siendo los predeterminados ON, no ajustes guardados. Usa «Leer ajustes guardados» para reintentar.',
    reasonUnknown: 'Un cambio anterior sigue sin resolverse. Los cambios quedan bloqueados hasta que el servidor lo concilie; el valor mostrado no es una confirmación.' },
  ja: { expand: '展開', collapse: '折りたたむ', effective: '現在の有効状態', defaultSource: '初期値（未保存）',
    reasonReady: '保存済みの設定を表示しています。保存にはこの版に紐づく人による二次確認が必要で、下書きは反映されません。',
    reasonReadOnly: 'この認証済みセッションは読み取り専用のため、ここでは設定を変更できません。保存済みの有効状態は表示されたままです。',
    reasonReadOnlyDefaults: 'このテストセッションは読み取り専用のため、ここでは保存済みの設定を読み取ることも変更することもできません。以下は ON の初期値であり、保存済みの設定ではありません。',
    reasonUnconnected: 'このセッションではサーバーのポリシーに接続されていません。以下の値はロックされていない ON の初期値であり、保存済みの設定ではなく、ここでは保存できません。',
    reasonUnavailable: '保存済みの設定を読み取れませんでした：読み取りがタイムアウトしたか、サービスが利用できません。以下は ON の初期値のままで、保存済みの設定ではありません。「保存済み設定を読む」で再試行してください。',
    reasonUnknown: '前の変更の結果が未確定です。サーバーが照合するまで変更は禁止されます。表示された値は完了の確認ではありません。' },
};
let nextFieldLabel = 0;
const extra = (node, key) => paint(node, presentation(locale => assetControlText[locale]?.[key] ?? assetControlText.en[key]));
const text = (node, key) => paint(node, presentation(locale => words[locale]?.[key] ?? words.en[key]));
const policy = (node, key) => paint(node, presentation(locale => policyText(key, {}, locale)));
const operations = ['wallet:native-transfer', 'wallet:erc20-transfer', 'wallet:erc721-transfer', 'wallet:erc1155-transfer', 'wallet:receive',
  'erc8183:createJob', 'erc8183:setProvider', 'erc8183:setBudget', 'erc8183:fund', 'erc8183:submit', 'erc8183:complete', 'erc8183:reject', 'erc8183:claimRefund'];
/** A 403 AUTH_TEST_ACCESS_READ_ONLY refusal is a read-only test session, not an
 * outage: it must be explained as read-only while the ON defaults stay visible
 * and labelled as defaults. Timeouts and network failures stay unavailable. */
const TEST_READ_ONLY_CODE = 'AUTH_TEST_ACCESS_READ_ONLY';
const isTestReadOnlyRefusal = error => error?.code === TEST_READ_ONLY_CODE ||
  String(error?.message ?? '').includes(TEST_READ_ONLY_CODE);
export const ASSET_CONTROL_READ_TIMEOUT_MS = 8000;
export function mountAssetControls({ document, walletLogin, host, getClient, readTimeoutMs = ASSET_CONTROL_READ_TIMEOUT_MS }) {
  let visible = false, epoch = 0, abort = null, state = null, busy = false, destroyed = false;
  let reasonKey = 'reasonUnconnected', readTimer = null;
  // Only real action controls are disabled while busy or uneditable. Switches and
  // expand buttons stay operable so the effective state is always readable.
  const actions = [];
  const node = (tag, parent, key) => { const e = document.createElement(tag); if (key) text(e, key); parent?.append(e); return e; };
  const title = node('h3', host, 'title'); title.id = 'asset-controls-title'; host.setAttribute('aria-labelledby', title.id);
  const note = node('p', host, 'note'); note.id = 'asset-control-note';
  const refresh = node('button', host, 'read'); refresh.type = 'button'; refresh.id = 'asset-control-read';
  const status = node('p', host); status.id = 'asset-control-status';
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  // The reason is always rendered beside visible controls: an unconnected,
  // read-only, unresolved or timed-out session explains itself instead of hiding.
  const reason = node('p', host); reason.id = 'asset-control-reason'; reason.className = 'muted';
  const inventory = node('p', host, 'incomplete'); inventory.hidden = true;
  const rows = node('div', host); rows.id = 'asset-control-rows';
  const paintReason = () => extra(reason, reasonKey);
  // Display-only projection of the unlocked ON defaults: no saved entry, no
  // revision, no permission to change anything.
  const defaults = () => ({ canChange: false, changeState: 'settled',
    view: { entries: [], scope: { chainId: '' } },
    catalog: { branches: [{ path: ['all', 'category:fungible'] }, { path: ['all', 'category:nonfungible'] }],
      entries: [], inventoryComplete: true } });
  const shown = () => state ?? defaults();
  const controls = () => { refresh.disabled = busy; for (const e of actions) e.disabled = busy || !state?.canChange; };
  const stopTimer = () => { if (readTimer !== null) { clearTimeout(readTimer); readTimer = null; } };
  const clear = () => { epoch++; abort?.abort(); abort = new AbortController(); busy = false;
    state = null; reasonKey = 'reasonUnconnected'; inventory.hidden = true; render(); paintReason(); controls(); };
  // A hanging read must end. Its request is aborted, the defaults stay displayed
  // as defaults with a reason, and the existing refresh may retry once.
  const bounded = (promise, ticket) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { if (readTimer === timer) readTimer = null;
      if (ticket === epoch) abort?.abort(); reject(Error('ASSET_CONTROL_READ_TIMEOUT')); }, readTimeoutMs);
    readTimer = timer;
    const settle = finish => value => { if (readTimer === timer) readTimer = null; clearTimeout(timer); finish(value); };
    Promise.resolve(promise).then(settle(resolve), settle(reject));
  });
  const valid = (ticket, binding, client) => {
    if (destroyed || !visible || host.hidden || ticket !== epoch || abort.signal.aborted || getClient() !== client) throw Error('ASSET_CONTROL_VIEW_CHANGED');
    return walletLogin.assert(binding);
  };
  function field(target) {
    const entries = shown().view.entries;
    const own = entries.find(entry => JSON.stringify(entry.target) === JSON.stringify(target));
    if (own) return own;
    let value = true;
    if (target.kind === 'operation') {
      // Operation permissions use nearest explicit ancestor inheritance, unlike
      // the asset tree's blanket-ON rule. Keep own field revision at zero.
      for (let length = 1; length < target.path.length; length++) {
        const parent = { kind: 'operation', path: target.path.slice(0, length), operation: target.operation };
        const entry = entries.find(item => JSON.stringify(item.target) === JSON.stringify(parent));
        if (entry) value = entry.value;
      }
    }
    return { value, revision: '0', target };
  }
  function fieldRow(parent, target, label, key = null) {
    const row = node('div', parent); row.className = 'foundation-policy-row';
    const name = node('span', row, key); if (!key) name.textContent = label;
    name.id = 'asset-control-label-' + (++nextFieldLabel);
    const prior = field(target), saved = node('span', row); saved.textContent = prior.value ? 'ON' : 'OFF';
    saved.className = 'asset-control-state'; saved.id = 'asset-control-value-' + (++nextFieldLabel);
    saved.setAttribute('data-state', saved.textContent);
    // The effective state is a labelled switch: orange ON, gray OFF. Gray never
    // means unavailable, so the switch is never hidden and never `disabled`.
    const toggle = node('button', row); toggle.type = 'button'; toggle.className = 'asset-control-switch';
    toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-checked', String(prior.value));
    toggle.setAttribute('aria-labelledby', name.id + ' ' + saved.id);
    toggle.setAttribute('aria-describedby', reason.id);
    toggle.setAttribute('data-state', saved.textContent); toggle.textContent = saved.textContent;
    toggle.style.background = prior.value ? 'var(--accent)' : 'var(--line)';
    toggle.style.color = 'var(--ink)';
    if (!state?.canChange) toggle.setAttribute('aria-disabled', 'true');
    const effective = node('small', row); extra(effective, 'effective');
    const source = node('small', row);
    if (!state) extra(source, 'defaultSource'); else text(source, prior.revision === '0' ? 'inherited' : 'saved');
    const version = node('small', row, 'field'); version.append(document.createTextNode(': ' + prior.revision));
    const draft = node('select', row); draft.className = 'asset-control-choice';
    draft.setAttribute('aria-labelledby', name.id); draft.setAttribute('aria-describedby', reason.id);
    for (const mode of ['ON', 'OFF']) { const option = node('option', draft); option.value = mode; option.textContent = mode; }
    draft.value = prior.value ? 'ON' : 'OFF';
    draft.setAttribute('data-state', draft.value);
    draft.addEventListener('change', () => draft.setAttribute('data-state', draft.value));
    const save = node('button', row); save.type = 'button'; save.className = 'asset-control-save'; policy(save, 'save');
    actions.push(draft, save);
    toggle.addEventListener('click', () => {
      // A draft only. Saving still goes through the verifying adapter below.
      if (busy || !state?.canChange) return;
      draft.value = draft.value === 'ON' ? 'OFF' : 'ON'; draft.setAttribute('data-state', draft.value);
    });
    save.addEventListener('click', () => {
      // An inherited value may intentionally become an explicit child override.
      if (prior.revision === '0' || draft.value !== (prior.value ? 'ON' : 'OFF')) void saveField(target, draft.value === 'ON', label);
    });
    return { prior, name, toggle, draft, save };
  }
  function render() {
    const current = shown();
    rows.replaceChildren(); actions.length = 0; inventory.hidden = current.catalog.inventoryComplete;
    fieldRow(rows, { kind: 'allow-agent' }, 'Allow Agent', 'allow');
    const tree = { path: ['all'], label: 'ALL', key: 'all', children: new Map() };
    // Fixed policy categories exist without claiming any individual holding.
    // Only catalog entries below may add asset leaves.
    for (const item of current.catalog.branches) {
      let branch = tree;
      for (let level = 1; level < item.path.length; level++) {
        const id = item.path[level];
        if (!branch.children.has(id)) branch.children.set(id, { path: item.path.slice(0, level + 1),
          key: level === 1 ? id === 'category:fungible' ? 'fungible' : 'nonfungible' : null,
          label: level === 1 ? id : `${item.standard} · ${current.view.scope.chainId}`, children: new Map() });
        branch = branch.children.get(id);
      }
    }
    for (const entry of current.catalog.entries) {
      let branch = tree;
      for (let level = 1; level < 4; level++) {
        const id = entry.path[level];
        if (!branch.children.has(id)) branch.children.set(id, { path: entry.path.slice(0, level + 1),
          key: level === 1 ? id === 'category:fungible' ? 'fungible' : 'nonfungible' : null,
          label: level === 1 ? id : level === 2 ? `${entry.subject.standard} · ${entry.subject.chainId}` :
            entry.subject.standard === 'native' ? `native · ${entry.subject.chainId}` : `${entry.subject.contract}${entry.subject.tokenId === null ? '' : ' · ' + entry.subject.tokenId}`,
          children: new Map() });
        branch = branch.children.get(id);
      }
    }
    // Previously saved scopes remain visible even when the current inventory
    // reader cannot return their asset. Opaque policy IDs are not holdings.
    for (const entry of current.view.entries.filter(item => item.target.kind !== 'allow-agent')) {
      let branch = tree;
      for (let level = 1; level < entry.target.path.length; level++) {
        const id = entry.target.path[level];
        if (!branch.children.has(id)) branch.children.set(id, { path: entry.target.path.slice(0, level + 1),
          key: null, label: id, children: new Map() });
        branch = branch.children.get(id);
      }
    }
    // An explicit expand button keeps the four-level tree operable and its
    // expanded state accessible in every DOM, including a collapsed ON branch.
    function collapsible(parentEl, open) {
      const container = node('div', parentEl); container.className = 'asset-control-branch';
      const header = node('div', container); header.className = 'asset-control-branch-header';
      const expand = node('button', header); expand.type = 'button'; expand.className = 'asset-control-expand';
      expand.id = 'asset-control-expand-' + (++nextFieldLabel);
      const body = node('div', container); body.className = 'asset-control-children';
      body.id = 'asset-control-children-' + (++nextFieldLabel);
      expand.setAttribute('aria-controls', body.id);
      const setOpen = value => { expand.setAttribute('aria-expanded', String(value)); body.hidden = !value;
        extra(expand, value ? 'collapse' : 'expand'); };
      expand.addEventListener('click', () => setOpen(body.hidden));
      setOpen(open);
      return { container, header, body, expand };
    }
    function branch(nodeData, parent) {
      const value = field({ kind: 'asset', path: nodeData.path }).value;
      const group = collapsible(parent, !value || nodeData.path.length === 1);
      const row = fieldRow(group.header, { kind: 'asset', path: nodeData.path }, nodeData.label, nodeData.key);
      group.expand.setAttribute('aria-labelledby', group.expand.id + ' ' + row.name.id);
      const ops = collapsible(group.body, false);
      const opsLabel = node('span', ops.header, 'operations'); opsLabel.id = 'asset-control-operations-' + (++nextFieldLabel);
      ops.expand.setAttribute('aria-labelledby', ops.expand.id + ' ' + opsLabel.id);
      for (const operation of operations) fieldRow(ops.body, { kind: 'operation', path: nodeData.path, operation }, operation);
      for (const child of nodeData.children.values()) branch(child, group.body);
    }
    branch(tree, rows); controls();
  }
  async function read() {
    if (!visible || busy || destroyed) return;
    clear(); const ticket = epoch, signal = abort.signal; busy = true; controls(); policy(status, 'state.loading');
    try {
      const binding = walletLogin.capture(), client = getClient(); valid(ticket, binding, client);
      if (!client) throw Error('ASSET_CONTROL_UNAVAILABLE');
      const next = await bounded(client.read({ binding, signal }), ticket); valid(ticket, binding, client);
      state = next;
      reasonKey = next.changeState === 'unknown' ? 'reasonUnknown' : next.canChange ? 'reasonReady' : 'reasonReadOnly';
      render(); paintReason();
      policy(status, next.changeState === 'unknown' ? 'state.unknown' : next.canChange ? 'state.ready' : 'state.readOnly');
    } catch (error) {
      if (ticket === epoch && visible) {
        // Never a saved value: the defaults are re-rendered as defaults.
        state = null;
        const readOnlyRefusal = isTestReadOnlyRefusal(error);
        reasonKey = error?.message === 'ASSET_CONTROL_UNAVAILABLE' ? 'reasonUnconnected'
          : readOnlyRefusal ? 'reasonReadOnlyDefaults' : 'reasonUnavailable';
        render(); paintReason(); policy(status, readOnlyRefusal ? 'state.readOnly' : 'state.unavailable');
      }
    } finally {
      if (ticket === epoch) { busy = false; controls(); }
      if (ticket !== epoch && visible && !destroyed && !busy) void read();
    }
  }
  async function saveField(target, value, label) {
    if (busy || !visible || !state?.canChange) return;
    const reviewed = state.view, existing = field(target), ticket = epoch, signal = abort.signal;
    const binding = walletLogin.capture(), client = getClient();
    busy = true; controls(); policy(status, 'state.verifying');
    try {
      valid(ticket, binding, client);
      await client.change({ binding, signal, reviewed, scopeLabel: label,
        patch: { target, value, expectedFieldRevision: existing.revision } });
      valid(ticket, binding, client);
    } catch { if (ticket === epoch && visible) policy(status, 'notice.notSaved'); }
    finally { if (ticket === epoch) { busy = false; controls(); } if (visible && !destroyed && !busy) void read(); }
  }
  refresh.addEventListener('click', () => void read());
  const unsubscribe = walletLogin.subscribe(() => { clear(); if (visible && !busy) void read(); });
  // Allow Agent and the asset tree exist before any read, with their unlocked ON
  // defaults, text labels, accessible state and the reason they cannot be saved.
  render(); paintReason(); controls();
  return Object.freeze({
    show() { if (destroyed || visible) return; visible = true; host.hidden = false; void read(); },
    hide() { visible = false; host.hidden = true; clear(); },
    destroy() { destroyed = true; visible = false; clear(); stopTimer(); unsubscribe?.(); host.replaceChildren(); },
  });
}
