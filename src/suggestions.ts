/**
 * The three next steps offered above the message box. After a PM reply they are the three the PM wrote with it. At
 * every other moment (nothing said yet, waiting for the PM, a failed reply, a sample project) they follow from where
 * the conversation stands, so there are always three. Pure, tested in plain Node.
 */
import type { Project } from "./projects";

/** One next step: words to start the next message with, or a command the window already offers. */
export type Suggestion = { label: string } & ({ draft: string } | { command: string });

const starting: Suggestion[] = [
  { label: "Add something new", draft: "I want to add " },
  { label: "Report a bug", draft: "There is a bug: " },
  { label: "Change how something works", draft: "I want to change how " },
];
const clarifying: Suggestion[] = [
  { label: "Give an example", draft: "For example, " },
  { label: "Say what must not change", draft: "This must stay the same: " },
  { label: "Ask for the brief", draft: "That is enough detail. Write the brief." },
];

/** Exactly three next steps for a project as it stands. */
export function suggestions(project: Project): Suggestion[] {
  const folder: Suggestion = { label: project.folder ? "Replace the folder" : "Choose a folder", command: "folder.choose" };
  if (project.error) return [{ label: "Try the PM again", command: "message.retry" }, { label: "Clear and start over", command: "project.fresh" }, folder];
  // The same rule as `needsFolder` in projects.ts, repeated so this file needs nothing but types from it.
  if (!project.sample && !project.folder) return [folder, starting[0], starting[2]];
  const last = project.messages[project.messages.length - 1];
  if (!last) return starting;
  if (last.role === "pm" && last.suggestions) return last.suggestions.map((text) => ({ label: text, draft: text }));
  const brief = last.role === "pm" ? project.briefs.find((candidate) => candidate.id === last.briefId) : undefined;
  if (!brief) return clarifying;
  return [
    project.openBriefId === brief.id ? { label: "Describe another change", draft: "Next, I want to " } : { label: "Open the brief", command: `brief.open:${brief.id}` },
    { label: "Tighten the checks", draft: "Make the checks more specific: " },
    { label: "Narrow the scope", draft: "Narrow the scope: leave out " },
  ];
}

/** The draft after taking a suggestion: what was already typed is kept, with the suggestion on a new line. */
export const withSuggestion = (draft: string, text: string) => draft.trim() ? `${draft.trimEnd()}\n${text}` : text;
