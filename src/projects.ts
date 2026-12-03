/**
 * Projects and everything that can happen to them. A change is a value; `apply` returns the projects after it and, when
 * the change can be undone, the change that undoes it. Nothing here touches React, the window or the main process, so
 * the rules can be tested in plain Node. See CONTEXT.md for the words used.
 */

/** A PM message carries the three next messages the PM suggested with it. */
export type Message = { id: number; role: "you" | "pm"; text: string; briefId?: string; suggestions?: string[] };
export type Brief = {
  id: string; title: string; outcome: string; scope: string; check: string; staysSame?: string;
  /** Built in to a sample project. Every other brief was written by the PM. */
  sample?: boolean;
};
/** The directory a project works on, with the files the Engineer may edit there. */
export type Folder = { name: string; path: string; targets: string[] };
export type PMReply = { suggestions?: string[] } & ({ kind: "question"; text: string } | { kind: "brief"; text: string; title: string; changes: string; staysSame: string; checks: string });

/** Standing documents every project has, alongside its briefs. Only their place in Workspace exists so far; they have no content. */
export const projectDocuments = [
  { id: "data-model", title: "Data model", purpose: "What this project stores, and how those things relate to each other." },
  { id: "design-system", title: "Design system", purpose: "The colors, type, components and voice shared across this project." },
  { id: "architecture", title: "Architecture", purpose: "The main parts of this project, how they connect, and the decisions behind them." },
  { id: "glossary", title: "Glossary", purpose: "This project's own words and what they mean." },
] as const;
export type ProjectDocument = typeof projectDocuments[number];

export type Project = {
  id: string;
  title: string;
  /** A built-in scripted example. Every other project talks to the local PM. */
  sample?: boolean;
  messages: Message[];
  draft: string;
  /** Messages sent while the PM was busy. They go to the PM together, as one message, once its current reply has arrived. */
  queued?: string[];
  openBriefId: string | null;
  briefs: Brief[];
  busy?: boolean;
  error?: string;
  folder?: Folder;
  folderError?: string;
  /** The project document shown in Workspace instead of the open brief. */
  openDocument?: ProjectDocument["id"];
  /** Goes up whenever earlier Engineer results stop applying: a new folder, a fresh start, a restored project. Not saved. */
  epoch?: number;
};
export type Projects = { projects: Project[]; openId: string };
/** A chosen look. With none chosen, Ensemble follows the system's light or dark setting. */
export type Theme = "light" | "dark";
/** Everything that survives closing the app. Engineer results and apply receipts do not. */
export type SavedState = Projects & { theme?: Theme };

/** What a fresh start clears, and so what undoing one puts back. */
type Contents = Pick<Project, "messages" | "briefs" | "queued" | "draft" | "openBriefId" | "error" | "folder">;

export type Change =
  | { kind: "open"; id: string }
  | { kind: "add"; project: Project }
  | { kind: "rename"; id: string; title: string }
  /** Deleting the open project opens `reopen` if given, else a neighbour. Undoing an add reopens what was open before it. */
  | { kind: "delete"; id: string; reopen?: string }
  | { kind: "restore"; project: Project; index: number; open: boolean }
  | { kind: "draft"; id: string; draft: string }
  /** Send the draft's text: to the conversation, or to the queue while the PM is busy. A sample project replies by script. */
  | { kind: "say"; id: string; text: string; queue?: boolean; keepDraft?: boolean }
  | { kind: "unqueue"; id: string; index: number }
  /** Everything queued becomes one message, ready to ask the PM. */
  | { kind: "flush"; id: string }
  | { kind: "asking"; id: string }
  | { kind: "replied"; id: string; reply: PMReply }
  | { kind: "failed"; id: string }
  | { kind: "openBrief"; id: string; briefId: string }
  | { kind: "showBriefs"; id: string }
  | { kind: "showDocument"; id: string; document: ProjectDocument["id"] }
  | { kind: "deleteBrief"; id: string; briefId: string }
  | { kind: "restoreBrief"; id: string; brief: Brief; index: number; open: boolean }
  | { kind: "startFresh"; id: string }
  | { kind: "put"; id: string; contents: Contents }
  | { kind: "setFolder"; id: string; folder: Folder | undefined }
  | { kind: "folderError"; id: string; message: string | undefined }
  /** Earlier Engineer results no longer apply, though nothing else changed. */
  | { kind: "touch"; id: string };

export const pmFailure = "Local PM could not respond. Check Ollama and qwen3.5:4b, then retry.";
const scriptedReply = "Here is a sample scope brief to explore in Workspace. It is scripted, not based on your request.";
export const maxTitle = 80;
const maxProjects = 200;
const maxTurns = 19;
const maxTurnLength = 4000;

const initialProjects: Project[] = [
  { id: "live", title: "Live PM", messages: [], draft: "", openBriefId: null, briefs: [] },
  {
    id: "bookmarks", title: "Bookmark sorting", sample: true, messages: [], draft: "", openBriefId: null,
    briefs: [{
      id: "bookmark-brief", title: "Sort bookmarks", sample: true, outcome: "Make bookmarks easier to find.",
      scope: "Add a title A–Z sort option. Keep newest first as the default and preserve search and filters.",
      check: "Verify both sort orders and confirm search and filters still work.",
    }],
  },
  {
    id: "notes", title: "Notes search", sample: true, messages: [], draft: "", openBriefId: null,
    briefs: [{
      id: "notes-brief", title: "Search notes", sample: true, outcome: "Help people find a note quickly.",
      scope: "Add a text search for note titles. Keep existing notes and their order unchanged.",
      check: "Verify matching titles appear and clearing the search restores the list.",
    }],
  },
];
const fresh: SavedState = { projects: initialProjects, openId: initialProjects[0].id };

/** A new, empty project that talks to the local PM. */
export const newProject = (): Project => ({ id: `project-${crypto.randomUUID()}`, title: "Untitled project", messages: [], draft: "", openBriefId: null, briefs: [] });
/** The name a project gets from what was typed, or nothing when that is not a usable name. */
export const projectTitle = (typed: string) => typed.replace(/\s+/g, " ").trim().slice(0, maxTitle);
/** Everything queued becomes one message, because the PM's turns must alternate with yours. */
const withQueued = (messages: Message[], queued: string[] = []): Message[] =>
  queued.length ? [...messages, { id: messages.length, role: "you", text: queued.join("\n\n") }] : messages;
/** The project whose queued messages the PM should take next, once it is free. */
export const nextQueued = ({ projects }: Projects) => projects.find((project) => !project.sample && !project.error && project.queued?.length);
/** What the PM is sent: complete recent turns only, with each earlier brief's content beside the reply that produced it. */
export const pmTurns = ({ messages, briefs }: Project) => messages.slice(-maxTurns).map((message) => {
  const brief = briefs.find((candidate) => candidate.id === message.briefId);
  const content = brief ? `${message.text}\nChanges: ${brief.scope}\nStays same: ${brief.staysSame}\nChecks: ${brief.check}` : message.text;
  return { role: message.role === "you" ? "user" as const : "assistant" as const, content: content.slice(0, maxTurnLength) };
});

/** Every project but a sample works in a folder, and cannot talk to the PM until it has one. */
export const needsFolder = (project: Project) => !project.sample && !project.folder;

const bumped = (project: Project) => (project.epoch ?? 0) + 1;

/** One project after a change, with the change that undoes it when there is one. Returning nothing means the change does not apply. */
function applyToProject(project: Project, change: Change): { project: Project; inverse?: Change } | void {
  const { id } = project;
  switch (change.kind) {
    case "rename": {
      const title = projectTitle(change.title);
      return title && title !== project.title ? { project: { ...project, title }, inverse: { kind: "rename", id, title: project.title } } : undefined;
    }
    case "draft": return { project: { ...project, draft: change.draft } };
    case "say": {
      // A project that talks to the PM works in a folder, so nothing is said until one is chosen.
      if (project.error || !change.text.trim() || needsFolder(project)) return;
      const draft = change.keepDraft ? project.draft : "";
      if (change.queue && !project.sample) return { project: { ...project, draft, queued: [...(project.queued ?? []), change.text] } };
      const messages: Message[] = [...project.messages, { id: project.messages.length, role: "you", text: change.text }];
      if (project.sample) messages.push({ id: messages.length, role: "pm", text: scriptedReply, briefId: project.briefs[0]?.id });
      return { project: { ...project, draft, messages } };
    }
    case "unqueue": return { project: { ...project, queued: project.queued?.filter((_, index) => index !== change.index) } };
    case "flush": return { project: { ...project, queued: undefined, messages: withQueued(project.messages, project.queued) } };
    case "asking": return { project: { ...project, busy: true, error: undefined } };
    case "failed": return { project: { ...project, busy: false, error: pmFailure } };
    case "replied": {
      const { reply } = change;
      const brief: Brief | undefined = reply.kind === "brief" ? { id: `brief-${project.messages.length}`, title: reply.title, outcome: "", scope: reply.changes, staysSame: reply.staysSame, check: reply.checks } : undefined;
      return { project: { ...project, busy: false, briefs: brief ? [...project.briefs, brief] : project.briefs, messages: [...project.messages, { id: project.messages.length, role: "pm", text: reply.text, briefId: brief?.id, suggestions: reply.suggestions }] } };
    }
    case "openBrief": return project.briefs.some((brief) => brief.id === change.briefId) ? { project: { ...project, openBriefId: change.briefId, openDocument: undefined } } : undefined;
    case "showBriefs": return { project: { ...project, openBriefId: null, openDocument: undefined } };
    case "showDocument": return { project: { ...project, openDocument: change.document } };
    case "deleteBrief": {
      const index = project.briefs.findIndex((brief) => brief.id === change.briefId);
      const brief = project.briefs[index];
      if (!brief || brief.sample) return;
      const open = project.openBriefId === brief.id;
      return {
        project: { ...project, briefs: project.briefs.filter((candidate) => candidate !== brief), openBriefId: open ? null : project.openBriefId },
        inverse: { kind: "restoreBrief", id, brief, index, open },
      };
    }
    case "restoreBrief": {
      const { brief, index, open } = change;
      if (project.briefs.some((candidate) => candidate.id === brief.id)) return;
      return {
        project: { ...project, briefs: [...project.briefs.slice(0, index), brief, ...project.briefs.slice(index)], openBriefId: open ? brief.id : project.openBriefId },
        inverse: { kind: "deleteBrief", id, briefId: brief.id },
      };
    }
    case "startFresh":
      return project.busy || project.sample ? undefined : applyToProject(project, { kind: "put", id, contents: { messages: [], briefs: [], queued: undefined, draft: "", openBriefId: null, error: undefined, folder: project.folder } });
    case "put": {
      const { messages, briefs, queued, draft, openBriefId, error, folder } = project;
      return { project: { ...project, ...change.contents, folderError: undefined, epoch: bumped(project) }, inverse: { kind: "put", id, contents: { messages, briefs, queued, draft, openBriefId, error, folder } } };
    }
    case "setFolder":
      return { project: { ...project, folder: change.folder, folderError: undefined, epoch: bumped(project) }, inverse: { kind: "setFolder", id, folder: project.folder } };
    case "folderError": return { project: { ...project, folderError: change.message } };
    case "touch": return { project: { ...project, epoch: bumped(project) } };
  }
}

/** The projects after a change. `inverse` is present when the change did something that can be undone. */
export function apply(state: Projects, change: Change): { state: Projects; inverse?: Change } {
  const { projects, openId } = state;
  switch (change.kind) {
    case "open": return projects.some((project) => project.id === change.id) ? { state: { projects, openId: change.id } } : { state };
    case "add":
      if (projects.length >= maxProjects || projects.some((project) => project.id === change.project.id)) return { state };
      return { state: { projects: [...projects, change.project], openId: change.project.id }, inverse: { kind: "delete", id: change.project.id, reopen: openId } };
    case "delete": {
      const index = projects.findIndex((project) => project.id === change.id);
      const project = projects[index];
      // The last project stays, and so does one the PM is still answering.
      if (!project || project.busy || projects.length < 2) return { state };
      const open = openId === project.id;
      return {
        state: { projects: projects.filter((candidate) => candidate !== project), openId: !open ? openId : projects.some((candidate) => candidate.id === change.reopen && candidate !== project) ? change.reopen! : (projects[index + 1] ?? projects[index - 1]).id },
        inverse: { kind: "restore", project, index, open },
      };
    }
    case "restore": {
      const { project, index, open } = change;
      if (projects.some((candidate) => candidate.id === project.id)) return { state };
      return {
        state: { projects: [...projects.slice(0, index), { ...project, epoch: bumped(project) }, ...projects.slice(index)], openId: open ? project.id : openId },
        inverse: { kind: "delete", id: project.id },
      };
    }
    default: {
      const project = projects.find((candidate) => candidate.id === change.id);
      const result = project && applyToProject(project, change);
      if (!result) return { state };
      return {
        state: { projects: projects.map((candidate) => candidate === project ? result.project : candidate), openId: change.kind === "openBrief" ? change.id : openId },
        inverse: result.inverse,
      };
    }
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const isMessage = (value: unknown): value is Message => isRecord(value) && typeof value.id === "number" && (value.role === "you" || value.role === "pm") &&
  typeof value.text === "string" && (value.briefId === undefined || typeof value.briefId === "string") &&
  (value.suggestions === undefined || (isStrings(value.suggestions) && value.suggestions.length === 3 && value.suggestions.every((item) => item.trim() && item.length <= 80)));
const briefKeys = ["id", "title", "outcome", "scope", "check", "staysSame"] as const;
const isSavedBrief = (value: unknown): value is Record<typeof briefKeys[number], string> => isRecord(value) && briefKeys.every((key) => typeof value[key] === "string");
const isFolder = (value: unknown): value is Folder => isRecord(value) && typeof value.name === "string" && typeof value.path === "string" && isStrings(value.targets);

/** What to write to disk: the projects without anything that only makes sense while the app is running. Only briefs the PM wrote are saved. */
export function snapshot({ projects, openId, theme }: SavedState) {
  return {
    version: 3, openId, theme,
    projects: projects.map(({ id, title, messages, queued, draft, openBriefId, briefs, folder }) => ({
      id, title, messages: withQueued(messages, queued), draft, openBriefId, folder,
      briefs: briefs.filter((brief) => !brief.sample).map(({ id, title, outcome, scope, check, staysSame }) => ({ id, title, outcome, scope, check, staysSame })),
    })),
  };
}

/** One saved project, or nothing when it cannot be trusted. A sample keeps its built-in briefs; only its name and conversation are saved. */
function restoreProject(found: Record<string, unknown>, old: boolean): Project | undefined {
  const initial = initialProjects.find((project) => project.id === found.id);
  const title = typeof found.title === "string" ? projectTitle(found.title) : initial?.title;
  if (typeof found.id !== "string" || !found.id || found.id.length > 100 || !title || !Array.isArray(found.messages) || !found.messages.every(isMessage) ||
      typeof found.draft !== "string" || !Array.isArray(found.briefs) || !found.briefs.every(isSavedBrief)) return undefined;
  const briefs: Brief[] = initial?.sample ? initial.briefs : found.briefs.map(({ id, title, outcome, scope, check, staysSame }) => ({ id, title, outcome, scope, check, staysSame }));
  const messages = found.messages;
  // Before version 3 the open brief was "selectedBriefId" and the folder was "project".
  const openBriefId = old ? found.selectedBriefId : found.openBriefId;
  const folder = old ? found.project : found.folder;
  return {
    id: found.id, title, sample: initial?.sample, messages, draft: found.draft, briefs,
    openBriefId: briefs.some((brief) => brief.id === openBriefId) ? openBriefId as string : null,
    folder: isFolder(folder) ? folder : undefined,
    // A request that was still running when the app closed can be retried.
    error: !initial?.sample && messages[messages.length - 1]?.role === "you" ? pmFailure : undefined,
  };
}

/** Rebuild the saved state from what was read from disk. Anything unreadable falls back to a fresh start or is left out. */
export function restore(value: unknown): SavedState {
  if (!isRecord(value) || ![1, 2, 3].includes(value.version as number)) return fresh;
  // Versions 1 and 2 called the projects "conversations" and the open one "activeId".
  const old = value.version !== 3;
  const saved = old ? value.conversations : value.projects;
  if (!Array.isArray(saved)) return fresh;
  const restored = new Map<string, Project>();
  for (const found of saved.filter(isRecord).slice(0, maxProjects)) {
    const project = restoreProject(found, old);
    if (project && !restored.has(project.id)) restored.set(project.id, project);
  }
  // Version 1 always had the three built-in projects; since version 2 the saved list is the whole list, so deletions stick.
  const projects = value.version === 1 ? initialProjects.map((initial) => restored.get(initial.id) ?? initial) : [...restored.values()];
  if (projects.length === 0) return fresh;
  const openId = old ? value.activeId : value.openId;
  const theme = value.theme === "light" || value.theme === "dark" ? value.theme : undefined;
  return { projects, theme, openId: projects.some((project) => project.id === openId) ? openId as string : projects[0].id };
}
