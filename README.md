# Ensemble

A local Electron workspace for shaping an idea into a scope. **Live PM** uses the locally installed Ollama model `qwen3.5:4b` at `127.0.0.1:11434`; its draft is based only on the conversation, not repository inspection. An experimental Engineer can propose and check a replacement after native confirmation, subject to the restrictions below. The other two conversations are explicitly scripted samples and do not reflect your request. Conversation and layout state last only for the current session.

## Run

Requires Node.js, npm, a running local Ollama, and the installed `qwen3.5:4b` model. Install dependencies and launch:

```sh
npm install
npm start
```

Live PM is selected initially. Press Return or the send button to send a request and receive a targeted question or a draft brief; Return with Shift or another modifier does not send; open any draft revision in Workspace and continue chatting. Use **Start fresh** to clear the Live PM conversation and draft after confirmation. If the local model fails, check Ollama and the model, then use **Retry**. Input is limited to 4,000 characters; only the most recent 19 messages are sent. Requests have a two-minute deadline, bounded output, and one request at a time. The app uses a fixed numeric loopback HTTP endpoint without proxy or redirect support; it has no provider configuration.

Each project can have its own folder: choose a folder with **Choose folder**, or drop exactly one folder anywhere in the window. Its name and path appear in Chat, truncated when needed with the full text available by hovering or selecting it; use **Replace folder** or **Clear folder** to change it. A canceled choice leaves the current folder unchanged. **Start fresh** also clears the Live PM folder. Folder selection only validates the directory; it does not itself read its contents, and neither the name nor path is added to model requests. A confirmed Engineer run reads the committed candidate files as described below. The folder is remembered with its conversation; one that no longer exists at the next launch is dropped.

The workspace is saved automatically and restored at the next launch: each conversation's messages, unsent draft, Live PM briefs, open brief and folder, and which conversation was open. It is kept in one plain JSON file, `workspace.json`, in the app's user data directory, readable only by your user account; it is not encrypted and never leaves the machine. **Start fresh** removes the Live PM conversation from it. Engineer runs, results and Apply receipts are not saved, so run Engineer again after a restart. A PM request interrupted by closing the app can be retried.

Select **Bookmark sorting** or **Notes search** to try scripted replies. Each project's briefs are listed beneath it in Navigation: the two sample briefs can be explored without Ollama, and every Live PM draft appears under Live PM as it is written. Selecting a brief opens its project with that brief in Workspace. Workspace has a **Briefs** tab listing the project's briefs, where one opens from the list and **All briefs** returns to it, and a tab for each project document (Data model, Design system, Architecture and Glossary); the document tabs are placeholders with no content yet. **Copy brief** under any brief in Workspace puts its text on the system clipboard; nothing else reads or writes the clipboard. **Start fresh** removes the Live PM briefs. Switch conversations to retain each one's messages, draft, folder and selected brief. Engineer progress and results for a brief also survive leaving it and coming back, until its folder changes or you start fresh. Use panel arrow buttons to move areas, drag dividers or use their arrow keys to resize, and **Reset layout** to restore the original layout.

## Check

```sh
npm run typecheck
npm run build
npm run test:smoke
npm run test:project
npm run test:live
npm run test:engineer
npm run test:renderer-lane
```

`test:renderer-lane` runs the self-repository lane against committed HEAD with a mocked model response and real Docker; it needs the prepared renderer image described below.

## Renderer validation preparation

For the opt-in, self-repository renderer checker, run `npm run prepare:renderer` on a machine with a local Docker daemon and the already-cached `mcr.microsoft.com/playwright:v1.65.1-noble` image. Preparation downloads locked public npm dependencies, with lifecycle scripts and the Electron binary download disabled. It sends only package manifests, the Dockerfile and the trusted smoke harness in a temporary build context, never application source. Docker is configured not to pull the base image. Re-run preparation after changing either manifest, the Dockerfile, preparation script or smoke harness; these determine the image tag. The checker does not download dependencies or images.

For the self-repository lane, launch Ensemble from its repository root, select that same root as the folder, open a Live PM brief, choose a renderer target and select **Implement this**. The native confirmation describes the disclosure. The brief and committed target file are sent to local Ollama; a disposable committed snapshot is built and smoke tested offline. Only the listed renderer files are editable. All required Electron modules and renderer tooling must be committed; trusted build configuration and tooling in the running checkout must match HEAD byte-for-byte. Therefore the lane cannot run until these new files are committed, and it does not test uncommitted source changes. Prepare the image again if its metadata inputs change. Build and browser smoke run in separate offline, non-root containers, each copying the read-only snapshot into temporary storage. The smoke exercises the scripted Bookmark sorting conversation and continuity, not Electron integration, live models or feature-specific behavior. This is not a general untrusted-repository validator.

## Experimental Engineer

Open a Live PM brief, choose a folder, and select **Implement this**. A native confirmation identifies the folder, target and brief and asks for consent before the run. For the self-repository lane, see above. For the separate three-file lane below, the brief and committed `src/index.js` and `test/index.js` are sent to local Ollama and the project's build and test scripts execute in Docker. Review the project and scripts before consenting. The PM itself does not inspect the repository.

Outside the self-repository lane, the Engineer accepts only a committed repository root containing exactly three regular tracked files: `package.json`, `src/index.js`, and `test/index.js`. The package must have no dependency or workspace fields and must define build and test scripts. It uses the committed snapshot, not uncommitted edits, and proposes a replacement for `src/index.js` without modifying the original repository. Docker checks use read-only input and separate disposable non-root workspaces; the test runs only if the build passes. Results, a unified diff and the full proposed replacement appear in Workspace. Only after both checks pass, **Apply change** asks for separate native confirmation identifying the project and file; it replaces only `src/index.js` with the tested bytes, without staging or committing. Cancellation is retryable. A changed HEAD, staged or working source, replaced project or unsafe source path prevents applying; run Engineer again after reviewing the project. Receipts are session-only, window-bound and single-use. Checks and an atomic same-directory rename reduce risk but cannot prevent all races with concurrent external changes; avoid editing the project during Apply. A running local Docker daemon and the already-present `node:26-bookworm-slim` image are required; the app does not pull the image. This is a narrow experiment, not a general implementation or approval workflow.

To try the narrow workflow, create a disposable synthetic repository (the three files below are the only tracked files):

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

The existing test initially fails. Select the printed project path in Ensemble and ask Live PM: “Change the exported function in src/index.js to return 'Hello, world' so the existing test passes.” Open its brief, review it and use **Implement this**. This example has no dependencies; the local model and Docker image requirements above still apply.

`test:engineer` uses synthetic fixtures and a mocked model response; its Docker checks require the same local daemon and image.

The scripted smoke test launches Electron and exercises the sample workflow. The project test uses synthetic temporary folders and a mocked native chooser. The live IPC test substitutes a deterministic in-memory model inside the test Electron process: it does not contact or change Ollama. Every Electron test runs with its own temporary user data directory, so tests never read or overwrite your saved workspace. Neither test needs credentials or private data.
