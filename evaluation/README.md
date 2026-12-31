# BriefReady evaluation sets

These hand-labelled sets are test references, not claims of measured model accuracy. `npm run evaluate` scores the deterministic fallback rules and workspace reply heuristics; it does not call Gemini or the integrated Gemini path.

## Evaluation categories

- `test_cases.json` contains development cases used while writing fallback rules. The current set has 23 cases and includes item-scoped hedges, exact tentative dates, explicit requirements, exclusions, and contradictory login statements.
- `held_out.json` contains 8 additional classification cases, but the same author wrote them. They are not an independent accuracy estimate.
- `regression_cases.json` contains two targeted classification regressions. It is not an independent sample. One current fixture contradicts itself by requiring `website` in `confirmed` and also in `notConfirmed`; the evaluator reports this as an invalid expected label rather than counting the observed confirmation as a model false positive. This file is not assigned to Janhavi in `TEAM_FILE_OWNERSHIP.md` and was not changed in this contribution.
- `reply_cases.json` exercises reply matching and workspace state transitions. It currently checks negative replies about deadline, budget, content, and audience. These are targeted regressions, not an accuracy sample. This file is not assigned to Janhavi in `TEAM_FILE_OWNERSHIP.md` and was not changed in this contribution.

The classification evaluator checks expected states, selected forbidden states, conflicts, quote exactness, invalid contradictory expectations, and—only for cases marked `exact: true`—unexpected as well as missing confirmed/unclear/excluded slots. Conflict issue text and evidence are included in generated results. Reply cases check final workspace status after matching and applying the reply. Any failed case makes `npm run evaluate` exit non-zero. The scores cover only the assertions actually written; they are not accuracy or recall/precision estimates.

## Interpreting results and limitations

Keep each category's result separate. Development cases were used during implementation; same-author held-out cases are not independent; and regression cases deliberately target known behavior. Do not combine these into a model-accuracy claim. The Gemini path has not been evaluated. New held-out cases should be authored or reviewed independently and kept blind from implementation before they are used to support any independent claim.

The current `regression_cases.json` website contradiction and the remaining audience-reply false positive are known limitations. Correcting the fixture or adding reply cases requires the team to assign or authorize those currently unowned files; they were intentionally left untouched here. Do not weaken existing expectations or edit `results.json` by hand. Run `npm run evaluate` to regenerate `results.json`, inspect failures and conflict evidence, and report all remaining limitations truthfully.
