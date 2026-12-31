import { useRef, useState, type KeyboardEvent } from 'react';
import { Copy } from 'lucide-react';
import { applyMatches, chooseReading, matchReply, STATUS_LABEL, type Match, type Workspace } from '@/lib/brief/workspace';

type Props = { ws: Workspace; update: (next: Workspace) => void; copy: (text: string, done: string) => void };

export default function Clarify({ ws, update, copy }: Props) {
  const [reply, setReply] = useState('');
  const [found, setFound] = useState<{ matches: Match[]; unmatched: string[] } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [announcement, setAnnouncement] = useState('');
  const readings = ws.analysis.interpretationOptions;
  const readingRefs = useRef<Array<HTMLElement | null>>([]);
  const readingCount = readings.length + 2;
  const selectedReading = ws.reading ?? -1;
  const open = ws.analysis.questions.filter(q => !ws.items.some(i => i.slot === q.relatedRequirement && (i.status === 'confirmed' || i.status === 'excluded')));
  const itemOf = (id: string) => ws.items.find(i => i.id === id);

  function readingTabIndex(index: number) {
    return selectedReading === -1 ? (index === 0 ? 0 : -1) : selectedReading === index ? 0 : -1;
  }
  function moveReading(event: KeyboardEvent<HTMLElement>, index: number) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      update(chooseReading(ws, ws.reading === index ? null : index));
      return;
    }
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? readingCount - 1 : (index + direction + readingCount) % readingCount;
    if (!direction && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    update(chooseReading(ws, next));
    readingRefs.current[next]?.focus();
  }

  const message = [
    'Hi, before I start I want to check a few things:', '',
    ...(readings.length ? [`How should this work?`, ...readings.map((r, i) => `  ${'AB'[i]}) ${r.title}: ${r.includes.join(', ')}`), '  C) Something else', '  D) Not sure yet', ''] : []),
    ...open.filter(q => !(readings.length && q.relatedRequirement === 'ordering_method')).map((q, i) => `${i + 1}. ${q.question}`)
  ].join('\n');

  function suggest() {
    const result = matchReply(reply, ws.items);
    setFound(result);
    setPicked(new Set(result.matches.filter(m => !m.clash && !m.hedged).map(m => m.key)));
    setAnnouncement(`${result.matches.length} suggested ${result.matches.length === 1 ? 'match' : 'matches'} found. ${result.unmatched.length} ${result.unmatched.length === 1 ? 'sentence needs' : 'sentences need'} your direction.`);
  }
  function apply() {
    if (!found) return;
    const appliedCount = found.matches.filter(m => picked.has(m.key)).length;
    update(applyMatches(ws, reply, found.matches.filter(m => picked.has(m.key))));
    setReply(''); setFound(null);
    setAnnouncement(`${appliedCount} ${appliedCount === 1 ? 'reply' : 'replies'} applied. Tentative and unchecked replies remain unchanged.`);
  }
  const assign = (clause: string, itemId: string) => {
    if (!found) return;
    const key = `manual-${found.matches.length}`;
    setFound({ matches: [...found.matches, { key, clause, itemId, hedged: false, negated: false, clash: false }], unmatched: found.unmatched.filter(c => c !== clause) });
    setPicked(new Set([...picked, key]));
    setAnnouncement(`Assigned “${clause}” to ${itemOf(itemId)?.label || 'the selected requirement'}. It is ready to apply.`);
  };

  return (
    <div className="stack loose">
      {readings.length > 0 && (
        <section>
          <h3>Two ways to read this request</h3>
          <p className="hint" id="reading-help">Ask the client which one they mean. Nothing is selected for you.</p>
          <div className="reading-picker" role="radiogroup" aria-label="Reading" aria-describedby="reading-help">
            <div className="readings">
            {readings.map((r, i) => (
              <div role="radio" aria-checked={ws.reading === i} tabIndex={readingTabIndex(i)} ref={element => { readingRefs.current[i] = element; }} onKeyDown={event => moveReading(event, i)} aria-label={`Reading ${'AB'[i]}: ${r.title}`} key={r.title} className="reading" onClick={() => update(chooseReading(ws, ws.reading === i ? null : i))}>
                <span className="letter">{'AB'[i]}</span>
                <strong>{r.title}</strong>
                <span>{r.description}</span>
                <span className="list-head">Includes</span>
                <ul>{r.includes.map(x => <li key={x}>{x}</li>)}</ul>
                <span className="list-head">Still to handle</span>
                <ul>{r.stillToDecide.map(x => <li key={x}>{x}</li>)}</ul>
              </div>
            ))}
            </div>
            <div className="row other">
              {['Something else', 'Not sure yet'].map((label, n) => {
                const index = n + 2;
                return <button type="button" role="radio" aria-checked={ws.reading === index} tabIndex={readingTabIndex(index)} ref={element => { readingRefs.current[index] = element; }} onKeyDown={event => moveReading(event, index)} aria-label={`Reading ${'CD'[n]}: ${label}`} className="chip" key={label} onClick={() => update(chooseReading(ws, ws.reading === index ? null : index))}>{'CD'[n]}. {label}</button>;
              })}
            </div>
          </div>
          {ws.reading === 2 && <input className="field" value={ws.otherReading} onChange={e => update({ ...ws, otherReading: e.target.value })} placeholder="Describe what the client has in mind" aria-label="Describe the other reading" />}
        </section>
      )}

      <section>
        <div className="head-row">
          <h3>Questions to ask</h3>
          {(open.length > 0) && <button className="btn" onClick={() => copy(message, 'Questions copied')}><Copy size={15} /> Copy as a message</button>}
        </div>
        {open.length === 0 && <p className="empty-line">Every question has an answer.</p>}
        <ol className="questions">
          {open.map(q => {
            const item = ws.items.find(i => i.slot === q.relatedRequirement);
            return (
              <li key={q.question}>
                <strong>{q.question}</strong>
                <p className="hint">{q.whyItMatters}</p>
                {item && <div className="row wrap">{q.options.map(o => (
                  <button type="button" className="chip" aria-pressed={item.answer === o} key={o} onClick={() => {
                    const unsure = /not sure|need guidance|flexible/i.test(o);
                    update({ ...ws, items: ws.items.map(i => i.id === item.id ? { ...i, answer: o, status: unsure ? 'unclear' : 'confirmed', source: 'Added by you', note: '' } : i) });
                  }}>{o}</button>
                ))}</div>}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="reply">
        <h3>Got a reply? Paste it here</h3>
        <p className="hint">We suggest which questions it answers. Nothing changes until you apply it.</p>
        <textarea className="field" rows={4} value={reply} onChange={e => { setReply(e.target.value); setFound(null); }} aria-label="Client reply" placeholder="e.g. We need it by 20 January. No online payment, WhatsApp is fine." />
        <div className="row wrap">
          <button className="btn primary" disabled={!reply.trim()} onClick={suggest}>Suggest matches</button>
          <button className="btn quiet" onClick={() => { setReply('We need it by 20 January. No online payment, a WhatsApp button is fine. I will send the photos and text. Maybe a blog later.'); setFound(null); }}>Use a sample reply</button>
        </div>
        {found && (
          <div className="matches" role="region" aria-labelledby="reply-results-heading">
            <div className="match-heading"><div><h4 id="reply-results-heading">Reply review</h4><p className="hint">Select only the replies you want to apply. Tentative and conflicting replies remain visible for review.</p></div><span className="state-pill state-suggested">{found.matches.length} suggested</span></div>
            {found.matches.length === 0 && <p className="empty-line">No automatic matches. Choose where each sentence belongs below.</p>}
            {found.matches.map(m => (
              <label key={m.key} className={m.clash ? 'match clash' : 'match'}>
                <input type="checkbox" checked={picked.has(m.key)} onChange={() => { const next = new Set(picked); if (!next.delete(m.key)) next.add(m.key); setPicked(next); }} />
                <span>
                  <span className="match-topline"><strong>{itemOf(m.itemId)?.label}</strong><span className={`state-pill state-${m.clash ? 'conflict' : m.hedged ? 'tentative' : 'suggested'}`}>{m.clash ? 'Conflicting' : m.hedged ? 'Tentative' : 'Suggested'}</span></span>
                  <span className="quote">“{m.clause}”</span>
                  {m.hedged && <span className="warn">Tentative. Applying it keeps this as Unclear.</span>}
                  {m.clash && <span className="warn">Clashes with what you have: {STATUS_LABEL[itemOf(m.itemId)!.status]}, “{itemOf(m.itemId)?.answer || itemOf(m.itemId)?.quote || itemOf(m.itemId)?.label}”. Tick to replace it.</span>}
                </span>
              </label>
            ))}
            {found.unmatched.map(c => (
              <div className="match unmatched" key={c}>
                <span><span className="quote">“{c}”</span>
                  <span className="state-pill state-unmatched">Unmatched</span>
                  <select aria-label={`Where does “${c}” belong?`} value="" onChange={e => assign(c, e.target.value)}>
                    <option value="" disabled>Choose what this answers</option>
                    {ws.items.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}
                  </select>
                </span>
              </div>
            ))}
            <p className="apply-help">Applying a selected reply updates only the linked requirement. Nothing is applied automatically.</p>
            <button className="btn primary" disabled={!picked.size} onClick={apply}>Apply selected replies</button>
          </div>
        )}
        {ws.replies.length > 0 && <details><summary>Replies applied ({ws.replies.length})</summary>{ws.replies.map((r, i) => <blockquote key={i}>{r}</blockquote>)}</details>}
        <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
      </section>
    </div>
  );
}
