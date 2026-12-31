import type { Item, Status } from '@/lib/brief/workspace';
import { EXACT_DATE, FEATURES, MONEY, VAGUE, VAGUE_DATE } from '@/lib/ai/lexicon';

const RANK: Status[] = ['unclear', 'excluded', 'confirmed', 'missing'];

/** Narrow a quoted sentence to the words that produced the item; fall back to the whole quote. */
function locate(text: string, item: Item) {
  const quote = item.quote!, from = text.indexOf(quote);
  const tests = [
    ...[...VAGUE, ...FEATURES].filter(t => t.slot === item.slot).map(t => t.test),
    ...(item.slot === 'deadline' ? [EXACT_DATE, VAGUE_DATE] : item.slot === 'budget' ? [MONEY] : [])
  ];
  // Tentative and excluded points keep the full sentence, so the "maybe" or "no" stays visible.
  const narrow = item.status === 'confirmed' || VAGUE.some(v => v.slot === item.slot) || item.slot === 'deadline';
  const hit = narrow ? tests.map(t => t.exec(quote)).find(Boolean) : null;
  const start = from + (hit ? hit.index : 0);
  return { start, end: start + (hit ? hit[0].length : quote.length), item };
}

/** The client's own words, highlighted by what the brief made of each passage. */
export default function Marked({ text, items, active, onPick }: { text: string; items: Item[]; active: string | null; onPick: (quote: string) => void }) {
  const spans = items.filter(i => i.quote && text.includes(i.quote) && i.slot !== 'ordering_method').map(i => locate(text, i));
  const cuts = [...new Set([0, text.length, ...spans.flatMap(s => [s.start, s.end])])].sort((a, b) => a - b);
  return (
    <p className="marked">
      {cuts.slice(0, -1).map((start, n) => {
        const end = cuts[n + 1], part = text.slice(start, end);
        const here = spans.filter(s => s.start <= start && s.end >= end).map(s => s.item);
        if (!here.length) return <span key={start}>{part}</span>;
        const status = RANK.find(r => here.some(i => i.status === r))!;
        const lit = active !== null && here.some(i => i.quote === active);
        const labels = here.map(i => i.label).join(', ');
        return <button type="button" key={start} className={`hl hl-${status}${lit ? ' lit' : ''}`} onClick={() => onPick(here[0].quote!)} aria-label={`Evidence for ${labels}: “${part.trim()}”`} aria-describedby="source-help" aria-pressed={lit} title={`Select evidence for ${labels}`}>{part}</button>;
      })}
    </p>
  );
}
