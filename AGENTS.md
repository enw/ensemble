# Ensemble — agent guide

Local Electron proof of concept: a PM chat that turns a rough request into a scope brief, plus a narrow experimental Engineer that proposes, checks and applies a one-file change. Read [README.md](README.md) for user-facing behavior and [PRODUCT.md](PRODUCT.md) for intent. [SLICES.md](SLICES.md) describes the original walking skeleton only; the code has moved past it.

## Commands

```sh
npm install
npm start               # build, then launch Electron
npm run typecheck       # renderer and main-process tsconfigs
npm run build           # typecheck + vite build (dist/) + tsc (dist-electron/)
npm run test:smoke      # scripted workspace flow in real Electron
npm run test:project    # folder choose/drop
npm run test:live       # Live PM with an injected in-process transport
npm run test:engineer   # candidate, apply, engineer, IPC and UI
```

- Tests are plain Node scripts using `node:assert` and `playwright-core`; there is no test runner, linter or formatter. Each `test:*` script rebuilds first because tests import from `dist-electron/` and launch the built app.
- `tests/self-engineer.cjs` and `tests/renderer-checks.cjs` are not wired to an npm script. Run them with `npm run build && node tests/<file>.cjs`.
- `test:engineer` needs a local Docker daemon and the already-pulled `node:26-bookworm-slim` image. `MOCK_DOCKER=1 node tests/engineer.cjs` stubs Docker for that one file.
- No test contacts Ollama. Tests replace `http.request`, `dialog` or module exports inside the Electron process; keep new tests that way.
- A running app does not hot reload. Rebuild and relaunch to see a change.

## Layout

| Path | Role |
|---|---|
| `electron/main.ts` | Window, IPC handlers, sender authorization, native confirmations, busy locks |
| `electron/preload.ts` | The only renderer bridge: `projectFolder`, `localPM`, `localEngineer` |
| `electron/pm.ts` | Live PM request and strict validation of turns and replies |
| `electron/candidate.ts`, `engineer.ts` | Three-file lane: committed snapshot, model replacement, Docker build/test |
| `electron/self-engineer.ts`, `renderer-checks.ts` | Self-repository lane: one exact edit to an allowlisted renderer file, offline build and Chromium smoke |
| `electron/apply.ts` | Single-use receipt and atomic write of the tested bytes |
| `src/` | React renderer; `main.tsx` owns conversation state, `Workspace.tsx` owns layout |
| `scripts/` | Renderer check image: Dockerfile, preparation, in-container smoke |

## Invariants

These are the point of the experiment. Do not relax one as a side effect of another change; raise it first.

- **Renderer stays sandboxed.** `contextIsolation`, `sandbox`, no Node integration, navigation and new windows denied. New OS capabilities go through a narrow `preload.ts` bridge and a handler that calls `authorizedWindow` and validates its payload shape exactly.
- **Local only.** The model endpoint is the fixed loopback `127.0.0.1:11434` with model `qwen3.5:4b`. No provider configuration, proxies, redirects, credentials or remote calls.
- **Nothing reaches the model or disk without native consent.** Engineer runs and Apply each have their own confirmation dialog. The project folder's name and path are never sent to the PM.
- **Engineer works from committed HEAD**, never the working tree, in disposable non-root offline containers with `--pull=never`. Apply writes only the tested bytes to one file, refuses stale state, and never stages or commits.
- **State is session-only.** No database or persistence.
- **Layout and conversation state stay separate.** Moving or resizing panels must not reset messages, drafts or the open brief; `test:smoke` asserts this.

## Traps when changing files

- **Adding a file under `electron/`:** add it to `files` in `electron/self-engineer.ts`, or the self-repository lane rejects the snapshot. A new `src/` file must be added to `files` too, and to `selfTargets` only if the Engineer may edit it.
- **Image tag inputs are listed twice:** `metadataFiles` in `electron/renderer-checks.ts` and `files` in `scripts/prepare-renderer.cjs` must match. Changing `package.json`, `package-lock.json` or anything in `scripts/` changes the tag, so re-run `npm run prepare:renderer`.
- **The self-repository lane only sees commits.** Build config and tooling in the checkout must match HEAD byte-for-byte, so it fails on uncommitted changes to those files.
- **Binary paths are absolute** (`/usr/local/bin/docker`, `/usr/bin/git`, `/usr/bin/diff`) with a scrubbed environment. This is deliberate; do not switch to `PATH` lookup.
- **Tests select by accessible name and label.** Renaming a button, heading or `aria-label` breaks them, and `scripts/renderer-smoke.cjs` as well, which also changes the image tag.

## Conventions

- TypeScript strict in both projects. Main process compiles as Node16 CommonJS; the renderer is bundled by Vite.
- No state library, router, docking engine or new runtime dependency without discussion. Dependencies are few on purpose and the lockfile feeds the check image.
- Validate untrusted values (IPC payloads, model output) by exact key set and bounded size, and reject rather than coerce.
- Keep files under 500 lines. `src/main.tsx` is close; split by responsibility before adding much to it.
- The Ollama request code and the secret pattern are duplicated across `pm.ts`, `engineer.ts` and `self-engineer.ts`. Extract a shared helper rather than adding a fourth copy.
- Update README.md when user-visible behavior, limits or disclosures change; its consent and data-flow statements must stay true.
- Conventional commit subjects that state the user-visible outcome, e.g. `feat: apply a tested change to the selected project`.
