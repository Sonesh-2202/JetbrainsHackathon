# Self-scoring rubric (FRONTEND_FINAL_PROMPT.md section 12)

Re-scored after the second front-end pass (landing rebuilt, insights and briefing added, colour-blind ramp,
sound option, Lighthouse run). Scale: 1 is missing, 5 is the target. The brief asks for at least 4 on every row.
Rows below 4 are not met and are not rounded up.

| Dimension | Score | Evidence | What keeps it below 5 |
|---|---|---|---|
| Genre fluency | 4 | Condensed caps, ink and bone palette, one signal colour, 12 px notch panels, corner brackets on the active view, pinned broadcast-style replay. No Riot asset, font or exact brand hex (`npm run contrast`). | References were read as text, not seen side by side (docs/design/references.md). |
| Typography | 4 | Big Shoulders Display 900 for display, Schibsted Grotesk for text, JetBrains Mono for numbers. Self-hosted, OFL-1.1. Archivo removed from the bundle. Headline line split with SplitText. | Display face chosen from one render, and not checked at 20 to 24 px labels. |
| Colour | 4 | OKLCH tokens (`palette.ts`). Every text role passes AA on both ink surfaces. Colour-blind ramp (cividis-like, ten approximate stops) as a toggle on the utility view. | The cividis stops are approximate and should be checked against the published table. |
| Product proof | 5 | Every number comes from the export with its denominator, interval and low-sample line. Insights carry their count, denominator and source key. Browser checks match numerals to the export (`scripts/verify-web.mjs`, 12 of 12). | Phase 4 insights are checked against the export, not against raw events (see checklist section 4). |
| Motion | 3 | Pinned replay verified in the DOM: the section stays pinned and the active window moves buy phase, 0 to 20 s, 20 to 40 s, 40 s and later (`scripts/check-pin.mjs`). Headline line reveal, schematic draw, reticle hover, boot sweep skipped under reduced motion. | Motion has been checked by DOM and by two still frames, not reviewed in motion by a person. |
| Layout | 4 | Hero, pinned replay, operator and evidence panels, mirror band, schematic, footer. No horizontal overflow at 390, 768, 1280 or 1920 px in 48 route and width runs (`scripts/qa-screens.mjs`). Hero height fixed to stop layout shift. | Long mono strings in some tables are dense. No 1280 by 720 pass. |
| Copy | 4 | Plain, coach-first. Headline "Where they set up. How sure we are." Banned-word search clean. Number formats follow the brief. Insight wording states the sample. | Some Method and Briefing text is long for a mono face. |
| Craft | 4 | Loading, empty and error states (`States.tsx`) reserve the same space as the loaded page. Focus rings. Keyboard shortcuts with a help overlay. Hit marker and optional tick sound (off by default). Print stylesheet. | Hover and focus on every component not screenshotted. |
| Accessibility and performance | 3 | axe-core: zero serious or critical violations across 48 runs. Lighthouse, desktop: performance 97, accessibility 98, best practices 100, LCP 1.0 s, CLS 0.07. Lighthouse, mobile: performance 85, accessibility 98, best practices 100, **LCP 4.0 s (fails the 2.5 s gate)**, CLS 0.096. | Mobile LCP is data-bound: the landing fetches about 550 KB of uncompressed JSON (team, maps, mirror team) before the hero canvas paints. Fix: split map geometry so the landing loads only Haven, and serve compressed JSON. Not done. |
| Honesty | 5 | Estimates carry an ESTIMATE tag and the assumed reach. Every evidence meter shows the 1 Hz chip and hatch. The Exclude 1 Hz toggle recomputes n and the interval. Low-sample insights are flagged and ranked last. Options state why they may not hold. Counter-play is shown as options to test, not as a guarantee. | Style guide still shows labelled fixture numbers (SAMPLE DATA) until submission. |

## Gate results

- Lighthouse (Edge, simulated throttling): as in the Accessibility row. Mobile LCP fails the gate.
- Impeccable detector (`npx impeccable@4.13.2 detect`): source exit 0. Rendered routes: landing exit 0 with one advisory (repeating stripes, the 1 Hz hatch, kept on purpose). Briefing exit 0 after the side-stripe accent was removed. Utility exit 0 with advisories.
- axe-core: zero serious or critical violations on 48 of 48 route and width runs.
- Browser behaviour: 12 of 12 (`scripts/verify-web.mjs`), including landing CLS 0.069 and LCP 348 ms in Edge.
- Unit tests: 11 of 11 (Wilson checks against the export, selector identities on real data, insight engine checks).
- Screenshots: `scratch/design/qa` (gitignored) until open question 2 is answered.

## Not done

- Mobile LCP under 2.5 s (see Accessibility row).
- Full eye review of the landing motion by a person. DOM-level and still-frame checks only.
- Insights and anti-strat checked against raw events. Checked against the export only.
- Style guide fixture numbers removed (labelled SAMPLE DATA, to remove before submission).
- A 1280 by 720 pass.
