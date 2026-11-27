import React, { useState } from "react";

export type Proposal = { key: string; label: string };

export function ProposalPicker({ proposals, selected, onSelect, onClose }: {
  proposals: Proposal[];
  selected: string | null;
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="proposal-picker">
      <button type="button" className="workspace-picker" aria-expanded={expanded} aria-controls="workspace-proposals" onClick={() => setExpanded(!expanded)}>
        <span className="workspace-avatar">E</span>
        <span><strong>My workspace</strong><small>Personal workspace</small></span>
        <span className="picker-icon" aria-hidden="true">{expanded ? "▾" : "▸"}</span>
      </button>
      {expanded && <div id="workspace-proposals" className="proposals" aria-label="Proposals">
        <div className="section-label">PROPOSALS</div>
        {proposals.length === 0 && <small className="proposals-empty">No proposals open</small>}
        {proposals.map((proposal) => <div className="proposal-row" key={proposal.key}>
          <button type="button" className="proposal-choice" aria-pressed={selected === proposal.key} onClick={() => onSelect(proposal.key)}>{proposal.label}</button>
          <button type="button" className="proposal-close" aria-label={`Close ${proposal.label}`} onClick={() => onClose(proposal.key)}>×</button>
        </div>)}
      </div>}
    </div>
  );
}
