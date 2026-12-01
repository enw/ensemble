import type { Brief, Project } from "./Canvas";

export type Message = {
  id: number;
  role: "you" | "pm";
  text: string;
  briefId?: string;
};
export type Conversation = {
  id: string;
  title: string;
  /** A built-in scripted example. Every other project talks to the local PM. */
  sample?: boolean;
  messages: Message[];
  draft: string;
  /** Messages sent while the PM was busy. They go to the PM together, as one message, once its current reply has arrived. */
  queued?: string[];
  selectedBriefId: string | null;
  briefs: Brief[];
  busy?: boolean;
  error?: string;
  project?: Project;
  projectError?: string;
  /** The project document shown in Workspace instead of the open brief. */
  openDocument?: ProjectDocument["id"];
};
/** Standing documents every project has, alongside its briefs. Only their place in Workspace exists so far; they have no content. */
export const projectDocuments = [
  { id: "data-model", title: "Data model", purpose: "What this project stores, and how those things relate to each other." },
  { id: "design-system", title: "Design system", purpose: "The colors, type, components and voice shared across this project." },
  { id: "architecture", title: "Architecture", purpose: "The main parts of this project, how they connect, and the decisions behind them." },
  { id: "glossary", title: "Glossary", purpose: "This project's own words and what they mean." },
] as const;
export type ProjectDocument = typeof projectDocuments[number];

/** Everything that survives closing the app. Engineer results and apply receipts do not. */
export type SavedWorkspace = { conversations: Conversation[]; activeId: string; theme?: Theme };
/** A chosen look. With none chosen, Ensemble follows the system's light or dark setting. */
export type Theme = "light" | "dark";

export const pmFailure = "Local PM could not respond. Check Ollama and qwen3.5:4b, then retry.";

const initialConversations: Conversation[] = [
  { id: "live", title: "Live PM", messages: [], draft: "", selectedBriefId: null, briefs: [] },
  {
    id: "bookmarks",
    title: "Bookmark sorting",
    sample: true,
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
    sample: true,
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

const fresh: SavedWorkspace = { conversations: initialConversations, activeId: initialConversations[0].id };

/** Everything queued becomes one message, because the PM's turns must alternate with yours. */
export const withQueued = (messages: Message[], queued: string[] = []): Message[] =>
  queued.length ? [...messages, { id: messages.length, role: "you", text: queued.join("\n\n") }] : messages;

export const maxTitle = 80;
const maxProjects = 200;

/** A new, empty project that talks to the local PM. */
export const newProject = (): Conversation => ({ id: `project-${crypto.randomUUID()}`, title: "Untitled project", messages: [], draft: "", selectedBriefId: null, briefs: [] });
/** The name a project gets from what was typed, or nothing when that is not a usable name. */
export const projectTitle = (typed: string) => typed.replace(/\s+/g, " ").trim().slice(0, maxTitle);

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const isMessage = (value: unknown): value is Message => isRecord(value) && typeof value.id === "number" && (value.role === "you" || value.role === "pm") &&
  typeof value.text === "string" && (value.briefId === undefined || typeof value.briefId === "string");
const isLiveBrief = (value: unknown): value is Brief => isRecord(value) && value.live === true &&
  ["id", "title", "outcome", "scope", "check", "staysSame"].every((key) => typeof value[key] === "string");
const isProject = (value: unknown): value is Project => isRecord(value) && typeof value.name === "string" && typeof value.path === "string" && isStrings(value.targets);

/** What to write to disk: the workspace without anything that only makes sense while a request is running. */
export function snapshot({ conversations, activeId, theme }: SavedWorkspace) {
  return {
    version: 2, activeId, theme,
    conversations: conversations.map(({ id, title, messages, queued, draft, selectedBriefId, briefs, project }) => ({ id, title, messages: withQueued(messages, queued), draft, selectedBriefId, briefs: briefs.filter((brief) => brief.live), project })),
  };
}

/** One saved project, or nothing when it cannot be trusted. A sample keeps its built-in briefs; only its name and conversation are saved. */
function restoreProject(found: Record<string, unknown>): Conversation | undefined {
  const initial = initialConversations.find((conversation) => conversation.id === found.id);
  const title = typeof found.title === "string" ? projectTitle(found.title) : initial?.title;
  if (typeof found.id !== "string" || !found.id || found.id.length > 100 || !title || !Array.isArray(found.messages) || !found.messages.every(isMessage) ||
      typeof found.draft !== "string" || !Array.isArray(found.briefs) || !found.briefs.every(isLiveBrief)) return undefined;
  const briefs = initial?.sample ? initial.briefs : found.briefs;
  const messages = found.messages;
  return {
    id: found.id, title, sample: initial?.sample, messages, draft: found.draft, briefs,
    selectedBriefId: briefs.some((brief) => brief.id === found.selectedBriefId) ? found.selectedBriefId as string : null,
    project: isProject(found.project) ? found.project : undefined,
    // A request that was still running when the app closed can be retried.
    error: !initial?.sample && messages[messages.length - 1]?.role === "you" ? pmFailure : undefined,
  };
}

/** Rebuild the workspace from a saved value. Anything unreadable falls back to a fresh workspace or is left out. */
export function restore(value: unknown): SavedWorkspace {
  if (!isRecord(value) || (value.version !== 1 && value.version !== 2) || !Array.isArray(value.conversations)) return fresh;
  const restored = new Map<string, Conversation>();
  for (const found of value.conversations.filter(isRecord).slice(0, maxProjects)) {
    const project = restoreProject(found);
    if (project && !restored.has(project.id)) restored.set(project.id, project);
  }
  // Version 1 always had the three built-in projects; from version 2 the saved list is the whole list, so deletions stick.
  const conversations = value.version === 1 ? initialConversations.map((initial) => restored.get(initial.id) ?? initial) : [...restored.values()];
  if (conversations.length === 0) return fresh;
  const theme = value.theme === "light" || value.theme === "dark" ? value.theme : undefined;
  return { conversations, theme, activeId: conversations.some((conversation) => conversation.id === value.activeId) ? value.activeId as string : conversations[0].id };
}
