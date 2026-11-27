# Ensemble

A local Electron walking skeleton for shaping an idea into a clear scope. The PM replies and briefs are scripted samples; they do not reflect your request. The app makes no model calls, reads no repositories, and needs no credentials. Conversation state lasts for the current session only.

## Run

Requires Node.js and npm. Install dependencies from the public npm registry, then launch:

```sh
npm install
npm start
```

Choose a sample conversation, type a message and send it. Select **Open brief** in the scripted PM reply to show its sample scope brief in Canvas. Switch to the other conversation and back: each retains its own messages, draft and selected brief, and does not show the other conversation’s brief.

For the workspace trial, leave a draft and brief open, then use the arrow buttons on each panel to move it left or right. Drag a divider, or focus it and use the left and right arrow keys to resize. **Reset layout** restores the original order and widths without clearing the conversation. Layout and conversation state are in memory only.

## Check

```sh
npm run typecheck
npm run build
npm run test:smoke
```

The smoke test builds and launches the bundled Electron app, exercises the local scripted workflow, and closes it. It uses no credentials, external browser download, or private data.
