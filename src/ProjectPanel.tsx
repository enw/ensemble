import React, { useLayoutEffect, useRef } from "react";
import { ArrowUp, X } from "lucide-react";
import { useCommands, type Command, type Reversal } from "./commands";
import { Markdown } from "./Markdown";
import { needsFolder, type Project } from "./projects";
import type { Run } from "./activity";
import { suggestions, withSuggestion } from "./suggestions";

/** One project's conversation with the PM: its folder bar, messages, queued messages and composer. */
export function ProjectPanel({
  project,
  onDraftChange,
  onSend,
  onOpenBrief,
  onRetry,
  onStartFresh,
  onChooseFolder,
  onClearFolder,
  onUnqueue,
  pmBusy,
  engineerRun,
}: {
  project: Project;
  onDraftChange: (draft: string) => void;
  onSend: (text?: string) => void;
  onOpenBrief: (id: string) => void;
  onRetry: () => void;
  onStartFresh: () => Reversal | void;
  onChooseFolder: () => Promise<Reversal | void>;
  onClearFolder: () => Reversal | void;
  onUnqueue: (index: number) => void;
  /** The local PM answers one request at a time, across every project. */
  pmBusy: boolean;
  /** The Engineer's progress on the open brief, which decides the first suggested next step. */
  engineerRun?: Run;
}) {
  const timeline = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (timeline.current)
      timeline.current.scrollTop = timeline.current.scrollHeight;
  }, [project.id, project.messages.length, project.queued?.length]);

  const input = useRef<HTMLTextAreaElement>(null);
  const next = suggestions(project, engineerRun);
  /** A suggestion's words go into the message box for the user to finish and send; nothing is sent by taking one. */
  function suggest(text: string) {
    onDraftChange(withSuggestion(project.draft, text));
    input.current?.focus();
  }
  const noFolder = needsFolder(project);
  const openable = project.messages.flatMap((message) => project.briefs.some((brief) => brief.id === message.briefId) ? [message.briefId!] : []);
  const commands: Command[] = [
    { id: "message.send", group: "Project", title: "Send message", shortcut: "⏎", input: "The message to send to this project's PM.", disabled: !!project.error || noFolder, run: (text) => onSend(text) },
    { id: "message.retry", group: "Project", title: "Retry the PM", hidden: !project.error, disabled: !project.error || pmBusy, run: onRetry },
    { id: "project.fresh", group: "Project", title: `Start fresh: ${project.title}`, hidden: project.sample, disabled: project.sample || project.busy, run: onStartFresh },
    { id: "folder.choose", group: "Folder", title: project.folder ? "Replace folder" : "Choose folder", run: onChooseFolder },
    { id: "folder.clear", group: "Folder", title: "Clear folder", hidden: !project.folder, disabled: !project.folder, run: onClearFolder },
    ...(project.queued ?? []).map((text, index) => ({ id: `queue.remove:${index}`, group: "Project", title: `Remove queued message: ${text.slice(0, 40)}`, run: () => onUnqueue(index) })),
    ...next.flatMap((suggestion, index) => "draft" in suggestion ? [{ id: `suggestion:${index}`, group: "Next steps", title: `Suggested: ${suggestion.label}`, run: () => suggest(suggestion.draft) }] : []),
    // Navigation lists every brief in the palette already.
    ...openable.map((id) => ({ id: `brief.open:${id}`, group: "Briefs", title: "Open brief", hidden: true, run: () => onOpenBrief(id) })),
  ];
  const { run } = useCommands("chat", commands);
  /** A suggestion runs a command: one of its own for words to type, or one the window already offers. */
  const commandFor = (index: number) => { const suggestion = next[index]; return "draft" in suggestion ? `suggestion:${index}` : suggestion.command; };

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
    <main className="project-panel" aria-label={`Project ${project.title}`}>
      <div className="folder-bar" role="group" aria-label="Folder">
        <button
          type="button"
          className="btn icon folder-button"
          aria-label={project.folder ? "Replace folder" : "Choose folder"}
          title={project.folder ? "Replace this project's folder" : "Choose a folder for this project, or drop one anywhere"}
          onClick={() => run("folder.choose")}
        >
          <span aria-hidden="true">{project.folder ? "📂" : "📁"}</span>
        </button>
        <div className={project.folder ? "folder-name" : "folder-name empty"}>
          <strong title={project.folder?.name}>{project.folder?.name ?? "No folder"}</strong>
          {project.folder && <span className="folder-path" title={project.folder.path}>{project.folder.path}</span>}
        </div>
        {project.folder && <button type="button" className="btn icon folder-clear" aria-label="Clear folder" title="Clear folder" onClick={() => run("folder.clear")}><X size={13} aria-hidden="true" /></button>}
        <span className="status">
          <span /> {project.sample ? "Scripted sample" : "Local Ollama · qwen3.5:4b"}
        </span>
        {!project.sample && <button type="button" className="btn quiet" disabled={project.busy} onClick={() => run("project.fresh")}>Start fresh</button>}
        {project.folderError && <span role="alert">{project.folderError}</span>}
      </div>
      <div className="conversation-area">
        <div
          ref={timeline}
          className="timeline"
          aria-live="polite"
          aria-label="Conversation messages"
        >
          <div className="welcome">
            <div className="welcome-kicker">YOUR THINKING PARTNER</div>
            <h2>Let’s make the idea clear.</h2>
            <p>
              Bring the rough idea. Together, we’ll shape a clear scope before
              any work begins.
            </p>
          </div>
          {project.messages.map((message) => (
            <article className="message" key={message.id}>
              <div className={`message-avatar ${message.role}`}>
                {message.role === "you" ? "Y" : "PM"}
              </div>
              <div className="message-content">
                <div className="message-heading">
                  <strong>{message.role === "you" ? "You" : "PM"}</strong>
                  {message.role === "pm" && <span>{project.sample ? "Scripted reply" : "Local model"}</span>}
                </div>
                <Markdown text={message.text} />
                {project.briefs.some((brief) => brief.id === message.briefId) && (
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
          {project.busy && <p role="status">Local PM is thinking…</p>}
          {project.error && <div role="alert"><p>{project.error}</p><button type="button" className="btn" disabled={pmBusy} onClick={() => run("message.retry")}>Retry</button></div>}
          {project.queued && project.queued.length > 0 && <ul className="queued" aria-label="Queued messages">
            {project.queued.map((text, index) => <li key={index}>
              <div>
                <small>{project.busy ? "Queued · steers the PM after its current reply" : "Queued · sent when the PM is free"}</small>
                <Markdown text={text} />
              </div>
              <button type="button" className="btn icon quiet" aria-label="Remove queued message" title="Remove queued message" onClick={() => run(`queue.remove:${index}`)}><X size={13} aria-hidden="true" /></button>
            </li>)}
          </ul>}
        </div>
        <div className="composer-wrap">
          <div className="suggestions" role="group" aria-label="Suggested next steps">
            {next.map((suggestion, index) => (
              <button
                key={index}
                type="button"
                className="btn"
                title={"draft" in suggestion ? `Start your message with “${suggestion.draft.trim()}”` : undefined}
                disabled={commands.find((command) => command.id === commandFor(index))?.disabled}
                onClick={() => run(commandFor(index))}
              >
                {suggestion.label}
              </button>
            ))}
          </div>
          <form className="composer" onSubmit={submit}>
            <label htmlFor="message">Your message</label>
            <textarea
              id="message"
              ref={input}
              rows={3}
              maxLength={4000}
              placeholder={noFolder ? "Choose a folder first, then describe what you’d like to work on…" : "Describe what you’d like to work on…"}
              value={project.draft}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={sendOnReturn}
            />
            <div className="composer-bottom">
              <span>{noFolder ? "This project needs a folder: an empty one or existing code" : project.sample || !pmBusy ? "Start with an idea, big or small" : project.busy ? "Send now to steer the PM after its current reply" : "The PM is busy elsewhere; send now and it will answer next"}</span>
              <button
                type="submit"
                className="btn primary icon"
                disabled={!project.draft.trim() || !!project.error || noFolder}
                aria-label="Send message"
              >
                <ArrowUp size={18} />
              </button>
            </div>
          </form>
        </div>
      </div>
    </main>
  );
}
