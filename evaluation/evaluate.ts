// Run with: npm run evaluate. This scores deterministic fallback rules and workspace reply heuristics, not Gemini.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fallbackAnalysis } from '../lib/ai/fallbackAnalysis';
import { applyMatches, createWorkspace, matchReply, type Status } from '../lib/brief/workspace';

const stateKeys = ['confirmed', 'unclear', 'missing', 'excluded'] as const;
type StateKey = typeof stateKeys[number];
const statusKeys: Status[] = ['confirmed', 'unclear', 'missing', 'excluded'];
type Expect = Partial<Record<StateKey, string[]>> & {
  notConfirmed?: string[]; notUnclear?: string[]; notMissing?: string[]; notExcluded?: string[];
  conflict?: boolean; notConflict?: boolean;
  /** When true, all four state arrays are exhaustive for this example. */
  exact?: boolean;
  evidence?: Record<string, string>; exactEvidence?: boolean;
  conflictEvidence?: string[][]; exactConflictEvidence?: boolean;
  questionSlots?: string[]; exactQuestions?: boolean;
  deliverables?: string[]; exactDeliverables?: boolean;
};
type ClassificationCase = {
  id: string | number; input: string; expected?: string; expect?: Expect; rationale?: string;
  sourceDevelopmentCaseId?: number;
};
type ReplyCase = {
  id: string; request: string; reply: string; expectStatus?: Record<string, Status>;
  notStatus?: Record<string, Status[]>; rationale: string;
};
type Conflict = { issue: string; evidence: string[] };
type Quote = { slot: string; quote: string | null };
type Question = { relatedRequirement: string; question: string; options: string[] };
type Row = {
  id: string | number; input: string; passed: boolean; problems: string[];
  got: { confirmed: string[]; unclear: string[]; missing: string[]; excluded: string[]; conflicts: Conflict[]; evidence: Quote[]; questions: Question[]; deliverables: string[] };
};
type ReplyRow = {
  id: string; request: string; reply: string; rationale: string; expected: Record<string, Status>;
  forbidden: Record<string, Status[]>; unmatched: string[]; matchCount: number;
  passed: boolean; problems: string[]; got: Record<string, Status | 'unmatched'>;
};

const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')) as T;
const expected: Record<string, Expect> = read('./expected.json');
const development: ClassificationCase[] = read('./test_cases.json');
const heldOut: ClassificationCase[] = read('./held_out.json');
const classificationRegressions: ClassificationCase[] = read('./regression_cases.json');
const replyCases: ReplyCase[] = read('./reply_cases.json');

function unique(values: string[]): string[] { return [...new Set(values)].sort(); }
function sameSet(a: string[], b: string[]): boolean { return JSON.stringify(unique(a)) === JSON.stringify(unique(b)); }
function assertData(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(`Evaluation data integrity error: ${message}`);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function nonEmptyString(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function normalizeText(value: string): string { return value.toLowerCase().replace(/\s+/g, ' ').trim(); }
function binaryMetrics(tp: number, fp: number, fn: number, tn?: number) {
  const precision = tp + fp ? tp / (tp + fp) : null;
  const recall = tp + fn ? tp / (tp + fn) : null;
  const f1 = precision !== null && recall !== null && precision + recall > 0 ? 2 * precision * recall / (precision + recall) : null;
  return { tp, fp, fn, ...(tn === undefined ? {} : { tn }), precision, recall, f1, predictedPositive: tp + fp, goldPositive: tp + fn };
}

const expectationKeys = new Set([
  ...stateKeys, 'notConfirmed', 'notUnclear', 'notMissing', 'notExcluded', 'conflict', 'notConflict', 'exact',
  'evidence', 'exactEvidence', 'conflictEvidence', 'exactConflictEvidence', 'questionSlots', 'exactQuestions',
  'deliverables', 'exactDeliverables'
]);
const negativeForState: Record<StateKey, keyof Expect> = {
  confirmed: 'notConfirmed', unclear: 'notUnclear', missing: 'notMissing', excluded: 'notExcluded'
};

function validateExpectations(name: string, id: string, input: string, value: unknown): asserts value is Expect {
  assertData(isRecord(value), `${name} case ${id}: expected labels must be an object`);
  const e = value as Expect;
  for (const key of Object.keys(value)) assertData(expectationKeys.has(key), `${name} case ${id}: unknown expectation key ${key}`);
  for (const state of stateKeys) {
    const labels = e[state];
    if (labels !== undefined) {
      assertData(Array.isArray(labels) && labels.every(nonEmptyString), `${name} case ${id}: ${state} must be an array of non-empty slot names`);
      assertData(new Set(labels).size === labels.length, `${name} case ${id}: duplicate slot in ${state}`);
    }
  }
  for (const state of stateKeys) {
    const negativeKey = negativeForState[state];
    const labels = e[negativeKey] as string[] | undefined;
    if (labels !== undefined) {
      assertData(Array.isArray(labels) && labels.every(nonEmptyString), `${name} case ${id}: ${negativeKey} must be an array of non-empty slot names`);
      assertData(new Set(labels).size === labels.length, `${name} case ${id}: duplicate slot in ${negativeKey}`);
      for (const slot of labels) assertData(!(e[state] ?? []).includes(slot), `${name} case ${id}: ${slot} is both ${state} and ${negativeKey}`);
    }
  }
  const assigned = new Map<string, StateKey>();
  for (const state of stateKeys) for (const slot of e[state] ?? []) {
    const prior = assigned.get(slot);
    assertData(!prior, `${name} case ${id}: ${slot} is listed in both ${prior} and ${state}`);
    assigned.set(slot, state);
  }
  for (const state of stateKeys) for (const slot of e[negativeForState[state]] as string[] | undefined ?? []) {
    assertData(!assigned.has(slot) || assigned.get(slot) !== state, `${name} case ${id}: ${slot} has contradictory ${state} expectations`);
  }
  if (e.conflict !== undefined) assertData(typeof e.conflict === 'boolean', `${name} case ${id}: conflict must be boolean`);
  if (e.notConflict !== undefined) assertData(typeof e.notConflict === 'boolean', `${name} case ${id}: notConflict must be boolean`);
  assertData(!(e.conflict === true && e.notConflict === true), `${name} case ${id}: conflict is both required and forbidden`);
  for (const flag of ['exact', 'exactEvidence', 'exactConflictEvidence', 'exactQuestions', 'exactDeliverables'] as const) {
    if (e[flag] !== undefined) assertData(typeof e[flag] === 'boolean', `${name} case ${id}: ${flag} must be boolean`);
  }
  if (e.exact) for (const state of stateKeys) assertData(Object.hasOwn(e, state), `${name} case ${id}: exact:true requires ${state}`);
  if (e.exactEvidence) assertData(isRecord(e.evidence), `${name} case ${id}: exactEvidence:true requires evidence labels`);
  if (e.evidence !== undefined) {
    assertData(isRecord(e.evidence), `${name} case ${id}: evidence must be a slot-to-quote object`);
    for (const [slot, quote] of Object.entries(e.evidence)) {
      assertData(nonEmptyString(slot) && nonEmptyString(quote), `${name} case ${id}: evidence slots and quotes must be non-empty strings`);
      assertData(input.includes(quote), `${name} case ${id}: expected evidence quote for ${slot} is not an exact input substring`);
    }
  }
  if (e.exactConflictEvidence) assertData(Array.isArray(e.conflictEvidence), `${name} case ${id}: exactConflictEvidence:true requires conflictEvidence`);
  if (e.conflictEvidence !== undefined) {
    assertData(Array.isArray(e.conflictEvidence), `${name} case ${id}: conflictEvidence must be an array of quote groups`);
    for (const [groupIndex, group] of e.conflictEvidence.entries()) {
      assertData(Array.isArray(group) && group.length > 0 && group.every(nonEmptyString), `${name} case ${id}: conflict evidence group ${groupIndex} must contain non-empty quotes`);
      assertData(new Set(group).size === group.length, `${name} case ${id}: duplicate quote in conflict evidence group ${groupIndex}`);
      for (const quote of group) assertData(input.includes(quote), `${name} case ${id}: expected conflict quote is not an exact input substring`);
    }
  }
  if (e.exactQuestions) assertData(Array.isArray(e.questionSlots), `${name} case ${id}: exactQuestions:true requires questionSlots`);
  if (e.questionSlots !== undefined) {
    assertData(Array.isArray(e.questionSlots) && e.questionSlots.every(nonEmptyString), `${name} case ${id}: questionSlots must contain non-empty slot names`);
    assertData(new Set(e.questionSlots).size === e.questionSlots.length, `${name} case ${id}: duplicate question slot label`);
  }
  if (e.exactDeliverables) assertData(Array.isArray(e.deliverables), `${name} case ${id}: exactDeliverables:true requires deliverables`);
  if (e.deliverables !== undefined) {
    assertData(Array.isArray(e.deliverables) && e.deliverables.every(nonEmptyString), `${name} case ${id}: deliverables must contain non-empty strings`);
    assertData(new Set(e.deliverables).size === e.deliverables.length, `${name} case ${id}: duplicate deliverable label`);
  }
}

function validateClassificationSet(name: string, cases: ClassificationCase[], labels?: Record<string, Expect>) {
  assertData(Array.isArray(cases), `${name} must be an array`);
  const ids = new Set<string>(), inputs = new Set<string>();
  for (const c of cases) {
    assertData(isRecord(c), `${name} contains a non-object case`);
    assertData((typeof c.id === 'string' && c.id.trim().length > 0) || (typeof c.id === 'number' && Number.isFinite(c.id)), `${name} contains an invalid id`);
    const id = String(c.id);
    assertData(!ids.has(id), `${name} contains duplicate id ${id}`); ids.add(id);
    assertData(nonEmptyString(c.input), `${name} case ${id} has empty input`);
    const normalized = normalizeText(c.input);
    assertData(!inputs.has(normalized), `${name} contains duplicate normalized input in case ${id}`); inputs.add(normalized);
    if (name === 'development') assertData(nonEmptyString(c.expected), `development case ${id} requires a human-readable expectation note`);
    const e = c.expect ?? labels?.[id];
    assertData(e !== undefined, `${name} case ${id} has no expected labels`);
    validateExpectations(name, id, c.input, e);
    if (c.sourceDevelopmentCaseId !== undefined) {
      assertData(name === 'classification regressions' && Number.isInteger(c.sourceDevelopmentCaseId), `${name} case ${id}: sourceDevelopmentCaseId is only valid as an integer on a regression`);
    }
  }
  return { ids, inputs };
}

function validateReplyCases(cases: ReplyCase[]) {
  assertData(Array.isArray(cases), 'reply cases must be an array');
  const ids = new Set<string>(), inputs = new Set<string>();
  for (const c of cases) {
    assertData(isRecord(c), 'reply cases contains a non-object case');
    assertData(nonEmptyString(c.id) && !ids.has(c.id), `reply cases contains an empty or duplicate id ${String(c.id)}`); ids.add(c.id);
    assertData(nonEmptyString(c.request) && nonEmptyString(c.reply) && nonEmptyString(c.rationale), `reply case ${c.id} requires request, reply, and rationale text`);
    const key = `${normalizeText(c.request)}\u0000${normalizeText(c.reply)}`;
    assertData(!inputs.has(key), `reply cases contains a duplicate normalized request/reply in ${c.id}`); inputs.add(key);
    const positive = c.expectStatus ?? {};
    const forbidden = c.notStatus ?? {};
    assertData(isRecord(positive) && isRecord(forbidden), `reply case ${c.id}: status expectations must be objects`);
    assertData(Object.keys(positive).length + Object.keys(forbidden).length > 0, `reply case ${c.id} has no status checks`);
    for (const [slot, status] of Object.entries(positive)) {
      assertData(nonEmptyString(slot) && statusKeys.includes(status), `reply case ${c.id}: invalid expected status for ${slot}`);
    }
    for (const [slot, statuses] of Object.entries(forbidden)) {
      assertData(nonEmptyString(slot) && Array.isArray(statuses) && statuses.length > 0 && statuses.every(status => statusKeys.includes(status)), `reply case ${c.id}: invalid forbidden statuses for ${slot}`);
      assertData(new Set(statuses).size === statuses.length, `reply case ${c.id}: duplicate forbidden status for ${slot}`);
      assertData(!positive[slot] || !statuses.includes(positive[slot]), `reply case ${c.id}: ${slot} requires and forbids the same status`);
    }
  }
  return { ids, inputs };
}

function validateDatasets() {
  const dev = validateClassificationSet('development', development, expected);
  const held = validateClassificationSet('held-out', heldOut);
  const reg = validateClassificationSet('classification regressions', classificationRegressions);
  const replies = validateReplyCases(replyCases);
  const labelKeys = Object.keys(expected);
  assertData(new Set(labelKeys).size === labelKeys.length, 'expected.json contains duplicate keys');
  assertData(sameSet(labelKeys, [...dev.ids]), 'expected.json keys must match development case IDs exactly');
  const overlap = (left: Set<string>, right: Set<string>) => [...left].filter(input => right.has(input));
  assertData(overlap(dev.inputs, held.inputs).length === 0, 'development and held-out contain duplicate normalized inputs');
  assertData(overlap(held.inputs, reg.inputs).length === 0, 'held-out and regression sets contain duplicate normalized inputs');
  const devByInput = new Map(development.map(c => [normalizeText(c.input), c]));
  const intentionalLinks: { regressionId: string; developmentId: number }[] = [];
  for (const c of classificationRegressions) {
    const matchingDev = devByInput.get(normalizeText(c.input));
    if (matchingDev) {
      assertData(c.sourceDevelopmentCaseId === matchingDev.id, `regression ${c.id} duplicates development case ${matchingDev.id} without an explicit sourceDevelopmentCaseId`);
      intentionalLinks.push({ regressionId: String(c.id), developmentId: matchingDev.id as number });
    } else {
      assertData(c.sourceDevelopmentCaseId === undefined, `regression ${c.id} declares a development link but its input is not an exact normalized match`);
    }
  }
  return {
    development: development.length, heldOut: heldOut.length, classificationRegressions: classificationRegressions.length,
    replyRegressions: replyCases.length,
    exhaustiveStateCases: {
      development: Object.values(expected).filter(e => e.exact === true).length,
      heldOut: heldOut.filter(c => c.expect?.exact === true).length,
      classificationRegressions: classificationRegressions.filter(c => c.expect?.exact === true).length
    },
    exactInputOverlap: { developmentHeldOut: 0, heldOutRegressions: 0, explicitlyLinkedDevelopmentRegressions: intentionalLinks }
  };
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

function scoreClassification(cases: ClassificationCase[], labelSource?: Record<string, Expect>) {
  const exactStates: { id: string; gold: Record<StateKey, string[]>; got: Record<StateKey, string[]> }[] = [];
  const conflictLabels: { id: string; gold: boolean; predicted: boolean }[] = [];
  const exactEvidence: { id: string; gold: string[]; predicted: string[] }[] = [];
  const exactConflictEvidence: { id: string; gold: string[]; predicted: string[] }[] = [];
  const exactQuestions: { id: string; gold: string[]; predicted: string[] }[] = [];
  const exactDeliverables: { id: string; gold: string[]; predicted: string[] }[] = [];
  let evidenceIntegrityFailures = 0;
  const rows: Row[] = cases.map(c => {
    const key = String(c.id), e = c.expect ?? labelSource?.[key];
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
    for (const state of stateKeys) for (const slot of e[state] ?? []) if (!got[state].includes(slot)) problems.push(`expected ${slot} in ${state}`);
    for (const state of stateKeys) for (const slot of e[negativeForState[state]] as string[] | undefined ?? []) {
      if (got[state].includes(slot)) problems.push(`wrongly classified ${slot} as ${state}`);
    }
    if (e.conflict === true && !got.conflicts.length) problems.push('expected a conflict');
    if (e.notConflict === true && got.conflicts.length) problems.push('unexpected conflict');
    if (e.exact) {
      for (const state of stateKeys) for (const slot of got[state]) if (!(e[state] ?? []).includes(slot)) problems.push(`unexpected ${slot} in ${state}`);
      exactStates.push({ id: key, gold: Object.fromEntries(stateKeys.map(state => [state, unique(e[state] ?? [])])) as Record<StateKey, string[]>, got: Object.fromEntries(stateKeys.map(state => [state, unique(actualStates[state])])) as Record<StateKey, string[]> });
    }
    const evidenceItems = [...out.confirmed, ...out.unclear, ...out.exclusions];
    for (const item of evidenceItems) if (!item.evidence || !c.input.includes(item.evidence)) {
      problems.push(`quote is absent or not an exact substring for ${item.slot}`); evidenceIntegrityFailures++;
    }
    if (e.exactEvidence && e.evidence) {
      const gold = Object.entries(e.evidence).map(([slot, quote]) => `${slot}\u0000${quote}`);
      const predicted = got.evidence.filter((x): x is { slot: string; quote: string } => typeof x.quote === 'string').map(x => `${x.slot}\u0000${x.quote}`);
      if (!sameSet(gold, predicted)) problems.push('exact evidence anchors differ from expected slot/quote labels');
      exactEvidence.push({ id: key, gold, predicted });
    }
    for (const conflict of got.conflicts) for (const quote of conflict.evidence) if (!quote || !c.input.includes(quote)) {
      problems.push('conflict evidence is absent or not an exact substring'); evidenceIntegrityFailures++;
    }
    if (e.exactConflictEvidence && e.conflictEvidence) {
      const encodeGroups = (groups: string[][]) => groups.map(group => unique(group).join('\u0001')).sort();
      const gold = encodeGroups(e.conflictEvidence), predicted = encodeGroups(got.conflicts.map(conflict => conflict.evidence));
      if (!sameSet(gold, predicted)) problems.push('exact conflict evidence groups differ from expected labels');
      exactConflictEvidence.push({ id: key, gold, predicted });
    }
    if (e.exactQuestions && e.questionSlots) {
      const actual = got.questions.map(q => q.relatedRequirement);
      if (new Set(actual).size !== actual.length) problems.push('duplicate question relatedRequirement');
      if (got.questions.length > 5) problems.push('more than five clarification questions');
      for (const q of got.questions) if (!q.relatedRequirement || !q.question.trim() || !q.options.length || !q.options.includes('Not sure yet')) problems.push(`incomplete or non-neutral question for ${q.relatedRequirement || '(missing slot)'}`);
      if (!sameSet(e.questionSlots, actual)) problems.push('question slots differ from expected labels');
      exactQuestions.push({ id: key, gold: e.questionSlots, predicted: actual });
    }
    if (e.exactDeliverables && e.deliverables) {
      if (!sameSet(e.deliverables, got.deliverables)) problems.push('deliverables differ from expected labels');
      exactDeliverables.push({ id: key, gold: e.deliverables, predicted: got.deliverables });
    }
    if (e.conflict !== undefined || e.notConflict !== undefined) conflictLabels.push({ id: key, gold: e.conflict === true, predicted: got.conflicts.length > 0 });
    return { id: c.id, input: c.input, passed: !problems.length, problems, got };
  });
  const wronglyConfirmed = rows.flatMap(r => r.problems).filter(p => p.startsWith('wrongly classified') && p.endsWith('as confirmed')).length;
  const unexpectedClassifications = rows.flatMap(r => r.problems).filter(p => p.startsWith('unexpected ')).length;
  return {
    passed: rows.filter(r => r.passed).length, total: rows.length, wronglyConfirmed, unexpectedClassifications,
    metrics: {
      classificationByState: classificationStateMetrics(exactStates), conflicts: conflictMetrics(conflictLabels),
      evidence: setMetrics(exactEvidence, 'exact (slot, quote) anchors from exactEvidence:true cases only'),
      conflictEvidence: setMetrics(exactConflictEvidence, 'exact conflict evidence groups from exactConflictEvidence:true cases only'),
      questions: setMetrics(exactQuestions, 'question relatedRequirement slots from exactQuestions:true cases only'),
      deliverables: setMetrics(exactDeliverables, 'deliverable strings from exactDeliverables:true cases only'), evidenceIntegrityFailures
    }, rows
  };
}

function scoreReplies(cases: ReplyCase[]) {
  const rows: ReplyRow[] = cases.map(c => {
    const base = createWorkspace(fallbackAnalysis(c.request), 'fallback');
    const { matches, unmatched } = matchReply(c.reply, base.items);
    const next = applyMatches(base, c.reply, matches);
    const got: Record<string, Status | 'unmatched'> = {};
    const problems: string[] = [];
    const checks = new Set([...Object.keys(c.expectStatus ?? {}), ...Object.keys(c.notStatus ?? {})]);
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
    return { id: c.id, request: c.request, reply: c.reply, rationale: c.rationale, expected: c.expectStatus ?? {}, forbidden: c.notStatus ?? {}, unmatched, matchCount: matches.length, passed: !problems.length, problems, got };
  });
  const byStatus = Object.fromEntries(statusKeys.map(status => {
    let tp = 0, fp = 0, fn = 0;
    for (const row of rows) for (const [slot, gold] of Object.entries(row.expected)) {
      const predicted = row.got[slot];
      if (gold === status && predicted === status) tp++;
      else if (gold !== status && predicted === status) fp++;
      else if (gold === status && predicted !== status) fn++;
    }
    return [status, binaryMetrics(tp, fp, fn)];
  }));
  const forbiddenByStatus = Object.fromEntries(statusKeys.map(status => {
    let checks = 0, violations = 0;
    for (const row of rows) for (const [slot, forbidden] of Object.entries(row.forbidden)) if (forbidden.includes(status)) {
      checks++;
      if (row.got[slot] === status) violations++;
    }
    return [status, { checks, violations, passed: checks - violations, passRate: checks ? (checks - violations) / checks : null }];
  }));
  const labelledSlotStatuses = rows.reduce((n, row) => n + Object.keys(row.expected).length, 0);
  const forbiddenStatusChecks = rows.reduce((n, row) => n + Object.values(row.forbidden).reduce((m, statuses) => m + statuses.length, 0), 0);
  return {
    passed: rows.filter(r => r.passed).length, total: rows.length,
    statusMetrics: {
      labelledSlotStatuses, byStatus,
      forbiddenStatusChecks, forbiddenStatusViolations: Object.values(forbiddenByStatus).reduce((n, item) => n + item.violations, 0), forbiddenByStatus,
      totalStatusAssertions: labelledSlotStatuses + forbiddenStatusChecks,
      scope: 'expected slot statuses contribute one-vs-rest metrics; every explicitly forbidden slot/status pair is reported separately'
    }, rows
  };
}

function fingerprint(path: string): string {
  return createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex');
}
const fingerprints = Object.fromEntries([
  './test_cases.json', './expected.json', './held_out.json', './regression_cases.json', './reply_cases.json', './evaluate.ts',
  '../lib/ai/fallbackAnalysis.ts', '../lib/ai/lexicon.ts', '../lib/brief/workspace.ts', '../package.json', '../package-lock.json'
].sort().map(path => [path.replace(/^\.\//, 'evaluation/'), fingerprint(path)]));

const datasetAudit = validateDatasets();
const results = {
  evaluationFormatVersion: 2,
  engine: 'built-in rules and workspace reply heuristics',
  note: 'This evaluates deterministic fallback rules and workspace reply heuristics, not Gemini or the integrated API. Classification state precision/recall/F1 uses only exhaustive exact:true labels. Conflict metrics use explicit conflict labels; evidence, question, and deliverable metrics use exact annotations. Reply status metrics use expected statuses, with forbidden-status checks reported as their own denominator. Suites remain separate; no combined accuracy estimate is reported.',
  datasetAudit,
  inputSha256: fingerprints,
  development: scoreClassification(development, expected),
  heldOut: scoreClassification(heldOut),
  classificationRegressions: scoreClassification(classificationRegressions),
  replyRegressions: scoreReplies(replyCases)
};
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');

let failed = false;
for (const [name, result] of Object.entries({ development: results.development, heldOut: results.heldOut, classificationRegressions: results.classificationRegressions, replyRegressions: results.replyRegressions })) {
  console.log(`${name}: ${result.passed}/${result.total} passed`);
  if ('wronglyConfirmed' in result) console.log(`  unexpected exact-state labels: ${result.unexpectedClassifications}; exact-state cases: ${result.metrics.classificationByState.completeCases}; conflict-labeled cases: ${result.metrics.conflicts.labelledCases}`);
  else console.log(`  expected-status labels: ${result.statusMetrics.labelledSlotStatuses}; forbidden-status checks: ${result.statusMetrics.forbiddenStatusChecks}; forbidden-status violations: ${result.statusMetrics.forbiddenStatusViolations}`);
  result.rows.filter(row => !row.passed).forEach(row => { failed = true; console.log(`  #${row.id} ${row.problems.join('; ')}`); });
}
if (failed) process.exitCode = 1;
