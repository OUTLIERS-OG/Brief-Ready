import test from 'node:test';
import assert from 'node:assert/strict';
import { fallbackAnalysis } from '../lib/ai/fallbackAnalysis';
import { enforceEvidence } from '../lib/ai/analyzeRequest';
import { applyMatches, briefText, chooseReading, createWorkspace, matchReply } from '../lib/brief/workspace';

const request = 'Need a modern website for my bakery quickly. People should be able to order.';
const ws = () => createWorkspace(fallbackAnalysis(request), 'fallback');
const bySlot = (w: ReturnType<typeof ws>, slot: string) => w.items.find(i => i.slot === slot)!;

test('fallback analysis keeps clarification questions to five', () => {
  const result = fallbackAnalysis('Build a website for new customers. It should be fast and modern, with delivery soon.');
  assert.ok(result.questions.length <= 5);
});

test('tentative exact dates stay unclear while firm exact dates are confirmed', () => {
  const tentative = fallbackAnalysis('Maybe by 20 January.');
  const firm = fallbackAnalysis('The deadline is 20 January.');
  assert.ok(tentative.unclear.some(item => item.slot === 'deadline' && /20 January/i.test(item.requirement)));
  assert.ok(!tentative.confirmed.some(item => item.slot === 'deadline'));
  assert.ok(firm.confirmed.some(item => item.slot === 'deadline' && /20 January/i.test(item.requirement)));
});

test('a product reference does not demote unrelated explicit requirements', () => {
  const result = fallbackAnalysis('Build a website with an admin panel, something like Shopify as inspiration.');
  assert.ok(result.confirmed.some(item => item.slot === 'website'));
  assert.ok(result.confirmed.some(item => item.slot === 'dashboard'));
});

test('no reading is preselected; choosing swaps checklist items', () => {
  const a = ws();
  assert.equal(a.reading, null);
  const b = chooseReading(a, 1);
  assert.ok(b.checklist.some(c => c.text === 'Cart'));
  const c = chooseReading(b, 0);
  assert.ok(!c.checklist.some(x => x.text === 'Cart'));
  assert.equal(chooseReading(c, null).checklist.length, a.checklist.length);
});

test('a reply changes nothing until applied, then records its source', () => {
  const a = ws();
  const reply = 'We need it by 20 January. No online payment, WhatsApp is fine.';
  const { matches } = matchReply(reply, a.items);
  assert.equal(bySlot(a, 'deadline').status, 'unclear');
  const b = applyMatches(a, reply, matches);
  assert.equal(bySlot(b, 'deadline').status, 'confirmed');
  assert.equal(bySlot(b, 'deadline').source, 'Client reply (reviewed)');
  assert.equal(bySlot(b, 'ordering_method').status, 'confirmed');
  assert.match(briefText(b), /20 January/);
});

test('a tentative reply is never confirmed', () => {
  const a = ws();
  const { matches } = matchReply('Maybe by 20 January.', a.items);
  assert.equal(bySlot(applyMatches(a, 'x', matches), 'deadline').status, 'unclear');
});

test('negative replies leave unresolved deadline, budget, content, and audience unclear', () => {
  const a = createWorkspace(fallbackAnalysis('Build a website.'), 'fallback');
  const replies: [string, string][] = [
    ['deadline', 'No deadline yet.'],
    ['budget', "We don't have a budget yet."],
    ['content', 'No content yet.'],
    ['audience', "We don't know the audience yet."]
  ];
  for (const [slot, reply] of replies) {
    const { matches } = matchReply(reply, a.items);
    const item = applyMatches(a, reply, matches).items.find(candidate => candidate.slot === slot)!;
    assert.equal(item.status, 'unclear', `${slot} should remain unresolved`);
    assert.notEqual(item.status, 'confirmed');
    assert.notEqual(item.status, 'excluded');
  }

  const concreteReplies: [string, string][] = [
    ['deadline', 'No, the deadline is 20 January.'],
    ['budget', 'No, the budget is ₹5,000.']
  ];
  for (const [slot, reply] of concreteReplies) {
    const { matches } = matchReply(reply, a.items);
    const item = applyMatches(a, reply, matches).items.find(candidate => candidate.slot === slot)!;
    assert.equal(item.status, 'confirmed', `${slot} has a concrete answer despite the leading 'No,'`);
  }
});

test('a reply that contradicts a confirmed item is flagged as a clash', () => {
  const { matches } = matchReply('We do not need a website.', ws().items);
  assert.ok(matches.some(m => m.clash));
});

test('AI output with an invented quote or a hedge is demoted', () => {
  const base = fallbackAnalysis(request);
  const out = enforceEvidence({ ...base, confirmed: [{ slot: 'x', requirement: 'Admin panel', evidence: 'I want an admin panel', rationale: '' }] }, request);
  assert.equal(out.confirmed.length, 0);
  assert.ok(out.missing.some(m => m.requirement === 'Admin panel' && m.evidence === null));
  const hedged = enforceEvidence({ ...base, confirmed: [{ slot: 'blog', requirement: 'Blog', evidence: 'Maybe a blog', rationale: '' }] }, 'Maybe a blog');
  assert.equal(hedged.confirmed.length, 0);
});
