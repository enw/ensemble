# Ensemble

A local Electron workspace for shaping an idea into a scope. **Live PM** uses the locally installed Ollama model `qwen3.5:4b` at `127.0.0.1:11434`; it has no repository, tool, Engineer, credential, or private-file access. Its draft is based only on the conversation, not repository inspection. The other two conversations are explicitly scripted samples and do not reflect your request. No approvals or work execution are performed. Conversation and layout state last only for the current session.

## Run

Requires Node.js, npm, a running local Ollama, and the installed `qwen3.5:4b` model. Install dependencies and launch:

```sh
npm install
npm start
```

Live PM is selected initially. Send a request to receive a targeted question or a draft brief; open any draft revision in Canvas and continue chatting. Use **Start fresh** to clear the Live PM conversation and draft after confirmation. If the local model fails, check Ollama and the model, then use **Retry**. Input is limited to 4,000 characters; only the most recent 19 messages are sent. Requests have a two-minute deadline, bounded output, and one request at a time. The app uses a fixed numeric loopback HTTP endpoint without proxy or redirect support; it has no provider configuration.

Select **Bookmark sorting** or **Notes search** to try scripted replies. Switch conversations to retain each one's messages, draft and selected brief. Use panel arrow buttons to move areas, drag dividers or use their arrow keys to resize, and **Reset layout** to restore the original layout.

## Check

```sh
npm run typecheck
npm run build
npm run test:smoke
npm run test:live
```

The scripted smoke test launches Electron and exercises the sample workflow. The live IPC test injects a deterministic transport into the test Electron process: it does not contact or change Ollama. Neither test needs credentials or private data.
