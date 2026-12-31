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
  assert.deepEqual(result.questions.slice(0, 2).map(question => question.relatedRequirement), ['deadline', 'budget']);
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
  assert.ok(result.unclear.some(item => item.slot === 'reference'));
  assert.ok(result.questions.some(question => question.relatedRequirement === 'reference'));
});

test('a tentative feature does not downgrade a separate explicit feature in the same clause', () => {
  const result = fallbackAnalysis('Need a website, maybe add a blog later.');
  assert.ok(result.confirmed.some(item => item.slot === 'website'));
  assert.ok(result.unclear.some(item => item.slot === 'blog'));
  for (const input of ['We might need a blog.', 'We may need a blog.', 'Probably add a blog.']) {
    const tentative = fallbackAnalysis(input);
    assert.ok(tentative.unclear.some(item => item.slot === 'blog'), input);
    assert.ok(!tentative.confirmed.some(item => item.slot === 'blog'), input);
  }
});

test('optional and preferred features remain unresolved rather than confirmed', () => {
  for (const input of ['We prefer a blog, but it is not mandatory.', 'A blog is optional, not required.', 'A blog is not required.']) {
    const result = fallbackAnalysis(input);
    assert.ok(result.unclear.some(item => item.slot === 'blog'), input);
    assert.ok(!result.confirmed.some(item => item.slot === 'blog'), input);
    assert.ok(!result.exclusions.some(item => item.slot === 'blog'), input);
  }
});

test('the AI evidence guard scopes a hedge to the nearest feature mention', () => {
  const input = 'Need a website, maybe add a blog later.';
  const result = enforceEvidence({
    ...fallbackAnalysis(input),
    confirmed: [
      { slot: 'website', requirement: 'Website', evidence: input, rationale: '' },
      { slot: 'blog', requirement: 'Blog', evidence: input, rationale: '' }
    ]
  }, input);
  assert.ok(result.confirmed.some(item => item.slot === 'website'));
  assert.ok(result.unclear.some(item => item.slot === 'blog'));
});

test('fallback analysis preserves explicit contradictions instead of choosing a side', () => {
  const result = fallbackAnalysis('Need a website, but we do not need a website.');
  assert.ok(result.conflicts.some(conflict => conflict.evidence.length === 2));
  assert.ok(result.confirmed.some(item => item.slot === 'website'));
});

test('a tentative negative feature mention stays unclear, not excluded', () => {
  const tentative = fallbackAnalysis('Maybe no website is needed.');
  const explicit = fallbackAnalysis('No website is needed.');
  assert.ok(tentative.unclear.some(item => item.slot === 'website'));
  assert.ok(!tentative.exclusions.some(item => item.slot === 'website'));
  assert.ok(explicit.exclusions.some(item => item.slot === 'website'));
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
    ['audience', 'No target audience decided yet.']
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

test('an exact quotation about another topic cannot confirm a budget', () => {
  const input = 'Need a website.';
  const out = enforceEvidence({
    ...fallbackAnalysis(input),
    confirmed: [{ slot: 'budget', requirement: 'Budget approved', evidence: 'Need a website.', rationale: '' }]
  }, input);
  assert.ok(!out.confirmed.some(item => item.slot === 'budget'));
  assert.ok(out.missing.some(item => item.slot === 'budget' && item.evidence === null));
});

test('a quoted budget cannot support a different amount asserted by the model', () => {
  const input = 'The budget is ₹5,000.';
  const out = enforceEvidence({
    ...fallbackAnalysis(input),
    confirmed: [{ slot: 'budget', requirement: 'Budget: ₹9,000', evidence: input, rationale: '' }]
  }, input);
  assert.ok(!out.confirmed.some(item => item.slot === 'budget' && /₹9,000/.test(item.requirement)));
  assert.ok(out.missing.some(item => item.slot === 'budget' && /₹9,000/.test(item.requirement)));
});

test('clarification questions are unique, limited to open slots, and offer an uncertainty option', () => {
  const input = 'Customers can order online.';
  const base = fallbackAnalysis(input);
  const duplicate = {
    question: 'How should customers order?',
    whyItMatters: 'The workflow depends on it.',
    options: ['WhatsApp'],
    relatedRequirement: 'ordering_method'
  };
  const result = enforceEvidence({
    ...base,
    missing: [...base.missing, { slot: 'reference', requirement: 'Reference details', evidence: null, rationale: '' }],
    questions: [duplicate, { ...duplicate, question: 'Which ordering channel should be used?' }, { ...duplicate, relatedRequirement: 'reference' }]
  }, input);
  assert.ok(result.questions.length <= 5);
  assert.equal(new Set(result.questions.map(question => question.relatedRequirement)).size, result.questions.length);
  assert.ok(result.questions.every(question => question.options.some(option => /not sure yet/i.test(option))));
  assert.ok(result.questions.every(question => [...result.unclear, ...result.missing].some(item => item.slot === question.relatedRequirement)));
});

test('interpretation alternatives appear for ambiguity but disappear when the method is confirmed', () => {
  const ambiguousInput = 'Customers can order online.';
  const ambiguous = enforceEvidence(fallbackAnalysis(ambiguousInput), ambiguousInput);
  assert.equal(ambiguous.interpretationOptions.length, 2);
  assert.notEqual(ambiguous.interpretationOptions[0].title, ambiguous.interpretationOptions[1].title);

  const specifiedInput = 'Customers can order online. Call our office to place each order.';
  const base = fallbackAnalysis(specifiedInput);
  const methodEvidence = 'Call our office to place each order.';
  const decided = enforceEvidence({
    ...base,
    confirmed: [...base.confirmed, { slot: 'ordering_method', requirement: 'Phone call', evidence: methodEvidence, rationale: '' }],
    unclear: base.unclear.filter(item => item.slot !== 'ordering_method'),
    missing: base.missing.filter(item => item.slot !== 'ordering_method')
  }, specifiedInput);
  assert.equal(decided.interpretationOptions.length, 0);
  assert.ok(!decided.questions.some(question => question.relatedRequirement === 'ordering_method'));
});

test('positive evidence cannot support an exclusion and explicit negative evidence cannot confirm a feature', () => {
  const positiveRequest = 'Need a website.';
  const positiveBase = fallbackAnalysis(positiveRequest);
  const falselyExcluded = enforceEvidence({
    ...positiveBase,
    confirmed: [],
    exclusions: [{ slot: 'website', requirement: 'Website', evidence: positiveRequest, rationale: '' }]
  }, positiveRequest);
  assert.ok(!falselyExcluded.exclusions.some(item => item.slot === 'website'));
  assert.ok(falselyExcluded.unclear.some(item => item.slot === 'website'));

  const negativeRequest = 'No website is needed.';
  const falselyConfirmed = enforceEvidence({
    ...fallbackAnalysis(negativeRequest),
    confirmed: [{ slot: 'website', requirement: 'Website', evidence: negativeRequest, rationale: '' }],
    exclusions: []
  }, negativeRequest);
  assert.ok(!falselyConfirmed.confirmed.some(item => item.slot === 'website'));
  assert.ok(falselyConfirmed.unclear.some(item => item.slot === 'website'));
});

test('conflicts require evidence for both relevant sides', () => {
  const input = 'Need a website. We also accept online payments.';
  const result = enforceEvidence({
    ...fallbackAnalysis(input),
    conflicts: [{ issue: 'Website is both requested and ruled out.', evidence: ['Need a website.', 'We also accept online payments.'] }]
  }, input);
  assert.equal(result.conflicts.length, 0);
});

test('one quote cannot validate both sides of a conflict', () => {
  const input = 'Keep it low-cost but include premium features.';
  const issue = 'A low-cost constraint sits next to premium or enterprise features. Which takes priority?';
  const base = fallbackAnalysis(input);
  const oneQuote = enforceEvidence({
    ...base,
    conflicts: [{ issue, evidence: [input] }]
  }, input);
  assert.equal(oneQuote.conflicts.length, 0);

  const distinctQuotes = enforceEvidence({
    ...base,
    conflicts: [{ issue, evidence: ['Keep it low-cost', 'include premium features.'] }]
  }, input);
  assert.equal(distinctQuotes.conflicts.length, 1);
});

test('deliverables are rebuilt only from grounded confirmed features', () => {
  const input = 'Need a website.';
  const result = enforceEvidence({
    ...fallbackAnalysis(input),
    deliverables: ['Premium admin dashboard', 'Unrequested mobile app']
  }, input);
  assert.deepEqual(result.deliverables, ['Website']);
});

test('new-customer audience wording is extracted from the request', () => {
  const input = 'Need a website for new customers.';
  const result = fallbackAnalysis(input);
  assert.ok(result.confirmed.some(item => item.slot === 'audience' && /new customers/i.test(item.evidence ?? '')));
});

test('an ordering capability statement is not mistaken for a declared audience', () => {
  const result = fallbackAnalysis('Customers can order online.');
  assert.ok(!result.confirmed.some(item => item.slot === 'audience'));
  assert.ok(result.missing.some(item => item.slot === 'audience'));
});

test('explicitly qualified customers and clients are recognized as audiences with modal verbs', () => {
  for (const input of [
    'New customers can order online.',
    'Existing customers should be able to book.',
    'Potential clients will use the website.'
  ]) {
    const result = fallbackAnalysis(input);
    assert.ok(result.confirmed.some(item => item.slot === 'audience'), input);
  }
});

test('booking method ambiguity creates a question and two readings only while unresolved', () => {
  const input = 'Need appointment booking for clients.';
  const base = fallbackAnalysis(input);
  const result = enforceEvidence(base, input);
  assert.ok(result.unclear.some(item => item.slot === 'booking_method'));
  assert.ok(result.questions.some(question => question.relatedRequirement === 'booking_method'));
  assert.equal(result.interpretationOptions.length, 2);
  assert.notEqual(result.interpretationOptions[0].title, result.interpretationOptions[1].title);

  const forgedMethod = enforceEvidence({
    ...base,
    confirmed: [...base.confirmed, { slot: 'booking_method', requirement: 'Online booking', evidence: input, rationale: '' }],
    unclear: base.unclear.filter(item => item.slot !== 'booking_method')
  }, input);
  assert.ok(!forgedMethod.confirmed.some(item => item.slot === 'booking_method'));
  assert.ok(forgedMethod.unclear.some(item => item.slot === 'booking_method'));
  assert.ok(forgedMethod.questions.some(question => question.relatedRequirement === 'booking_method'));
  assert.equal(forgedMethod.interpretationOptions.length, 2);

  const specified = 'Need appointment booking for clients. Clients can book online.';
  const resolved = enforceEvidence(fallbackAnalysis(specified), specified);
  assert.ok(!resolved.questions.some(question => question.relatedRequirement === 'booking_method'));
  assert.equal(resolved.interpretationOptions.length, 0);
});

test('multiple material values are preserved as unclear instead of choosing the first', () => {
  const input = 'The deadline is 20 January or 22 January, and the budget is ₹5,000 or ₹8,000.';
  const result = fallbackAnalysis(input);
  assert.equal(result.unclear.filter(item => item.slot === 'deadline').length, 2);
  assert.equal(result.unclear.filter(item => item.slot === 'budget').length, 2);
  assert.ok(result.conflicts.some(conflict => /multiple deadlines/i.test(conflict.issue)));
  assert.ok(result.conflicts.some(conflict => /multiple budget amounts/i.test(conflict.issue)));

  const dateInput = 'The deadline is 20 January or 22 January.';
  const base = fallbackAnalysis(dateInput);
  const modelSelectedFirst = enforceEvidence({
    ...base,
    confirmed: [{ slot: 'deadline', requirement: 'Deadline: 20 January', evidence: '20 January', rationale: '' }],
    unclear: base.unclear.filter(item => item.slot !== 'deadline')
  }, dateInput);
  assert.ok(!modelSelectedFirst.confirmed.some(item => item.slot === 'deadline'));
  assert.ok(modelSelectedFirst.unclear.some(item => item.slot === 'deadline'));
  assert.ok(modelSelectedFirst.conflicts.some(conflict => /multiple deadlines/i.test(conflict.issue) && conflict.evidence.length === 2));
});

test('fallback and model-shaped outputs receive the same evidence, status, and deliverable checks', () => {
  const input = 'Build a website. No blog.';
  const base = fallbackAnalysis(input);
  const fallbackResult = enforceEvidence(base, input);
  const modelResult = enforceEvidence({ ...base, deliverables: ['Premium dashboard', 'Mobile app'] }, input);
  assert.deepEqual(modelResult.confirmed.map(item => item.slot), fallbackResult.confirmed.map(item => item.slot));
  assert.deepEqual(modelResult.exclusions.map(item => item.slot), fallbackResult.exclusions.map(item => item.slot));
  assert.deepEqual(modelResult.deliverables, fallbackResult.deliverables);
});

test('an earliest-date constraint is not presented as a confirmed deadline and prompts clarification', () => {
  const input = 'Do not launch before 20 January.';
  const base = fallbackAnalysis(input);
  const result = enforceEvidence({
    ...base,
    confirmed: [{ slot: 'deadline', requirement: 'Deadline: 20 January', evidence: '20 January', rationale: '' }],
    unclear: base.unclear.filter(item => item.slot !== 'deadline')
  }, input);
  assert.ok(!result.confirmed.some(item => item.slot === 'deadline'));
  assert.ok(result.unclear.some(item => item.slot === 'deadline' && /20 January/i.test(item.requirement)));
  assert.ok(result.questions.some(question => question.relatedRequirement === 'deadline'));
});

test('excluding online payment does not resolve ordering method or offer a conflicting reading', () => {
  const input = 'Customers can order online. No online payments required.';
  const result = enforceEvidence(fallbackAnalysis(input), input);
  assert.ok(result.exclusions.some(item => item.slot === 'payment'));
  assert.ok(result.unclear.some(item => item.slot === 'ordering_method'));
  assert.ok(result.questions.some(question => question.relatedRequirement === 'ordering_method'));
  assert.equal(result.interpretationOptions.length, 2);
  assert.ok(!result.interpretationOptions.some(reading => /cart with online payment|payment gateway|pay on the site/i.test(`${reading.title} ${reading.description} ${reading.includes.join(' ')}`)));
  assert.ok(result.questions.find(question => question.relatedRequirement === 'ordering_method')?.options.some(option => /cart without online payment/i.test(option)));
});

test('an omitted unresolved method slot is restored with its question and two readings', () => {
  const input = 'Customers can order online.';
  const base = fallbackAnalysis(input);
  const result = enforceEvidence({
    ...base,
    unclear: base.unclear.filter(item => item.slot !== 'ordering_method'),
    missing: base.missing.filter(item => item.slot !== 'ordering_method'),
    questions: base.questions.filter(question => question.relatedRequirement !== 'ordering_method')
  }, input);
  assert.ok([...result.unclear, ...result.missing].some(item => item.slot === 'ordering_method'));
  assert.ok(result.questions.some(question => question.relatedRequirement === 'ordering_method'));
  assert.equal(result.interpretationOptions.length, 2);
});
