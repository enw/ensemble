import React, { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  Layers2,
  MessageSquare,
  PanelRight,
  Sparkles,
} from "lucide-react";
import "./style.css";
import { Workspace } from "./Workspace";

type Message = {
  id: number;
  role: "you" | "pm";
  text: string;
  briefId?: string;
};
type Brief = {
  id: string;
  title: string;
  outcome: string;
  scope: string;
  check: string;
};
type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  draft: string;
  selectedBriefId: string | null;
  brief: Brief;
};

const initialConversations: Conversation[] = [
  {
    id: "bookmarks",
    title: "Bookmark sorting",
    messages: [],
    draft: "",
    selectedBriefId: null,
    brief: {
      id: "bookmark-brief",
      title: "Sort bookmarks",
      outcome: "Make bookmarks easier to find.",
      scope:
        "Add a title A–Z sort option. Keep newest first as the default and preserve search and filters.",
      check:
        "Verify both sort orders and confirm search and filters still work.",
    },
  },
  {
    id: "notes",
    title: "Notes search",
    messages: [],
    draft: "",
    selectedBriefId: null,
    brief: {
      id: "notes-brief",
      title: "Search notes",
      outcome: "Help people find a note quickly.",
      scope:
        "Add a text search for note titles. Keep existing notes and their order unchanged.",
      check:
        "Verify matching titles appear and clearing the search restores the list.",
    },
  },
];

const scriptedReply =
  "Here is a sample scope brief to explore in Canvas. It is scripted, not based on your request.";

function Navigation({
  conversations,
  activeId,
  onSelect,
}: {
  conversations: Conversation[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <aside className="navigation" aria-label="Navigation">
      <div className="brand">
        <span className="brand-mark">
          <Layers2 size={18} strokeWidth={2.2} />
        </span>
        <span>ensemble</span>
      </div>
      <div className="workspace-picker">
        <span className="workspace-avatar">E</span>
        <span>
          <strong>My workspace</strong>
          <small>Personal workspace</small>
        </span>
      </div>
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
        aria-label="Sample conversations"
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
}: {
  conversation: Conversation;
  onDraftChange: (draft: string) => void;
  onSend: () => void;
  onOpenBrief: (id: string) => void;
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
  return (
    <main className="chat" aria-labelledby="chat-title">
      <header className="chat-header">
        <div>
          <div className="eyebrow">CONVERSATION</div>
          <h1 id="chat-title">{conversation.title}</h1>
        </div>
        <span className="status">
          <span /> Scripted session
        </span>
      </header>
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
                  {message.role === "pm" && <span>Scripted reply</span>}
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
        </div>
        <div className="composer-wrap">
          <form className="composer" onSubmit={submit}>
            <label htmlFor="message">Your message</label>
            <textarea
              id="message"
              rows={3}
              placeholder="Describe what you’d like to work on…"
              value={conversation.draft}
              onChange={(event) => onDraftChange(event.target.value)}
            />
            <div className="composer-bottom">
              <span>Start with an idea, big or small</span>
              <button
                type="submit"
                disabled={!conversation.draft.trim()}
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

function Canvas({ brief }: { brief: Brief | undefined }) {
  return (
    <aside className="canvas" aria-labelledby="canvas-title">
      <header className="canvas-header">
        <div>
          <div className="eyebrow">WORKSPACE</div>
          <h2 id="canvas-title">Canvas</h2>
        </div>
        <PanelRight size={17} aria-hidden="true" />
      </header>
      {brief ? (
        <div className="canvas-brief">
          <div className="eyebrow">SAMPLE SCOPE BRIEF</div>
          <h3>{brief.title}</h3>
          <h4>Outcome</h4>
          <p>{brief.outcome}</p>
          <h4>Scope</h4>
          <p>{brief.scope}</p>
          <h4>How to check</h4>
          <p>{brief.check}</p>
        </div>
      ) : (
        <div className="canvas-empty">
          <div className="canvas-icon">
            <Layers2 size={21} />
          </div>
          <h3>Space for the details</h3>
          <p>
            Send a message, then open the sample brief from the scripted reply.
          </p>
          <span>NOTHING HERE YET</span>
        </div>
      )}
      <div className="canvas-footer">A little room to think.</div>
    </aside>
  );
}

function App() {
  const [conversations, setConversations] = useState(initialConversations);
  const [activeId, setActiveId] = useState(initialConversations[0].id);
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

  function sendMessage() {
    updateActive((conversation) => {
      const text = conversation.draft.trim();
      if (!text) return conversation;
      return {
        ...conversation,
        draft: "",
        messages: [
          ...conversation.messages,
          { id: conversation.messages.length, role: "you", text },
          {
            id: conversation.messages.length + 1,
            role: "pm",
            text: scriptedReply,
            briefId: conversation.brief.id,
          },
        ],
      };
    });
  }

  return (
    <Workspace
      panels={{
        Navigation: (
          <Navigation
            conversations={conversations}
            activeId={activeId}
            onSelect={setActiveId}
          />
        ),
        Chat: (
          <Chat
            conversation={active}
            onDraftChange={(draft) =>
              updateActive((conversation) => ({ ...conversation, draft }))
            }
            onSend={sendMessage}
            onOpenBrief={(id) =>
              updateActive((conversation) => ({
                ...conversation,
                selectedBriefId: id,
              }))
            }
          />
        ),
        Canvas: (
          <Canvas
            brief={
              active.selectedBriefId === active.brief.id
                ? active.brief
                : undefined
            }
          />
        ),
      }}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
