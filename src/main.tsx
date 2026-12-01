import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Monitor,
  Moon,
  Sun,
} from "lucide-react";
import "./style.css";
import { Workspace } from "./Workspace";
import { Navigation } from "./Navigation";
import { Chat } from "./Chat";
import { CommandProvider, useCommands, type Reversal } from "./commands";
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
  const active = conversations.find((conversation) => conversation.id === activeId) ?? conversations[0];
  // What undo and late-arriving results read, so they act on the workspace as it is then, not as it was.
  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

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
  // Filled in below once the commands exist; the drop listener reads it when a folder is dropped.
  const commands = useRef<ReturnType<typeof useCommands>>(null!);
  const [epochs, setEpochs] = useState<Record<string, number>>({});
  const [engineerStates, setEngineerStates] = useState<Record<string, EngineerState>>({});

  function invalidateProject(id: string) {
    setEpochs((previous) => ({ ...previous, [id]: (previous[id] ?? 0) + 1 }));
    projectOperations.current[id] = (projectOperations.current[id] ?? 0) + 1;
    return projectOperations.current[id];
  }

  /** Undoing a folder change puts the previous folder back; the main process has already approved both. */
  function folderReversal(id: string, before: Project | undefined, after: Project | undefined): Reversal {
    const set = (project: Project | undefined) => { invalidateProject(id); updateProject(id, (c) => ({ ...c, project, projectError: undefined })); };
    return { undo: () => set(before), redo: () => set(after) };
  }

  async function selectProject(id: string, file?: File): Promise<Reversal | void> {
    const operation = invalidateProject(id);
    const before = conversationsRef.current.find((c) => c.id === id)?.project;
    try {
      const project = file ? await window.projectFolder.drop(file) : await window.projectFolder.choose();
      if (projectOperations.current[id] !== operation) return;
      setConversations((previous) => previous.map((c) => c.id === id ? { ...c, ...(project ? { project } : {}), projectError: undefined } : c));
      if (project) return folderReversal(id, before, project);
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
      } else commands.current.execute({ id: "folder.drop", group: "Folder", title: "Choose folder", run: () => selectProject(id, files[0]) });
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

  function deleteBrief(projectId: string, briefId: string): Reversal | void {
    const project = conversations.find((c) => c.id === projectId);
    const index = project?.briefs.findIndex((b) => b.id === briefId) ?? -1;
    const brief = project?.briefs[index];
    if (!project || !brief?.live || !window.confirm(`Delete the brief “${brief.title}”? The conversation that led to it is kept.`)) return;
    const wasOpen = project.selectedBriefId === briefId;
    const remove = () => updateProject(projectId, (c) => ({ ...c, briefs: c.briefs.filter((b) => b.id !== briefId), selectedBriefId: c.selectedBriefId === briefId ? null : c.selectedBriefId }));
    remove();
    return {
      redo: remove,
      undo: () => updateProject(projectId, (c) => c.briefs.some((b) => b.id === briefId) ? c : { ...c, briefs: [...c.briefs.slice(0, index), brief, ...c.briefs.slice(index)], selectedBriefId: wasOpen ? briefId : c.selectedBriefId }),
    };
  }

  function addProject(): { id: string; reversal: Reversal } {
    let project = newProject();
    const previous = activeId;
    const add = () => { setConversations((all) => [...all, project]); setActiveId(project.id); };
    add();
    return { id: project.id, reversal: {
      redo: add,
      undo: () => {
        // Keep what the project has become, so redo brings back that and not the empty one.
        const now = conversationsRef.current.find((c) => c.id === project.id);
        if (!now || now.busy || conversationsRef.current.length < 2) return;
        project = now;
        setConversations((all) => all.filter((c) => c.id !== project.id));
        setActiveId((current) => current === project.id ? previous : current);
      },
    } };
  }

  function renameProject(id: string, title: string): Reversal | void {
    const before = conversations.find((c) => c.id === id)?.title;
    if (before === undefined || before === title) return;
    const set = (value: string) => updateProject(id, (c) => ({ ...c, title: value }));
    set(title);
    return { undo: () => set(before), redo: () => set(title) };
  }

  function deleteProject(id: string): Reversal | void {
    const index = conversations.findIndex((c) => c.id === id);
    const project = conversations[index];
    if (!project || project.busy || conversations.length < 2) return;
    if (!window.confirm(`Delete “${project.title}”? Its conversation and briefs will be removed. Files in its folder are not touched.`)) return;
    const neighbour = (conversations[index + 1] ?? conversations[index - 1]).id;
    const wasOpen = id === activeId;
    const remove = () => {
      if (conversationsRef.current.length < 2) return;
      invalidateProject(id);
      setActiveId((current) => current === id ? neighbour : current);
      setConversations((all) => all.filter((c) => c.id !== id));
    };
    remove();
    return {
      redo: remove,
      undo: () => {
        setConversations((all) => all.some((c) => c.id === id) ? all : [...all.slice(0, index), project, ...all.slice(index)]);
        if (wasOpen) setActiveId(id);
      },
    };
  }

  function clearFolder(): Reversal {
    const { id, project } = active;
    invalidateProject(id);
    updateProject(id, (c) => ({ ...c, project: undefined, projectError: undefined }));
    return folderReversal(id, project, undefined);
  }

  function startFresh(): Reversal | void {
    if (active.busy) return;
    if ((active.messages.length > 0 || active.briefs.length > 0 || active.draft.trim() || active.project) &&
        !window.confirm("Start fresh? This will clear this project's conversation, briefs, draft and folder.")) return;
    const { id, messages, briefs, queued, draft, selectedBriefId, error, project } = active;
    const set = (values: Partial<Conversation>) => { invalidateProject(id); updateProject(id, (c) => ({ ...c, ...values, projectError: undefined })); };
    const clear = () => set({ messages: [], briefs: [], queued: undefined, draft: "", selectedBriefId: null, error: undefined, project: undefined });
    clear();
    return { redo: clear, undo: () => set({ messages, briefs, queued, draft, selectedBriefId, error, project }) };
  }

  const shown = theme ?? "system";
  commands.current = useCommands("app", (["system", "light", "dark"] as const).map((name) => ({
    id: `theme.${name}`, group: "Theme", title: `Use the ${themes[name].name.toLowerCase()} theme`, disabled: name === shown, run: () => setTheme(name === "system" ? undefined : name),
  })));

  const shownBrief = active.briefs.find((brief) => brief.id === active.selectedBriefId);
  const canvasEpoch = epochs[active.id] ?? 0;
  // Engineer progress belongs to one project's brief, folder and session; changing any of them starts clean.
  const engineerKey = `${active.id}:${shownBrief?.id}:${active.project?.path ?? ""}:${canvasEpoch}`;

  return (
    <>
    {dragging && <div className="drop-feedback" role="status">Drop one folder to select it for this project</div>}
    <Workspace
      actions={
        <>
          <button type="button" className="btn quiet" aria-label="Commands" title="Commands (⌘K)" onClick={commands.current.openPalette}>⌘K</button>
          <button type="button" className="btn quiet" aria-label={`Theme: ${themes[shown].name}`} title={`Theme: ${themes[shown].name}. Select for ${themes[themes[shown].next ?? "system"].name}.`} onClick={() => commands.current.run(`theme.${themes[shown].next ?? "system"}`)}>
            {themes[shown].icon} {themes[shown].name}
          </button>
        </>
      }
      titles={{ Chat: `Project - ${active.title}` }}
      panels={{
        Navigation: (
          <Navigation
            conversations={conversations}
            activeId={activeId}
            onSelect={setActiveId}
            onAdd={addProject}
            onDeleteBrief={deleteBrief}
            onRename={renameProject}
            onDelete={deleteProject}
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
            onChooseFolder={() => selectProject(active.id)}
            onClearFolder={clearFolder}
            onStartFresh={startFresh}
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
      <CommandProvider>
        <App saved={restore(value)} />
      </CommandProvider>
    </React.StrictMode>,
  );
});
