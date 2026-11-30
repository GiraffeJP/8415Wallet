import { mountUw20DateTimeControls } from './uw20-datetime.mjs';

if (globalThis.document) {
  mountUw20DateTimeControls({ document: globalThis.document });
}
