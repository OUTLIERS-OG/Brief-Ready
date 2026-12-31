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
npm run typecheck    # TypeScript check
npm run check        # tests, typecheck, then production build
npm run evaluate     # scores built-in rules; rewrites evaluation/results.json
npm run standalone   # builds standalone/BriefReady.html (offline, rules only)
```

For optional AI analysis, copy `.env.example` to `.env.local`. Set `GEMINI_API_KEY` only in the server environment; never use a `NEXT_PUBLIC_` prefix or expose the key to browser code. `GEMINI_MODEL` optionally selects the model and defaults to `gemini-3.8-flash`. Without a key, or if Gemini fails, built-in keyword rules are used. Live Gemini behavior has not been verified with an approved production key.

## Configure Gemini

- `GEMINI_API_KEY` is optional. Without it, the app uses local rules. With it, the server sends the request text to Google Gemini for analysis.
- `GEMINI_MODEL` is optional and selects the Gemini model. Leave it unset to use the application default.
- Store production values in the hosting provider's encrypted server-side environment settings. Do not commit `.env.local`, place the key in client-visible variables, or include it in browser assets.
- Set provider quota limits and alerts before enabling Gemini on a public deployment. Live verification requires an approved API key and controlled quota.

## Deploy to Vercel

Use this checklist for each production deployment:

1. Import the repository into Vercel and deploy the intended branch. Keep `GEMINI_API_KEY` optional if the deployment should use local rules only.
2. Add `GEMINI_API_KEY` and, if needed, `GEMINI_MODEL` as server-side environment variables. Do not put secrets in source files or client-visible environment variables.
3. Confirm that the public hostname uses HTTPS and that HTTP requests redirect to HTTPS. The application emits HSTS only when `VERCEL=1`, the Vercel deployment environment. Local and non-Vercel environments do not receive HSTS from this configuration.
4. Check that the response includes `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and `Permissions-Policy: camera=(), microphone=(), geolocation=(), browsing-topics=()`. On Vercel, also check for `Strict-Transport-Security: max-age=31536000`.
5. Confirm that both successful and error responses from `POST /api/analyze` include `Cache-Control: no-store`. For example:

   ```bash
   curl -sS -D - -o /dev/null https://your-domain.example/

   curl -sS -D - -o /dev/null \
     -X POST https://your-domain.example/api/analyze \
     -H 'Content-Type: application/json' \
     --data '{"request":"Build a website for my small bakery."}'

   curl -sS -D - -o /dev/null \
     -X POST https://your-domain.example/api/analyze \
     -H 'Content-Type: application/json' \
     --data '{'
   ```

   The first API request should return an analysis response. The malformed JSON request should return HTTP 400. Check the response headers in both cases.
6. Test a valid request without a Gemini key to verify fallback analysis. Test the live Gemini path only with an approved API key and controlled quota.
7. Confirm the hosting platform supports the route's 30-second maximum duration and accepts the 64 KiB API body limit. The handler allows up to 3 seconds to read a request body; the Gemini request aborts after 25 seconds. Keep platform ingress and function timeouts compatible with these limits, with enough margin for application work. Do not increase one timeout without reviewing the complete route budget.
8. Before enabling Gemini for public use, configure rate limiting at the hosting, edge, or shared-store layer and set provider quota limits and alerts. The application API has no built-in authentication or rate limiting. A public Gemini-enabled endpoint can consume the configured key's quota. An in-memory per-process counter is not a reliable substitute for a shared or platform-level limit. Do not describe an unrestricted public deployment as protected against abuse.
9. Run `npm run check`, `npm run build`, and `npm run standalone` before release. Run `npm run evaluate` only with the evaluation owner’s coordination because it rewrites `evaluation/results.json`.

The security headers are a baseline, not a complete deployment security review. This release does not set a Content Security Policy. Reassess CSP separately against Next.js scripts, inline styles, and the standalone bundle before enabling one.

## API

`POST /api/analyze` accepts `{ "request": "..." }` with 12 to 6,000 trimmed characters and returns `{ data, mode, notice? }`. `mode` is `gemini` or `fallback`. The complete JSON request body is limited to 64 KiB, and the handler stops waiting for the body after 3 seconds. Malformed JSON, invalid payloads, and request-stream failures return HTTP 400; a request body that exceeds the read deadline returns HTTP 408; oversized bodies return HTTP 413; unexpected analysis failures return HTTP 500. Error responses use `{ "error": "..." }`. All responses include `Cache-Control: no-store`.

A Gemini failure normally falls back to local rules and returns a successful `{ data, mode: "fallback", notice? }` response instead. The built-in rules match English keywords and may miss unfamiliar phrasing. Review every point.

## Privacy and limits

The browser saves the full request and working brief in `localStorage` for that browser profile. The saved session remains until you start over or clear that site's browser data. Anyone with access to the same unlocked browser profile may be able to view it. Do not paste confidential information.

When Gemini is enabled, the request text is sent from the server to Google Gemini for analysis. Without a Gemini key, analysis uses local rules. The standalone HTML build is offline and does not send request text to a server.

Reply matching is a heuristic, not proof of client approval. Review every suggested match and apply only what you intend.

## Team responsibilities

- Arya Bodkhe — AI requirement analysis, evidence validation and question generation.
- Janhavi Parate — labelled evaluation set, test execution and quality metrics.
- Srushti Awadhoot — interface components, interaction design and user validation.
- Garima Khushalani — application/API integration, deployment and documentation.

## Declaration

AI assistance (Claude) was used to plan, draft and write code.
