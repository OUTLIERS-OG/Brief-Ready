import type { BriefResponse, Requirement } from '@/lib/schemas/briefSchema';
import { AUDIENCE, CONTENT_OWNER, EXACT_DATE, FEATURES, HEDGE, isHedgedMention, MONEY, VAGUE, VAGUE_DATE } from './lexicon';

/** Sentences, further split at "but" and ";" so one negation or hedge does not leak across. Every piece is an exact substring. */
export function splitClauses(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+|;\s*|,?\s+(?=but\b)/i).map(s => s.trim()).filter(Boolean);
}

/** True when the words around a feature say it is NOT wanted. */
export function isNegated(clause: string, test: RegExp): boolean {
  const m = test.exec(clause);
  if (!m) return false;
  const before = clause.slice(0, m.index);
  const after = clause.slice(m.index + m[0].length);
  const cue = /\b(no|not|without|don'?t|do not|does not|doesn'?t|never|exclude|skip)\b(?![^,]*\b(just|only)\b)/i;
  const lastPart = before.split(/,|\band (we|i|they|customers|users)\b/i).pop() ?? before;
  return cue.test(lastPart.slice(-60)) || /^\s*(is |are )?(not (required|needed|necessary))/i.test(after);
}

const QUESTIONS: Record<string, [string, string, string[]]> = {
  ordering_method: ['How should customers place an order?', 'It changes the workflow and integrations.', ['WhatsApp or enquiry button', 'Cart with online payment', 'Something else', 'Not sure yet']],
  reference: ['Which parts of that reference should this project take inspiration from?', 'A product name does not identify which workflows or features are in scope.', ['Visual style', 'Product catalogue', 'Ordering flow', 'Something else', 'Not sure yet']],
  deadline: ['What date does this need to be ready by?', 'The timeline limits what fits in scope.', ['Flexible, to be agreed', 'Not sure yet']],
  budget: ['What budget range should the work fit?', 'It decides what is realistic.', ['Need guidance', 'Not sure yet']],
  content: ['Who will supply the text and images?', 'Missing content is a common cause of delay.', ['Client provides it', 'We write and source it', 'Not sure yet']],
  design: ['What should the design look and feel like?', 'Words like “modern” mean different things to different people.', ['Clean and minimal', 'Bold and image-led', 'Client will share a reference', 'Not sure yet']],
  audience: ['Who will use it?', 'The audience shapes pages and wording.', ['Existing customers', 'New customers', 'Internal staff', 'Not sure yet']],
  performance: ['Does “fast” mean page loading or delivery time?', 'These are very different pieces of work.', ['Pages load quickly', 'Delivered quickly', 'Both', 'Not sure yet']],
  completion: ['How will we both know the work is finished?', 'An agreed definition of done avoids disputes.', ['Agreed pages and features work on the live site', 'Client signs off a review', 'Not sure yet']]
};
const QUESTION_PRIORITY = ['deadline', 'budget', 'ordering_method', 'reference', 'audience', 'content', 'payment', 'booking', 'login', 'design', 'security', 'performance', 'completion'];

export function fallbackAnalysis(request: string): BriefResponse {
  const text = request.trim();
  const clauses = splitClauses(text);
  const confirmed: Requirement[] = [], unclear: Requirement[] = [], missing: Requirement[] = [], exclusions: Requirement[] = [];
  const conflicts: BriefResponse['conflicts'] = [];
  const has = (slot: string) => [...confirmed, ...unclear, ...exclusions].some(x => x.slot === slot);
  const add = (list: Requirement[], slot: string, requirement: string, evidence: string | null, rationale = '') => list.push({ slot, requirement, evidence, rationale });
  const wanted = new Map<string, string>(), refused = new Map<string, string>();
  const isTentative = (clause: string, clauseIndex: number, mentionIndex: number, topicTests = FEATURES.map(f => f.test)) => {
    const trailing = clauses[clauseIndex + 1];
    const context = trailing && HEDGE.test(trailing) ? `${clause} ${trailing}` : clause;
    return isHedgedMention(context, mentionIndex, topicTests);
  };

  clauses.forEach((clause, i) => {
    for (const f of FEATURES) {
      if (!f.test.test(clause)) continue;
      const referenceIndex = clause.search(/\bsomething like\b/i);
      const featureIndex = f.test.exec(clause)!.index;
      const hedged = isTentative(clause, i, featureIndex);
      if (f.slot === 'ios' && !/\bandroid\b/i.test(text)) continue;
      if (f.slot === 'mobile_app' && /\bios\b/i.test(clause) && !/\b(android|mobile app)\b/i.test(clause)) continue;
      if (f.slot === 'payment' && /refund/i.test(clause)) continue;
      if (isNegated(clause, f.test)) {
        if (hedged) {
          if (!has(f.slot)) add(unclear, f.slot, f.label, clause, 'Tentative negative wording. Confirm whether this is out of scope.');
        } else {
          refused.set(f.slot, clause);
          if (!has(f.slot)) add(exclusions, f.slot, f.label, clause, 'The client said this is not wanted.');
        }
        continue;
      }
      if (hedged || (referenceIndex >= 0 && featureIndex >= referenceIndex)) { if (!has(f.slot)) add(unclear, f.slot, f.label, clause, 'Tentative wording. Confirm before adding it to scope.'); continue; }
      wanted.set(f.slot, clause);
      if (!has(f.slot)) add(confirmed, f.slot, f.label, clause);
    }
  });

  for (const v of VAGUE) {
    const quote = clauses.find(c => v.test.test(c));
    if (quote && !has(v.slot)) add(unclear, v.slot, v.label, quote, 'Needs a concrete, checkable definition.');
  }
  const exactIndex = clauses.findIndex(c => EXACT_DATE.test(c));
  const exact = exactIndex < 0 ? undefined : clauses[exactIndex];
  const vague = clauses.find(c => VAGUE_DATE.test(c));
  if (exact) {
    const exactMatch = EXACT_DATE.exec(exact)!;
    const tentative = isTentative(exact, exactIndex, exactMatch.index, [...FEATURES.map(f => f.test), EXACT_DATE]);
    add(tentative ? unclear : confirmed, 'deadline', `Deadline: ${exactMatch[0]}`, exact, tentative ? 'Tentative date. Confirm before treating it as a deadline.' : '');
  }
  else if (vague) add(unclear, 'deadline', 'Deadline', vague, 'No date was given.');
  const money = clauses.find(c => MONEY.test(c));
  if (money) {
    const moneyMatch = MONEY.exec(money)!;
    const tentative = isTentative(money, clauses.indexOf(money), moneyMatch.index, [...FEATURES.map(f => f.test), MONEY]);
    add(tentative ? unclear : confirmed, 'budget', `Budget: ${moneyMatch[0]}`, money, tentative ? 'Tentative amount. Confirm before treating it as a budget.' : '');
  }
  const owner = clauses.find(c => CONTENT_OWNER.test(c));
  if (owner) {
    const ownerMatch = CONTENT_OWNER.exec(owner)!;
    const tentative = isTentative(owner, clauses.indexOf(owner), ownerMatch.index, [...FEATURES.map(f => f.test), CONTENT_OWNER]);
    add(tentative ? unclear : confirmed, 'content', 'Content supply agreed', owner, tentative ? 'Tentative content plan. Confirm who will supply it.' : '');
  }
  const audience = clauses.find(c => AUDIENCE.test(c));
  if (audience) {
    const audienceMatch = AUDIENCE.exec(audience)!;
    const tentative = isTentative(audience, clauses.indexOf(audience), audienceMatch.index, [...FEATURES.map(f => f.test), AUDIENCE]);
    add(tentative ? unclear : confirmed, 'audience', 'Intended users are named', audience, tentative ? 'Tentative audience. Confirm who the users are.' : '');
  }

  const wantsOrder = has('ordering') && !exclusions.some(x => x.slot === 'ordering');
  const methodGiven = refused.has('payment') || wanted.has('whatsapp') || wanted.has('payment');
  if (wantsOrder && !methodGiven) add(unclear, 'ordering_method', 'Ordering method', confirmed.concat(unclear).find(x => x.slot === 'ordering')!.evidence, 'The request does not say how an order is placed.');

  if (!has('deadline')) add(missing, 'deadline', 'Deadline', null);
  if (!has('budget')) add(missing, 'budget', 'Budget', null);
  if (!has('content')) add(missing, 'content', 'Who provides text and images', null);
  if (!has('audience')) add(missing, 'audience', 'Target audience', null);
  if (!has('design')) add(missing, 'design', 'Design direction', null);
  add(missing, 'completion', 'Definition of done', null);

  // Conflicts are shown side by side and never resolved automatically.
  const pair = (issue: string, a: RegExp, b: RegExp) => {
    const x = clauses.find(c => a.test(c)), y = clauses.find(c => b.test(c));
    if (x && y) conflicts.push({ issue, evidence: x === y ? [x] : [x, y] });
  };
  pair('A low-cost constraint sits next to premium or enterprise features. Which takes priority?', /\b(affordable|cheap|low[- ]cost)\b/i, /\b(premium|enterprise)\b/i);
  pair('The request asks to match an existing look and also to use a different one.', /\blike our existing\b/i, /\b(completely )?different\b/i);
  pair('No login is wanted, yet something depends on user accounts.', /\b(no|without) (log ?in|sign ?in|registration)\b/i, /\b(own account|account history|their account)\b/i);
  for (const [slot, clause] of refused) if (wanted.has(slot)) conflicts.push({ issue: `${FEATURES.find(f => f.slot === slot)!.label} is both requested and ruled out.`, evidence: [wanted.get(slot)!, clause] });

  const open = [...unclear, ...missing].map(x => x.slot);
  const questions = Object.keys(QUESTIONS).filter(slot => open.includes(slot)).sort((a, b) => QUESTION_PRIORITY.indexOf(a) - QUESTION_PRIORITY.indexOf(b)).map(slot => {
    const [question, whyItMatters, options] = QUESTIONS[slot];
    return { question, whyItMatters, options, relatedRequirement: slot };
  }).slice(0, 5);

  return {
    originalRequest: text, confirmed, unclear, missing, exclusions, conflicts, questions,
    deliverables: confirmed.filter(x => FEATURES.some(f => f.slot === x.slot)).map(x => x.requirement),
    completionCriteria: ['Each checklist item works as described and the client has reviewed it.', 'Open questions are answered or written down as out of scope.'],
    interpretationOptions: wantsOrder && !methodGiven ? ORDER_READINGS : []
  };
}

export const ORDER_READINGS: BriefResponse['interpretationOptions'] = [
  { title: 'Button that opens WhatsApp', description: 'Customers start the order as a message.', includes: ['Order button', 'Pre-filled WhatsApp message'], stillToDecide: ['How payment is collected', 'How orders are tracked'] },
  { title: 'Cart with online payment', description: 'Customers order and pay on the site.', includes: ['Product list', 'Cart', 'Payment gateway', 'Order management'], stillToDecide: ['Payment gateway account', 'Refund policy'] }
];
