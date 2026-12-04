import { useEffect, useRef, useState } from "react";
import { useCommands } from "./commands";

/** Whether another agent may operate the window, and how it connects when it may. */
export type OutsideStatus = { enabled: boolean; url?: string; token?: string; error?: string };
/** What an outside agent says it is doing, shown in the Activity panel. */
export type OutsideReport = { status: "working" | "waiting" | "done"; note?: string; plan?: string[]; step?: number };
export type Outside = { status: OutsideStatus; report?: OutsideReport; calls: string[]; connection?: string };

declare global {
  interface Window {
    /** Absent when the renderer runs outside Electron, as in the container smoke check. */
    outsideControl?: {
      status: () => Promise<OutsideStatus>;
      set: (enabled: boolean) => Promise<OutsideStatus>;
      onRequest: (listener: (request: unknown) => void) => void;
      reply: (id: number, result: unknown) => Promise<void>;
    };
  }
}

/**
 * Outside control, seen from the window: answers each request an outside agent makes by reading the projects or running
 * a command, and keeps what the Activity panel shows about it. The main process owns the switch and the server.
 */
export function useOutsideControl(read: { overview: () => object; project: (id: string) => object | undefined }): Outside {
  const [status, setStatus] = useState<OutsideStatus>({ enabled: false });
  const [report, setReport] = useState<OutsideReport>();
  const [calls, setCalls] = useState<string[]>([]);
  // How another program connects. The token is only ever copied, never shown.
  const connection = status.url && status.token ? `claude mcp add --transport http ensemble ${status.url} --header "Authorization: Bearer ${status.token}"` : undefined;
  const commands = useCommands("outside", [
    {
      id: "outside.toggle", group: "Outside", title: status.enabled ? "Turn outside control off" : "Turn outside control on", hidden: !window.outsideControl, disabled: !window.outsideControl,
      run: async () => { const next = await window.outsideControl!.set(!status.enabled); setStatus(next); if (!next.enabled) { setReport(undefined); setCalls([]); } },
    },
    {
      id: "outside.copy", group: "Outside", title: "Copy the connection command", hidden: !connection, disabled: !connection,
      run: async () => { await window.systemClipboard.writeText(connection!).then(() => note("Connection command copied"), () => note("Could not copy the connection command")); },
    },
  ]);
  const note = (text: string) => setCalls((previous) => previous[0] === text ? previous : [text, ...previous].slice(0, 6));
  const latest = useRef({ read, commands, note });
  latest.current = { read, commands, note };

  // An agent sends its next request as soon as the last is answered. Each one is answered only after the window has
  // rendered what it changed, so the next finds the right project open and the right commands on offer.
  const [settled, setSettled] = useState(0);
  const queue = useRef<{ waiting: unknown[]; answering?: { id: number; result: unknown } }>({ waiting: [] });
  function next() {
    const slot = queue.current;
    while (!slot.answering && slot.waiting.length) {
      const request = slot.waiting.shift();
      if (!request || typeof request !== "object" || typeof (request as { id: unknown }).id !== "number") continue;
      const { id, kind, payload } = request as { id: number; kind: unknown; payload: unknown };
      slot.answering = { id, result: handle(kind, payload) };
      setSettled((count) => count + 1);
    }
  }
  function handle(kind: unknown, payload: unknown): unknown {
    const { read, commands, note } = latest.current;
    if (kind === "overview") { note("Read the overview"); return read.overview(); }
    if (kind === "project" && typeof payload === "string") { note("Read a project"); return read.project(payload) ?? { error: "No such project." }; }
    if (kind === "commands") { note("Listed the commands"); return commands.all().map(({ id, title, group, disabled, input }) => ({ id, title, group, disabled: !!disabled, input })); }
    if (kind === "run" && payload && typeof payload === "object") {
      const { commandId, input } = payload as { commandId: unknown; input: unknown };
      const command = commands.all().find((candidate) => candidate.id === commandId);
      const refused = typeof commandId === "string" && (input === undefined || typeof input === "string") ? commands.runFromOutside(commandId, input) : "Invalid command request.";
      note(refused ? "Tried a command that could not run" : `Ran: ${command?.title}`);
      return refused ? { error: refused } : { ran: command?.title };
    }
    if (kind === "report" && payload && typeof payload === "object") { setReport(payload as OutsideReport); return { shown: true }; }
    return { error: "Ensemble does not understand that request." };
  }
  // Runs after the render that followed the request, and after every panel has offered its commands again.
  useEffect(() => {
    const { answering } = queue.current;
    if (!answering) return;
    queue.current.answering = undefined;
    void window.outsideControl?.reply(answering.id, answering.result).catch(() => {});
    next();
  }, [settled]);
  const pump = useRef(next);
  pump.current = next;
  useEffect(() => {
    const bridge = window.outsideControl;
    if (!bridge) return;
    void bridge.status().then(setStatus, () => {});
    bridge.onRequest((request) => { queue.current.waiting.push(request); pump.current(); });
  }, []);
  return { status, report, calls, connection };
}
