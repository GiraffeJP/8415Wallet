# 8415wallet V2

Standalone wallet source for native ERC-8415 reading, asset views, protocol settlement, wallet authentication, multichain assets and bounded agent tasks.

## Source version

This source snapshot is derived from commit `f3e34404825d1c6b9f8682d649b6b86dc4802a88`, tree `cede922dc36f183dd2d309a6580126a976b54ca7`. It contains the V2 SDK, browser UI and authentication runtime. Runtime implementation bytes are preserved. The SDK entry is `src/v2.ts`; the browser entry is `src/browser-v2.ts`; the server entry is `server/v2/runtime-entry.mjs`.

## Development

Requires Node.js 22.18 or later. Install the lockfile-pinned dependencies and compile:

```sh
npm ci --ignore-scripts
npm run typecheck
npm run build
```

The browser output is `dist/browser/`, the SDK output is `dist/package/`, and the UI is `web/index.html`. Serve the repository root using an appropriate static HTTP server so that the `web/` and `dist/browser/` relative paths remain intact. `npm run wallet -- --help` invokes the standalone CLI.

The browser release profile is the V2 profile. Shared address, external-asset and routing helpers remain present because the V2 runtime imports them. The password routing table has no entries. No tenant instance, deployment identity, account data, credential, private provider configuration or database contents are supplied. Configure runtime dependencies through the documented operator interface. `npm start` requires a separately prepared runtime configuration; the optional listing provider must be supplied independently when that feature is enabled.

## Documentation and distribution

The V2 requirements projection and installation instructions are in `docs/`. The published V2 binary distribution remains under Releases; this commit adds development source only. It does not activate a service or establish live mail, device, database or chain acceptance. The import includes no linked responsibility implementation, alternative product entry, repository workflow or deployment instance.

See `SOURCE-MANIFEST.json` for exact source provenance and file hashes. This source distribution has a minimal V2 development manifest with the original dependency versions and integrity pins. The previously published finished distribution remains a separate artifact.

## License

Retain `LICENSE`, `THIRD_PARTY_NOTICES.md` and `LICENSES/` with any permitted redistribution. These notices state the terms applicable to original and third-party material.
