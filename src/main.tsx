import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  Monitor,
  Moon,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import "./style.css";
import { Workspace } from "./Workspace";
import { Navigation } from "./Navigation";
import { Markdown } from "./Markdown";
import { newProject, pmFailure, restore, snapshot, withQueued, type Conversation, type Message, type SavedWorkspace, type Theme } from "./conversations";
import { Canvas, type Brief, type EngineerResult, type EngineerState, type Project } from "./Canvas";

type PMReply = { kind: "question"; text: string } | { kind: "brief"; text: string; title: string; changes: string; staysSame: string; checks: string };
declare global {
  interface Window {
    localEngineer: { run: (request: { folder: string; brief: string; targetPath: string }) => Promise<EngineerResult | null>; apply: (token: string) => Promise<{ applied: boolean }> };
    localPM: { ask: (turns: { role: "user" | "assistant"; content: string }[]) => Promise<PMReply> };
    projectFolder: { choose: () => Promise<Project | null>; drop: (file: File) => Promise<Project> };
    systemClipboard: { writeText: (text: string) => Promise<void> };
    /** Absent when the renderer runs outside Electron, as in the container smoke check. */
    workspaceState?: { load: () => Promise<unknown>; save: (state: object) => Promise<void> };
  }
}

/** The theme button steps through these in order: follow the system, then light, then dark. */
const themes: Record<Theme | "system", { name: string; icon: React.ReactNode; next: Theme | undefined }> = {
  system: { name: "System", icon: <Monitor size={13} aria-hidden="true" />, next: "light" },
  light: { name: "Light", icon: <Sun size={13} aria-hidden="true" />, next: "dark" },
  dark: { name: "Dark", icon: <Moon size={13} aria-hidden="true" />, next: undefined },
};

const scriptedReply =
  "Here is a sample scope brief to explore in Workspace. It is scripted, not based on your request.";

function Chat({
  conversation,
  onDraftChange,
  onSend,
  onOpenBrief,
  onRetry,
  onStartFresh,
  onChooseFolder,
  onClearFolder,
  onUnqueue,
  pmBusy,
}: {
  conversation: Conversation;
  onDraftChange: (draft: string) => void;
  onSend: () => void;
  onOpenBrief: (id: string) => void;
  onRetry: () => void;
  onStartFresh: () => void;
  onChooseFolder: () => void;
  onClearFolder: () => void;
  onUnqueue: (index: number) => void;
  /** The local PM answers one request at a time, across every project. */
  pmBusy: boolean;
}) {
  const timeline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (timeline.current)
      timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [conversation.id, conversation.messages.length, conversation.queued?.length]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSend();
  }
  /** Return alone sends; Return with any modifier keeps the textarea's own behavior. */
  function sendOnReturn(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onSend();
  }
  return (
    <main className="chat" aria-label={`Project ${conversation.title}`}>
      <div className="project-bar" role="group" aria-label="Folder">
        <button
          type="button"
          className="btn icon folder-button"
          aria-label={conversation.project ? "Replace folder" : "Choose folder"}
          title={conversation.project ? "Replace this project's folder" : "Choose a folder for this project, or drop one anywhere"}
          onClick={onChooseFolder}
        >
          <span aria-hidden="true">{conversation.project ? "📂" : "📁"}</span>
        </button>
        <div className={conversation.project ? "folder-name" : "folder-name empty"}>
          <strong title={conversation.project?.name}>{conversation.project?.name ?? "No folder"}</strong>
          {conversation.project && <span className="project-path" title={conversation.project.path}>{conversation.project.path}</span>}
        </div>
        {conversation.project && <button type="button" className="btn icon folder-clear" aria-label="Clear folder" title="Clear folder" onClick={onClearFolder}><X size={13} aria-hidden="true" /></button>}
        <span className="status">
          <span /> {conversation.sample ? "Scripted sample" : "Local Ollama · qwen3.5:4b"}
        </span>
        {!conversation.sample && <button type="button" className="btn quiet" disabled={conversation.busy} onClick={onStartFresh}>Start fresh</button>}
        {conversation.projectError && <span role="alert">{conversation.projectError}</span>}
      </div>
      <div className="chat-body">
        <div
          ref={timeline}
          className="timeline"
          aria-live="polite"
          aria-label="Conversation messages"
        >
          <div className="welcome">
            <div className="welcome-icon">
              <Sparkles size={20} />
            </div>
            <div className="welcome-kicker">YOUR THINKING PARTNER</div>
            <h2>Let’s make the idea clear.</h2>
            <p>
              Bring the rough idea. Together, we’ll shape a clear scope before
              any work begins.
            </p>
          </div>
          {conversation.messages.map((message) => (
            <article className="message" key={message.id}>
              <div className={`message-avatar ${message.role}`}>
                {message.role === "you" ? "Y" : "PM"}
              </div>
              <div className="message-content">
                <div className="message-heading">
                  <strong>{message.role === "you" ? "You" : "PM"}</strong>
                  {message.role === "pm" && <span>{conversation.sample ? "Scripted reply" : "Local model"}</span>}
                </div>
                <Markdown text={message.text} />
                {conversation.briefs.some((brief) => brief.id === message.briefId) && (
                  <button
                    className="btn open-brief"
                    type="button"
                    onClick={() => onOpenBrief(message.briefId!)}
                  >
                    Open brief
                  </button>
                )}
              </div>
            </article>
          ))}
          {conversation.busy && <p role="status">Local PM is thinking…</p>}
          {conversation.error && <div role="alert"><p>{conversation.error}</p><button type="button" className="btn" disabled={pmBusy} onClick={onRetry}>Retry</button></div>}
          {conversation.queued && conversation.queued.length > 0 && <ul className="queued" aria-label="Queued messages">
            {conversation.queued.map((text, index) => <li key={index}>
              <div>
                <small>{conversation.busy ? "Queued · steers the PM after its current reply" : "Queued · sent when the PM is free"}</small>
                <Markdown text={text} />
              </div>
              <button type="button" className="btn icon quiet" aria-label="Remove queued message" title="Remove queued message" onClick={() => onUnqueue(index)}><X size={13} aria-hidden="true" /></button>
            </li>)}
          </ul>}
        </div>
        <div className="composer-wrap">
          <form className="composer" onSubmit={submit}>
            <label htmlFor="message">Your message</label>
            <textarea
              id="message"
              rows={3}
              maxLength={4000}
              placeholder="Describe what you’d like to work on…"
              value={conversation.draft}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={sendOnReturn}
            />
            <div className="composer-bottom">
              <span>{conversation.sample || !pmBusy ? "Start with an idea, big or small" : conversation.busy ? "Send now to steer the PM after its current reply" : "The PM is busy elsewhere; send now and it will answer next"}</span>
              <button
                type="submit"
                className="btn primary icon"
                disabled={!conversation.draft.trim() || !!conversation.error}
                aria-label="Send message"
              >
                <ArrowUp size={18} />
              </button>
            </div>
          </form>
          <p className="composer-note">
            A quiet place to think things through.
          </p>
        </div>
      </div>
    </main>
  );
}

function App({ saved }: { saved: SavedWorkspace }) {
  const [conversations, setConversations] = useState(saved.conversations);
  const [activeId, setActiveId] = useState(saved.activeId);
  const [theme, setTheme] = useState(saved.theme);
  // Light or dark as chosen; with nothing chosen, whatever the system is set to, including when that changes.
  useEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => { document.documentElement.dataset.theme = theme ?? (system.matches ? "dark" : "light"); };
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [theme]);
  // Save shortly after any change so the workspace is there after a restart.
  useEffect(() => {
    const timer = setTimeout(() => void window.workspaceState?.save(snapshot({ conversations, activeId, theme })).catch(() => {}), 250);
    return () => clearTimeout(timer);
  }, [conversations, activeId, theme]);
  const active = conversations.find(
    (conversation) => conversation.id === activeId,
  )!;

  function updateActive(update: (conversation: Conversation) => Conversation) {
    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === activeId ? update(conversation) : conversation,
      ),
    );
  }

  const inFlight = useRef(false);
  const projectOperations = useRef<Record<string, number>>({});
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const [dragging, setDragging] = useState(false);
  const [epochs, setEpochs] = useState<Record<string, number>>({});
  const [engineerStates, setEngineerStates] = useState<Record<string, EngineerState>>({});

  function invalidateProject(id: string) {
    setEpochs((previous) => ({ ...previous, [id]: (previous[id] ?? 0) + 1 }));
    projectOperations.current[id] = (projectOperations.current[id] ?? 0) + 1;
    return projectOperations.current[id];
  }

  async function selectProject(id: string, file?: File) {
    const operation = invalidateProject(id);
    try {
      const project = file ? await window.projectFolder.drop(file) : await window.projectFolder.choose();
      if (projectOperations.current[id] !== operation) return;
      setConversations((previous) => previous.map((c) => c.id === id ? { ...c, ...(project ? { project } : {}), projectError: undefined } : c));
    } catch {
      if (projectOperations.current[id] !== operation) return;
      setConversations((previous) => previous.map((c) => c.id === id ? { ...c, projectError: "Please choose one existing folder, not a file." } : c));
    }
  }

  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const enter = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); depth++; setDragging(true); };
    const over = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"; };
    const leave = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); if (--depth <= 0) { depth = 0; setDragging(false); } };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); depth = 0; setDragging(false);
      const id = activeIdRef.current;
      const files = event.dataTransfer?.files;
      if (!files || files.length !== 1) {
        invalidateProject(id);
        setConversations((previous) => previous.map((c) => c.id === id ? { ...c, projectError: "Drop exactly one folder." } : c));
      } else void selectProject(id, files[0]);
    };
    const cancel = () => { depth = 0; setDragging(false); };
    window.addEventListener("dragenter", enter); window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave); window.addEventListener("drop", drop); window.addEventListener("dragend", cancel); window.addEventListener("blur", cancel);
    return () => { window.removeEventListener("dragenter", enter); window.removeEventListener("dragover", over); window.removeEventListener("dragleave", leave); window.removeEventListener("drop", drop); window.removeEventListener("dragend", cancel); window.removeEventListener("blur", cancel); };
  }, []);

  function updateProject(id: string, update: (conversation: Conversation) => Conversation) {
    setConversations((previous) => previous.map((c) => c.id === id ? update(c) : c));
  }

  async function requestLive(id: string, messages: Message[], briefs: Brief[]) {
    if (inFlight.current) return;
    inFlight.current = true;
    const updateLive = (update: (conversation: Conversation) => Conversation) => updateProject(id, update);
    updateLive((c) => ({ ...c, busy: true, error: undefined }));
    // Keep complete recent turns only, and include prior brief content in the model's context.
    const turns = messages.slice(-19).map((message) => {
      const brief = briefs.find((b) => b.id === message.briefId);
      const content = brief ? `${message.text}\nChanges: ${brief.scope}\nStays same: ${brief.staysSame}\nChecks: ${brief.check}` : message.text;
      return { role: message.role === "you" ? "user" as const : "assistant" as const, content: content.slice(0, 4000) };
    });
    try {
      const reply = await window.localPM.ask(turns);
      updateLive((c) => {
        const id = `live-${c.messages.length}`;
        const brief = reply.kind === "brief" ? { id, title: reply.title, outcome: "", scope: reply.changes, staysSame: reply.staysSame, check: reply.checks, live: true } : undefined;
        return { ...c, busy: false, briefs: brief ? [...c.briefs, brief] : c.briefs, messages: [...c.messages, { id: c.messages.length, role: "pm", text: reply.text, briefId: brief?.id }] };
      });
    } catch {
      updateLive((c) => ({ ...c, busy: false, error: pmFailure }));
    } finally { inFlight.current = false; }
  }

  function sendMessage() {
    const text = active.draft.trim();
    if (!text || active.error) return;
    // The PM takes one request at a time. A message sent meanwhile waits and steers it once the current reply is in.
    if (!active.sample && inFlight.current) return updateActive((c) => ({ ...c, draft: "", queued: [...(c.queued ?? []), text] }));
    const messages: Message[] = [...active.messages, { id: active.messages.length, role: "you", text }];
    if (!active.sample) {
      updateActive((c) => ({ ...c, draft: "", messages }));
      void requestLive(active.id, messages, active.briefs);
    } else {
      updateActive((c) => ({ ...c, draft: "", messages: [...messages, { id: messages.length, role: "pm", text: scriptedReply, briefId: c.briefs[0].id }] }));
    }
  }

  // When the PM is free, hand it the next project with queued messages.
  useEffect(() => {
    if (inFlight.current) return;
    const next = conversations.find((c) => !c.sample && !c.error && c.queued?.length);
    if (!next) return;
    const messages = withQueued(next.messages, next.queued);
    updateProject(next.id, (c) => ({ ...c, queued: undefined, messages }));
    void requestLive(next.id, messages, next.briefs);
  }, [conversations]);

  function deleteBrief(projectId: string, briefId: string) {
    const brief = conversations.find((c) => c.id === projectId)?.briefs.find((b) => b.id === briefId);
    if (!brief?.live || !window.confirm(`Delete the brief “${brief.title}”? The conversation that led to it is kept.`)) return;
    updateProject(projectId, (c) => ({ ...c, briefs: c.briefs.filter((b) => b.id !== briefId), selectedBriefId: c.selectedBriefId === briefId ? null : c.selectedBriefId }));
  }

  const shownBrief = active.briefs.find((brief) => brief.id === active.selectedBriefId);
  const canvasEpoch = epochs[active.id] ?? 0;
  // Engineer progress belongs to one project's brief, folder and session; changing any of them starts clean.
  const engineerKey = `${active.id}:${shownBrief?.id}:${active.project?.path ?? ""}:${canvasEpoch}`;

  return (
    <>
    {dragging && <div className="drop-feedback" role="status">Drop one folder to select it for this project</div>}
    <Workspace
      actions={
        <button type="button" className="btn quiet" aria-label={`Theme: ${themes[theme ?? "system"].name}`} title={`Theme: ${themes[theme ?? "system"].name}. Select for ${themes[themes[theme ?? "system"].next ?? "system"].name}.`} onClick={() => setTheme(themes[theme ?? "system"].next)}>
          {themes[theme ?? "system"].icon} {themes[theme ?? "system"].name}
        </button>
      }
      titles={{ Chat: `Project - ${active.title}` }}
      panels={{
        Navigation: (
          <Navigation
            conversations={conversations}
            activeId={activeId}
            onSelect={setActiveId}
            onAdd={() => {
              const project = newProject();
              setConversations((previous) => [...previous, project]);
              setActiveId(project.id);
              return project.id;
            }}
            onDeleteBrief={deleteBrief}
            onRename={(id, title) => updateProject(id, (c) => ({ ...c, title }))}
            onDelete={(id) => {
              const index = conversations.findIndex((c) => c.id === id);
              const project = conversations[index];
              if (!project || project.busy || conversations.length < 2) return;
              if (!window.confirm(`Delete “${project.title}”? Its conversation and briefs will be removed. Files in its folder are not touched.`)) return;
              invalidateProject(id);
              if (id === activeId) setActiveId((conversations[index + 1] ?? conversations[index - 1]).id);
              setConversations((previous) => previous.filter((c) => c.id !== id));
            }}
            onOpenBrief={(projectId, briefId) => {
              setActiveId(projectId);
              setConversations((previous) => previous.map((c) => c.id === projectId ? { ...c, selectedBriefId: briefId, openDocument: undefined } : c));
            }}
          />
        ),
        Chat: (
          <Chat
            conversation={active}
            onDraftChange={(draft) =>
              updateActive((conversation) => ({ ...conversation, draft }))
            }
            onSend={sendMessage}
            onRetry={() => void requestLive(active.id, active.messages, active.briefs)}
            pmBusy={conversations.some((c) => c.busy)}
            onUnqueue={(index) => updateActive((c) => ({ ...c, queued: c.queued?.filter((_, i) => i !== index) }))}
            onChooseFolder={() => void selectProject(active.id)}
            onClearFolder={() => { invalidateProject(active.id); updateActive((c) => ({ ...c, project: undefined, projectError: undefined })); }}
            onStartFresh={() => {
              if (active.busy) return;
              if ((active.messages.length > 0 || active.briefs.length > 0 || active.draft.trim() || active.project) &&
                  !window.confirm("Start fresh? This will clear this project's conversation, briefs, draft and folder.")) return;
              invalidateProject(active.id);
              updateActive((c) => ({ ...c, messages: [], briefs: [], queued: undefined, draft: "", selectedBriefId: null, error: undefined, project: undefined, projectError: undefined }));
            }}
            onOpenBrief={(id) => updateActive((conversation) => ({ ...conversation, selectedBriefId: id, openDocument: undefined }))}
          />
        ),
        Workspace: (
          <Canvas
            key={`${activeId}:${active.selectedBriefId}:${active.project?.path ?? ""}:${canvasEpoch}`}
            brief={shownBrief}
            onDeleteBrief={(id) => deleteBrief(active.id, id)}
            briefs={active.briefs}
            onOpenBrief={(id) => updateActive((conversation) => ({ ...conversation, selectedBriefId: id }))}
            onShowBriefs={() => updateActive((conversation) => ({ ...conversation, selectedBriefId: null, openDocument: undefined }))}
            openDocument={active.openDocument}
            onOpenDocument={(openDocument) => updateActive((conversation) => ({ ...conversation, openDocument }))}
            folder={active.sample ? undefined : active.project}
            engineer={engineerStates[engineerKey]}
            onEngineer={(state) => setEngineerStates((previous) => ({ ...previous, [engineerKey]: state }))}
          />
        ),
      }}
    />
    </>
  );
}

void (window.workspaceState?.load() ?? Promise.resolve(null)).catch(() => null).then((value) => {
  createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App saved={restore(value)} />
    </React.StrictMode>,
  );
});
