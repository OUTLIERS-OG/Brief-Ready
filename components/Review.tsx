import { useState } from 'react';
import { STATUS_LABEL, newId, type Item, type Status, type Workspace } from '@/lib/brief/workspace';

type Props = { ws: Workspace; update: (next: Workspace) => void; active: string | null; setActive: (q: string | null) => void };
const ORDER: Status[] = ['confirmed', 'unclear', 'missing', 'excluded'];

export default function Review({ ws, update, active, setActive }: Props) {
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [draft, setDraft] = useState('');
  const patch = (id: string, change: Partial<Item>) => update({ ...ws, items: ws.items.map(i => i.id === id ? { ...i, ...change } : i) });
  const count = (s: Status) => ws.items.filter(i => i.status === s).length;
  const shown = ORDER.filter(s => filter === 'all' || filter === s);

  return (
    <div className="stack">
      <div className="filters" role="group" aria-label="Filter by status">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All <b>{ws.items.length}</b></button>
        {ORDER.map(s => <button type="button" key={s} className={`f-${s}`} aria-pressed={filter === s} onClick={() => setFilter(s)}>{STATUS_LABEL[s]} <b>{count(s)}</b></button>)}
      </div>

      {ws.analysis.conflicts.map(c => (
        <div className="conflict" key={c.issue}>
          <h3>Possible conflict</h3>
          <p>{c.issue}</p>
          <div className="sides">{c.evidence.map(e => <blockquote key={e}>{e}</blockquote>)}</div>
        </div>
      ))}

      <ul className="items">
        {shown.flatMap(s => ws.items.filter(i => i.status === s)).map(item => (
          <li key={item.id} className={`item s-${item.status}${active && item.quote === active ? ' lit' : ''}`} onMouseEnter={() => setActive(item.quote)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(item.quote)}>
            <input className="bare item-label" aria-label={`Requirement: ${item.label || 'Untitled requirement'}`} value={item.label} onChange={e => patch(item.id, { label: e.target.value })} />
            <select aria-label={`Status of ${item.label}`} value={item.status} onChange={e => patch(item.id, { status: e.target.value as Status, source: 'Added by you' })}>
              {ORDER.map(o => <option key={o} value={o}>{STATUS_LABEL[o]}</option>)}
            </select>
            {item.answer && <p className="answer">{item.answer}</p>}
            {item.quote && <p className="quote">“{item.quote}”</p>}
            {(item.note || item.source !== 'Client request') && <p className="meta">{item.note}{item.source !== 'Client request' && <span className="source">{item.source}</span>}</p>}
          </li>
        ))}
      </ul>
      {!shown.some(count) && <p className="empty-line">Nothing has this status.</p>}

      <form className="row" onSubmit={e => { e.preventDefault(); if (!draft.trim()) return; update({ ...ws, items: [...ws.items, { id: newId(), slot: '', label: draft.trim(), status: 'unclear', quote: null, note: '', answer: '', source: 'Added by you' }] }); setDraft(''); }}>
        <input className="field" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Something we missed?" aria-label="Add a requirement" />
        <button className="btn">Add requirement</button>
      </form>
    </div>
  );
}
