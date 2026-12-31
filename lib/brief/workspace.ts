import type { BriefResponse } from '@/lib/schemas/briefSchema';
import { FEATURES, HEDGE, EXACT_DATE, MONEY } from '@/lib/ai/lexicon';
import { isNegated, splitClauses } from '@/lib/ai/fallbackAnalysis';

export type Status = 'confirmed' | 'unclear' | 'missing' | 'excluded';
export type Source = 'Client request' | 'Client reply (reviewed)' | 'Added by you';
export type Item = { id: string; slot: string; label: string; status: Status; quote: string | null; note: string; answer: string; source: Source };
export type Check = { id: string; text: string; done: boolean; fromReading?: boolean };
export type Workspace = {
  version: 1; title: string; analysis: BriefResponse; mode: 'gemini' | 'fallback';
  items: Item[]; checklist: Check[]; criteria: string; notes: string;
  reading: number | null; // 0 and 1 are the two readings, 2 is "something else", 3 is "not sure"
  otherReading: string; replies: string[];
};

export const STATUS_LABEL: Record<Status, string> = { confirmed: 'Confirmed', unclear: 'Unclear', missing: 'Missing', excluded: 'Excluded' };
let counter = 0;
export const newId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function createWorkspace(analysis: BriefResponse, mode: Workspace['mode']): Workspace {
  const map = (list: BriefResponse['confirmed'], status: Status): Item[] => list.map(x => ({ id: newId(), slot: x.slot, label: x.requirement, status, quote: x.evidence, note: x.rationale, answer: '', source: 'Client request' }));
  return {
    version: 1, title: 'Project brief', analysis, mode,
    items: [...map(analysis.confirmed, 'confirmed'), ...map(analysis.unclear, 'unclear'), ...map(analysis.missing, 'missing'), ...map(analysis.exclusions, 'excluded')],
    checklist: analysis.deliverables.map(text => ({ id: newId(), text, done: false })),
    criteria: analysis.completionCriteria.join('\n'), notes: '', reading: null, otherReading: '', replies: []
  };
}

/** Choosing a reading swaps in its checklist items. It never changes any requirement to Confirmed. */
export function chooseReading(ws: Workspace, index: number | null): Workspace {
  const kept = ws.checklist.filter(c => !c.fromReading);
  const option = index === null ? undefined : ws.analysis.interpretationOptions[index];
  const added = (option?.includes ?? []).map(text => ({ id: newId(), text, done: false, fromReading: true }));
  return { ...ws, reading: index, checklist: [...kept, ...added] };
}

export type Match = { key: string; clause: string; itemId: string; hedged: boolean; negated: boolean; clash: boolean };

const CUES: Record<string, RegExp> = {
  ordering_method: /\b(whats ?app|cart|online payment|pay online|upi|cash on delivery|phone|call|enquiry|pick ?up)\b/i,
  deadline: new RegExp(`${EXACT_DATE.source}|\\b(deadline|by (next )?(monday|friday|week|month)|end of (the )?month|flexible|diwali)\\b`, 'i'),
  budget: new RegExp(`${MONEY.source}|\\bbudget\\b`, 'i'),
  content: /\b(content|text|photos?|images?|pictures?|copy)\b/i,
  audience: /\b(audience|students|patients|employees|members|customers|visitors|families|staff|people)\b/i,
  design: /\b(design|colou?rs?|style|minimal|bold|look|theme|brand|reference)\b/i,
  completion: /\b(done|finished|complete|sign ?off|approve)\b/i,
  performance: /\b(load(ing)?|speed|deliver(y|ed)?|seconds?)\b/i,
  security: /\b(secur\w+|password|otp|encrypt\w*)\b/i
};

const UNRESOLVED_SLOTS = new Set(['deadline', 'budget', 'content', 'audience']);
const UNKNOWN_REPLY = /\b(not sure|no idea|no clue|don't know|do not know|doesn't know|does not know|haven't decided|hasn't decided|not decided|undecided|not set|not confirmed|can't say|cannot say|unknown|unsure|to be decided|tbd)\b|\b(?:no|not)\s+(?:(?:a|an|the|any)\s+)?(?:(?:firm|fixed|set|agreed|specific|defined)\s+)?(deadline|budget|content|text|photos?|images?|audience)\b|\b(?:no|not)\s+(?:(?:a|an|the|any)\s+)?(?:target|intended)\s+audience\b|\b(?:don't|do not|doesn't|does not|haven't|hasn't|isn't|is not|aren't|are not|can't|cannot)\s+(?:(?:have|set|decide|decided|confirm|confirmed|know|provide|source|supply|need|require|use)\s+){0,2}(?:(?:any|a|an|the|our|my)\s+)?(?:(?:firm|fixed|set|agreed|specific|defined)\s+)?(deadline|budget|content|text|photos?|images?|audience)\b/i;

/** Suggest which requirement each sentence of a client reply might answer. Heuristic: the user reviews every match. */
export function matchReply(reply: string, items: Item[]): { matches: Match[]; unmatched: string[] } {
  const matches: Match[] = [], unmatched: string[] = [];
  splitClauses(reply).forEach((clause, i) => {
    let found = false;
    for (const item of items) {
      const cue = CUES[item.slot] ?? FEATURES.find(f => f.slot === item.slot)?.test;
      if (!cue || !cue.test(clause)) continue;
      const negated = isNegated(clause, cue);
      const clash = (item.status === 'confirmed' && negated) || (item.status === 'excluded' && !negated);
      if ((item.status === 'confirmed' || item.status === 'excluded') && !clash) continue;
      found = true;
      const unresolved = UNRESOLVED_SLOTS.has(item.slot) && UNKNOWN_REPLY.test(clause)
        && !(item.slot === 'deadline' && EXACT_DATE.test(clause))
        && !(item.slot === 'budget' && MONEY.test(clause));
      matches.push({ key: `${i}-${item.id}`, clause, itemId: item.id, hedged: HEDGE.test(clause) || unresolved, negated, clash });
    }
    if (!found && clause.length > 3) unmatched.push(clause);
  });
  return { matches, unmatched };
}

export function applyMatches(ws: Workspace, reply: string, selected: Match[]): Workspace {
  const items = ws.items.map(item => {
    const mine = selected.filter(m => m.itemId === item.id);
    if (!mine.length) return item;
    const hedged = mine.some(m => m.hedged);
    const disagree = new Set(mine.map(m => m.negated)).size > 1;
    // "No online payment" as an ordering method is an answer, not an exclusion of the question.
    const excluded = !hedged && !disagree && mine.every(m => m.negated) && FEATURES.some(f => f.slot === item.slot);
    const status: Status = hedged || disagree ? 'unclear' : excluded ? 'excluded' : 'confirmed';
    return { ...item, status, answer: mine.map(m => m.clause).join(' '), source: 'Client reply (reviewed)' as const, note: hedged ? 'The reply is tentative.' : disagree ? 'The replies disagree.' : '' };
  });
  return { ...ws, items, replies: [...ws.replies, reply] };
}

export function briefText(ws: Workspace): string {
  const section = (heading: string, lines: string[]) => lines.length ? [heading, ...lines, ''] : [];
  const describe = (i: Item) => [`- ${i.label}`, i.answer && `  Answer: ${i.answer}`, i.quote && `  Request says: “${i.quote}”`, i.source !== 'Client request' && `  Source: ${i.source}`].filter(Boolean).join('\n');
  const by = (s: Status) => ws.items.filter(i => i.status === s).map(describe);
  const option = ws.reading === null ? undefined : ws.analysis.interpretationOptions[ws.reading];
  const reading = ws.reading === null ? [] : option
    ? [`- ${option.title} (selected, to be agreed with the client)`, ...option.stillToDecide.map(x => `  Still to decide: ${x}`)]
    : [ws.reading === 2 ? `- Something else: ${ws.otherReading || 'to be described'}` : '- Not sure yet, to be confirmed'];
  const answered = (slot: string) => ws.items.some(i => i.slot === slot && (i.status === 'confirmed' || i.status === 'excluded'));
  return [
    ws.title.toUpperCase(), '',
    'ORIGINAL CLIENT REQUEST', ws.analysis.originalRequest, '',
    ...section('CONFIRMED', by('confirmed')),
    ...section('UNCLEAR', by('unclear')),
    ...section('MISSING', by('missing')),
    ...section('EXCLUDED', by('excluded')),
    ...section('POSSIBLE CONFLICTS', ws.analysis.conflicts.map(c => `- ${c.issue}${c.evidence.map(e => `\n  “${e}”`).join('')}`)),
    ...section('CHOSEN READING', reading),
    ...section('DELIVERABLES', ws.checklist.map(c => `[${c.done ? 'x' : ' '}] ${c.text}`)),
    ...section('OPEN QUESTIONS', ws.analysis.questions.filter(q => !answered(q.relatedRequirement)).map((q, i) => `${i + 1}. ${q.question}`)),
    ...section('DONE WHEN', ws.criteria.split('\n').filter(Boolean).map(x => `- ${x}`)),
    ...section('NOTES', ws.notes ? [ws.notes] : [])
  ].join('\n').trim() + '\n';
}
