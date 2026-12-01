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
  messages: Message[];
  draft: string;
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
export type SavedWorkspace = { conversations: Conversation[]; activeId: string };

export const pmFailure = "Local PM could not respond. Check Ollama and qwen3.5:4b, then retry.";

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

const fresh: SavedWorkspace = { conversations: initialConversations, activeId: initialConversations[0].id };

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const isMessage = (value: unknown): value is Message => isRecord(value) && typeof value.id === "number" && (value.role === "you" || value.role === "pm") &&
  typeof value.text === "string" && (value.briefId === undefined || typeof value.briefId === "string");
const isLiveBrief = (value: unknown): value is Brief => isRecord(value) && value.live === true &&
  ["id", "title", "outcome", "scope", "check", "staysSame"].every((key) => typeof value[key] === "string");
const isProject = (value: unknown): value is Project => isRecord(value) && typeof value.name === "string" && typeof value.path === "string" && isStrings(value.targets);

/** What to write to disk: the workspace without anything that only makes sense while a request is running. */
export function snapshot({ conversations, activeId }: SavedWorkspace) {
  return {
    version: 1, activeId,
    conversations: conversations.map(({ id, messages, draft, selectedBriefId, briefs, project }) => ({ id, messages, draft, selectedBriefId, briefs: briefs.filter((brief) => brief.live), project })),
  };
}

/** Rebuild the workspace from a saved value. Anything unreadable falls back to a fresh workspace or project. */
export function restore(value: unknown): SavedWorkspace {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.conversations)) return fresh;
  const saved = value.conversations.filter(isRecord);
  const conversations = initialConversations.map((initial): Conversation => {
    const found = saved.find((conversation) => conversation.id === initial.id);
    if (!found || !Array.isArray(found.messages) || !found.messages.every(isMessage) || typeof found.draft !== "string" ||
        !Array.isArray(found.briefs) || !found.briefs.every(isLiveBrief)) return initial;
    const briefs = initial.id === "live" ? found.briefs : initial.briefs;
    const messages = found.messages;
    return {
      ...initial, messages, draft: found.draft, briefs,
      selectedBriefId: briefs.some((brief) => brief.id === found.selectedBriefId) ? found.selectedBriefId as string : null,
      project: isProject(found.project) ? found.project : undefined,
      // A request that was still running when the app closed can be retried.
      error: initial.id === "live" && messages[messages.length - 1]?.role === "you" ? pmFailure : undefined,
    };
  });
  return { conversations, activeId: conversations.some((conversation) => conversation.id === value.activeId) ? value.activeId as string : fresh.activeId };
}
