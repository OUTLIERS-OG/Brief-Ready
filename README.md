# BriefReady — Team Outliers

**Turn a client’s request into a clear, evidence-led working brief.**

**Live demo:** [brief-ready-nine-mu.vercel.app](https://brief-ready-nine-mu.vercel.app)

BriefReady helps project teams turn an unstructured client message into an editable brief without silently treating ambiguous details as agreed. It keeps requirement suggestions tied to the original wording so people can review what is confirmed, unclear, missing, or explicitly excluded.

## What it does

1. **Analyze a request:** Paste a project message and see requirements grouped by status, with the supporting source text and possible conflicts.
2. **Review and clarify:** Edit or add requirements, explore alternative readings, and prepare clarification questions to send to the client.
3. **Apply client replies deliberately:** Paste a reply, review suggested matches, and choose which updates to apply. Tentative answers remain unclear.
4. **Create the working brief:** Build an editable deliverable checklist, completion criteria, and notes; then preview, copy, download as text, or print it.

The suggestions are aids for review, not proof of client approval. Users make the final decisions.

## Technology

Next.js 16, React 19, TypeScript, Zod, and plain CSS. Google Gemini is optional; built-in English-language rules are available as a fallback.

## Run locally

Requires Node.js 20.9 or later.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). For optional Gemini analysis, copy `.env.example` to `.env.local` and set `GEMINI_API_KEY`. `GEMINI_MODEL` is optional and defaults to `gemini-3.8-flash`.

Useful project checks and builds:

```bash
npm test             # tests, including the /api/analyze contract
npm run typecheck    # TypeScript check
npm run build        # production build
npm run check        # tests, typecheck, and production build
npm run standalone   # offline standalone/BriefReady.html build
```

`npm run evaluate` runs the rules evaluation and overwrites `evaluation/results.json`; coordinate with the evaluation owner before running it.

## AI, data, and deployment

- **Optional AI:** Without `GEMINI_API_KEY`, or if Gemini analysis fails, the app uses built-in English keyword rules. When Gemini is enabled, request text is sent from the server to Google Gemini. The key must remain server-side; do not use a `NEXT_PUBLIC_` variable or commit secrets. Live Gemini behavior requires a valid, quota-controlled key to verify.
- **Saved work:** The browser stores the request and working brief in `localStorage` for that browser profile. There is no account or required database. Clear the site’s browser data or start over to remove the saved session; avoid entering confidential information on a shared device.
- **Standalone build:** The standalone HTML uses rules-only analysis and works offline; it does not send request text to a server.
- **Public deployments:** The API has no built-in authentication or rate limiting. Add suitable hosting or edge controls and configure Gemini quotas and alerts before making a Gemini-enabled endpoint public. The app’s security headers are a baseline, not a complete security review; no Content Security Policy is configured. HSTS is emitted only in Vercel deployments.

## API

`POST /api/analyze` accepts JSON in the form `{ "request": "..." }`. The trimmed request must be 12–6,000 characters; the full JSON body is limited to 64 KiB. The handler allows up to 3 seconds to read the body, and a Gemini request is aborted after 25 seconds. The route declares a 60-second maximum duration, subject to hosting-platform limits.

Successful responses contain `{ data, mode, notice? }`, where `mode` is `gemini` or `fallback`. Invalid requests return HTTP 400, body-read timeouts 408, oversized bodies 413, and unexpected failures 500. Gemini failures normally use the fallback and return an analysis response. Responses include `Cache-Control: no-store`.

## Team Outliers

- **Arya Bodkhe** — AI requirement analysis, evidence validation, and question generation
- **Janhavi Parate** — labelled evaluation set, test execution, and quality metrics
- **Srushti Awadhoot** — interface components, interaction design, and user validation
- **Garima Khushalani** — application/API integration, deployment, and documentation

## AI assistance

Claude was used to plan, draft, and write code.
