import React, { useLayoutEffect, useRef } from "react";
import { ArrowUp, Sparkles, X } from "lucide-react";
import { useCommands, type Reversal } from "./commands";
import { Markdown } from "./Markdown";
import type { Conversation } from "./conversations";

/** One project's conversation with the PM: its folder bar, messages, queued messages and composer. */
export function Chat({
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
  onStartFresh: () => Reversal | void;
  onChooseFolder: () => Promise<Reversal | void>;
  onClearFolder: () => Reversal | void;
  onUnqueue: (index: number) => void;
  /** The local PM answers one request at a time, across every project. */
  pmBusy: boolean;
}) {
  const timeline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (timeline.current)
      timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [conversation.id, conversation.messages.length, conversation.queued?.length]);

  const openable = conversation.messages.flatMap((message) => conversation.briefs.some((brief) => brief.id === message.briefId) ? [message.briefId!] : []);
  const { run } = useCommands("chat", [
    { id: "message.send", group: "Project", title: "Send message", shortcut: "⏎", disabled: !conversation.draft.trim() || !!conversation.error, run: onSend },
    { id: "message.retry", group: "Project", title: "Retry the PM", hidden: !conversation.error, disabled: !conversation.error || pmBusy, run: onRetry },
    { id: "project.fresh", group: "Project", title: `Start fresh: ${conversation.title}`, hidden: conversation.sample, disabled: conversation.sample || conversation.busy, run: onStartFresh },
    { id: "folder.choose", group: "Folder", title: conversation.project ? "Replace folder" : "Choose folder", run: onChooseFolder },
    { id: "folder.clear", group: "Folder", title: "Clear folder", hidden: !conversation.project, disabled: !conversation.project, run: onClearFolder },
    ...(conversation.queued ?? []).map((text, index) => ({ id: `queue.remove:${index}`, group: "Project", title: `Remove queued message: ${text.slice(0, 40)}`, run: () => onUnqueue(index) })),
    // Navigation lists every brief in the palette already.
    ...openable.map((id) => ({ id: `brief.open:${id}`, group: "Briefs", title: "Open brief", hidden: true, run: () => onOpenBrief(id) })),
  ]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run("message.send");
  }
  /** Return alone sends; Return with any modifier keeps the textarea's own behavior. */
  function sendOnReturn(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    run("message.send");
  }
  return (
    <main className="chat" aria-label={`Project ${conversation.title}`}>
      <div className="project-bar" role="group" aria-label="Folder">
        <button
          type="button"
          className="btn icon folder-button"
          aria-label={conversation.project ? "Replace folder" : "Choose folder"}
          title={conversation.project ? "Replace this project's folder" : "Choose a folder for this project, or drop one anywhere"}
          onClick={() => run("folder.choose")}
        >
          <span aria-hidden="true">{conversation.project ? "📂" : "📁"}</span>
        </button>
        <div className={conversation.project ? "folder-name" : "folder-name empty"}>
          <strong title={conversation.project?.name}>{conversation.project?.name ?? "No folder"}</strong>
          {conversation.project && <span className="project-path" title={conversation.project.path}>{conversation.project.path}</span>}
        </div>
        {conversation.project && <button type="button" className="btn icon folder-clear" aria-label="Clear folder" title="Clear folder" onClick={() => run("folder.clear")}><X size={13} aria-hidden="true" /></button>}
        <span className="status">
          <span /> {conversation.sample ? "Scripted sample" : "Local Ollama · qwen3.5:4b"}
        </span>
        {!conversation.sample && <button type="button" className="btn quiet" disabled={conversation.busy} onClick={() => run("project.fresh")}>Start fresh</button>}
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
                    onClick={() => run(`brief.open:${message.briefId}`)}
                  >
                    Open brief
                  </button>
                )}
              </div>
            </article>
          ))}
          {conversation.busy && <p role="status">Local PM is thinking…</p>}
          {conversation.error && <div role="alert"><p>{conversation.error}</p><button type="button" className="btn" disabled={pmBusy} onClick={() => run("message.retry")}>Retry</button></div>}
          {conversation.queued && conversation.queued.length > 0 && <ul className="queued" aria-label="Queued messages">
            {conversation.queued.map((text, index) => <li key={index}>
              <div>
                <small>{conversation.busy ? "Queued · steers the PM after its current reply" : "Queued · sent when the PM is free"}</small>
                <Markdown text={text} />
              </div>
              <button type="button" className="btn icon quiet" aria-label="Remove queued message" title="Remove queued message" onClick={() => run(`queue.remove:${index}`)}><X size={13} aria-hidden="true" /></button>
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
