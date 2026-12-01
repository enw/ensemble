import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { CommandPalette } from "./CommandPalette";

/** How to take a change back and make it again. A command returns one when its effect can be undone. */
export type Reversal = { undo: () => void; redo: () => void };

/**
 * One thing the user can do. Every button, shortcut and palette entry runs a command, so there is one place where an
 * action is named, enabled or disabled, run, and recorded for undo.
 */
export type Command = {
  id: string;
  /** What the palette and the undo entry call it, e.g. "Delete project: Notes search". */
  title: string;
  group: string;
  shortcut?: string;
  disabled?: boolean;
  /** Left out of the palette: the same action is already listed by another part of the window. */
  hidden?: boolean;
  run: () => Reversal | void | Promise<Reversal | void>;
};

type Done = Reversal & { title: string };
type Registry = {
  sources: Map<string, Command[]>;
  execute: (command: Command) => void;
  openPalette: () => void;
};

const Context = createContext<Registry | null>(null);
const maxHistory = 100;
const editing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** Holds every part of the window's commands, runs them, keeps the undo history, and shows the palette on ⌘K. */
export function CommandProvider({ children }: { children: React.ReactNode }) {
  const sources = useRef(new Map<string, Command[]>()).current;
  const done = useRef<Done[]>([]);
  const undone = useRef<Done[]>([]);
  const [, setVersion] = useState(0);
  const [open, setOpen] = useState(false);
  const changed = () => setVersion((version) => version + 1);

  function execute(command: Command) {
    if (command.disabled) return;
    void Promise.resolve(command.run()).then((reversal) => {
      if (!reversal) return;
      done.current = [...done.current, { title: command.title, ...reversal }].slice(-maxHistory);
      undone.current = [];
      changed();
    }, () => {});
  }
  function step(from: React.RefObject<Done[]>, to: React.RefObject<Done[]>, direction: "undo" | "redo") {
    const last = from.current[from.current.length - 1];
    if (!last) return;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, last];
    last[direction]();
    changed();
  }
  const lastDone = done.current[done.current.length - 1];
  const lastUndone = undone.current[undone.current.length - 1];
  const history: Command[] = [
    { id: "edit.undo", group: "Edit", title: lastDone ? `Undo ${lastDone.title}` : "Undo", shortcut: "⌘Z", disabled: !lastDone, run: () => step(done, undone, "undo") },
    { id: "edit.redo", group: "Edit", title: lastUndone ? `Redo ${lastUndone.title}` : "Redo", shortcut: "⇧⌘Z", disabled: !lastUndone, run: () => step(undone, done, "redo") },
  ];
  const latest = useRef({ execute, history });
  latest.current = { execute, history };

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "k" && !event.shiftKey) { event.preventDefault(); setOpen((value) => !value); }
      // In a text field, ⌘Z belongs to the text being typed.
      else if (key === "z" && !editing(event.target)) { event.preventDefault(); latest.current.execute(latest.current.history[event.shiftKey ? 1 : 0]); }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const registry = useRef<Registry>({ sources, execute: (command) => latest.current.execute(command), openPalette: () => setOpen(true) }).current;
  return (
    <Context.Provider value={registry}>
      {children}
      {open && <CommandPalette commands={[...[...sources.values()].flat(), ...history].filter((command) => !command.hidden)} onRun={(command) => { setOpen(false); execute(command); }} onClose={() => setOpen(false)} />}
    </Context.Provider>
  );
}

/**
 * Offer commands from one part of the window. `run` runs one of them by id, as it stands at that moment; `execute` runs
 * a command made on the spot, for an action that carries a value such as a typed name.
 */
export function useCommands(source: string, commands: Command[]) {
  const registry = useContext(Context);
  if (!registry) throw new Error("useCommands needs a CommandProvider.");
  useEffect(() => { registry.sources.set(source, commands); });
  useEffect(() => () => { registry.sources.delete(source); }, [registry, source]);
  const current = useRef(commands);
  current.current = commands;
  return {
    run: (id: string) => { const command = current.current.find((candidate) => candidate.id === id); if (command) registry.execute(command); },
    execute: registry.execute,
    openPalette: registry.openPalette,
  };
}
