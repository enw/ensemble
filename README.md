<p align="center"><img src="assets/icon.png" width="96" alt="Ensemble icon"></p>

# Ensemble

**Settle the scope before code gets written.** Ensemble is a local desktop workspace where you talk a rough idea through with a PM, get back a short brief you can read in one glance, and optionally hand that brief to an Engineer that proposes, checks and applies a one-file change.

Everything runs on your machine: a local Ollama model, local files and, for Ensemble's own checkout only, local Docker. There are no accounts, no API keys and no remote calls. Other agents on your machine can operate Ensemble over MCP, but only if you switch that on.

![Ensemble with a project open: Navigation on the left, the project's chat in the centre, and a brief in Workspace on the right](assets/screenshot.png)

<details>
<summary>Dark theme</summary>

![The same window in the dark theme](assets/screenshot-dark.png)

</details>

> **This is a proof of concept.** The PM is real. The Engineer is a deliberately narrow experiment that works on two project shapes only. See [PRODUCT.md](PRODUCT.md) for what it is trying to learn.

## Contents

- [Quick start](#quick-start)
- [A two-minute tour](#a-two-minute-tour)
- [Activity and outside control](#activity-and-outside-control)
- [What goes where](#what-goes-where)
- [The Engineer](#the-engineer)
- [Develop and test](#develop-and-test)
- [Troubleshooting](#troubleshooting)
- [Further reading](#further-reading)

## Quick start

You need Node.js, npm, a running local [Ollama](https://ollama.com), and the `qwen3.5:4b` model installed in it.

```sh
npm install
npm start
```

No Ollama yet? The app still launches, and the two sample projects work without it.

## A two-minute tour

The window has three panels: **Navigation**, the open **Project** and **Workspace**.

1. **Choose a folder.** *Live PM* is selected at launch and needs a folder before you can talk to the PM: an empty one for something new, or existing code. See [A project's folder](#a-projects-folder).
1. **Ask for something.** Describe a change and press Return. The PM replies with either one targeted question or a draft brief.
2. **Open the brief.** Select **Open brief** on the reply. It appears in Workspace beside the conversation, stating what changes, what stays the same, and how to check it.
3. **Keep talking.** Each revision the PM writes is kept. They are listed under the project in Navigation and in the Workspace **Briefs** tab.
4. **Take the brief somewhere.** **Copy brief** puts its text on the clipboard, ready for any coding agent. Or try the built-in [Engineer](#the-engineer) on the project's folder.

### Projects

Navigation lists your projects. It starts with three.

| Project | What it is |
|---|---|
| **Live PM**, and every project you add | The real thing. Replies come from your local model and are based only on the conversation. |
| **Bookmark sorting**, **Notes search** | Scripted samples for exploring the workspace without Ollama. Their replies do not reflect what you type. |

Each project keeps its own messages, unsent draft, briefs, open brief and folder. Switching projects never loses any of it, and it is all [restored at the next launch](#saved-on-your-machine).

| Action | How |
|---|---|
| Add a project | **+** beside PROJECTS, then type its name |
| Rename a project | Select the open project's name; Return keeps the new name, Escape discards it |
| Delete a project | The bin that appears when you point at a project; it asks first |
| Delete a brief | The bin beside a brief in Navigation, or **Delete brief** under the open brief; it asks first |

Deleting a brief keeps the conversation that led to it; only briefs the PM wrote can be deleted, not the built-in samples. Deleting a project removes its conversation and briefs from Ensemble. Files in its folder are never touched. The last remaining project cannot be deleted.

**Start fresh** clears a project's conversation, briefs and draft, after confirmation. The project keeps its folder.

### Chat

| Action | How |
|---|---|
| Send | Return, or the send button |
| New line | Shift+Return |
| Try again after a model failure | **Retry** |
| Steer the PM while it is replying | Just send; see below |
| Take a suggested next step | One of the three buttons above the message box |

Messages render Markdown: headings, lists, quotes, code and tables. Links are shown but cannot be followed, and markup in a message is displayed as text, never run.

**Suggested next steps.** Three suggestions always sit above the message box, so one line is enough to get going and there is always a proposed next move.

- **Starting from one line.** A new project offers two seeds, **Make a hello world** and **Make a small website**. Each is a whole first request that fits the starter project Ensemble creates in an empty folder. Selecting one puts it in the message box; send it and the PM proposes a brief. A folder of existing code offers ways to begin a request instead.
- **After a PM question**, they are three short replies the PM wrote along with it.
- **Once there is a brief**, the first suggestion is the next step for that brief: **Open the brief**, then **Implement the brief**, then **Apply the tested change** (or **Try the Engineer again**), then **Describe another change**. The other two are the PM's ways to adjust the brief. Implementing and applying still stop at their own confirmation dialogs.

Selecting a suggested message puts it in the message box for you to edit and send; taking one sends nothing by itself. The PM is a small local model, so its suggestions vary in quality. When there is no PM reply to go on (while the PM is replying, after a failed reply, or in a sample project) the window fills in its own. The PM's suggestions come back in the same reply as its question or brief, so no extra request is made and nothing more is sent to the model.

**Steering.** The PM answers one request at a time, and you do not have to wait for it. Anything you send while it is replying is shown as queued. When the current reply arrives, everything queued goes to the PM together as one message, so it can change course. A message sent in one project while the PM is busy in another waits the same way. A queued message can be removed with its × until it is sent. A reply already under way is not interrupted.

A message can be up to 4,000 characters. Only the most recent 19 messages are sent to the model, one request at a time, with a two-minute deadline.

### Workspace

- **Briefs** lists the project's briefs. Open one from the list; **← All briefs** returns to it.
- **Data model**, **Design system**, **Architecture** and **Glossary** are places for a project's standing documents. They are placeholders with no content yet.

### A project's folder

Select the 📁 button at the top of the project, or drop exactly one folder anywhere in the window. The folder's name and path then appear beside the button: select the button again to replace the folder, or the × to clear it. Cancelling the chooser leaves the current folder as it was.

Every project that talks to the PM works in a folder, and that folder is always tracked by git. Until a folder is chosen the message box cannot send, and the first suggested next step is **Choose a folder**. The two sample projects are scripted and have no folder.

**One consent per folder.** When you choose a folder, one dialog asks whether Ensemble may use it. It names the folder and says everything the folder will be used for: setting it up (below) if it needs that, what the PM is told about its code, and what the Engineer sends to the model and runs there. Agree and Ensemble remembers it for that folder, so no message and no Engineer run asks again. Cancel and the project has no folder and nothing is touched. Applying a change to your files still asks first, every time.

If the folder has no git commit, that same dialog says it will be set up:

| The folder | What setting up does |
|---|---|
| Is empty | Creates a small starter project (`package.json`, `src/index.js`, `test/index.js`), starts git, and makes the first commit. The starter has something to print (`npm start`) and a web page to serve at `http://localhost:3000` (`npm run serve`), so a first request can be run afterwards. This is a shape the [Engineer](#the-engineer) can change straight away. |
| Has files but no git history | Starts git and commits the files as they are, leaving out anything a `.gitignore` excludes. No file is changed. |
| Has more than 500 files and no git history | Nothing. Ensemble asks you to commit it yourself, since it is probably missing a `.gitignore`. |

The commit is made as "Ensemble", because Ensemble runs git without your personal configuration, and git hooks do not run. Nothing is pushed.

**What the PM is told.** Once you have agreed to a folder, every message to the PM goes with a short set of facts gathered from the folder's last commit:

- the names of its committed files, up to 120, leaving out lock files, images and generated or vendored directories;
- up to 24 committed lines that contain words from your last two messages, each cut to 160 characters.

Ensemble gathers these itself by listing and searching the commit; the model does not go looking. That keeps the request small enough for a small local model, and lets the PM ask about the code that is there and name real files in a brief. Uncommitted work is not read. Lines that look like secrets are left out, and the folder's own name and path are never sent. A yes is remembered for that folder; a no lasts until the next launch, and the PM then works from the conversation alone.

### Layout

Move a panel with the arrow buttons in its header. Resize by dragging a divider, or focus it and use the arrow keys. **Reset layout** restores the original arrangement and is disabled until something has changed. Rearranging panels never disturbs the conversation, draft or open brief. The layout itself is not saved between launches.

### Commands, undo and redo

Press **⌘K** (or the ⌘K button in the top bar) for the command palette. It lists everything the window can do right now: type to filter, use the arrow keys, Return to run, Escape to close. Commands that cannot run at the moment are shown greyed.

![The command palette filtered to project commands](assets/screenshot-commands.png)

Every button runs the same command the palette does, and commands that change the workspace can be undone with **⌘Z** and redone with **⇧⌘Z**, or with Undo and Redo in the palette.

| Can be undone | Cannot be undone |
|---|---|
| Adding, renaming and deleting a project | Sending a message or retrying the PM |
| Deleting a brief | An Engineer run |
| Start fresh | **Apply change**, which has written a file |
| Choosing, replacing and clearing a folder | Copying a brief to the clipboard |
| Moving panels and Reset layout | |

While the cursor is in a text field, ⌘Z undoes typing instead. Undo history lasts until the app closes. Dragging a divider and typing are not commands.

### Light and dark

Ensemble follows your system's light or dark setting. The theme button in the top bar steps through **System**, **Light** and **Dark**, and your choice is saved with the workspace.

## Activity and outside control

### Activity

The pill at the bottom right says what is going on: how many things are working and how many are waiting. Select it to open the Activity panel.

- **Working** lists what is running now: the PM replying in a project, the Engineer building or applying.
- **Waiting** lists what is held up, and marks what needs you: queued messages, a PM reply that failed and wants a retry, a checked change that is ready to apply.
- **Outside control** holds the switch described below and, when an agent is connected, its plan, the step it is on and what it last did.

![The Activity panel with an agent at work](assets/screenshot-activity.png)

### Outside control: operating Ensemble from another agent

Ensemble can act as a [Model Context Protocol](https://modelcontextprotocol.io) server, so another agent on this computer can read your projects and operate the window. **It is off by default.**

**Turn it on** in the Activity panel, or with "Turn outside control on" in the command palette. A native prompt says what you are allowing. Then select **Copy connection command** and run it in a terminal to connect Claude Code:

```sh
claude mcp add --transport http ensemble http://127.0.0.1:47821/mcp --header "Authorization: Bearer <token>"
```

Any other MCP client works with the same address and header.

What a connected agent can do:

| Tool | Does |
|---|---|
| `ensemble_overview` | Lists the projects, their briefs and folders, and what is working |
| `ensemble_project` | Reads one project in full: conversation, queued messages, briefs, Engineer results |
| `ensemble_commands` | Lists every command the window offers right now |
| `ensemble_run` | Runs one command, with a value for those that take one, such as a message or a name |
| `ensemble_wait` | Waits until the PM and the Engineer are idle |
| `ensemble_report` | Shows its plan and progress in your Activity panel |

It works through the same commands you do, in the window you are looking at, so you see everything it does and can undo it with ⌘Z.

What to know before turning it on:

- **It can read everything in Ensemble**: conversations, briefs and folder paths. It cannot read the files in a folder.
- **It can run any command**, including deleting a project. It is not asked "are you sure?", because nobody may be there to answer; those changes can be undone.
- **Choosing a folder and Apply still stop at a native consent dialog**, which only you can answer. In a folder you have already agreed to, an agent can start an Engineer run: that sends the brief and a file to the local model and runs the checks in the sandbox, and writes nothing.
- **It listens on this computer only**, at `127.0.0.1`, and refuses any request without the secret token. Web pages are refused outright.
- **The token is never shown**, only copied with the connection command. It is stored in `outside-control.json` in the app's user data directory, readable only by your account.
- **Turning it off** stops the server immediately and retires the token, so an old connection cannot come back. The choice is remembered between launches.
- If the usual port is taken, Ensemble uses a free one for that session and the address in the Activity panel changes.

## What goes where

Ensemble asks before anything consequential happens, and tells you what will be disclosed.

| When | What is read | Where it goes |
|---|---|---|
| You send a message to the PM | The conversation | Local Ollama at `127.0.0.1:11434` |
| You have agreed to use the folder | Committed file names, committed lines matching your request, and the names and line numbers of the functions, classes and types in up to six matching JavaScript or TypeScript files | Local Ollama, with that message |
| You choose a folder | Whether it has a git commit, and how many files it holds | Nowhere |
| You agree to use the folder | Nothing more | Starter files (empty folder only) and a first git commit, in that folder; the folder is remembered as agreed |
| You select **Implement** in an agreed folder | The brief and the committed target files. If a check fails, the model's own failed attempt and the last 2,000 characters the check printed, for up to two more attempts | Local Ollama, then the project's own checks, offline in a sandbox |
| You confirm **Apply change** | The tested replacement | One file in your folder |
| You select **Copy brief** | That brief's text | The system clipboard |
| Outside control is on and an agent asks | Projects, conversations, briefs, folder paths | That agent, on this computer |

- **The model endpoint is fixed.** A numeric loopback address, model `qwen3.5:4b`, no proxy or redirect support, and no provider configuration.
- **Consent is native and specific.** Choosing a folder shows one operating-system dialog naming the folder and everything it will be used for (setting it up, what the PM is told, what the Engineer sends and runs), asked once per folder. Apply shows its own dialog every time, since it is the step that changes your files. A run in an agreed folder writes nothing, sends only to local Ollama and runs confined, so it does not ask.
- **The clipboard is write-only.** Copy brief is the only thing that touches it; nothing reads it.
- **The interface is sandboxed.** It has no direct access to files, processes or the network, and reaches the operating system only through a few narrow, validated requests.

### Saved on your machine

The workspace is saved automatically and restored at launch: your theme choice, the list of projects and their names, each project's messages, unsent draft, PM-written briefs, open brief and folder, and which project was open.

- It lives in one plain JSON file, `workspace.json`, in the app's user data directory, readable only by your user account. It is not encrypted and never leaves the machine.
- A saved folder that no longer exists at the next launch is dropped.
- A PM request interrupted by closing the app can be retried.
- **Not saved:** Engineer runs, results and Apply receipts. Run the Engineer again after a restart.

## The Engineer

> **Experimental and narrow.** This is not a general implementation or approval workflow, and not a validator for untrusted repositories. Review the project and its scripts before agreeing to use its folder.

Open a brief the PM wrote, choose a folder, and select **Implement this**. In a folder you have agreed to, the Engineer then:

1. Takes a snapshot of the folder's **committed HEAD**. Uncommitted edits are ignored and your repository is not modified.
2. Scans the brief and those files for anything that looks like a secret, and stops before any model request if it finds one.
3. Sends the brief and the committed target files to the local model, which proposes a replacement for **one file**.
4. Runs the checks offline and confined. For a Node project that is the macOS sandbox on your Mac (see Lane 1); for Ensemble's own checkout it is disposable Docker containers that are non-root, read-only and resource-bounded, with images never pulled.
5. Shows the results, a unified diff and the full proposed file in Workspace.

Progress and results stay with their brief if you switch projects and come back, until the folder changes or you start fresh.

If both checks pass, **Apply change** asks for separate confirmation, then replaces that one file with exactly the tested bytes. For a Node project (lane 1) it then commits that file, and only that file, to the project's git history as Ensemble, with the brief's title as the subject (`engineer: Print a greeting`), so the next change builds on it; the dialog says so before anything is written. Nothing else is staged or committed, hooks never run, and nothing is pushed. If the commit fails the file is still written and Workspace says so. For Ensemble's own checkout (lane 2) Apply stages and commits nothing.

Apply refuses when HEAD has moved, the target file has staged or working changes (for example a change applied earlier that was never committed: commit or discard it first), the folder was replaced, or the path is unsafe. Run the Engineer again after reviewing the project. Receipts are single-use, tied to the window and gone at restart. The write is an atomic rename, which reduces but cannot remove the risk of racing an external change, so avoid editing the project during Apply.

The Engineer accepts two project shapes, called lanes.

### Lane 1: a Node project without dependencies

This is the lane an empty folder lands in, because the starter project Ensemble creates there fits it.

| Requirement | Detail |
|---|---|
| Tracked files | Up to 200 text files at a committed repository root, including `package.json`. Images and similar binary files are left out of the checks. |
| `package.json` | Defines a `test` script, and a `build` script if there is something to build; no dependency or workspace fields, because the checks run offline |
| Editable file | One committed `.js`, `.mjs` or `.cjs` file directly inside `src/`. With more than one, a **Target file** menu appears. |
| Checks | On the whole committed project with the one file replaced, in this order: **lint** (every script under `src/` and the tests must parse, then `npm run lint` and `npm run typecheck` if the project defines them), **build** (`npm run build` if defined), **test** (`npm test`). A failed check skips the ones after it. |
| How it edits | A target of 80 lines or fewer is rewritten whole. A longer one is parsed, and the model replaces up to three of its functions, classes, constants or its `module.exports`; everything else in the file is kept byte for byte. |
| Attempts | Up to three. When a check fails, or a reply cannot be used, the model is shown its attempt, what went wrong and what the check printed, and tries again. Workspace shows the last attempt and how many it took. |
| Sent to the model | The brief, the target file, up to two test files directly inside `test/` or `tests/`, and `package.json` |
| Runs in | The macOS sandbox (`sandbox-exec`), using the Node that runs Ensemble: nothing to install, and no Docker. A check cannot use the network, can write only inside its own temporary copy of the project, cannot read the contents of your home folder, `/Volumes` or other temporary files, and is stopped after 60 seconds. This is weaker than a container: there is no memory limit and no separate user, and the system and Node installation stay readable. `npm` inside it runs only a script from `package.json`, so a project's scripts cannot install anything. |

The Engineer replaces one existing file. It cannot yet add a file, change a test, or edit a file outside `src/`. Because a project here has no dependencies, ESLint and TypeScript are not available to it: the lint step is a syntax check unless the project brings its own `lint` or `typecheck` script. When a folder does not fit, **Implement this** is disabled and Workspace says why.

<details>
<summary><strong>Try it with a disposable example</strong></summary>

Create a synthetic repository whose test fails:

```sh
example_dir=$(mktemp -d "${TMPDIR:-/tmp}/ensemble-example.XXXXXXXX")
printf 'Example project: %s\n' "$example_dir"
cd "$example_dir"
mkdir src test
git init
printf '%s\n' '{"name":"ensemble-example","version":"1.0.0","scripts":{"build":"node --check src/index.js","test":"node test/index.js"}}' > package.json
printf '%s\n' "module.exports = () => 'Hello';" > src/index.js
printf '%s\n' "const assert = require('node:assert/strict'); assert.equal(require('../src/index.js')(), 'Hello, world');" > test/index.js
git add package.json src/index.js test/index.js
git -c user.name=Example -c user.email=example@example.invalid commit -m 'Synthetic example'
```

Choose the printed path as the Live PM folder and ask:

> Change the exported function in src/index.js to return 'Hello, world' so the existing test passes.

Open the brief, review it, and select **Implement this**.

</details>

### Lane 2: Ensemble itself

Ensemble can propose changes to its own interface. Launch it from its repository root and choose that same root as the folder. A **Target file** menu appears with the editable renderer files:

`src/main.tsx` · `src/ProjectPanel.tsx` · `src/WorkspacePanel.tsx` · `src/Layout.tsx` · `src/Navigation.tsx` · `src/style.css`

The brief and the committed target file go to the local model. A disposable committed snapshot is then built and smoke tested in a browser, each in its own offline container.

Prepare the check image once:

```sh
npm run prepare:renderer
```

This needs a local Docker daemon and the already-cached `mcr.microsoft.com/playwright:v1.65.1-noble` image. Preparation downloads the locked public npm dependencies with lifecycle scripts and the Electron binary download disabled. Its build context holds only the package manifests, the Dockerfile and the smoke harness, never application source. Checks themselves download nothing.

Things to know:

- **Commit first.** The lane sees only commits. Build configuration and tooling in the checkout must match HEAD byte-for-byte, so it will not run with uncommitted changes to those files, and it never tests uncommitted source.
- **Re-run preparation** after changing `package.json`, `package-lock.json` or anything in `scripts/`. Those files determine the image tag.
- **The smoke test is general, not feature-specific.** It exercises the scripted Bookmark sorting conversation and its continuity. It does not cover Electron integration, the live model or the change you asked for.
- **Rebuild to see an applied change.** A running app does not hot reload; run `npm start` again.

## Develop and test

```sh
npm run typecheck           # renderer and main-process TypeScript
npm run build               # typecheck, bundle the renderer, compile the main process
npm run test:smoke          # the scripted workspace flow in real Electron
npm run test:project        # the projects module, folder setup, folder choose and drop, then saved state across restarts
npm run test:live           # the local model adapter, file outlines, the PM's code context, then Live PM with an in-memory model
npm run test:engineer       # the Engineer pipeline, both lanes, Apply, IPC and UI
npm run test:outside        # the MCP server on its own, then an agent operating the real window
npm run test:renderer-lane  # the Ensemble lane against real Docker
```

- No test contacts Ollama, needs credentials or uses private data. Model replies are substituted in-process.
- Every Electron test runs with its own temporary user data directory, so tests never read or overwrite your saved projects.
- `test:engineer` needs no Docker: the Node lane's checks run in the macOS sandbox. Only `test:renderer-lane` needs the Docker daemon.
- `test:renderer-lane` reads committed HEAD, so commit first, and needs the prepared image.

Contributors and coding agents should read [AGENTS.md](AGENTS.md) for the code layout, the invariants that must not be relaxed, and the traps.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Live PM shows an error and **Retry** | Ollama is not running, or `qwen3.5:4b` is not installed. Check with `ollama list`. |
| The message box will not send | The project has no folder yet. Choose one. |
| **Implement this** is disabled | The project has no folder yet. |
| No **Implement this** at all | The open brief is a scripted sample. Only briefs written by the local PM can be implemented. |
| **Implement this** is disabled and Workspace says the Engineer cannot work in this folder | The folder's last commit has no source file directly inside `src/`. |
| The run fails with a message instead of results | The folder fits neither lane, something in it looks like a secret, or, for Ensemble's own checkout, Docker or the required image is missing. Images are never pulled for you. A stopped Docker is reported as such, not as a failed check. |
| The Ensemble lane refuses to run | There are uncommitted changes to build configuration or tooling, or the check image is stale. Commit, then run `npm run prepare:renderer`. |
| **Apply change** is refused | The project changed since the run. Review it and run the Engineer again. |
| An applied change is not visible | The app does not hot reload. Run `npm start` again. |

## Further reading

- [PRODUCT.md](PRODUCT.md): the job Ensemble is for, and how we will know it is worth building further.
- [AGENTS.md](AGENTS.md): the guide for working on the code.
- [CONTEXT.md](CONTEXT.md): the glossary. What project, brief, folder, Workspace and the rest mean.
- [SLICES.md](SLICES.md): the original walking-skeleton plan, kept for history.
