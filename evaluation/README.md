# BriefReady evaluation set

This is a 20-case hand-labelled starter set derived from the Round 1 proposal's testing themes. It is a manual evaluation reference, not a claim of measured model accuracy. During testing, record each case's actual output and score:

- Wrongly confirmed requirements
- Missed explicit requirements
- Evidence quotation exactness
- Correct handling of tentative language and exclusions
- Relevance of clarification questions

Do not report a zero-error result unless the run has been completed and verified.

## Automated run
`npm run evaluate` checks the built-in rules against `expected.json` (20 development cases) and `held_out.json` (8 extra cases) and writes `results.json`. It checks only the listed topics, so it can miss other wrong labels. The rules were written with the 20 cases in view, and the 8 extra cases by the same author, so neither score is independent accuracy. Gemini has not been evaluated. Ask someone outside the build to write new cases.
