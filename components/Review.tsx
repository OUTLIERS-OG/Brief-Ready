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
  const visibleCount = ws.items.filter(i => filter === 'all' || i.status === filter).length;
  const filterLabel = filter === 'all' ? 'all requirements' : `${STATUS_LABEL[filter]} requirements`;

  return (
    <div className="stack">
      <div className="filters" role="group" aria-label="Filter by status">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All <b>{ws.items.length}</b></button>
        {ORDER.map(s => <button type="button" key={s} className={`f-${s}`} aria-pressed={filter === s} onClick={() => setFilter(s)}>{STATUS_LABEL[s]} <b>{count(s)}</b></button>)}
      </div>
      <p className="filter-summary" aria-live="polite">Showing <strong>{visibleCount}</strong> {filterLabel}.</p>
      {filter !== 'all' && ws.analysis.conflicts.length > 0 && <p className="filter-context">Possible conflicts remain visible for context while you review this status.</p>}

      {ws.analysis.conflicts.map(c => (
        <section className="conflict" key={c.issue} aria-labelledby={`conflict-${c.issue}`}>
          <div className="conflict-heading"><h3 id={`conflict-${c.issue}`}>Possible conflict</h3><span className="state-pill state-attention">Needs review</span></div>
          <p>{c.issue}</p>
          <div className="sides">{c.evidence.map((e, index) => <div className="evidence-side" key={e}><span className="evidence-label">Evidence {index + 1}</span><blockquote>{e}</blockquote></div>)}</div>
        </section>
      ))}

      <ul className="items">
        {shown.flatMap(s => ws.items.filter(i => i.status === s)).map(item => (
          <li key={item.id} className={`item s-${item.status}${active && item.quote === active ? ' lit' : ''}`} onMouseEnter={() => setActive(item.quote)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(item.quote)}>
            <div className="item-title"><span className={`state-pill state-${item.status}`}>{STATUS_LABEL[item.status]}</span><input className="bare item-label" aria-label={`Requirement: ${item.label || 'Untitled requirement'}`} value={item.label} onChange={e => patch(item.id, { label: e.target.value })} /></div>
            <select aria-label={`Status of ${item.label}`} value={item.status} onChange={e => patch(item.id, { status: e.target.value as Status, source: 'Added by you' })}>
              {ORDER.map(o => <option key={o} value={o}>{STATUS_LABEL[o]}</option>)}
            </select>
            {item.answer && <p className="answer">{item.answer}</p>}
            {item.quote && <p className="quote"><span className="quote-label">Client evidence</span>“{item.quote}”</p>}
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
