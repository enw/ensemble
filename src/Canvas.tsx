import { useEffect, useRef, useState } from "react";
import { Layers2, PanelRight } from "lucide-react";
import { projectDocuments, type ProjectDocument } from "./conversations";

export type Brief = {
  id: string; title: string; outcome: string; scope: string; check: string;
  staysSame?: string; live?: boolean;
};
type Check = { status: "passed" | "failed" | "not_run"; exitCode: number | null; output: string };
export type EngineerResult = { commit: string; replacement: string; diff: string; build: Check; test: Check; applyToken?: string };
export type Project = { name: string; path: string; targets: string[] };
/** One brief's Engineer progress. Owned by the app so it survives leaving the brief and coming back. */
export type EngineerState = { targetPath?: string; busy?: boolean; error?: string; result?: EngineerResult; applied?: boolean };

/** The brief as plain text: what Copy brief puts on the clipboard and what the Engineer receives. */
function briefText(brief: Brief): string {
  return brief.live
    ? `Title: ${brief.title}\nChanges: ${brief.scope}\nStays the same: ${brief.staysSame}\nChecks: ${brief.check}`
    : `Title: ${brief.title}\nOutcome: ${brief.outcome}\nScope: ${brief.scope}\nHow to check: ${brief.check}`;
}

export function Canvas({ brief, briefs = [], onOpenBrief, onShowBriefs, onDeleteBrief, folder, engineer: state = {}, onEngineer, openDocument, onOpenDocument }: {
  /** The open brief, the project's briefs it was opened from, and how to move between the two. */
  brief?: Brief; briefs?: Brief[]; onOpenBrief?: (id: string) => void; onShowBriefs?: () => void; onDeleteBrief?: (id: string) => void;
  folder?: Project; engineer?: EngineerState; onEngineer?: (state: EngineerState) => void;
  /** The project document shown instead of the brief, and how to switch between them. */
  openDocument?: ProjectDocument["id"]; onOpenDocument?: (id: ProjectDocument["id"]) => void;
}) {
  const shownDocument = projectDocuments.find((item) => item.id === openDocument);
  const targetPath = state.targetPath ?? folder?.targets[0] ?? "";
  // Results are reported even after this view is replaced, so a run finished elsewhere is there on return.
  const setState = (next: EngineerState) => onEngineer?.({ targetPath, ...next });
  const [copied, setCopied] = useState<{ brief: Brief; note: string }>();
  const current = useRef(true);
  useEffect(() => { current.current = true; return () => { current.current = false; }; }, []);

  async function implement() {
    if (!brief?.live || !folder || state.busy) return;
    setState({ busy: true });
    try {
      const result = await window.localEngineer.run({ folder: folder.path, brief: briefText(brief), targetPath });
      setState(result ? { result } : {});
    } catch (error) {
      setState({ error: error instanceof Error ? error.message : "Engineer could not complete the request." });
    }
  }

  async function copy() {
    if (!brief) return;
    const note = await window.systemClipboard.writeText(briefText(brief)).then(() => "Brief copied", () => "Could not copy the brief");
    if (current.current) setCopied({ brief, note });
  }

  async function apply() {
    const result = state.result;
    if (!result?.applyToken || state.busy || state.applied) return;
    setState({ result, busy: true });
    try {
      const outcome = await window.localEngineer.apply(result.applyToken);
      setState({ result, applied: outcome.applied });
    } catch (error) {
      setState({ result, error: error instanceof Error ? error.message : "Apply failed. Run Engineer again." });
    }
  }

  return <aside className="canvas" aria-labelledby="canvas-title">
    <header className="canvas-header"><div><div className="eyebrow">DETAILS</div><h2 id="canvas-title">Workspace</h2></div><PanelRight size={17} aria-hidden="true" /></header>
    <div className="canvas-tabs" role="tablist" aria-label="Project documents">
      <button type="button" role="tab" aria-selected={!shownDocument} onClick={onShowBriefs}>Briefs</button>
      {projectDocuments.map((item) => <button type="button" role="tab" key={item.id} aria-selected={item.id === openDocument} onClick={() => onOpenDocument?.(item.id)}>{item.title}</button>)}
    </div>
    {shownDocument ? <div className="canvas-brief">
      <div className="eyebrow">PROJECT DOCUMENT · NOT WRITTEN YET</div>
      <h3>{shownDocument.title}</h3>
      <p>{shownDocument.purpose}</p>
      <p className="document-empty">Nothing here yet.</p>
    </div> : brief ? <div className="canvas-brief">
      <button type="button" className="all-briefs" onClick={onShowBriefs}>← All briefs</button>
      <div className="eyebrow">{brief.live ? "DRAFT SCOPE BRIEF · REPOSITORY NOT INSPECTED" : "SAMPLE SCOPE BRIEF"}</div>
      <h3>{brief.title}</h3>
      {!brief.live && <><h4>Outcome</h4><p>{brief.outcome}</p></>}
      <h4>{brief.live ? "Changes" : "Scope"}</h4><p>{brief.scope}</p>
      {brief.live && <><h4>Stays the same</h4><p>{brief.staysSame}</p></>}
      <h4>How to check</h4><p>{brief.check}</p>
      <p className="copy-brief"><button type="button" onClick={() => void copy()}>Copy brief</button> {brief.live && onDeleteBrief && <button type="button" className="delete-brief" onClick={() => onDeleteBrief(brief.id)}>Delete brief</button>} <span aria-live="polite">{copied?.brief === brief ? copied.note : ""}</span></p>
      {brief.live && <section aria-label="Engineer">
        <h4>Engineer</h4>
        {!folder && <p>Choose a folder to implement this.</p>}
        {folder && folder.targets.length > 1 && <label>Target file <select value={targetPath} disabled={state.busy} onChange={(event) => onEngineer?.({ targetPath: event.target.value })}>{folder.targets.map((target) => <option key={target} value={target}>{target}</option>)}</select></label>}
        <button type="button" disabled={!folder || state.busy} onClick={() => void implement()}>Implement this</button>
        {state.busy && <p role="status">{state.result ? "Applying change…" : "Building candidate…"}</p>}
        {state.error && <p role="alert">{state.result ? "Apply failed" : "Engineer failed"}: {state.error}</p>}
        {state.result && <>
          <p role="status">{state.result.build.status === "failed" ? "Build failed" : state.result.test.status === "failed" ? "Test failed" : state.result.build.status === "passed" && state.result.test.status === "passed" ? "Build and test passed" : "Checks incomplete"}</p>
          <p>Base commit: {state.result.commit}. {state.applied ? `Change applied to ${targetPath}; nothing was staged or committed. Restart the app to see changes.` : "Original project files were not modified."}</p>
          {state.result.applyToken && !state.applied && <button type="button" disabled={state.busy} onClick={() => void apply()}>Apply change</button>}
          <h4>Build: {state.result.build.status}</h4><pre>{state.result.build.output}</pre>
          <h4>Test: {state.result.test.status}</h4><pre>{state.result.test.output}</pre>
          <h4>Proposed diff: {targetPath}</h4><pre className="replacement">{state.result.diff}</pre>
          <h4>Proposed replacement: {targetPath}</h4><pre className="replacement">{state.result.replacement}</pre>
        </>}
      </section>}
    </div> : briefs.length > 0 ? <div className="canvas-brief">
      <div className="eyebrow">BRIEFS</div>
      <ul className="brief-list" aria-label="Briefs">
        {briefs.map((item) => <li key={item.id}><button type="button" onClick={() => onOpenBrief?.(item.id)}><strong>{item.title}</strong><small>{item.live ? "Draft scope brief" : "Sample scope brief"}</small></button></li>)}
      </ul>
    </div> : <div className="canvas-empty"><div className="canvas-icon"><Layers2 size={21} /></div><h3>Space for the details</h3><p>This project's briefs will be listed here.</p><span>NOTHING HERE YET</span></div>}
    <div className="canvas-footer">A little room to think.</div>
  </aside>;
}
