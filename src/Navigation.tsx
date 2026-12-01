import { useState } from "react";
import { FileText, Plus, Trash2 } from "lucide-react";
import { useCommands, type Reversal } from "./commands";
import { maxTitle, projectTitle, type Project } from "./projects";

/** The list of projects, each with its briefs nested beneath it. Projects are added, renamed and deleted here. */
export function Navigation({ projects, openId, onSelect, onOpenBrief, onDeleteBrief, onAdd, onRename, onDelete }: {
  projects: Project[];
  openId: string;
  onSelect: (id: string) => void;
  onOpenBrief: (projectId: string, briefId: string) => void;
  onDeleteBrief: (projectId: string, briefId: string) => Reversal | void;
  /** Adds a project and opens it. */
  onAdd: () => { id: string; reversal: Reversal | void };
  onRename: (id: string, title: string) => Reversal | void;
  onDelete: (id: string) => Reversal | void;
}) {
  const [renaming, setRenaming] = useState<{ id: string; title: string }>();
  /** Keep the typed name if it is usable; otherwise the project keeps the name it had. */
  function finishRenaming() {
    const title = renaming && projectTitle(renaming.title);
    const renamed = projects.find((project) => project.id === renaming?.id);
    if (renaming && renamed && title) execute({ id: "project.rename", group: "Projects", title: `Rename project: ${renamed.title} to ${title}`, run: () => onRename(renaming.id, title) });
    setRenaming(undefined);
  }
  const { run, execute } = useCommands("navigation", [
    { id: "project.add", group: "Projects", title: "Add project", input: "A name for the new project.", run: (name?: string) => { const { id, reversal } = onAdd(); if (name) onRename(id, name); else setRenaming({ id, title: "" }); return reversal; } },
    ...projects.flatMap((project) => [
      { id: `project.open:${project.id}`, group: "Projects", title: `Open project: ${project.title}`, disabled: project.id === openId, run: () => onSelect(project.id) },
      { id: `project.rename:${project.id}`, group: "Projects", title: `Rename project: ${project.title}`, input: "The new name.", run: (name?: string) => { if (name) return onRename(project.id, name); onSelect(project.id); setRenaming({ id: project.id, title: project.title }); } },
      { id: `project.delete:${project.id}`, group: "Projects", title: `Delete project: ${project.title}`, disabled: projects.length < 2 || project.busy, run: () => onDelete(project.id) },
      ...project.briefs.flatMap((brief) => [
        { id: `brief.open:${project.id}:${brief.id}`, group: "Briefs", title: `Open brief: ${brief.title} (${project.title})`, run: () => onOpenBrief(project.id, brief.id) },
        { id: `brief.delete:${project.id}:${brief.id}`, group: "Briefs", title: `Delete brief: ${brief.title} (${project.title})`, hidden: brief.sample, disabled: brief.sample, run: () => onDeleteBrief(project.id, brief.id) },
      ]),
    ]),
  ]);
  return (
    <aside className="navigation" aria-label="Navigation">
      <nav className="project-list" aria-label="Projects">
        <div className="section-label">
          <span>PROJECTS</span>
          <button type="button" className="btn icon quiet" aria-label="Add project" title="Add project" onClick={() => run("project.add")}>
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>
        {projects.map((project) => (
          <div key={project.id}>
            <div className="nav-row">
              {renaming?.id === project.id ? (
                <input
                  className="project-rename"
                  aria-label="Project name"
                  autoFocus
                  maxLength={maxTitle}
                  placeholder={project.title}
                  value={renaming.title}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => setRenaming({ id: project.id, title: event.target.value })}
                  onBlur={finishRenaming}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") finishRenaming();
                    if (event.key === "Escape") setRenaming(undefined);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="project-choice"
                  aria-current={project.id === openId ? "page" : undefined}
                  title={project.id === openId ? "Rename this project" : undefined}
                  onClick={() => run(`project.${project.id === openId ? "rename" : "open"}:${project.id}`)}
                >
                  <span className="project-dot" aria-hidden="true" />
                  <span>{project.title}</span>
                </button>
              )}
              {/* The project's name is in the tooltip, not the label, so a project is still the only button called by its name. */}
              <button
                type="button"
                className="btn icon row-delete"
                aria-label="Delete project"
                title={projects.length < 2 ? "The last project cannot be deleted" : project.busy ? "Wait for the PM to finish" : `Delete ${project.title}`}
                disabled={projects.length < 2 || project.busy}
                onClick={() => run(`project.delete:${project.id}`)}
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
            {project.briefs.length > 0 && <ul className="project-briefs" aria-label={`${project.title} briefs`}>
              {project.briefs.map((brief) => <li key={brief.id} className="nav-row">
                <button
                  type="button"
                  className="brief-choice"
                  aria-label={`Brief: ${brief.title}`}
                  aria-pressed={project.id === openId && project.openBriefId === brief.id && !project.openDocument}
                  onClick={() => run(`brief.open:${project.id}:${brief.id}`)}
                >
                  <FileText size={13} aria-hidden="true" />
                  <span>{brief.title}</span>
                </button>
                {!brief.sample && <button type="button" className="btn icon row-delete" aria-label="Delete brief" title={`Delete ${brief.title}`} onClick={() => run(`brief.delete:${project.id}:${brief.id}`)}>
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
