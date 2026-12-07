# Self-scoring rubric (FRONTEND_FINAL_PROMPT.md section 12)

Scored 2026-12-06 at the end of front-end phase 3. Scale: 1 is missing, 5 is the target. The brief asks for at least 4 on every row before shipping. Each score cites the evidence. Where the evidence does not show a 4, the row says so and is not rounded up.

| Dimension | Score | Evidence | What keeps it below 5 |
|---|---|---|---|
| Genre fluency | 4 | Condensed caps display type, ink and bone palette, one hot signal colour, 12 px notch panel, corner brackets on the active view. Reads as a broadcast or briefing board. No Riot asset, font or exact brand hex (`npm run contrast`, no matches). | Not compared side by side with the references. The references were read as text, not seen (docs/design/references.md). |
| Typography | 4 | Big Shoulders Display 900 for display, Schibsted Grotesk for text, JetBrains Mono for numbers with tabular figures. Fonts self-hosted, OFL-1.1. Scale in `global.css`. | Archivo is still loaded on the style guide only. Big Shoulders vs Archivo was judged from one render (DESIGN.md section 2). |
| Colour | 4 | OKLCH tokens in `palette.ts`. Every text role passes AA on both ink surfaces (`npm run contrast`). One accent (signal) and one team colour (sky). No purple, no gradient text. | The colour-blind ramp (cividis-like) is not built. The Ember and Glacier ramps are not tested for colour-blind safety. |
| Product proof | 5 | Every number comes from the export with its denominator. Utility map, operator watch, mirror and method show the same counts. Browser checks compared live numerals with the export (`scripts/verify-web.mjs`, 12 of 12 pass). | Per-map 1 Hz counts now exist, but the Method page validation table is the only check of 1 Hz versus 5 Hz placement. |
| Motion | 3 | Landing: boot sequence (skippable, skipped under reduced motion), pinned round replay (ScrollTrigger scrub, 140 percent), Lenis plus GSAP ticker, reticle hover, schematic that draws on scroll. Reduced-motion branch shows the final state with window buttons (verified). | The pinned replay and schematic were not reviewed in a browser by eye. The check covered console errors, LCP and CLS only. Scores 4 once a person has watched the pin and the draw at 390 and 1280. |
| Layout | 4 | 12 column grid on the landing, 200 px rail and a split utility layout at 1280, collapse at 900 px, no horizontal overflow at 390, 768, 1280 or 1920 px (44 route and width combinations). | Screenshots are checked by file and by text, not by eye, for the landing page. |
| Copy | 4 | Plain, coach-first wording. Headline "Where they set up. How sure we are." Banned-word search clean (see checklist section 13). Number formats follow the brief (`0:24`, `14 / 18`). | Some labels are long mono strings (for example the Method page limits). |
| Craft | 4 | Every component has loading, empty and error states (`States.tsx`). Focus ring on `:focus-visible`. Print stylesheet for the one-page report. Keyboard shortcuts with a help overlay. Hit marker on show-on-map. | Sound is not built (stretch, default off). Hover and focus states for every component were not screenshotted. |
| Accessibility and performance | 4 | axe-core (WCAG 2 A, AA, 2.1 AA): zero serious or critical violations on all 44 route and width combinations (`scripts/qa-screens.mjs`). Landing LCP and CLS measured in Edge: LCP 492 ms, CLS 0.09 (`scripts/verify-web.mjs`). | Lighthouse has not been run, so the brief's Lighthouse gates (Performance 85, Accessibility 95, Best Practices 95) are not verified. Edge timings are not Lighthouse scores. The landing CLS is close to the 0.1 limit. |
| Honesty | 5 | Estimates carry an ESTIMATE tag and the assumed reach. 1 Hz share is a chip on every evidence meter and a hatched segment, and the toggle recomputes the numerals from the `excl_1hz` subset. Low-sample warnings are text, not hover. Orientation and site numbering are footnoted. Counter-play is not shown because Phase 4 is not built. | The Method page states the 1 Hz split per team, not per map, in the table. |

## Gate results

- Impeccable detector (`npx impeccable@4.13.2 detect`): source scan exit 0. Rendered routes: exit 0 on all eight routes, with no counted anti-patterns. Advisories remain. The repeating stripes are the 1 Hz hatch and are kept on purpose, because they encode data and the chip and text label carry the same meaning. Stragglers are short wrapped lines, left as advisories.
- axe-core: zero serious or critical violations on every route at 390, 768, 1280 and 1920 px.
- Production build: `npm run build` passes. Unit tests: `npm test` 8 of 8 (Wilson checks against the export, selector checks on real data, identity of 1 Hz subsets).
- Browser behaviour: `scripts/verify-web.mjs` 12 of 12.
- Screenshots: saved under `scratch/design/qa/` (gitignored). They are not in `docs/design/qa/` yet, because they show binned aggregates and open question 2 is unanswered.

## Not yet done

- Lighthouse run (performance, accessibility, best practices, CLS, LCP at mobile emulation).
- Eye review of the landing motion at 390 and 1280.
- Colour-blind ramp.
- Reduced-motion check on the app shell (landing only is verified).
