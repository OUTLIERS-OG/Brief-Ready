// Run with: npm run evaluate. This scores the built-in rules and workspace reply heuristics, not Gemini.
import { readFileSync, writeFileSync } from 'node:fs';
import { fallbackAnalysis } from '../lib/ai/fallbackAnalysis';
import { applyMatches, createWorkspace, matchReply, type Status } from '../lib/brief/workspace';

type Expect = {
  confirmed?: string[];
  unclear?: string[];
  excluded?: string[];
  notConfirmed?: string[];
  notUnclear?: string[];
  notExcluded?: string[];
  conflict?: boolean;
  notConflict?: boolean;
  /** When true, confirmed/unclear/excluded must exactly match the listed arrays. */
  exact?: boolean;
};
const read = <T>(f: string): T => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8')) as T;
const expected: Record<string, Expect> = read('./expected.json');
type ClassificationCase = { id: string | number; input: string; expect?: Expect; rationale?: string };
type ReplyCase = { id: string; request: string; reply: string; expectStatus?: Record<string, Status>; notStatus?: Record<string, Status[]>; rationale: string };
type Conflict = { issue: string; evidence: string[] };
type Row = { id: string | number; input: string; passed: boolean; problems: string[]; got: { confirmed: string[]; unclear: string[]; excluded: string[]; conflicts: Conflict[] } };

function scoreClassification(cases: ClassificationCase[]) {
  const seen = new Set<string>();
  const rows: Row[] = cases.map(c => {
    const key = String(c.id);
    if (seen.has(key)) throw new Error(`Duplicate classification case id: ${key}`);
    seen.add(key);
    const e = c.expect ?? expected[key];
    if (!e) throw new Error(`No expected labels for classification case ${key}`);
    const out = fallbackAnalysis(c.input);
    const slots = (items: { slot: string }[]) => items.map(x => x.slot);
    const got = {
      confirmed: slots(out.confirmed),
      unclear: slots(out.unclear),
      excluded: slots(out.exclusions),
      conflicts: out.conflicts.map(({ issue, evidence }) => ({ issue, evidence }))
    };
    const problems: string[] = [];
    const contradictions = new Set<string>();
    const negativeChecks: [keyof Pick<Expect, 'notConfirmed' | 'notUnclear' | 'notExcluded'>, keyof Pick<Expect, 'confirmed' | 'unclear' | 'excluded'>][] = [
      ['notConfirmed', 'confirmed'], ['notUnclear', 'unclear'], ['notExcluded', 'excluded']
    ];
    for (const [negativeKey, positiveKey] of negativeChecks) {
      for (const slot of e[negativeKey] ?? []) {
        if ((e[positiveKey] ?? []).includes(slot)) {
          contradictions.add(`${negativeKey}:${slot}`);
          problems.push(`invalid expectations: ${slot} is listed in both ${positiveKey} and ${negativeKey}`);
        }
      }
    }
    if (e.conflict === true && e.notConflict === true) problems.push('invalid expectations: conflict is both required and forbidden');

    for (const k of ['confirmed', 'unclear', 'excluded'] as const) {
      for (const slot of e[k] ?? []) if (!got[k].includes(slot)) problems.push(`expected ${slot} in ${k}`);
    }
    for (const [negativeKey, positiveKey, gotKey, label] of [
      ['notConfirmed', 'confirmed', 'confirmed', 'confirmed'],
      ['notUnclear', 'unclear', 'unclear', 'unclear'],
      ['notExcluded', 'excluded', 'excluded', 'excluded']
    ] as const) {
      for (const slot of e[negativeKey] ?? []) {
        if (!contradictions.has(`${negativeKey}:${slot}`) && got[gotKey].includes(slot)) problems.push(`wrongly ${label} ${slot}`);
      }
    }
    if (e.conflict && !got.conflicts.length) problems.push('expected a conflict');
    if (e.notConflict && got.conflicts.length) problems.push('unexpected conflict');
    if (e.exact) {
      for (const k of ['confirmed', 'unclear', 'excluded'] as const) {
        const want = [...new Set(e[k] ?? [])].sort();
        const actual = [...new Set(got[k])].sort();
        for (const slot of actual) if (!want.includes(slot)) problems.push(`unexpected ${slot} in ${k}`);
      }
    }
    const badQuote = [...out.confirmed, ...out.unclear, ...out.exclusions].some(x => !x.evidence || !c.input.includes(x.evidence));
    if (badQuote) problems.push('quote is not exact');
    return { id: c.id, input: c.input, passed: !problems.length, problems, got };
  });
  const wronglyConfirmed = rows.flatMap(r => r.problems).filter(p => p.startsWith('wrongly confirmed')).length;
  const unexpectedClassifications = rows.flatMap(r => r.problems).filter(p => p.startsWith('unexpected ')).length;
  const invalidExpectations = rows.flatMap(r => r.problems).filter(p => p.startsWith('invalid expectations:')).length;
  return { passed: rows.filter(r => r.passed).length, total: rows.length, wronglyConfirmed, unexpectedClassifications, invalidExpectations, rows };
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
      if (!item) {
        got[slot] = 'unmatched';
        problems.push(`reply did not match ${slot}`);
      } else {
        got[slot] = item.status;
        const expectedStatus = c.expectStatus?.[slot];
        if (expectedStatus && item.status !== expectedStatus) problems.push(`expected ${slot} to be ${expectedStatus}, got ${item.status}`);
        const forbidden = c.notStatus?.[slot] ?? [];
        if (forbidden.includes(item.status)) problems.push(`expected ${slot} not to be ${item.status}`);
      }
    }
    return { id: c.id, request: c.request, reply: c.reply, rationale: c.rationale, passed: !problems.length, problems, got };
  });
  return { passed: rows.filter(r => r.passed).length, total: rows.length, rows };
}

const results = {
  engine: 'built-in rules and workspace reply heuristics',
  note: 'Development cases were used while writing the rules. Held-out cases were written by the same author and are not independent. Regression cases reproduce known defects and are not an independent accuracy sample. Gemini has not been evaluated. Exact-output checks apply only where a case explicitly sets exact=true.',
  development: scoreClassification(read<ClassificationCase[]>('./test_cases.json')),
  heldOut: scoreClassification(read<ClassificationCase[]>('./held_out.json')),
  classificationRegressions: scoreClassification(read<ClassificationCase[]>('./regression_cases.json')),
  replyRegressions: scoreReplies(read<ReplyCase[]>('./reply_cases.json'))
};
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
let failed = false;
for (const [name, result] of Object.entries({
  development: results.development,
  heldOut: results.heldOut,
  classificationRegressions: results.classificationRegressions,
  replyRegressions: results.replyRegressions
})) {
  console.log(`${name}: ${result.passed}/${result.total} passed`);
  if ('wronglyConfirmed' in result) {
    console.log(`  wrongly confirmed assertions: ${result.wronglyConfirmed}; unexpected exact-state labels: ${result.unexpectedClassifications}; invalid expected labels: ${result.invalidExpectations}`);
  }
  result.rows.filter(row => !row.passed).forEach(row => {
    failed = true;
    console.log(`  #${row.id} ${row.problems.join('; ')}`);
  });
}
if (failed) process.exitCode = 1;
