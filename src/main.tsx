import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Monitor, Moon, Sun } from "lucide-react";
import "./style.css";
import { Layout } from "./Layout";
import { Navigation } from "./Navigation";
import { ProjectPanel } from "./ProjectPanel";
import { StatusDashboard } from "./StatusDashboard";
import { activity, overview, projectDetail, type Run } from "./activity";
import { CommandProvider, confirmed, useCommands, type Reversal } from "./commands";
import { useOutsideControl } from "./outside";
import { apply, needsFolder, newProject, nextQueued, pmTurns, restore, snapshot, type Change, type Folder, type PMReply, type Projects, type SavedState, type Theme } from "./projects";
import { WorkspacePanel, type EngineerResult, type EngineerState } from "./WorkspacePanel";

declare global {
  interface Window {
    localEngineer: { run: (request: { folder: string; brief: string; targetPath: string }) => Promise<EngineerResult | null>; apply: (token: string) => Promise<{ applied: boolean; committed?: boolean }> };
    localPM: { ask: (turns: { role: "user" | "assistant"; content: string }[], folder: string | null) => Promise<PMReply> };
    projectFolder: { choose: () => Promise<Folder | null>; drop: (file: File) => Promise<Folder | null> };
    systemClipboard: { writeText: (text: string) => Promise<void> };
    /** Absent when the renderer runs outside Electron, as in the container smoke check. */
    savedState?: { load: () => Promise<unknown>; save: (state: object) => Promise<void> };
  }
}

/** The theme button steps through these in order: follow the system, then light, then dark. */
const themes: Record<Theme | "system", { name: string; icon: React.ReactNode; next: Theme | undefined }> = {
  system: { name: "System", icon: <Monitor size={13} aria-hidden="true" />, next: "light" },
  light: { name: "Light", icon: <Sun size={13} aria-hidden="true" />, next: "dark" },
  dark: { name: "Dark", icon: <Moon size={13} aria-hidden="true" />, next: undefined },
};

/**
 * Wires the three panels to the projects module. What can happen to a project is decided in `projects.ts`; this view
 * asks before destructive changes, talks to the PM and the folder chooser, and turns undoable changes into reversals.
 */
function App({ saved }: { saved: SavedState }) {
  // The ref is the truth and the state is its copy for rendering, so a change made right after another, or after an
  // awaited reply, is applied to the projects as they are now.
  const current = useRef<Projects>({ projects: saved.projects, openId: saved.openId });
  const [{ projects, openId }, setProjects] = useState(current.current);
  const [theme, setTheme] = useState(saved.theme);
  const [dragging, setDragging] = useState(false);
  const [engineerStates, setEngineerStates] = useState<Record<string, EngineerState & { projectId: string; briefId: string }>>({});
  const pmInFlight = useRef(false);
  const open = projects.find((project) => project.id === openId) ?? projects[0];

  /** Make a change now. Returns the change that undoes it, when there is one. */
  function dispatch(change: Change): Change | undefined {
    const { state, inverse } = apply(current.current, change);
    current.current = state;
    setProjects(state);
    return inverse;
  }
  /** Make a change that undo can take back. Undo applies the inverse; redo applies the inverse of that. */
  function reversible(change: Change): Reversal | void {
    let back = dispatch(change);
    if (!back) return;
    let forward: Change | undefined;
    return {
      undo: () => { if (back) forward = dispatch(back) ?? forward; },
      redo: () => { if (forward) back = dispatch(forward) ?? back; },
    };
  }

  // Light or dark as chosen; with nothing chosen, whatever the system is set to, including when that changes.
  useEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const show = () => { document.documentElement.dataset.theme = theme ?? (system.matches ? "dark" : "light"); };
    show();
    system.addEventListener("change", show);
    return () => system.removeEventListener("change", show);
  }, [theme]);
  // Save shortly after any change so everything is there after a restart.
  useEffect(() => {
    const timer = setTimeout(() => void window.savedState?.save(snapshot({ projects, openId, theme })).catch(() => {}), 250);
    return () => clearTimeout(timer);
  }, [projects, openId, theme]);

  const epochOf = (id: string) => current.current.projects.find((project) => project.id === id)?.epoch;
  /**
   * Ask the user for a folder, or take a dropped one. The answer is dropped if the project's epoch moved while waiting:
   * a newer request, a fresh start or another folder change has superseded it.
   */
  async function chooseFolder(id: string, file?: File): Promise<Reversal | void> {
    dispatch({ kind: "touch", id });
    const epoch = epochOf(id);
    try {
      const folder = file ? await window.projectFolder.drop(file) : await window.projectFolder.choose();
      if (epochOf(id) !== epoch) return;
      if (folder) return reversible({ kind: "setFolder", id, folder });
      dispatch({ kind: "folderError", id, message: undefined });
    } catch {
      if (epochOf(id) === epoch) dispatch({ kind: "folderError", id, message: "Please choose one existing folder, not a file." });
    }
  }

  /** The PM answers one request at a time. Whatever is sent meanwhile is queued and steers it once this reply is in. */
  async function askPM(id: string) {
    const project = current.current.projects.find((candidate) => candidate.id === id);
    if (pmInFlight.current || !project || project.sample) return;
    pmInFlight.current = true;
    dispatch({ kind: "asking", id });
    try {
      dispatch({ kind: "replied", id, reply: await window.localPM.ask(pmTurns(project), project.folder?.path ?? null) });
    } catch {
      dispatch({ kind: "failed", id });
    } finally { pmInFlight.current = false; }
  }
  /** Send what was typed, or the text an outside agent supplied, which leaves the draft alone. */
  function send(supplied?: string) {
    const text = (supplied ?? open.draft).trim();
    if (!text || open.error || needsFolder(open)) return;
    const queue = !open.sample && pmInFlight.current;
    dispatch({ kind: "say", id: open.id, text, queue, keepDraft: supplied !== undefined });
    if (!open.sample && !queue) void askPM(open.id);
  }
  // When the PM is free, hand it the next project with queued messages.
  useEffect(() => {
    const next = !pmInFlight.current && nextQueued(current.current);
    if (!next) return;
    dispatch({ kind: "flush", id: next.id });
    void askPM(next.id);
  }, [projects]);

  function deleteProject(id: string): Reversal | void {
    const project = projects.find((candidate) => candidate.id === id);
    if (!project || project.busy || projects.length < 2) return;
    if (!confirmed(`Delete “${project.title}”? Its conversation and briefs will be removed. Files in its folder are not touched.`)) return;
    return reversible({ kind: "delete", id });
  }
  function deleteBrief(id: string, briefId: string): Reversal | void {
    const brief = projects.find((project) => project.id === id)?.briefs.find((candidate) => candidate.id === briefId);
    if (!brief || brief.sample || !confirmed(`Delete the brief “${brief.title}”? The conversation that led to it is kept.`)) return;
    return reversible({ kind: "deleteBrief", id, briefId });
  }
  function startFresh(): Reversal | void {
    if (open.busy) return;
    if ((open.messages.length > 0 || open.briefs.length > 0 || open.draft.trim()) &&
        !confirmed("Start fresh? This will clear this project's conversation, briefs and draft. Its folder is kept.")) return;
    return reversible({ kind: "startFresh", id: open.id });
  }

  // Engineer runs still current for their project: same folder, same epoch. Older ones are kept only until then.
  const runs: Run[] = Object.entries(engineerStates).flatMap(([key, { projectId, briefId, ...state }]) => {
    const project = projects.find((candidate) => candidate.id === projectId);
    return project && key === `${projectId}:${briefId}:${project.folder?.path ?? ""}:${project.epoch ?? 0}` ? [{ projectId, briefId, ...state }] : [];
  });
  const outside = useOutsideControl({ overview: () => overview(current.current, runs), project: (id) => projectDetail(current.current, runs, id) });

  const shown = theme ?? "system";
  const commands = useCommands("app", (["system", "light", "dark"] as const).map((name) => ({
    id: `theme.${name}`, group: "Theme", title: `Use the ${themes[name].name.toLowerCase()} theme`, disabled: name === shown, run: () => setTheme(name === "system" ? undefined : name),
  })));

  // A folder dropped anywhere in the window becomes the open project's folder.
  const onDrop = useRef((_files: FileList | undefined) => {});
  onDrop.current = (files) => {
    const id = current.current.openId;
    if (files?.length === 1) return commands.execute({ id: "folder.drop", group: "Folder", title: "Choose folder", run: () => chooseFolder(id, files[0]) });
    dispatch({ kind: "touch", id });
    dispatch({ kind: "folderError", id, message: "Drop exactly one folder." });
  };
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const enter = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); depth++; setDragging(true); };
    const over = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"; };
    const leave = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); if (--depth <= 0) { depth = 0; setDragging(false); } };
    const drop = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); depth = 0; setDragging(false); onDrop.current(event.dataTransfer?.files); };
    const cancel = () => { depth = 0; setDragging(false); };
    const listeners = Object.entries({ dragenter: enter, dragover: over, dragleave: leave, drop, dragend: cancel, blur: cancel }) as [string, EventListener][];
    for (const [name, listener] of listeners) window.addEventListener(name, listener);
    return () => { for (const [name, listener] of listeners) window.removeEventListener(name, listener); };
  }, []);

  const shownBrief = open.briefs.find((brief) => brief.id === open.openBriefId);
  // Engineer progress belongs to one project's brief, folder and epoch; changing any of them starts clean.
  const engineerKey = `${open.id}:${shownBrief?.id}:${open.folder?.path ?? ""}:${open.epoch ?? 0}`;

  return (
    <>
    {dragging && <div className="drop-feedback" role="status">Drop one folder to select it for this project</div>}
    <StatusDashboard {...activity({ projects, openId }, runs)} outside={outside} />
    <Layout
      actions={
        <>
          <button type="button" className="btn quiet" aria-label="Commands" title="Commands (⌘K)" onClick={commands.openPalette}>⌘K</button>
          <button type="button" className="btn quiet" aria-label={`Theme: ${themes[shown].name}`} title={`Theme: ${themes[shown].name}. Select for ${themes[themes[shown].next ?? "system"].name}.`} onClick={() => commands.run(`theme.${themes[shown].next ?? "system"}`)}>
            {themes[shown].icon} {themes[shown].name}
          </button>
        </>
      }
      titles={{ Project: `Project - ${open.title}` }}
      panels={{
        Navigation: (
          <Navigation
            projects={projects}
            openId={open.id}
            onSelect={(id) => { dispatch({ kind: "open", id }); }}
            onOpenBrief={(id, briefId) => { dispatch({ kind: "openBrief", id, briefId }); }}
            onAdd={() => { const project = newProject(); return { id: project.id, reversal: reversible({ kind: "add", project }) }; }}
            onRename={(id, title) => reversible({ kind: "rename", id, title })}
            onDelete={deleteProject}
            onDeleteBrief={deleteBrief}
          />
        ),
        Project: (
          <ProjectPanel
            project={open}
            pmBusy={projects.some((project) => project.busy)}
            engineerRun={runs.find((run) => run.projectId === open.id && run.briefId === shownBrief?.id)}
            onDraftChange={(draft) => { dispatch({ kind: "draft", id: open.id, draft }); }}
            onSend={send}
            onRetry={() => void askPM(open.id)}
            onUnqueue={(index) => { dispatch({ kind: "unqueue", id: open.id, index }); }}
            onChooseFolder={() => chooseFolder(open.id)}
            onClearFolder={() => reversible({ kind: "setFolder", id: open.id, folder: undefined })}
            onStartFresh={startFresh}
            onOpenBrief={(briefId) => { dispatch({ kind: "openBrief", id: open.id, briefId }); }}
          />
        ),
        Workspace: (
          <WorkspacePanel
            key={engineerKey}
            brief={shownBrief}
            briefs={open.briefs}
            onOpenBrief={(briefId) => { dispatch({ kind: "openBrief", id: open.id, briefId }); }}
            onShowBriefs={() => { dispatch({ kind: "showBriefs", id: open.id }); }}
            onDeleteBrief={(briefId) => deleteBrief(open.id, briefId)}
            openDocument={open.openDocument}
            onOpenDocument={(document) => { dispatch({ kind: "showDocument", id: open.id, document }); }}
            folder={open.sample ? undefined : open.folder}
            engineer={engineerStates[engineerKey]}
            onEngineer={(state) => { if (shownBrief) setEngineerStates((previous) => ({ ...previous, [engineerKey]: { ...state, projectId: open.id, briefId: shownBrief.id } })); }}
          />
        ),
      }}
    />
    </>
  );
}

void (window.savedState?.load() ?? Promise.resolve(null)).catch(() => null).then((value) => {
  createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <CommandProvider>
        <App saved={restore(value)} />
      </CommandProvider>
    </React.StrictMode>,
  );
});
