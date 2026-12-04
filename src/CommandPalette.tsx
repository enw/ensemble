import { useState } from "react";
import type { Command } from "./commands";

/** The ⌘K popup: type to filter every command, arrow keys to move, Return to run, Escape to close. */
export function CommandPalette({ commands, onRun, onClose }: { commands: Command[]; onRun: (command: Command) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = commands.filter((command) => words.every((word) => `${command.group} ${command.title}`.toLowerCase().includes(word)));
  const active = Math.min(index, shown.length - 1);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") { event.preventDefault(); onClose(); }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (shown.length) setIndex((active + (event.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    }
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (shown[active] && !shown[active].disabled) onRun(shown[active]);
    }
  }
  return (
    <div className="palette-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Commands" onKeyDown={onKeyDown}>
        <input
          autoFocus
          role="combobox"
          aria-label="Search commands"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown[active] ? `palette-${active}` : undefined}
          placeholder="Type a command…"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
        />
        <ul id="palette-list" role="listbox" aria-label="Commands">
          {shown.map((command, position) => (
            <li
              key={command.id}
              id={`palette-${position}`}
              role="option"
              aria-selected={position === active}
              aria-disabled={command.disabled || undefined}
              ref={position === active ? (node) => node?.scrollIntoView({ block: "nearest" }) : undefined}
              onMouseMove={() => setIndex(position)}
              onClick={() => { if (!command.disabled) onRun(command); }}
            >
              <small>{command.group}</small>
              <span>{command.title}</span>
              {command.shortcut && <kbd>{command.shortcut}</kbd>}
            </li>
          ))}
          {shown.length === 0 && <li className="palette-empty" role="presentation">No matching command</li>}
        </ul>
      </div>
    </div>
  );
}
