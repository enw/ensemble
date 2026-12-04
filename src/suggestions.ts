/**
 * The three next steps offered above the message box, so one line is enough to get going and there is always a
 * proposed next move. A new project starts from a seed: a whole first request, such as a hello world. After a PM
 * question they are the three replies the PM wrote. Once there is a brief, the first is the next step for that brief
 * (open it, implement it, apply the result) and the others are the PM's. Pure, tested in plain Node.
 */
import type { Run } from "./activity";
import type { Brief, Project } from "./projects";

/** One next step: words to start the next message with, or a command the window already offers. */
export type Suggestion = { label: string } & ({ draft: string } | { command: string });

const starting: Suggestion[] = [
  { label: "Add something new", draft: "I want to add " },
  { label: "Report a bug", draft: "There is a bug: " },
  { label: "Change how something works", draft: "I want to change how " },
];
/** One-line first requests for a project Ensemble has just started: each is a small change to the starter that can be run afterwards. */
export const seeds: Suggestion[] = [
  { label: "Make a hello world", draft: "Make this a hello-world program: npm start prints Hello, world!" },
  { label: "Make a small website", draft: "Make the web page a small website about this project: a heading, a short paragraph and simple styling." },
];
/** The starter project has exactly this one file the Engineer may change. */
const justStarted = (project: Project) => project.folder?.targets.length === 1 && project.folder.targets[0] === "src/index.js";
const clarifying: Suggestion[] = [
  { label: "Give an example", draft: "For example, " },
  { label: "Say what must not change", draft: "This must stay the same: " },
  { label: "Ask for the brief", draft: "That is enough detail. Write the brief." },
];

/** Exactly three next steps for a project as it stands. `run` is the Engineer's progress on the project's latest brief, when there is any. */
export function suggestions(project: Project, run?: Run): Suggestion[] {
  const folder: Suggestion = { label: project.folder ? "Replace the folder" : "Choose a folder", command: "folder.choose" };
  if (project.error) return [{ label: "Try the PM again", command: "message.retry" }, { label: "Clear and start over", command: "project.fresh" }, folder];
  const last = project.messages[project.messages.length - 1];
  // The same rule as `needsFolder` in projects.ts, repeated so this file needs nothing but types from it.
  if (!project.sample && !project.folder) return last ? [folder, starting[0], starting[2]] : [folder, ...seeds];
  if (!last) return !project.sample && justStarted(project) ? [...seeds, starting[0]] : starting;
  const brief = last.role === "pm" ? project.briefs.find((candidate) => candidate.id === last.briefId) : undefined;
  const written = last.role === "pm" && last.suggestions ? last.suggestions.map((text) => ({ label: text, draft: text })) : undefined;
  if (!brief) return written ?? clarifying;
  return [nextStep(project, brief, run), ...(written?.slice(0, 2) ?? [
    { label: "Tighten the checks", draft: "Make the checks more specific: " },
    { label: "Narrow the scope", draft: "Narrow the scope: leave out " },
  ])];
}

/** What to do next with the latest brief: open it, have the Engineer implement it, apply what passed, or move on. */
function nextStep(project: Project, brief: Brief, run: Run | undefined): Suggestion {
  const another: Suggestion = { label: "Describe another change", draft: "Next, I want to " };
  if (project.openBriefId !== brief.id) return { label: "Open the brief", command: `brief.open:${brief.id}` };
  if (brief.sample || !project.folder?.targets.length || run?.busy || run?.applied) return another;
  if (run?.result?.applyToken) return { label: "Apply the tested change", command: "engineer.apply" };
  return { label: run?.result || run?.error ? "Try the Engineer again" : "Implement the brief", command: "engineer.implement" };
}

/** The draft after taking a suggestion: what was already typed is kept, with the suggestion on a new line. */
export const withSuggestion = (draft: string, text: string) => draft.trim() ? `${draft.trimEnd()}\n${text}` : text;
