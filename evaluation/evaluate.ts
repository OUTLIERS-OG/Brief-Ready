// Run with: npm run evaluate. This scores the built-in rules and workspace reply heuristics, not Gemini.
import { readFileSync, writeFileSync } from 'node:fs';
import { fallbackAnalysis } from '../lib/ai/fallbackAnalysis';
import { applyMatches, createWorkspace, matchReply, type Status } from '../lib/brief/workspace';

const stateKeys = ['confirmed', 'unclear', 'missing', 'excluded'] as const;
type StateKey = typeof stateKeys[number];
type Expect = Partial<Record<StateKey, string[]>> & {
  notConfirmed?: string[]; notUnclear?: string[]; notMissing?: string[]; notExcluded?: string[];
  conflict?: boolean; notConflict?: boolean;
  /** When true, all four state arrays are exhaustive for this example. */
  exact?: boolean;
  /** Exact evidence anchors by requirement slot, on cases reviewed for every extracted quote. */
  evidence?: Record<string, string>; exactEvidence?: boolean;
  /** Exact conflict evidence groups; each inner array is one conflict's supporting quotes. */
  conflictEvidence?: string[][]; exactConflictEvidence?: boolean;
  questionSlots?: string[]; exactQuestions?: boolean;
  deliverables?: string[]; exactDeliverables?: boolean;
};
const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')) as T;
const expected: Record<string, Expect> = read('./expected.json');
type ClassificationCase = { id: string | number; input: string; expect?: Expect; rationale?: string };
type ReplyCase = { id: string; request: string; reply: string; expectStatus?: Record<string, Status>; notStatus?: Record<string, Status[]>; rationale: string };
type Conflict = { issue: string; evidence: string[] };
type Quote = { slot: string; quote: string | null };
type Question = { relatedRequirement: string; question: string; options: string[] };
type Row = { id: string | number; input: string; passed: boolean; problems: string[]; got: { confirmed: string[]; unclear: string[]; missing: string[]; excluded: string[]; conflicts: Conflict[]; evidence: Quote[]; questions: Question[]; deliverables: string[] } };

function unique(values: string[]): string[] { return [...new Set(values)].sort(); }
function sameSet(a: string[], b: string[]): boolean { return JSON.stringify(unique(a)) === JSON.stringify(unique(b)); }
function binaryMetrics(tp: number, fp: number, fn: number, tn?: number) {
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const f1 = precision !== null && recall !== null && precision + recall > 0 ? 2 * precision * recall / (precision + recall) : null;
  return { tp, fp, fn, ...(tn === undefined ? {} : { tn }), precision, recall, f1, predictedPositive: tp + fp, goldPositive: tp + fn };
}
function classificationStateMetrics(annotations: { id: string; gold: Record<StateKey, string[]>; got: Record<StateKey, string[]> }[]) {
  const byState: Record<string, ReturnType<typeof binaryMetrics>> = {};
  for (const state of stateKeys) {
    const gold = new Set(annotations.flatMap(a => a.gold[state].map(slot => `${a.id}\u0000${slot}`)));
    const predicted = new Set(annotations.flatMap(a => a.got[state].map(slot => `${a.id}\u0000${slot}`)));
    let tp = 0, fp = 0, fn = 0;
    for (const key of predicted) gold.has(key) ? tp++ : fp++;
    for (const key of gold) if (!predicted.has(key)) fn++;
    byState[state] = binaryMetrics(tp, fp, fn);
  }
  return { completeCases: annotations.length, scope: 'slot-state labels from exact:true cases only; no aggregate accuracy', byState };
}
function conflictMetrics(labels: { id: string; gold: boolean; predicted: boolean }[]) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const item of labels) {
    if (item.gold && item.predicted) tp++;
    else if (!item.gold && item.predicted) fp++;
    else if (item.gold && !item.predicted) fn++;
    else tn++;
  }
  return { labelledCases: labels.length, ...binaryMetrics(tp, fp, fn, tn), scope: 'only cases with explicit conflict:true or notConflict:true labels' };
}
function setMetrics(annotations: { id: string; gold: string[]; predicted: string[] }[], scope: string) {
  const gold = new Set(annotations.flatMap(a => a.gold.map(value => `${a.id}\u0000${value}`)));
  const predicted = new Set(annotations.flatMap(a => a.predicted.map(value => `${a.id}\u0000${value}`)));
  let tp = 0, fp = 0, fn = 0;
  for (const key of predicted) gold.has(key) ? tp++ : fp++;
  for (const key of gold) if (!predicted.has(key)) fn++;
  return { labelledCases: annotations.length, ...binaryMetrics(tp, fp, fn), scope };
}

function scoreClassification(cases: ClassificationCase[]) {
  const seen = new Set<string>();
  const exactStates: { id: string; gold: Record<StateKey, string[]>; got: Record<StateKey, string[]> }[] = [];
  const conflictLabels: { id: string; gold: boolean; predicted: boolean }[] = [];
  const exactEvidence: { id: string; gold: string[]; predicted: string[] }[] = [];
  const exactConflictEvidence: { id: string; gold: string[]; predicted: string[] }[] = [];
  const exactQuestions: { id: string; gold: string[]; predicted: string[] }[] = [];
  const exactDeliverables: { id: string; gold: string[]; predicted: string[] }[] = [];
  let evidenceIntegrityFailures = 0;
  const rows: Row[] = cases.map(c => {
    const key = String(c.id);
    if (seen.has(key)) throw new Error(`Duplicate classification case id: ${key}`);
    seen.add(key);
    const e = c.expect ?? expected[key];
    if (!e) throw new Error(`No expected labels for classification case ${key}`);
    const out = fallbackAnalysis(c.input);
    const slots = (items: { slot: string }[]) => items.map(x => x.slot);
    const got: Row['got'] = {
      confirmed: slots(out.confirmed), unclear: slots(out.unclear), missing: slots(out.missing), excluded: slots(out.exclusions),
      conflicts: out.conflicts.map(({ issue, evidence }) => ({ issue, evidence })),
      evidence: [...out.confirmed, ...out.unclear, ...out.exclusions].map(x => ({ slot: x.slot, quote: x.evidence })),
      questions: out.questions.map(q => ({ relatedRequirement: q.relatedRequirement, question: q.question, options: q.options })),
      deliverables: out.deliverables
    };
    const problems: string[] = [];
    const actualStates = { confirmed: got.confirmed, unclear: got.unclear, missing: got.missing, excluded: got.excluded };
    const contradictions = new Set<string>();
    const negativeChecks: [keyof Pick<Expect, 'notConfirmed' | 'notUnclear' | 'notMissing' | 'notExcluded'>, StateKey][] = [
      ['notConfirmed', 'confirmed'], ['notUnclear', 'unclear'], ['notMissing', 'missing'], ['notExcluded', 'excluded']
    ];
    for (const state of stateKeys) {
      const expectedSlots = e[state] ?? [];
      if (new Set(expectedSlots).size !== expectedSlots.length) problems.push(`invalid expectations: duplicate slot in ${state}`);
      for (const slot of expectedSlots) for (const other of stateKeys) {
        if (other !== state && (e[other] ?? []).includes(slot)) {
          contradictions.add(`${state}:${slot}`);
          problems.push(`invalid expectations: ${slot} is listed in both ${state} and ${other}`);
        }
      }
    }
    for (const [negativeKey, state] of negativeChecks) for (const slot of e[negativeKey] ?? []) {
      if ((e[state] ?? []).includes(slot)) {
        contradictions.add(`${negativeKey}:${slot}`);
        problems.push(`invalid expectations: ${slot} is listed in both ${state} and ${negativeKey}`);
      }
    }
    if (e.conflict === true && e.notConflict === true) problems.push('invalid expectations: conflict is both required and forbidden');
    if (e.exact && stateKeys.some(state => !Object.hasOwn(e, state))) problems.push('invalid expectations: exact:true requires confirmed, unclear, missing, and excluded arrays');
    for (const state of stateKeys) for (const slot of e[state] ?? []) if (!got[state].includes(slot)) problems.push(`expected ${slot} in ${state}`);
    for (const [negativeKey, state] of negativeChecks) for (const slot of e[negativeKey] ?? []) {
      if (!contradictions.has(`${negativeKey}:${slot}`) && got[state].includes(slot)) problems.push(`wrongly classified ${slot} as ${state}`);
    }
    if (e.conflict && !got.conflicts.length) problems.push('expected a conflict');
    if (e.notConflict && got.conflicts.length) problems.push('unexpected conflict');
    if (e.exact) {
      for (const state of stateKeys) for (const slot of got[state]) if (!(e[state] ?? []).includes(slot)) problems.push(`unexpected ${slot} in ${state}`);
      exactStates.push({ id: key, gold: Object.fromEntries(stateKeys.map(state => [state, unique(e[state] ?? [])])) as Record<StateKey, string[]>, got: Object.fromEntries(stateKeys.map(state => [state, unique(actualStates[state])])) as Record<StateKey, string[]> });
    }
    const evidenceItems = [...out.confirmed, ...out.unclear, ...out.exclusions];
    for (const item of evidenceItems) if (!item.evidence || !c.input.includes(item.evidence)) {
      problems.push(`quote is absent or not an exact substring for ${item.slot}`);
      evidenceIntegrityFailures++;
    }
    if (e.exactEvidence) {
      if (!e.evidence) problems.push('invalid expectations: exactEvidence:true requires evidence labels');
      else {
        for (const [slot, quote] of Object.entries(e.evidence)) if (!c.input.includes(quote)) problems.push(`invalid expected evidence: quote for ${slot} is not in the input`);
        const gold = Object.entries(e.evidence).map(([slot, quote]) => `${slot}\u0000${quote}`);
        const predicted = got.evidence.filter((x): x is { slot: string; quote: string } => typeof x.quote === 'string').map(x => `${x.slot}\u0000${x.quote}`);
        if (!sameSet(gold, predicted)) problems.push('exact evidence anchors differ from expected slot/quote labels');
        exactEvidence.push({ id: key, gold, predicted });
      }
    }
    for (const conflict of got.conflicts) for (const quote of conflict.evidence) if (!quote || !c.input.includes(quote)) {
      problems.push('conflict evidence is absent or not an exact substring');
      evidenceIntegrityFailures++;
    }
    if (e.exactConflictEvidence) {
      if (!e.conflictEvidence) problems.push('invalid expectations: exactConflictEvidence:true requires conflictEvidence labels');
      else {
        for (const group of e.conflictEvidence) for (const quote of group) if (!c.input.includes(quote)) problems.push('invalid expected conflict evidence: quote is not in the input');
        const encodeGroups = (groups: string[][]) => groups.map(group => unique(group).join('\u0001')).sort();
        const gold = encodeGroups(e.conflictEvidence);
        const predicted = encodeGroups(got.conflicts.map(conflict => conflict.evidence));
        if (!sameSet(gold, predicted)) problems.push('exact conflict evidence groups differ from expected labels');
        exactConflictEvidence.push({ id: key, gold, predicted });
      }
    }
    if (e.exactQuestions) {
      if (!e.questionSlots) problems.push('invalid expectations: exactQuestions:true requires questionSlots');
      else {
        const actual = got.questions.map(q => q.relatedRequirement);
        if (new Set(actual).size !== actual.length) problems.push('duplicate question relatedRequirement');
        if (got.questions.length > 5) problems.push('more than five clarification questions');
        for (const q of got.questions) if (!q.relatedRequirement || !q.question.trim() || !q.options.length || !q.options.includes('Not sure yet')) problems.push(`incomplete or non-neutral question for ${q.relatedRequirement || '(missing slot)'}`);
        if (!sameSet(e.questionSlots, actual)) problems.push('question slots differ from expected labels');
        exactQuestions.push({ id: key, gold: e.questionSlots, predicted: actual });
      }
    }
    if (e.exactDeliverables) {
      if (!e.deliverables) problems.push('invalid expectations: exactDeliverables:true requires deliverables');
      else {
        if (!sameSet(e.deliverables, got.deliverables)) problems.push('deliverables differ from expected labels');
        exactDeliverables.push({ id: key, gold: e.deliverables, predicted: got.deliverables });
      }
    }
    if (e.conflict !== undefined || e.notConflict !== undefined) conflictLabels.push({ id: key, gold: e.conflict === true, predicted: got.conflicts.length > 0 });
    return { id: c.id, input: c.input, passed: !problems.length, problems, got };
  });
  const wronglyConfirmed = rows.flatMap(r => r.problems).filter(p => p.startsWith('wrongly classified') && p.endsWith('as confirmed')).length;
  const unexpectedClassifications = rows.flatMap(r => r.problems).filter(p => p.startsWith('unexpected ')).length;
  const invalidExpectations = rows.flatMap(r => r.problems).filter(p => p.startsWith('invalid expectations:')).length;
  return {
    passed: rows.filter(r => r.passed).length, total: rows.length, wronglyConfirmed, unexpectedClassifications, invalidExpectations,
    metrics: {
      classificationByState: classificationStateMetrics(exactStates),
      conflicts: conflictMetrics(conflictLabels),
      evidence: setMetrics(exactEvidence, 'exact (slot, quote) anchors from exactEvidence:true cases only'),
      conflictEvidence: setMetrics(exactConflictEvidence, 'exact conflict evidence groups from exactConflictEvidence:true cases only'),
      questions: setMetrics(exactQuestions, 'question relatedRequirement slots from exactQuestions:true cases only'),
      deliverables: setMetrics(exactDeliverables, 'deliverable strings from exactDeliverables:true cases only'),
      evidenceIntegrityFailures
    },
    rows
  };
}

function scoreReplies(cases: ReplyCase[]) {
  const seen = new Set<string>();
  const rows = cases.map(c => {
    if (seen.has(c.id)) throw new Error(`Duplicate reply case id: ${c.id}`);
    seen.add(c.id);
    const base = createWorkspace(fallbackAnalysis(c.request), 'fallback');
    const { matches } = matchReply(c.reply, base.items);
    const next = applyMatches(base, c.reply, matches);
    const got: Record<string, Status | 'unmatched'> = {};
    const problems: string[] = [];
    const checks = new Set([...Object.keys(c.expectStatus ?? {}), ...Object.keys(c.notStatus ?? {})]);
    if (!checks.size) problems.push('reply case has no expected status checks');
    for (const slot of checks) {
      const item = next.items.find(x => x.slot === slot);
      if (!item) { got[slot] = 'unmatched'; problems.push(`reply did not match ${slot}`); }
      else {
        got[slot] = item.status;
        const expectedStatus = c.expectStatus?.[slot];
        if (expectedStatus && item.status !== expectedStatus) problems.push(`expected ${slot} to be ${expectedStatus}, got ${item.status}`);
        const forbidden = c.notStatus?.[slot] ?? [];
        if (forbidden.includes(item.status)) problems.push(`expected ${slot} not to be ${item.status}`);
      }
    }
    return { id: c.id, request: c.request, reply: c.reply, rationale: c.rationale, expected: c.expectStatus ?? {}, passed: !problems.length, problems, got };
  });
  const statuses: Status[] = ['confirmed', 'unclear', 'missing', 'excluded'];
  const byStatus = Object.fromEntries(statuses.map(status => {
    let tp = 0, fp = 0, fn = 0;
    for (const row of rows) for (const [slot, gold] of Object.entries(row.expected)) {
      const predicted = row.got[slot];
      if (gold === status && predicted === status) tp++;
      else if (gold !== status && predicted === status) fp++;
      else if (gold === status && predicted !== status) fn++;
    }
    return [status, binaryMetrics(tp, fp, fn)];
  }));
  return { passed: rows.filter(r => r.passed).length, total: rows.length, statusMetrics: { labelledSlotStatuses: rows.reduce((n, row) => n + Object.keys(row.expected).length, 0), byStatus, scope: 'only slot statuses with explicit expectStatus labels; forbidden-only assertions are excluded' }, rows };
}

const results = {
  engine: 'built-in rules and workspace reply heuristics',
  note: 'This evaluates deterministic fallback rules and workspace reply heuristics, not Gemini or the integrated API. State precision/recall/F1 use only exhaustive exact:true labels; conflict metrics use explicit conflict:true/notConflict:true annotations; quote, question, and deliverable metrics use only exact annotations. Development, same-author held-out, and targeted regression sets are reported separately. No combined accuracy estimate is reported.',
  development: scoreClassification(read<ClassificationCase[]>('./test_cases.json')),
  heldOut: scoreClassification(read<ClassificationCase[]>('./held_out.json')),
  classificationRegressions: scoreClassification(read<ClassificationCase[]>('./regression_cases.json')),
  replyRegressions: scoreReplies(read<ReplyCase[]>('./reply_cases.json'))
};
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
let failed = false;
for (const [name, result] of Object.entries({ development: results.development, heldOut: results.heldOut, classificationRegressions: results.classificationRegressions, replyRegressions: results.replyRegressions })) {
  console.log(`${name}: ${result.passed}/${result.total} passed`);
  if ('wronglyConfirmed' in result) console.log(`  wrongly confirmed assertions: ${result.wronglyConfirmed}; unexpected exact-state labels: ${result.unexpectedClassifications}; invalid expected labels: ${result.invalidExpectations}; exact-state cases: ${result.metrics.classificationByState.completeCases}; conflict-labeled cases: ${result.metrics.conflicts.labelledCases}`);
  else console.log(`  exact reply-status labels: ${result.statusMetrics.labelledSlotStatuses}`);
  result.rows.filter(row => !row.passed).forEach(row => { failed = true; console.log(`  #${row.id} ${row.problems.join('; ')}`); });
}
if (failed) process.exitCode = 1;
