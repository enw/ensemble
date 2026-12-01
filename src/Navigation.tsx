import { FileText, Layers2, MessageSquare } from "lucide-react";
import type { Conversation } from "./conversations";

/** The list of projects, each with its briefs nested beneath it. */
export function Navigation({ conversations, activeId, onSelect, onOpenBrief }: {
  conversations: Conversation[];
  activeId: string;
  onSelect: (id: string) => void;
  onOpenBrief: (projectId: string, briefId: string) => void;
}) {
  return (
    <aside className="navigation" aria-label="Navigation">
      <div className="brand">
        <span className="brand-mark">
          <Layers2 size={18} strokeWidth={2.2} />
        </span>
        <span>ensemble</span>
      </div>
      <div className="nav-section">
        <div className="section-label">WORKSPACE</div>
        <div className="nav-item active">
          <MessageSquare size={16} aria-hidden="true" />
          <span>Projects</span>
          <span className="nav-count">{conversations.length}</span>
        </div>
      </div>
      <nav className="nav-section conversations" aria-label="Projects">
        <div className="section-label">RECENT</div>
        {conversations.map((conversation) => (
          <div key={conversation.id}>
            <button
              type="button"
              className="conversation-choice"
              aria-current={conversation.id === activeId ? "page" : undefined}
              onClick={() => onSelect(conversation.id)}
            >
              <span className="conversation-dot" aria-hidden="true" />
              <span>{conversation.title}</span>
            </button>
            {conversation.briefs.length > 0 && <ul className="project-briefs" aria-label={`${conversation.title} briefs`}>
              {conversation.briefs.map((brief) => <li key={brief.id}>
                <button
                  type="button"
                  className="brief-choice"
                  aria-label={`Brief: ${brief.title}`}
                  aria-pressed={conversation.id === activeId && conversation.selectedBriefId === brief.id && !conversation.openDocument}
                  onClick={() => onOpenBrief(conversation.id, brief.id)}
                >
                  <FileText size={13} aria-hidden="true" />
                  <span>{brief.title}</span>
                </button>
              </li>)}
            </ul>}
          </div>
        ))}
      </nav>
      <div className="nav-footer">
        <span className="profile-avatar">Y</span>
        <span>
          <strong>Your workspace</strong>
          <small>Local session</small>
        </span>
      </div>
    </aside>
  );
}
