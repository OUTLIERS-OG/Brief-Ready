import { useRef, useState } from 'react';
import { Copy, Download, Printer, X } from 'lucide-react';
import { briefText, newId, type Workspace } from '@/lib/brief/workspace';

type Props = { ws: Workspace; update: (next: Workspace) => void; copy: (text: string, done: string) => void };

export default function Brief({ ws, update, copy }: Props) {
  const [draft, setDraft] = useState('');
  const [actionAnnouncement, setActionAnnouncement] = useState('');
  const announcementSequence = useRef(0);
  const text = briefText(ws);
  const setCheck = (id: string, change: object) => update({ ...ws, checklist: ws.checklist.map(c => c.id === id ? { ...c, ...change } : c) });
  function announce(message: string) {
    announcementSequence.current += 1;
    setActionAnnouncement(`${message} (Action ${announcementSequence.current})`);
  }
  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const filename = `${ws.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'brief'}.txt`;
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce(`${filename} download initiated.`);
  }
  function print() {
    announce('Print dialog opening.');
    window.setTimeout(() => window.print(), 150);
  }
  return (
    <div className="stack loose">
      <label className="stack tight">Brief title<input className="field" value={ws.title} onChange={e => update({ ...ws, title: e.target.value })} /></label>
      <section>
        <h3>Deliverables</h3>
        {ws.checklist.length === 0 && <p className="empty-line">No deliverables yet. Add one below or choose a reading.</p>}
        <ul className="checks">{ws.checklist.map(c => (
          <li key={c.id}>
            <input type="checkbox" checked={c.done} onChange={() => setCheck(c.id, { done: !c.done })} aria-label={`Done: ${c.text}`} />
            <input className="bare" value={c.text} onChange={e => setCheck(c.id, { text: e.target.value })} aria-label={`Deliverable: ${c.text || 'Untitled deliverable'}`} />
            <button className="icon" aria-label={`Remove ${c.text}`} onClick={() => update({ ...ws, checklist: ws.checklist.filter(x => x.id !== c.id) })}><X size={15} /></button>
          </li>
        ))}</ul>
        <form className="row" onSubmit={e => { e.preventDefault(); if (!draft.trim()) return; update({ ...ws, checklist: [...ws.checklist, { id: newId(), text: draft.trim(), done: false }] }); setDraft(''); }}>
          <input className="field" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Add a deliverable" aria-label="Add a deliverable" /><button className="btn">Add</button>
        </form>
      </section>
      <label className="stack tight">Done when (one per line)<textarea className="field" rows={3} value={ws.criteria} onChange={e => update({ ...ws, criteria: e.target.value })} /></label>
      <label className="stack tight">Notes and decisions<textarea className="field" rows={3} value={ws.notes} onChange={e => update({ ...ws, notes: e.target.value })} placeholder="Anything agreed on a call, for example" /></label>
      <section>
        <div className="head-row">
          <h3>Preview</h3>
          <div className="row wrap brief-actions" aria-label="Brief output actions">
            <button className="btn primary" onClick={() => copy(text, 'Brief copied')}><Copy size={15} /> Copy brief</button>
            <button className="btn" onClick={download}><Download size={15} /> Download .txt</button>
            <button className="btn" onClick={print}><Printer size={15} /> Print</button>
          </div>
        </div>
        <p className="preview-help" id="preview-help">This preview updates as you edit the brief above.</p>
        <pre className="preview" role="region" aria-label="Generated brief preview" aria-describedby="preview-help">{text}</pre>
      </section>
      <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{actionAnnouncement}</p>
    </div>
  );
}
