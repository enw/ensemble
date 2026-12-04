import { useState } from "react";
import { Activity, ChevronDown } from "lucide-react";
import type { Item } from "./activity";
import { useCommands } from "./commands";
import type { Outside } from "./outside";

/**
 * The floating Activity panel: what the PM and the Engineer are doing, what is waiting, and, when outside control is
 * on, the connected agent's plan and recent actions. Collapsed, it is a pill with the counts.
 */
export function StatusDashboard({ working, waiting, outside }: { working: Item[]; waiting: Item[]; outside: Outside }) {
  const [shown, setShown] = useState(false);
  const { run } = useCommands("activity", [{ id: "activity.toggle", group: "Activity", title: shown ? "Hide activity" : "Show activity", run: () => setShown(!shown) }]);
  const { status, report, calls } = outside;
  const needsYou = waiting.filter((item) => item.needsYou).length;
  const agent = status.enabled && report && report.status !== "done" ? 1 : 0;
  const summary = [working.length + agent && `${working.length + agent} working`, waiting.length && `${waiting.length} waiting`].filter(Boolean).join(" · ") || "Idle";

  if (!shown) return (
    <button type="button" className={`activity-pill ${needsYou ? "needs-you" : ""}`} aria-label={`Activity: ${summary}`} title="Show activity" onClick={() => run("activity.toggle")}>
      <Activity size={13} aria-hidden="true" /> {summary}{status.enabled && <span className="activity-outside">outside control on</span>}
    </button>
  );
  const list = (label: string, items: Item[], empty: string) => (
    <section aria-label={label}>
      <h3>{label}</h3>
      {items.length === 0 ? <p className="activity-empty">{empty}</p> : <ul>{items.map((item) => (
        <li key={item.id} className={item.needsYou ? "needs-you" : undefined}><span>{item.text}{item.needsYou && <em> · needs you</em>}</span>{item.detail && <small>{item.detail}</small>}</li>
      ))}</ul>}
    </section>
  );
  return (
    <aside className="activity" aria-label="Activity">
      <header>
        <strong><Activity size={13} aria-hidden="true" /> Activity</strong>
        <button type="button" className="btn icon quiet" aria-label="Hide activity" title="Hide activity" onClick={() => run("activity.toggle")}><ChevronDown size={14} aria-hidden="true" /></button>
      </header>
      {list("Working", working, "Nothing is running.")}
      {list("Waiting", waiting, "Nothing is waiting.")}
      {window.outsideControl && <section aria-label="Outside control">
        <h3>Outside control</h3>
        <p>{status.enabled ? status.url ? <>On at <code>{status.url}</code></> : `On, but not listening: ${status.error ?? "the server did not start"}` : "Off. Other programs cannot read or operate Ensemble."}</p>
        <p className="activity-actions">
          <button type="button" className={status.enabled ? "btn danger" : "btn"} aria-pressed={status.enabled} onClick={() => run("outside.toggle")}>{status.enabled ? "Turn off" : "Turn on…"}</button>
          {outside.connection && <button type="button" className="btn" onClick={() => run("outside.copy")}>Copy connection command</button>}
        </p>
        {status.enabled && report && <div className="activity-agent" aria-label="Agent report">
          <p><b>Agent {report.status === "done" ? "finished" : report.status === "waiting" ? "is waiting" : "is working"}</b>{report.note && <>: {report.note}</>}</p>
          {report.plan && <ol>{report.plan.map((step, index) => (
            <li key={index} aria-current={index === report.step && report.status !== "done" ? "step" : undefined} className={report.status === "done" || index < (report.step ?? 0) ? "done" : undefined}>{step}</li>
          ))}</ol>}
        </div>}
        {status.enabled && calls.length > 0 && <ul className="activity-calls" aria-label="Recent outside actions">{calls.map((call, index) => <li key={index}>{call}</li>)}</ul>}
      </section>}
    </aside>
  );
}
