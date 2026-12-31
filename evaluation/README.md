# BriefReady evaluation sets

These hand-labelled sets are diagnostic references. They are not claims of production or general model accuracy. `npm run evaluate` scores the deterministic fallback rules and workspace reply heuristics. It does not call Gemini or evaluate the integrated API path.

## Dataset roles and integrity

- `test_cases.json` contains 34 development examples. All were available during development. `expected.json` supplies their machine-readable labels, keyed by the exact development IDs.
- `held_out.json` retains its original 8 examples and labels. The same author wrote them, so the set is not an independent accuracy estimate. Its SHA-256 at the Round 4 baseline remains `77f8e37b4ec8d51060e0a26e9ec84cf2acf93ede63bf79c8b78112db62abefee`.
- `regression_cases.json` contains 10 targeted classification cases. Two are explicitly linked to development cases 22 and 23 because they intentionally reproduce the unresolved Round 3 defects. Other exact cross-set repeats are rejected.
- `reply_cases.json` contains 12 targeted reply scenarios, with 14 expected slot-status labels and explicit forbidden-status assertions.

Before scoring, `evaluate.ts` checks unique IDs and normalized inputs, required labels, exact correspondence between development IDs and `expected.json`, valid expectation keys and statuses, contradictory/duplicate labels, complete exact-state annotations, source-quote membership, and the declared regression-to-development links. It rejects duplicate normalized inputs within a set and any development/held-out or held-out/regression overlap. The only exact development/regression overlaps are the two declared links above.

## Round 4 results

The approved Round 3 baseline had development 25/27, held-out 8/8, classification regressions 6/8, and reply regressions 8/8. Round 4 expands the denominators, so the pass counts are not directly comparable as a score improvement. On the updated suite, the results are:

| Suite | Round 3 baseline | Round 4 run | Notes |
|---|---:|---:|---|
| Development classification | 25/27 | 30/34 | Four development cases fail. |
| Held-out classification | 8/8 | 8/8 | Existing eight cases and labels are preserved. |
| Classification regressions | 6/8 | 6/10 | Four cases fail; two original cases reproduce development cases 22 and 23 and are not independent new defects. |
| Reply regressions | 8/8 | 11/12 | One unresolved-date reply fails. |

State-level precision, recall, and F1 use only the nine exhaustively labelled development cases. There are no exhaustive exact-state cases in held-out or classification regressions.

| State | TP | FP | FN | Precision | Recall | F1 |
|---|---:|---:|---:|---:|---:|---:|
| Confirmed | 13 | 0 | 1 | 1.000 | 0.929 | 0.963 |
| Unclear | 5 | 1 | 1 | 0.833 | 0.833 | 0.833 |
| Missing | 52 | 0 | 0 | 1.000 | 1.000 | 1.000 |
| Excluded | 3 | 1 | 0 | 0.750 | 1.000 | 0.857 |

These values describe the annotated development slice only. They should not be generalized to production behavior. Conflict metrics use 34 explicitly labelled development cases, including three conflict-positive examples; the observed precision, recall, and F1 are each 1.000 on that small set. Exact quote metrics cover eight development cases and 21 slot/quote pairs. Exact question metrics cover nine cases and 45 question slots. Exact deliverable metrics cover nine cases and 13 expected deliverables; precision is 1.000, recall 0.923, and F1 0.960.

Reply metrics use 14 expected slot statuses: Confirmed 6, Unclear 6, Missing 1, and Excluded 1. Per-status precision/recall/F1 are calculated only from these labels. The evaluator also reports 24 forbidden-status checks separately; none were violated. The suite therefore has 38 total positive and forbidden status assertions. The denominators remain small and diagnostic.

## Remaining failures

`npm run evaluate` intentionally exits nonzero for the following application behaviors. Round 4 adds no production changes and does not weaken their labels.

1. Development case 22 fails: an explicit website is classified as Unclear when followed by a tentative exact date, and the Website deliverable is absent. Its original linked classification regression also fails by reproducing this same behavior.
2. Development case 23 fails: contradictory login statements are classified as Excluded instead of Unclear, despite conflict detection. Its original linked classification regression also reproduces this same behavior.
3. Development case 31 and its paraphrased classification regression both fail: an undecided newsletter is classified as Excluded rather than Unclear.
4. Development case 32 and its paraphrased classification regression both fail: “Online payment is out of scope” is classified as Confirmed rather than Excluded.
5. A reply saying “The date is not fixed yet” leaves the deadline Missing instead of Unclear. In that compound reply, the explicit budget is correctly Confirmed.

There are four failing classification regression cases. The two original cases linked to development cases 22 and 23 are reproductions of those development failures, not independent new defects. The other two are paraphrased probes corresponding to development cases 31 and 32. The classification regression suite therefore provides additional checks without implying four additional distinct defect categories.

## Metrics and deterministic output

Development, held-out, classification-regression, and reply-regression results are reported separately. There is no combined accuracy score. Exact state metrics require all four state arrays. Conflict metrics require an explicit `conflict` or `notConflict` annotation. Exact quote, conflict-evidence, question, and deliverable metrics use only their corresponding exact labels. Unlabelled outputs do not contribute to these metrics.

Every generated `results.json` includes SHA-256 fingerprints for the evaluation data, evaluator, relevant fallback/workspace source files, and package manifests. This makes it possible to detect a results snapshot produced from different inputs or code. The output contains no timestamps or random values. `npm run evaluate` rewrites `results.json`; do not edit that generated file by hand. It exits nonzero whenever an asserted behavior or exact-output check fails.

The development cases and targeted regressions were visible during development. The held-out examples are same-author and not independent. The Gemini path and integrated API behavior have not been evaluated. Passing unit tests, type checks, and a production build do not substitute for those missing evaluations.
