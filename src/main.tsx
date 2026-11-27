import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowUp, ChevronsUpDown, Layers2, MessageSquare, PanelRight, Sparkles } from 'lucide-react';
import './style.css';

type Message = { id: number; role: 'you' | 'pm'; text: string };

const scriptedReply = "Thanks for sharing this. I’ll help you shape the request into a clear, manageable scope before any work begins. What outcome matters most to you?";

function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');

  function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setMessages((previous) => [
      ...previous,
      { id: previous.length, role: 'you', text },
      { id: previous.length + 1, role: 'pm', text: scriptedReply },
    ]);
    setDraft('');
  }

  return (
    <div className="workspace">
      <aside className="navigation" aria-label="Navigation">
        <div className="brand"><span className="brand-mark"><Layers2 size={18} strokeWidth={2.2} /></span><span>ensemble</span></div>
        <div className="workspace-picker"><span className="workspace-avatar">E</span><span><strong>My workspace</strong><small>Personal workspace</small></span><ChevronsUpDown className="picker-icon" size={15} aria-hidden="true" /></div>
        <div className="nav-section"><div className="section-label">WORKSPACE</div><div className="nav-item active" aria-current="page"><MessageSquare size={16} aria-hidden="true" /><span>Conversations</span><span className="nav-count">1</span></div></div>
        <div className="nav-section conversations"><div className="section-label">RECENT</div><div className="conversation-selected"><span className="conversation-dot" /> <span>New conversation</span></div></div>
        <div className="nav-footer"><span className="profile-avatar">Y</span><span><strong>Your workspace</strong><small>Local session</small></span></div>
      </aside>

      <main className="chat" aria-labelledby="chat-title">
        <header className="chat-header"><div><div className="eyebrow">CONVERSATION</div><h1 id="chat-title">New conversation</h1></div><span className="status"><span /> Scripted session</span></header>
        <div className="chat-body">
          <div className="timeline" aria-live="polite" aria-label="Conversation messages">
            <div className="welcome"><div className="welcome-icon"><Sparkles size={20} /></div><div className="welcome-kicker">YOUR THINKING PARTNER</div><h2>Let’s make the idea clear.</h2><p>Bring the rough idea. Together, we’ll shape a clear scope before any work begins.</p></div>
            {messages.map((message) => <article className="message" key={message.id}><div className={`message-avatar ${message.role}`}>{message.role === 'you' ? 'Y' : <Sparkles size={15} />}</div><div className="message-content"><div className="message-heading"><strong>{message.role === 'you' ? 'You' : 'PM'}</strong>{message.role === 'pm' && <span>Scripted reply</span>}</div><p>{message.text}</p></div></article>)}
          </div>
          <div className="composer-wrap"><form className="composer" onSubmit={sendMessage}><label htmlFor="message">Your message</label><textarea id="message" rows={3} placeholder="Describe what you’d like to work on…" value={draft} onChange={(event) => setDraft(event.target.value)} /><div className="composer-bottom"><span>Start with an idea, big or small</span><button type="submit" disabled={!draft.trim()} aria-label="Send message"><ArrowUp size={18} /></button></div></form><p className="composer-note">A quiet place to think things through.</p></div>
        </div>
      </main>

      <aside className="canvas" aria-labelledby="canvas-title"><header className="canvas-header"><div><div className="eyebrow">WORKSPACE</div><h2 id="canvas-title">Canvas</h2></div><PanelRight size={17} aria-hidden="true" /></header><div className="canvas-empty"><div className="canvas-icon"><Layers2 size={21} /></div><h3>Space for the details</h3><p>Briefs and other things you’re working on will appear here, alongside your conversation.</p><span>NOTHING HERE YET</span></div><div className="canvas-footer">A little room to think.</div></aside>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
