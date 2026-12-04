/**
 * What is going on across the projects: the work in progress and what is waiting, for the Activity panel, and the
 * plain descriptions an outside agent reads. Pure functions of the projects and the Engineer runs.
 */
import type { Project, Projects } from "./projects";

/** One brief's Engineer progress, as much of it as matters outside the Workspace panel. */
export type Run = {
  projectId: string; briefId: string; targetPath?: string; busy?: boolean; error?: string; applied?: boolean;
  result?: { commit: string; diff: string; lint?: { status: string }; build: { status: string }; test: { status: string }; attempts?: number; applyToken?: string };
};
export type Item = { id: string; text: string; detail?: string; needsYou?: boolean };

const briefTitle = (project: Project | undefined, briefId: string) => project?.briefs.find((brief) => brief.id === briefId)?.title ?? "a brief";
const passed = (run: Run) => run.result?.lint?.status !== "failed" && run.result?.build.status === "passed" && run.result.test.status === "passed";

/** What is being worked on now, and what is waiting: on the PM, or on the person at the window. */
export function activity({ projects }: Projects, runs: Run[]): { working: Item[]; waiting: Item[] } {
  const working: Item[] = [];
  const waiting: Item[] = [];
  for (const project of projects) {
    if (project.busy) working.push({ id: `pm:${project.id}`, text: "PM is replying", detail: project.title });
    if (project.error) waiting.push({ id: `error:${project.id}`, text: "PM could not reply; retry", detail: project.title, needsYou: true });
    else if (project.queued?.length) waiting.push({
      id: `queued:${project.id}`, detail: project.title,
      text: `${project.queued.length} queued ${project.queued.length === 1 ? "message" : "messages"}, ${project.busy ? "to steer the PM after this reply" : "waiting for the PM"}`,
    });
  }
  for (const run of runs) {
    const project = projects.find((candidate) => candidate.id === run.projectId);
    if (!project) continue;
    const detail = `${briefTitle(project, run.briefId)} · ${project.title}`;
    const id = `${run.projectId}:${run.briefId}`;
    if (run.busy) working.push({ id: `engineer:${id}`, text: run.result ? "Engineer is applying a change" : "Engineer is building a candidate", detail });
    else if (run.result?.applyToken && !run.applied && passed(run)) waiting.push({ id: `apply:${id}`, text: "Checked change is ready to apply", detail, needsYou: true });
  }
  return { working, waiting };
}

const runSummary = ({ briefId, targetPath, busy, error, applied, result }: Run, full: boolean) => ({
  briefId, targetPath, busy: !!busy, error, applied: !!applied,
  lint: result?.lint?.status, build: result?.build.status, test: result?.test.status, attempts: result?.attempts, commit: result?.commit, readyToApply: !!result?.applyToken && !applied,
  ...(full ? { diff: result?.diff } : {}),
});

/** Every project in brief, for an outside agent deciding where to look. `working` is false once nothing is in progress or queued. */
export function overview(state: Projects, runs: Run[]) {
  return {
    openProjectId: state.openId,
    working: state.projects.some((project) => project.busy || (!project.error && project.queued?.length)) || runs.some((run) => run.busy),
    projects: state.projects.map((project) => ({
      id: project.id, title: project.title, kind: project.sample ? "sample" : "pm",
      pmReplying: !!project.busy, pmError: project.error, queuedMessages: project.queued?.length ?? 0, messages: project.messages.length,
      folder: project.folder ? { name: project.folder.name, path: project.folder.path } : null,
      openBriefId: project.openBriefId,
      briefs: project.briefs.map((brief) => ({ id: brief.id, title: brief.title })),
      engineer: runs.filter((run) => run.projectId === project.id).map((run) => runSummary(run, false)),
    })),
  };
}

/** One project in full. Long conversations are cut to their most recent messages. */
export function projectDetail(state: Projects, runs: Run[], id: string) {
  const project = state.projects.find((candidate) => candidate.id === id);
  if (!project) return undefined;
  const recent = project.messages.slice(-100);
  return {
    id: project.id, title: project.title, kind: project.sample ? "sample" : "pm", open: state.openId === project.id,
    pmReplying: !!project.busy, pmError: project.error, draft: project.draft, queued: project.queued ?? [],
    folder: project.folder ?? null, openBriefId: project.openBriefId,
    earlierMessagesOmitted: project.messages.length - recent.length,
    conversation: recent.map(({ role, text, briefId }) => ({ from: role, text, briefId })),
    briefs: project.briefs.map((brief) => brief.sample
      ? { id: brief.id, title: brief.title, kind: "sample", outcome: brief.outcome, scope: brief.scope, howToCheck: brief.check }
      : { id: brief.id, title: brief.title, kind: "pm", changes: brief.scope, staysTheSame: brief.staysSame, checks: brief.check }),
    engineer: runs.filter((run) => run.projectId === project.id).map((run) => runSummary(run, true)),
  };
}
