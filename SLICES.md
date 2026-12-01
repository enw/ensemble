# Ensemble — Walking skeleton slices

**Status:** Delivered, and kept for history. All three slices are built and the app has since moved past them: it now has a live PM, saved projects and an experimental Engineer. For what the app does today, read [README.md](README.md); for the product intent, [PRODUCT.md](PRODUCT.md).

Two names have changed since this was written: the right-hand panel, called Canvas below, is now **Workspace**, and conversations are now **projects**.

The plan as written stopped at the walking skeleton: no live model, repo tools, real approvals, or Engineer runs.

## 1. Launch and take one turn

**Build:** A real Electron window with Navigation, Chat, and Canvas in a fixed left/center/right layout. Navigation shows one sample conversation. Chat has a timeline and composer. Submitting a non-empty message appends it and a clearly labeled scripted PM reply. Leave Canvas empty with a useful hint.

**Demo:** Launch from one documented command, type a request, and see both messages in the timeline. The app makes no model calls and needs no credentials.

## 2. Follow the reply into Canvas

**Build:** Attach a sample scope brief to the scripted reply. Clicking **Open brief** displays it in Canvas without leaving the conversation. Add a second sample conversation in Navigation. Each conversation retains its own messages and selected artifact when you switch away and back.

**Demo:** Ask for a change, open the brief, switch conversations, and return to the same chat and brief. The second conversation doesn't show the first one's artifact.

## 3. Move the workspace around the work

**Build:** Make the three areas resizable and repositionable in the same window. Start with left/center/right reorder and divider resize; provide explicit move controls so drag isn't required and a **Reset layout** action. Preserve the active conversation, draft text, and open brief while moving panels. Keep this in memory for the skeleton; add layout persistence only if useful in the first trial.

**Demo:** With a brief open and a half-written message in the composer, move Chat next to Canvas on the other side, resize a divider, and reset. Nothing closes or gets cleared. Free-floating placement and detachable windows are deferred unless the initial review says they're what we need to test.

## Technical defaults

- **Electron + TypeScript, React renderer, Vite.** One window. Keep desktop concerns in the main process (window creation and lifecycle); keep the workspace, state, and scripted reply in the renderer. No IPC until a slice needs an OS capability. Use context isolation and sandboxing; no Node access in the renderer and no remote content.
- **Separate layout from conversation state.** The workspace owns area order and widths; the conversation state owns messages, drafts, and artifact selection. A message references its brief by ID. Moving an area changes layout, not the underlying conversation. No database, state framework, or general docking engine for this pass.
- **Validate the runnable app.** Typecheck each slice and run its manual demo in Electron. Once Slice 3 lands, keep one smoke test for the whole path: send → open brief → switch away and back → move an area → verify the draft and brief survive. Use the same interaction for the first user review.

## After the skeleton

Test the workspace before wiring a provider. The next product slice replaces the scripted turn with real PM scope clarification and a reviewable brief. Approval and the Engineer handoff follow separately so the core job can be tested before adding code execution.
