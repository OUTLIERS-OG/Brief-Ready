# BriefReady — Team VECTRA

**Turn vague client requests into clear, evidence-led project briefs.**

BriefReady accepts a pasted project request and organizes it into confirmed, unclear and missing requirements, preserves the original request, surfaces explicit exclusions and possible conflicts, proposes clarification questions and deliverables, and produces an editable brief that can be copied.

## Features
- Paste a request and see Confirmed, Unclear, Missing and Excluded points, with the source words highlighted.
- Edit any point, change its status, or add your own.
- Possible conflicts shown with both quotes side by side.
- Two readings for ordering requests, plus "Something else" and "Not sure yet". Nothing is preselected.
- Questions you can copy as a message to the client.
- Client reply loop: paste a reply, review suggested matches, apply the ones you choose. Tentative replies stay Unclear.
- Editable brief with copy, .txt download and print.
- Work is saved in the browser. No account or database.

## Technology
Next.js 16, React 19, TypeScript, plain CSS, Zod, optional Google Gemini API.

## Run locally
Needs Node.js 20.9 or later.
```bash
npm install
npm run dev          # http://localhost:3000
npm test             # logic and /api/analyze contract tests
npm run evaluate     # scores the built-in rules, writes evaluation/results.json
npm run standalone   # builds standalone/BriefReady.html (offline, rules only)
```
For optional AI analysis, copy `.env.example` to `.env.local`. `GEMINI_API_KEY` is read only by server-side code; `GEMINI_MODEL` optionally selects the model and defaults to `gemini-3.8-flash`. Without a key, or if Gemini fails, built-in keyword rules are used. The Gemini path has not been run with a real key yet.

## Deploy to Vercel
Push to GitHub, import into Vercel, add `GEMINI_API_KEY` (optional) and `GEMINI_MODEL`, deploy, then test the public link in a private window. There is no rate limit, so a public deployment with a key can use up your quota.

## API
`POST /api/analyze` with `{ "request": "..." }` (12 to 6,000 characters) returns `{ data, mode, notice? }`. `mode` is `gemini` or `fallback`.
Malformed JSON and invalid request lengths return HTTP 400 with `{ "error": "..." }`. The API contract tests cover malformed payloads, non-string or missing input, both accepted length boundaries, and the fallback response consumed by the browser.

## Limits
- The built-in rules match English keywords. They miss unfamiliar phrasing, so review every point.
- Reply matching is a heuristic, not proof of client approval.
- Do not paste confidential information.

## API reliability and validation
`POST /api/analyze` accepts a JSON object with a `request` string. The trimmed request must contain 12–6,000 characters, and the complete JSON body is limited to 64 KiB. Invalid or malformed input returns HTTP 400, an oversized body returns 413, and an unexpected analysis failure returns 500; error responses use `{ "error": "..." }`. A Gemini outage is handled by the existing rules fallback and normally returns a successful `{ data, mode: "fallback", notice? }` response instead.

The test suite exercises the browser API adapter and deterministic server failure paths without a Gemini key. Run `npm test`, `npx tsc --noEmit`, `npm run build`, `npm run evaluate`, and `npm run standalone` before deployment; `git diff --check` verifies patch whitespace.

## Team responsibilities
- Arya Bodkhe — AI requirement analysis, evidence validation and question generation.
- Janhavi Parate — labelled evaluation set, test execution and quality metrics.
- Srushti Awadhoot — interface components, interaction design and user validation.
- Garima Khushalani — application/API integration, deployment and documentation.

## Declaration
AI assistance (Claude) was used to plan, draft and write code.
