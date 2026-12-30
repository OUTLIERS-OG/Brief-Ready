// Run with: npm run evaluate   (scores the built-in rules; it does not call Gemini)
import { readFileSync, writeFileSync } from 'node:fs';
import { fallbackAnalysis } from '../lib/ai/fallbackAnalysis';

type Expect = { confirmed?: string[]; unclear?: string[]; excluded?: string[]; notConfirmed?: string[]; conflict?: boolean };
const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const expected: Record<string, Expect> = read('./expected.json');

function score(cases: { id: number; input: string; expect?: Expect }[]) {
  const rows = cases.map(c => {
    const e = c.expect ?? expected[c.id];
    const out = fallbackAnalysis(c.input);
    const slots = (l: { slot: string }[]) => l.map(x => x.slot);
    const got = { confirmed: slots(out.confirmed), unclear: slots(out.unclear), excluded: slots(out.exclusions) };
    const problems: string[] = [];
    for (const k of ['confirmed', 'unclear', 'excluded'] as const) for (const s of e[k] ?? []) if (!got[k].includes(s)) problems.push(`expected ${s} in ${k}`);
    for (const s of e.notConfirmed ?? []) if (got.confirmed.includes(s)) problems.push(`wrongly confirmed ${s}`);
    if (e.conflict && !out.conflicts.length) problems.push('expected a conflict');
    const badQuote = [...out.confirmed, ...out.unclear, ...out.exclusions].some(x => !x.evidence || !c.input.includes(x.evidence));
    if (badQuote) problems.push('quote is not exact');
    return { id: c.id, input: c.input, passed: !problems.length, problems, got };
  });
  return { passed: rows.filter(r => r.passed).length, total: rows.length, wronglyConfirmed: rows.flatMap(r => r.problems).filter(p => p.startsWith('wrongly')).length, rows };
}

const results = {
  engine: 'built-in rules',
  note: 'The 20 development cases were used while writing the rules, so their score does not measure accuracy on new requests. The held-out cases were written before the rules and not tuned against, but by the same author, so they are not an independent test.',
  development: score(read('./test_cases.json')),
  heldOut: score(read('./held_out.json'))
};
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
for (const [name, r] of Object.entries({ development: results.development, heldOut: results.heldOut })) {
  console.log(`${name}: ${r.passed}/${r.total} passed, ${r.wronglyConfirmed} wrongly confirmed (from listed checks)`);
  r.rows.filter(x => !x.passed).forEach(x => console.log(`  #${x.id} ${x.problems.join('; ')}`));
}
