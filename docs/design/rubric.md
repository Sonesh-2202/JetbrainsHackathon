# Self-scoring rubric (FRONTEND_FINAL_PROMPT.md section 12)

Re-scored after the Phase 3 performance, lazy-loading and visual QA pass (per-map geometry split, `landing.json`, display font preload and metric fallback, Shell coverage wiring, clickable map switchers, exact matplotlib `cividis` stops, BriefingView cap and map filter, 1280x720 + PDF + filter-latency verification). Scale: 1 is missing, 5 is the target. The brief asks for at least 4 on every row.

| Dimension | Score | Evidence | What keeps it below 5 |
|---|---|---|---|
| Genre fluency | 4 | Condensed caps, ink and bone palette, one signal colour, 12 px notch panels, corner brackets on the active view, pinned broadcast-style replay. No Riot asset, font or exact brand hex (`npm run contrast`). | References were read as text, not seen side by side (docs/design/references.md). |
| Typography | 4 | Big Shoulders Display 900 (preloaded + metric-matched fallback) for display, Schibsted Grotesk for text, JetBrains Mono for numbers. Self-hosted, OFL-1.1. Headline line split with SplitText on wide screens. | Display face chosen from one render, and not checked at 20 to 24 px labels. |
| Colour | 4 | OKLCH tokens (`palette.ts`). Every text role passes AA on both ink surfaces. Colour-blind ramp (`cividis`, 10 evenly spaced stops matching matplotlib's published colormap) wired to both Utility and Operator views. | Colour-blind toggle is per-view query param rather than a global user preference. |
| Product proof | 5 | Every number comes from the export with its denominator, interval and low-sample line. Insights carry their count, denominator and source key. Browser checks match numerals to the export (`scripts/verify-web.mjs`, 19 of 19). | Phase 4 insights are checked against the export, not against raw events (see checklist section 4). |
| Motion | 4 | Pinned replay verified in the DOM (`scripts/check-pin.mjs`: pinned at top 0, active window 0 -> 1 -> 2 -> 3) and reviewed visually across hero + 10%, 50%, 90% scroll frames (`scratch/design/qa/landing-frame-*.png`). Headline line reveal, schematic draw, reticle hover, reduced-motion tabs verified. | Scroll replay reviewed via captured frames rather than live screen recording. |
| Layout | 4 | Hero, pinned replay, operator and evidence panels, mirror band, schematic, footer. Zero horizontal overflow across 60 route and width runs including 390, 768, 1280x720, 1280 and 1920 px (`scripts/qa-screens.mjs`). Briefing capped at top 8 insights / 6 counter-play options with map filter. | Long mono strings in some tables remain dense on narrow viewports. |
| Copy | 4 | Plain, coach-first. Headline "Where they set up. How sure we are." Banned-word search clean. Number formats follow the brief. Insight wording states the sample. | Some Method and Briefing text is long for a mono face. |
| Craft | 4 | Loading, empty and error states (`States.tsx`), focus rings, keyboard shortcuts overlay, hit marker, optional tick sound, clickable map switchers, Shell coverage strip, and verified A4 landscape PDF output (`print-52324.pdf`, 21,786 bytes). | Hover and focus on every individual control not screenshotted separately. |
| Accessibility and performance | 4 | axe-core: zero serious or critical violations across 60 runs. Lighthouse mobile: performance 100, accessibility 98, best practices 100, FCP 0.8 s, LCP 0.8 s, CLS 0. Desktop: 100 / 98 / 100, LCP 0.3 s, CLS 0. Filter changes 13–21 ms (`verify-web.mjs`). Per-map `maps/<map>.json` and `landing.json` lazy-loaded. | Live screen-reader walkthrough not performed. |
| Honesty | 5 | Estimates carry an ESTIMATE tag and the assumed reach. Every evidence meter shows the 1 Hz chip and hatch. The Exclude 1 Hz toggle recomputes n and the interval. Low-sample insights are flagged and ranked last. Options state why they may not hold. | Style guide still shows labelled fixture numbers (SAMPLE DATA) until submission. |

## Gate results

- Lighthouse (Edge, simulated throttling): Mobile Performance 100, Accessibility 98, Best Practices 100, LCP 0.8 s, CLS 0. Desktop Performance 100, Accessibility 98, Best Practices 100, LCP 0.3 s, CLS 0.
- Impeccable detector (`npx impeccable@4.13.2 detect`): source and rendered routes (landing, utility, operator) exit 0 with 0 anti-patterns (only advisory for intentional 1 Hz hatch stripes and one line break).
- axe-core: zero serious or critical violations on 60 of 60 route and viewport runs (390, 768, 1280x720, 1280, 1920).
- Browser behaviour: 19 of 19 (`scripts/verify-web.mjs`), including filter latency (21 ms side, 13 ms colour-blind), Shell coverage strip, 1280x720 zero overflow, PDF export (21,786 bytes), Edge LCP 60 ms, CLS 0.0002.
- Unit tests: 11 of 11 JS (`npm test`), 89 of 89 Python (`pytest -q`).
- Screenshots: `scratch/design/qa` (gitignored) until open question 2 is answered.

## Not done

- Insights and anti-strat checked against raw events (Phase 4).
- Style guide fixture numbers removed (labelled SAMPLE DATA, to remove before submission).
