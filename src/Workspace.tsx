import React, { useRef, useState } from "react";
import { useCommands, type Reversal } from "./commands";

type Panel = "Navigation" | "Chat" | "Workspace";
const initialOrder: Panel[] = ["Navigation", "Chat", "Workspace"];
const minimum: Record<Panel, number> = {
  Navigation: 180,
  Chat: 280,
  Workspace: 220,
};
const initialWeights: Record<Panel, number> = {
  Navigation: 1,
  Chat: 3,
  Workspace: 1.4,
};

export function Workspace({
  panels,
  titles,
  actions,
}: {
  panels: Record<Panel, React.ReactNode>;
  /** What a panel's header shows when it is not the panel's own name. */
  titles?: Partial<Record<Panel, string>>;
  /** Extra controls for the top bar, shown before Reset layout. */
  actions?: React.ReactNode;
}) {
  const [order, setOrder] = useState(initialOrder);
  const [weights, setWeights] = useState(initialWeights);
  const workspace = useRef<HTMLDivElement>(null);

  /** A layout change that undo can take back. */
  function arrange(nextOrder: Panel[], nextWeights: Record<Panel, number>): Reversal {
    const before = { order, weights };
    const set = (layout: typeof before) => { setOrder(layout.order); setWeights(layout.weights); };
    set({ order: nextOrder, weights: nextWeights });
    return { undo: () => set(before), redo: () => set({ order: nextOrder, weights: nextWeights }) };
  }
  function move(panel: Panel, direction: number): Reversal {
    const result = [...order];
    const index = result.indexOf(panel);
    [result[index], result[index + direction]] = [result[index + direction], result[index]];
    return arrange(result, weights);
  }

  function resize(left: Panel, right: Panel, delta: number) {
    const container = workspace.current;
    if (!container) return;
    const leftElement = container.querySelector<HTMLElement>(
      `[data-panel="${left}"]`,
    );
    const rightElement = container.querySelector<HTMLElement>(
      `[data-panel="${right}"]`,
    );
    if (!leftElement || !rightElement) return;
    const leftWidth = leftElement.getBoundingClientRect().width;
    const rightWidth = rightElement.getBoundingClientRect().width;
    const change = Math.max(
      minimum[left] - leftWidth,
      Math.min(delta, rightWidth - minimum[right]),
    );
    const available =
      container.clientWidth -
      16 -
      Object.values(minimum).reduce((a, b) => a + b, 0);
    if (available <= 0) return;
    // Preserve the third panel's share of the available space.
    const leftExtra = leftWidth - minimum[left] + change;
    const rightExtra = rightWidth - minimum[right] - change;
    const other = order.find((panel) => panel !== left && panel !== right)!;
    const otherElement = container.querySelector<HTMLElement>(
      `[data-panel="${other}"]`,
    )!;
    setWeights({
      ...weights,
      [left]: Math.max(0, leftExtra),
      [right]: Math.max(0, rightExtra),
      [other]: Math.max(
        0,
        otherElement.getBoundingClientRect().width - minimum[other],
      ),
    });
  }

  function startDrag(
    event: React.PointerEvent<HTMLDivElement>,
    left: Panel,
    right: Panel,
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    let previousX = event.clientX;
    const divider = event.currentTarget;
    function onMove(moveEvent: PointerEvent) {
      resize(left, right, moveEvent.clientX - previousX);
      previousX = moveEvent.clientX;
    }
    function stop() {
      divider.removeEventListener("pointermove", onMove);
      divider.removeEventListener("pointerup", stop);
      divider.removeEventListener("pointercancel", stop);
      divider.removeEventListener("lostpointercapture", stop);
    }
    divider.addEventListener("pointermove", onMove);
    divider.addEventListener("pointerup", stop);
    divider.addEventListener("pointercancel", stop);
    divider.addEventListener("lostpointercapture", stop);
  }

  const totalWeight = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
  const minTotal = Object.values(minimum).reduce((a, b) => a + b, 0) + 16;
  const columns = order
    .map(
      (panel) =>
        `calc(${minimum[panel]}px + (100% - ${minTotal}px) * ${weights[panel] / totalWeight})`,
    )
    .join(" 8px ");
  const unchanged = order.every((panel, index) => panel === initialOrder[index]) && order.every((panel) => weights[panel] === initialWeights[panel]);
  // Dragging a divider is direct manipulation, like typing, and is not a command.
  const name = (panel: Panel) => panel === "Chat" ? "Project" : panel;
  const { run } = useCommands("layout", [
    { id: "layout.reset", group: "Layout", title: "Reset layout", disabled: unchanged, run: () => arrange(initialOrder, initialWeights) },
    ...order.flatMap((panel, index) => [
      { id: `layout.left:${panel}`, group: "Layout", title: `Move ${name(panel)} left`, disabled: index === 0, run: () => move(panel, -1) },
      { id: `layout.right:${panel}`, group: "Layout", title: `Move ${name(panel)} right`, disabled: index === order.length - 1, run: () => move(panel, 1) },
    ]),
  ]);
  return (
    <div className="workspace-shell">
      <div className="layout-toolbar" aria-label="Layout controls">
        <span className="brand">
          {/* The Trio mark from assets/icon.svg, redrawn here because the renderer cannot load files outside src. */}
          <svg className="brand-mark" viewBox="100 100 824 824" aria-hidden="true">
            <rect x="100" y="100" width="824" height="824" rx="186" fill="#405c48" />
            <g style={{ isolation: "isolate" }}>
              <circle cx="512" cy="420" r="172" fill="#f3f1e8" opacity=".92" style={{ mixBlendMode: "screen" }} />
              <circle cx="408" cy="600" r="172" fill="#8fb39b" opacity=".92" style={{ mixBlendMode: "screen" }} />
              <circle cx="616" cy="600" r="172" fill="#d6b06a" opacity=".92" style={{ mixBlendMode: "screen" }} />
            </g>
          </svg>
          ensemble
        </span>
        {actions}
        <button
          type="button"
          className="btn quiet"
          disabled={unchanged}
          onClick={() => run("layout.reset")}
        >
          Reset layout
        </button>
      </div>
      <div
        className="workspace"
        ref={workspace}
        style={{ gridTemplateColumns: columns }}
      >
        {order.flatMap((panel, index) => {
          const panelNode = (
            <section
              className="panel"
              data-panel={panel}
              key={panel}
              aria-label={`${panel} panel`}
            >
              <div className="panel-controls">
                <span title={titles?.[panel]}>{titles?.[panel] ?? panel}</span>
                <button
                  type="button"
                  className="btn icon quiet"
                  aria-label={`Move ${panel} left`}
                  disabled={index === 0}
                  onClick={() => run(`layout.left:${panel}`)}
                >
                  ←
                </button>
                <button
                  type="button"
                  className="btn icon quiet"
                  aria-label={`Move ${panel} right`}
                  disabled={index === order.length - 1}
                  onClick={() => run(`layout.right:${panel}`)}
                >
                  →
                </button>
              </div>
              {panels[panel]}
            </section>
          );
          if (index === order.length - 1) return [panelNode];
          const right = order[index + 1];
          return [
            panelNode,
            <div
              key={`divider-${panel}-${right}`}
              className="divider"
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label={`Resize ${panel} and ${right}`}
              onPointerDown={(event) => startDrag(event, panel, right)}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  event.preventDefault();
                  resize(panel, right, event.key === "ArrowLeft" ? -20 : 20);
                }
              }}
            />,
          ];
        })}
      </div>
    </div>
  );
}
