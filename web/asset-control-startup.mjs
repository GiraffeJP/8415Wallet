import { walletLogin, currentAccountClient } from './wallet-auth.mjs';
import { createAssetControlClient } from './asset-control-client.mjs';
import { mountAssetControls } from './asset-control-ui.mjs';

const parent = document.getElementById('foundation-agent-settings');
if (parent) {
  const host = document.createElement('section'); host.id = 'asset-control-settings'; host.hidden = true; parent.append(host);
  const clients = new WeakMap();
  const getClient = () => {
    const client = currentAccountClient();
    if (!client || typeof client.account !== 'function' || typeof client.request !== 'function') return null;
    if (!clients.has(client)) clients.set(client, createAssetControlClient({ client, walletLogin, document, window: globalThis }));
    return clients.get(client);
  };
  const controller = mountAssetControls({ document, walletLogin, host, getClient });
  // The mounted view already renders Allow Agent and the asset tree with their
  // unlocked ON defaults, a text label, an accessible state and an aria reason.
  // Only once that replacement exists may the static placeholder rows retire, so
  // the section is never left without its three visible controls. A failed read
  // is shown as unavailable-with-reason beside displayed defaults, never as saved.
  if (controller) for (const id of ['foundation-allowAgent-label', 'foundation-assetScope-label', 'foundation-operations-label'])
    document.getElementById(id)?.closest('.foundation-policy-row')?.setAttribute('hidden', '');
  document.addEventListener('wallet:page', event => {
    if (event.detail === 'settings' && !parent.hidden) controller.show(); else controller.hide();
  });
  globalThis.addEventListener('pagehide', () => controller.hide());
}
