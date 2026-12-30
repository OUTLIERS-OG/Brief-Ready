# Architecture and design — BriefReady

## Application architecture

This is a Next.js App Router application with a client-side staged workspace and one server route. `app/page.tsx` renders the React workflow. `/api/analyze` validates the request and delegates to `lib/ai/analyzeRequest.ts`, which uses optional Gemini server-side and falls back to the evidence-constrained local rules in `lib/ai/fallbackAnalysis.ts`. `lib/schemas/briefSchema.ts` defines the shared response contract. `lib/brief/workspace.ts` is the single source of truth for requirements, reading choices, reply matching, persistence-ready state transitions, and brief serialization. UI composition remains split across `BriefReady`, `Marked`, `Review`, `Clarify`, and `Brief` components.

The browser stores the full working session in versioned localStorage; no database is needed. The optional Gemini key stays server-only. The standalone build bundles the same interface with rules-only analysis and no network transmission of request text. Next.js runs on the managed preview port 3000.

## Selected visual direction

Use a crisp indigo-and-cool-neutral palette that feels dependable and clear, with an energetic violet-blue for primary actions and a soft mint detail for reassurance.

- **Design movement:** Contemporary editorial product design with a restrained studio-workbench sensibility.
- **Core principles:** Evidence over guesswork; calm orientation; editable by default; responsive without hiding context.
- **Color philosophy:** Midnight blue-black anchors trust and structure; cool lavender-gray backgrounds reduce glare; saturated indigo identifies the main action and active step; mint is reserved for reassurance; status colors remain separately identifiable and text-labeled.
- **Layout paradigm:** A clean product studio: white masthead and compact pill navigation; an asymmetric onboarding hero with editorial copy at left and a focused request card at right; then a source-evidence rail paired with a larger action panel. On narrow screens the source moves above the panel and navigation remains usable.
- **Signature elements:** Small numbered step circles with active/completed states; a subtle indigo-to-mint edge on the request card; evidence highlights and status summaries that turn quotations into visible proof.
- **Interaction philosophy:** Every state change is explicit, autosaved work is acknowledged, and client replies are suggestions until applied. Use clear hover and focus feedback with subtle transitions, never motion that slows completion.
- **Animation:** Short 140–200 ms opacity/translate transitions for stage changes and hover; honor reduced-motion preferences; no looping decorative motion.
- **Typography system:** Bricolage Grotesque Variable for headings and wordmark; Source Sans 3 Variable for body, controls and longer evidence quotes. Strong, scannable hierarchy with comfortable reading widths.
- **Brand essence:** A practical requirements workbench for teams turning client messages into aligned, reviewable scope. Personality: grounded, precise, reassuring.
- **Brand voice:** Clear, human, and evidence-led. Example: “Make the fuzzy parts visible.” “Nothing here gets approved on your behalf.”
- **Wordmark & logo:** BriefReady wordmark paired with a small two-page/brief mark or green dot-grid motif, built from lightweight inline SVG/CSS rather than a generic icon font.
- **Signature brand color:** Vivid indigo, balanced with cool neutrals and a quiet mint accent.

## Runtime and checks

The development command is `npm run dev -- --hostname 0.0.0.0` on port 3000. TypeScript host-managed diagnostics are registered. Validate with existing unit tests, `tsc --noEmit`, a Next production build, and HTTP checks of `/` and `/api/analyze`; the standalone bundle should remain buildable.
