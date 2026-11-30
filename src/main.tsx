import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  Layers2,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import "./style.css";
import { Workspace } from "./Workspace";
import { ProposalPicker, type Proposal } from "./ProposalPicker";
import { Canvas, type Brief, type EngineerResult, type EngineerState, type Project } from "./Canvas";

type Message = {
  id: number;
  role: "you" | "pm";
  text: string;
  briefId?: string;
};
type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  draft: string;
  selectedBriefId: string | null;
  briefs: Brief[];
  busy?: boolean;
  error?: string;
  project?: Project;
  projectError?: string;
};

type PMReply = { kind: "question"; text: string } | { kind: "brief"; text: string; title: string; changes: string; staysSame: string; checks: string };
declare global {
  interface Window {
    localEngineer: { run: (request: { folder: string; brief: string; targetPath: string }) => Promise<EngineerResult | null>; apply: (token: string) => Promise<{ applied: boolean }> };
    localPM: { ask: (turns: { role: "user" | "assistant"; content: string }[]) => Promise<PMReply> };
    projectFolder: { choose: () => Promise<Project | null>; drop: (file: File) => Promise<Project> };
    systemClipboard: { writeText: (text: string) => Promise<void> };
  }
}

const initialConversations: Conversation[] = [
  { id: "live", title: "Live PM", messages: [], draft: "", selectedBriefId: null, briefs: [] },
  {
    id: "bookmarks",
    title: "Bookmark sorting",
    messages: [],
    draft: "",
    selectedBriefId: null,
    briefs: [{
      id: "bookmark-brief",
      title: "Sort bookmarks",
      outcome: "Make bookmarks easier to find.",
      scope:
        "Add a title A–Z sort option. Keep newest first as the default and preserve search and filters.",
      check:
        "Verify both sort orders and confirm search and filters still work.",
    }],
  },
  {
    id: "notes",
    title: "Notes search",
    messages: [],
    draft: "",
    selectedBriefId: null,
    briefs: [{
      id: "notes-brief",
      title: "Search notes",
      outcome: "Help people find a note quickly.",
      scope:
        "Add a text search for note titles. Keep existing notes and their order unchanged.",
      check:
        "Verify matching titles appear and clearing the search restores the list.",
    }],
  },
];

const scriptedReply =
  "Here is a sample scope brief to explore in Canvas. It is scripted, not based on your request.";

function Navigation({
  conversations,
  activeId,
  onSelect,
  proposals,
  selectedProposal,
  onSelectProposal,
  onCloseProposal,
}: {
  conversations: Conversation[];
  activeId: string;
  onSelect: (id: string) => void;
  proposals: Proposal[];
  selectedProposal: string | null;
  onSelectProposal: (key: string) => void;
  onCloseProposal: (key: string) => void;
}) {
  return (
    <aside className="navigation" aria-label="Navigation">
      <div className="brand">
        <span className="brand-mark">
          <Layers2 size={18} strokeWidth={2.2} />
        </span>
        <span>ensemble</span>
      </div>
      <ProposalPicker proposals={proposals} selected={selectedProposal} onSelect={onSelectProposal} onClose={onCloseProposal} />
      <div className="nav-section">
        <div className="section-label">WORKSPACE</div>
        <div className="nav-item active">
          <MessageSquare size={16} aria-hidden="true" />
          <span>Conversations</span>
          <span className="nav-count">{conversations.length}</span>
        </div>
      </div>
      <nav
        className="nav-section conversations"
        aria-label="Conversations"
      >
        <div className="section-label">RECENT</div>
        {conversations.map((conversation) => (
          <button
            type="button"
            className="conversation-choice"
            aria-current={conversation.id === activeId ? "page" : undefined}
            onClick={() => onSelect(conversation.id)}
            key={conversation.id}
          >
            <span className="conversation-dot" aria-hidden="true" />
            <span>{conversation.title}</span>
          </button>
        ))}
      </nav>
      <div className="nav-footer">
        <span className="profile-avatar">Y</span>
        <span>
          <strong>Your workspace</strong>
          <small>Local session</small>
        </span>
      </div>
    </aside>
  );
}

function Chat({
  conversation,
  onDraftChange,
  onSend,
  onOpenBrief,
  onRetry,
  onStartFresh,
  onChooseFolder,
  onClearFolder,
}: {
  conversation: Conversation;
  onDraftChange: (draft: string) => void;
  onSend: () => void;
  onOpenBrief: (id: string) => void;
  onRetry: () => void;
  onStartFresh: () => void;
  onChooseFolder: () => void;
  onClearFolder: () => void;
}) {
  const timeline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (timeline.current)
      timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [conversation.id, conversation.messages.length]);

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
    <main className="chat" aria-labelledby="chat-title">
      <header className="chat-header">
        <div>
          <div className="eyebrow">CONVERSATION</div>
          <h1 id="chat-title">{conversation.title}</h1>
        </div>
        <div className="chat-header-actions">
          <span className="status">
            <span /> {conversation.id === "live" ? "Local Ollama · qwen3.5:4b" : "Scripted sample"}
          </span>
          {conversation.id === "live" && <button type="button" className="start-fresh" disabled={conversation.busy} onClick={onStartFresh}>Start fresh</button>}
        </div>
      </header>
      <div className="project-bar" role="group" aria-label="Active project">
        <div><strong title={conversation.project?.name}>{conversation.project?.name ?? "No project folder"}</strong>
          {conversation.project && <span className="project-path" title={conversation.project.path}>{conversation.project.path}</span>}
        </div>
        <button type="button" onClick={onChooseFolder}>{conversation.project ? "Replace folder" : "Choose folder"}</button>
        {conversation.project && <button type="button" onClick={onClearFolder}>Clear folder</button>}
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
                {message.role === "you" ? "Y" : <Sparkles size={15} />}
              </div>
              <div className="message-content">
                <div className="message-heading">
                  <strong>{message.role === "you" ? "You" : "PM"}</strong>
                  {message.role === "pm" && <span>{conversation.id === "live" ? "Local model" : "Scripted reply"}</span>}
                </div>
                <p>{message.text}</p>
                {message.briefId && (
                  <button
                    className="open-brief"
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
          {conversation.error && <div role="alert"><p>{conversation.error}</p><button type="button" onClick={onRetry}>Retry</button></div>}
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
              <span>Start with an idea, big or small</span>
              <button
                type="submit"
                disabled={!conversation.draft.trim() || conversation.busy || !!conversation.error}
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

function App() {
  const [conversations, setConversations] = useState(initialConversations);
  const [activeId, setActiveId] = useState(initialConversations[0].id);
  const [selectedProposal, setSelectedProposal] = useState<string | null>(null);
  const [dismissedProposals, setDismissedProposals] = useState<string[]>([]);
  const [openedLiveBriefs, setOpenedLiveBriefs] = useState<string[]>([]);
  const active = conversations.find(
    (conversation) => conversation.id === activeId,
  )!;

  const proposals = conversations.flatMap((conversation) =>
    conversation.briefs.filter((brief) => !brief.live || (conversation.id === activeId && openedLiveBriefs.includes(brief.id)))
      .map((brief) => ({ key: `${conversation.id}:${brief.id}`, label: `${brief.live ? "Proposal" : "Sample proposal"}: ${brief.title}`, brief }))
  ).filter((proposal) => !dismissedProposals.includes(proposal.key));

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
  const [canvasEpoch, setCanvasEpoch] = useState(0);
  const [engineerStates, setEngineerStates] = useState<Record<string, EngineerState>>({});

  function invalidateProject(id: string) {
    if (id === "live") setCanvasEpoch((epoch) => epoch + 1);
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

  function updateLive(update: (conversation: Conversation) => Conversation) {
    setConversations((previous) => previous.map((c) => c.id === "live" ? update(c) : c));
  }

  async function requestLive(messages: Message[], briefs: Brief[]) {
    if (inFlight.current) return;
    inFlight.current = true;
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
      updateLive((c) => ({ ...c, busy: false, error: "Local PM could not respond. Check Ollama and qwen3.5:4b, then retry." }));
    } finally { inFlight.current = false; }
  }

  function sendMessage() {
    const text = active.draft.trim();
    if (!text || active.busy || active.error) return;
    const messages: Message[] = [...active.messages, { id: active.messages.length, role: "you", text }];
    if (active.id === "live") {
      updateLive((c) => ({ ...c, draft: "", messages }));
      void requestLive(messages, active.briefs);
    } else {
      updateActive((c) => ({ ...c, draft: "", messages: [...messages, { id: messages.length, role: "pm", text: scriptedReply, briefId: c.briefs[0].id }] }));
    }
  }

  const shownBrief = proposals.find((proposal) => proposal.key === selectedProposal)?.brief ?? active.briefs.find((brief) => brief.id === active.selectedBriefId);
  // Engineer progress belongs to one brief, folder and live session; changing any of them starts clean.
  const engineerKey = `${shownBrief?.id}:${active.project?.path ?? ""}:${canvasEpoch}`;

  return (
    <>
    {dragging && <div className="drop-feedback" role="status">Drop one folder to select it for this conversation</div>}
    <Workspace
      panels={{
        Navigation: (
          <Navigation
            conversations={conversations}
            activeId={activeId}
            onSelect={(id) => { setSelectedProposal(null); setActiveId(id); }}
            proposals={proposals}
            selectedProposal={selectedProposal}
            onSelectProposal={setSelectedProposal}
            onCloseProposal={(key) => { setDismissedProposals((current) => [...current, key]); setSelectedProposal((current) => current === key ? null : current); }}
          />
        ),
        Chat: (
          <Chat
            conversation={active}
            onDraftChange={(draft) =>
              updateActive((conversation) => ({ ...conversation, draft }))
            }
            onSend={sendMessage}
            onRetry={() => void requestLive(active.messages, active.briefs)}
            onChooseFolder={() => void selectProject(active.id)}
            onClearFolder={() => { invalidateProject(active.id); updateActive((c) => ({ ...c, project: undefined, projectError: undefined })); }}
            onStartFresh={() => {
              if (inFlight.current) return;
              if ((active.messages.length > 0 || active.briefs.length > 0 || active.draft.trim() || active.project) &&
                  !window.confirm("Start fresh? This will clear the live conversation, brief, draft and folder.")) return;
              invalidateProject("live");
              setSelectedProposal(null);
              setOpenedLiveBriefs([]);
              setDismissedProposals((current) => current.filter((key) => !key.startsWith("live:")));
              updateLive((c) => ({ ...c, messages: [], briefs: [], draft: "", selectedBriefId: null, error: undefined, project: undefined, projectError: undefined }));
            }}
            onOpenBrief={(id) => {
              setSelectedProposal(null);
              if (active.id === "live") setOpenedLiveBriefs((current) => current.includes(id) ? current : [...current, id]);
              updateActive((conversation) => ({ ...conversation, selectedBriefId: id }));
            }}
          />
        ),
        Canvas: (
          <Canvas
            key={`${activeId}:${selectedProposal ?? active.selectedBriefId}:${active.project?.path ?? ""}:${canvasEpoch}`}
            brief={shownBrief}
            folder={active.id === "live" ? active.project : undefined}
            engineer={engineerStates[engineerKey]}
            onEngineer={(state) => setEngineerStates((previous) => ({ ...previous, [engineerKey]: state }))}
          />
        ),
      }}
    />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
