import { useState } from "react";
import { FileText, Plus, Trash2 } from "lucide-react";
import { useCommands, type Reversal } from "./commands";
import { maxTitle, projectTitle, type Conversation } from "./conversations";

/** The list of projects, each with its briefs nested beneath it. Projects are added, renamed and deleted here. */
export function Navigation({ conversations, activeId, onSelect, onOpenBrief, onDeleteBrief, onAdd, onRename, onDelete }: {
  conversations: Conversation[];
  activeId: string;
  onSelect: (id: string) => void;
  onOpenBrief: (projectId: string, briefId: string) => void;
  onDeleteBrief: (projectId: string, briefId: string) => Reversal | void;
  /** Adds a project and opens it. */
  onAdd: () => { id: string; reversal: Reversal };
  onRename: (id: string, title: string) => Reversal | void;
  onDelete: (id: string) => Reversal | void;
}) {
  const [renaming, setRenaming] = useState<{ id: string; title: string }>();
  /** Keep the typed name if it is usable; otherwise the project keeps the name it had. */
  function finishRenaming() {
    const title = renaming && projectTitle(renaming.title);
    const project = conversations.find((conversation) => conversation.id === renaming?.id);
    if (renaming && project && title) execute({ id: "project.rename", group: "Projects", title: `Rename project: ${project.title} to ${title}`, run: () => onRename(renaming.id, title) });
    setRenaming(undefined);
  }
  const { run, execute } = useCommands("navigation", [
    { id: "project.add", group: "Projects", title: "Add project", run: () => { const { id, reversal } = onAdd(); setRenaming({ id, title: "" }); return reversal; } },
    ...conversations.flatMap((conversation) => [
      { id: `project.open:${conversation.id}`, group: "Projects", title: `Open project: ${conversation.title}`, disabled: conversation.id === activeId, run: () => onSelect(conversation.id) },
      { id: `project.rename:${conversation.id}`, group: "Projects", title: `Rename project: ${conversation.title}`, run: () => { onSelect(conversation.id); setRenaming({ id: conversation.id, title: conversation.title }); } },
      { id: `project.delete:${conversation.id}`, group: "Projects", title: `Delete project: ${conversation.title}`, disabled: conversations.length < 2 || conversation.busy, run: () => onDelete(conversation.id) },
      ...conversation.briefs.flatMap((brief) => [
        { id: `brief.open:${conversation.id}:${brief.id}`, group: "Briefs", title: `Open brief: ${brief.title} (${conversation.title})`, run: () => onOpenBrief(conversation.id, brief.id) },
        { id: `brief.delete:${conversation.id}:${brief.id}`, group: "Briefs", title: `Delete brief: ${brief.title} (${conversation.title})`, hidden: !brief.live, disabled: !brief.live, run: () => onDeleteBrief(conversation.id, brief.id) },
      ]),
    ]),
  ]);
  return (
    <aside className="navigation" aria-label="Navigation">
      <nav className="nav-section conversations" aria-label="Projects">
        <div className="section-label">
          <span>PROJECTS</span>
          <button type="button" className="btn icon quiet" aria-label="Add project" title="Add project" onClick={() => run("project.add")}>
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        {conversations.map((conversation) => (
          <div key={conversation.id}>
            <div className="project-row">
              {renaming?.id === conversation.id ? (
                <input
                  className="project-rename"
                  aria-label="Project name"
                  autoFocus
                  maxLength={maxTitle}
                  placeholder={conversation.title}
                  value={renaming.title}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => setRenaming({ id: conversation.id, title: event.target.value })}
                  onBlur={finishRenaming}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") finishRenaming();
                    if (event.key === "Escape") setRenaming(undefined);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="conversation-choice"
                  aria-current={conversation.id === activeId ? "page" : undefined}
                  title={conversation.id === activeId ? "Rename this project" : undefined}
                  onClick={() => run(`project.${conversation.id === activeId ? "rename" : "open"}:${conversation.id}`)}
                >
                  <span className="conversation-dot" aria-hidden="true" />
                  <span>{conversation.title}</span>
                </button>
              )}
              {/* The project's name is in the tooltip, not the label, so a project is still the only button called by its name. */}
              <button
                type="button"
                className="btn icon project-delete"
                aria-label="Delete project"
                title={conversations.length < 2 ? "The last project cannot be deleted" : conversation.busy ? "Wait for the PM to finish" : `Delete ${conversation.title}`}
                disabled={conversations.length < 2 || conversation.busy}
                onClick={() => run(`project.delete:${conversation.id}`)}
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
            {conversation.briefs.length > 0 && <ul className="project-briefs" aria-label={`${conversation.title} briefs`}>
              {conversation.briefs.map((brief) => <li key={brief.id} className="project-row">
                <button
                  type="button"
                  className="brief-choice"
                  aria-label={`Brief: ${brief.title}`}
                  aria-pressed={conversation.id === activeId && conversation.selectedBriefId === brief.id && !conversation.openDocument}
                  onClick={() => run(`brief.open:${conversation.id}:${brief.id}`)}
                >
                  <FileText size={13} aria-hidden="true" />
                  <span>{brief.title}</span>
                </button>
                {brief.live && <button type="button" className="btn icon project-delete" aria-label="Delete brief" title={`Delete ${brief.title}`} onClick={() => run(`brief.delete:${conversation.id}:${brief.id}`)}>
                  <Trash2 size={12} aria-hidden="true" />
                </button>}
              </li>)}
            </ul>}
          </div>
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
