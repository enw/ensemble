# Ensemble — agent guide

Use the words in [CONTEXT.md](CONTEXT.md), in code and in prose. A project is not a conversation, a folder is not a project, and Workspace is the right-hand panel only.

Local Electron proof of concept: a PM chat that turns a rough request into a scope brief, plus a narrow experimental Engineer that proposes, checks and applies a one-file change. Read [README.md](README.md) for user-facing behavior and [PRODUCT.md](PRODUCT.md) for intent. [SLICES.md](SLICES.md) describes the original walking skeleton only; the code has moved past it.

## Commands

```sh
npm install
npm start               # build, then launch Electron
npm run typecheck       # renderer and main-process tsconfigs
npm run build           # typecheck + vite build (dist/) + tsc (dist-electron/)
npm run test:smoke      # scripted workspace flow in real Electron
npm run test:project    # the projects module and folder setup in plain Node, folder choose/drop, then saved state across restarts
npm run test:live       # local model adapter, file outlines and the PM's code context in plain Node, then Live PM with an in-memory model
npm run test:engineer   # Engineer run, both lanes, apply, IPC and UI
npm run test:outside    # the outside-control (MCP) server alone, then an agent operating the window
npm run test:renderer-lane  # renderer lane against real Docker
```

- Tests are plain Node scripts using `node:assert` and `playwright-core`; there is no test runner, linter or formatter. Each `test:*` script rebuilds first because tests import from `dist-electron/` and launch the built app.
- `test:engineer` needs no Docker. Only `test:renderer-lane` does, with its prepared image.
- `test:renderer-lane` reads committed HEAD of this checkout, so commit first, and needs `npm run prepare:renderer`.
- Test the Engineer through `plan` and `run` in `electron/engineer/run.ts`. `run` accepts a fake `sandbox` and `model`, and a plan can carry a fake lane; see `tests/engineer-run.cjs`. Do not patch `child_process` or `http` to reach it.
- Substitute the model with `inMemoryModel` from `electron/local-model.ts`: pass it to `askPM` or `run`, or assign it to the module's `askLocalModel` export inside the Electron process. Only `tests/local-model.cjs` replaces `http.request`, to test the loopback adapter itself.
- Launch Electron in tests with `launch()` from `tests/launch.cjs`, which gives the app its own temporary user data directory. Launching it any other way reads and overwrites the developer's real saved state.
- No test contacts Ollama. The Electron tests replace `dialog`, the `run` export or the `askLocalModel` export inside the Electron process.
- A running app does not hot reload. Rebuild and relaunch to see a change.

## Layout

| Path | Role |
|---|---|
| `electron/main.ts` | Window, IPC handlers, sender authorization, native confirmations, busy locks |
| `electron/preload.ts` | The only renderer bridge: `projectFolder`, `localPM`, `localEngineer`, `systemClipboard`, `savedState`, `outsideControl` |
| `electron/pm.ts` | Live PM prompt and strict validation of turns and replies, including the three suggested next messages every reply carries |
| `electron/local-model.ts` | The one model seam: the fixed loopback Ollama adapter, an in-memory adapter for tests, and the `secret` pattern for text that must not be sent |
| `electron/outline.ts` | A source file's top-level functions, classes, constants and types with their lines and exact text ranges, from a tree-sitter parse run as WebAssembly in the main process. JavaScript and TypeScript only |
| `electron/pm-context.ts` | What the PM is told about a folder's code: committed file names, lines matching the request and outlines of the files those point to, gathered with git and `outline.ts`, never by the model. Also the list of folders the user has agreed to use |
| `electron/engineer/run.ts` | The Engineer pipeline for every lane: `plan` before consent, then `run` (snapshot HEAD, secret scan, then up to three attempts: model request, diff, lint then build then test, with a failed check's output or an unusable reply's error sent back for the next attempt) |
| `electron/engineer/lanes/` | What differs per project shape: `node.ts` (any dependency-free Node project, built per folder from its committed file names, checked for syntax and with the project's own lint, typecheck, build and test scripts; a target over 80 lines is edited by symbol) and `renderer.ts` (the self-repository lane) |
| `electron/engineer/sandbox.ts` | The one place checks are confined. `macSandbox`: macOS `sandbox-exec`, no network, writes only to a temporary copy, no reads of the user's files, 60 s limit, the running Node. `dockerSandbox`: offline non-root containers, never pulls. A lane picks one with `checks` |
| `electron/git.ts` | The one scrubbed git runner and committed-file reader |
| `electron/setup.ts` | Setting up a chosen folder: starter files for an empty one (a program that prints and serves a page, which the seeds in `src/suggestions.ts` are written for), `git init` and a first commit, and `commitFile` for an applied change. The only code that writes with git |
| `electron/outside-control.ts` | Outside control: the loopback MCP server, its token and on/off setting. Holds no project data; every tool call is a question put to the window |
| `electron/saved-state.ts` | Reads and atomically writes the saved state file, `workspace.json` |
| `electron/apply.ts` | Single-use receipt and atomic write of the tested bytes |
| `src/projects.ts` | Projects and every change that can happen to them, each with its inverse; saving and restoring. No React, no window: tested in plain Node by `tests/projects.mjs` |
| `src/` | React renderer. `main.tsx` wires the panels to `projects.ts`, asks before destructive changes and talks to the PM and the folder chooser. `Navigation.tsx`, `ProjectPanel.tsx` and `WorkspacePanel.tsx` are the three panels, `Layout.tsx` their order and widths, `commands.tsx` the command model with undo history and `CommandPalette.tsx` its ⌘K popup, `Markdown.tsx` renders message text, `activity.ts` says what is working and waiting and `suggestions.ts` gives the three next steps above the message box: seeds for a new project, the PM's own after a question, and the next step for the latest brief ahead of the PM's once there is one (both pure, tested in Node), `StatusDashboard.tsx` is the floating Activity panel, and `outside.tsx` answers an outside agent's requests |
| `assets/` | App icon: `icon.svg` is the source, `icon.png` is its 1024 px export used for the Dock and window. `screenshot.png`, `screenshot-dark.png`, `screenshot-commands.png` and `screenshot-activity.png` are the README's pictures of the app |
| `scripts/` | Renderer check image: Dockerfile, preparation, in-container smoke |

## Invariants

These are the point of the experiment. Do not relax one as a side effect of another change; raise it first.

- **Renderer stays sandboxed.** `contextIsolation`, `sandbox`, no Node integration, navigation and new windows denied. New OS capabilities go through a narrow `preload.ts` bridge and a handler that calls `authorizedWindow` and validates its payload shape exactly.
- **Local only.** The model endpoint is the fixed loopback `127.0.0.1:11434` with model `qwen3.5:4b`. No provider configuration, proxies, redirects, credentials or remote calls.
- **Outside control is off unless the user turns it on.** Turning it on takes a native consent dialog. The server binds `127.0.0.1` only, requires the token on every request, refuses any request with an `Origin` or a foreign `Host`, and validates tool arguments exactly. An outside agent gets no new powers: it reads what the window shows and runs the window's commands, so choosing a folder and Apply still stop at their own consent dialogs, and an Engineer run in an already agreed folder writes nothing. Do not add a tool that reads files, bypasses a command, or answers a consent dialog.
- **Nothing reaches the model or disk without native consent.** Choosing a folder shows one native dialog (`consent` in `electron/main.ts`) covering setting the folder up, what the PM is told about its code and what the Engineer sends and runs there; it is asked once per folder and remembered in `pm-folders.json`, which only the main process writes. An Engineer run has no dialog of its own: it writes nothing, sends only to local Ollama and runs confined, so the folder's consent covers it. Apply, which changes the user's files, has its own dialog every time. The PM is told about a folder's code only from committed HEAD, with secret-looking lines left out. The project folder's name and path are never sent to the PM.
- **The PM is handed facts; it does not use tools.** The model is small, so `electron/pm-context.ts` decides what to gather and keeps it bounded. Add what the PM should know there, as deterministic code, not as a tool the model calls.
- **Engineer works from committed HEAD**, never the working tree, and its checks run confined and offline: in the macOS sandbox for the Node lane, in disposable non-root containers with `--pull=never` for the renderer lane. Check output that is Docker or sandbox failure is an error, never a failed check sent back to the model. Apply writes only the tested bytes to one file and refuses stale state. For the Node lane (`commitsApplied`) it then commits that one file, only that file, as "Ensemble" with hooks off, never pushes, and its confirmation dialog says so first; the renderer lane, which is the checkout the user develops in, never stages or commits. Anything else staged stays staged.
- **Every project has a git-tracked folder.** A project that talks to the PM cannot send until it has a folder (`needsFolder` in `src/projects.ts`); samples are exempt. A chosen folder without a commit is set up by `electron/setup.ts` only after its own native consent dialog: it never overwrites a file, never runs hooks, commits as "Ensemble" and never pushes. Tests answer that dialog through `launch()`.
- **State belongs to its project and is saved locally.** The list of projects and each project's name, messages, draft, briefs and folder are written to one JSON file in the user data directory and restored at launch. Engineer results and apply receipts stay session-only. No database, sync or remote storage. Saved content is untrusted when read back: `restore` in `src/projects.ts` validates it, and saved folders are re-checked and re-approved by the main process.
- **Layout and projects stay separate.** Moving or resizing panels must not reset messages, drafts or the open brief; `test:smoke` asserts this.

## Traps when changing files

- **Supporting a new project shape:** add a lane in `electron/engineer/lanes/` and select it in `laneFor`. Safety policy belongs in `run.ts`, `sandbox.ts` and `git.ts`, never in a lane.
- **Adding a file under `src/`:** add it to `snapshotFiles` in `electron/engineer/lanes/renderer.ts`, or the renderer lane's build cannot see it. Add it to `targets` only if the Engineer may edit it. Files under `electron/` are picked up from the committed tree.
- **Apply only writes directly inside `src/`.** A lane target elsewhere is refused by `electron/apply.ts`.
- **Image tag inputs are listed twice:** `metadataFiles` in `electron/engineer/lanes/renderer.ts` and `files` in `scripts/prepare-renderer.cjs` must match. Changing `package.json`, `package-lock.json` or anything in `scripts/` changes the tag, so re-run `npm run prepare:renderer`.
- **The self-repository lane only sees commits.** Build config and tooling in the checkout must match HEAD byte-for-byte, so it fails on uncommitted changes to those files.
- **Binary paths are absolute** (`/usr/local/bin/docker`, `/usr/bin/sandbox-exec`, `/usr/bin/git`, `/usr/bin/diff`) with a scrubbed environment. This is deliberate; do not switch to `PATH` lookup.
- **Tests select by accessible name and label.** Renaming a button, heading or `aria-label` breaks them, and `scripts/renderer-smoke.cjs` as well, which also changes the image tag.

## Conventions

- TypeScript strict in both projects. Main process compiles as Node16 CommonJS; the renderer is bundled by Vite.
- **Every action is a command.** A button, shortcut or palette entry runs a `Command` from `src/commands.tsx`; a component offers its commands with `useCommands` and its buttons call `run(id)`. Do not wire an `onClick` straight to a state change. A change to a project is a `Change` value applied by `apply` in `src/projects.ts`, never a state update written in a view. When `apply` returns an inverse the change is undoable, and `reversible` in `main.tsx` turns that into the command's `Reversal`; do not hand-write undo. Commands that reach outside the window (the PM, the Engineer, Apply, the clipboard) return nothing and are not undoable. Mark a command `hidden` when another component already lists the same action in the palette. A command that can be given a value declares `input`, which is how an outside agent supplies a message or a name; ask before a destructive change with `confirmed()`, not `window.confirm`, so an outside agent is not left waiting on a prompt nobody will answer.
- **Design system: Ledger.** `src/style.css` opens with the color, type and size tokens, each with a light and a dark value. Style with those tokens, never a literal color, and check both themes. Every button uses `.btn`, alone or with `primary`, `quiet`, `danger` or `icon`; do not add another button style. Labels and buttons are monospace; corners are 3 px.
- Message text is rendered by `src/Markdown.tsx` as React elements. Never put model or user text into the page as HTML.
- No state library, router, docking engine or new runtime dependency without discussion. Dependencies are few on purpose and the lockfile feeds the check image. The tree-sitter packages are used only for their `.wasm` files, loaded by `electron/outline.ts`; their native bindings are never built or loaded.
- Validate untrusted values (IPC payloads, model output) by exact key set and bounded size, and reject rather than coerce.
- Keep files under 500 lines. `src/main.tsx` is close; split by responsibility before adding much to it.
- Every model request goes through `electron/local-model.ts`. Callers pass their own response size cap and validate the reply's shape themselves.
- Update README.md when user-visible behavior, limits or disclosures change; its consent and data-flow statements must stay true. Retake the screenshots in `assets/` when the window's look changes noticeably, and update the status table in PRODUCT.md when a capability lands.
- Conventional commit subjects that state the user-visible outcome, e.g. `feat: apply a tested change to the selected project`.
