# Skyline Scout: product

Source: FRONTEND_FINAL_PROMPT.md sections 1, 2, 6 and 8 to 10. The art direction is decided: "Tactical Broadcast".

## What it is

A scouting tool for VALORANT and Game Changers coaches. It turns GRID match data into one-screen views of where a
team places utility and how it holds the Operator, with the rounds behind every number. It is built for the
Cloud9 x JetBrains Sky's The Limit Hackathon 2026, Category 1.

## Who it is for

- Cloud9 coaches and analysts preparing for an opponent. They know the game and its maps. They want the answer
  fast and do not want to work in a spreadsheet.
- Cloud9 staff checking their own tendencies (self-scouting, Cloud9 and Cloud9 GC).
- Judges. They may read the text, watch the video, or open the live site. The site must work without any
  licensed data.

## The job

"Where does team X place utility on map Y, and how sure are we?" Phase 3 acceptance test: a person who has never
seen the project finds that answer in under 30 seconds.

## Scope for Category 1

- Opponent utility placement by map, side, agent and ability class. Cast position is the primary view.
- Operator profile: buy rate, holders, handoffs, hold positions by time window, forward and passive split. Hold
  shares are labelled "position samples", because the pipeline has no round-based denominator for them yet.
- Self-scouting for Cloud9 (79) and Cloud9 GC (3429), in the same views and the sky palette.
- Landing estimates: secondary and toggleable. Always labelled ESTIMATE. The reach values are assumptions
  (open question 14).
- Method page: definitions, Wilson intervals, the estimate method and its sensitivity, data limits.
- Counter-play plates: Phase 4 only. Until that content exists, they are labelled SAMPLE and replaced before
  submission.
- Nanoswarm and poison cloud are a separate "semi-placeable" class behind a toggle, off by default.

## Views

| Route | View |
|---|---|
| `/` | Landing: "The Briefing". Narrative, no feature grid. |
| `/app` | Scout select: a roster table of opponents and a separated SELF group. |
| `/app/:team/:map/utility` | Utility map: silhouette canvas, zones, site brackets, glyph markers, heatmap, legend. |
| `/app/:team/:map/operator` | Operator watch: buy rate by side, holders, handoff flow, hold heatmap by window. |
| `/app/mirror/:team` | Mirror scout: the same two views for Cloud9 and Cloud9 GC. |
| `/method` | Methodology: editorial long-form, data limits, validation summary. |
| `/print/:team` | One-page scouting report, A4 landscape, light print theme. |
| `/credits` | Attributions. |
| `/styleguide` | Tokens, components, glyphs. Not linked from the navigation. |

## Principles

1. Evidence before spectacle. If time runs short, cut landing choreography before evidence panels, filters or
   accuracy.
2. Every number shows its denominator and unit: "14 / 18 rounds", "2,457 plants", "n = 141".
3. Every proportion shows its interval (Wilson, 95 percent). Low-sample warning below 8 rounds.
4. Flagged data is visible on the page, never hidden in a tooltip. That covers 1 Hz samples, low-sample rows and
   rounds with no recorded winner.
5. Estimates carry an ESTIMATE tag everywhere.
6. Real data only. A fixture says SAMPLE DATA in the interface chrome and is removed before submission.
7. No Riot assets, fonts, logos, icons, map art, music or exact brand colours. Map silhouettes are drawn from
   observed positions.

## Data facts the interface must carry

- Demo opponents: G2 Esports (96), Sentinels (1079), MIBR (1) (81) against Cloud9 (79); FlyQuest Red (52324) against
  Cloud9 GC (3429). The selection needs confirmation (open question 13).
- 1 Hz samples (VCT Americas 2025): share of casts by team: Cloud9 55.7 percent, G2 54.8, Sentinels 53.3, MIBR 71.4.
  Cloud9 GC and FlyQuest Red are 0 percent (5 Hz). The flag is therefore on most opponent views. The aggregate does
  not yet hold per-map 1 Hz counts, so the flag is team-level.
- Sites are numbered SITE 1 to SITE n by plant count, SITE 1 being the busiest, until a human-verified A/B/C mapping
  exists (open question 13).
- Orientation is unverified against the in-game minimap (open question 8). The map footer says so.
- Rounds with no recorded winner are left out of win denominators and counted in the coverage panel.

## Voice

Coach-first, concrete, short. Headlines say what the view does.

- Headline draft: "Where they set up. How sure we are."
- Section names: Targets, Briefing, Evidence, Counter-play, Mirror.
- Microcopy is specific: "No rounds match these filters. Try another map." Never "No results".
- Number formats: `0:24`, `14 / 18`, `78%`, `n = 18`.
- Banned: supercharge, unlock, seamless, powerful, revolutionize, elevate, next-level, cutting-edge, all-in-one,
  effortless, dominate, destroy, elite, ultimate (as hype).

## Legal line (footer, verbatim)

Built for the Cloud9 x JetBrains Sky's The Limit Hackathon 2026. Match data provided by GRID. VALORANT and League of
Legends are trademarks of Riot Games, Inc. This project is not endorsed by Riot Games.

Cloud9 appears as text only. Do not use the Cloud9 logo, and do not imply endorsement.

## Open questions that change the interface

| # | Question | Effect until answered |
|---|---|---|
| 2 | Is publishing binned aggregates in a public demo allowed? | `web/public/data` stays gitignored. Deployed builds use SAMPLE DATA. |
| 3 | Is a round-reference drill-down (series ID and round numbers) allowed? | Round references are hidden. |
| 8 | Is the coordinate frame mirrored against the in-game minimap? | "orientation: data axes" footnote on every map. |
| 13 | Demo opponents, self-scout subjects and site labels. | Opponents and SITE N labels are provisional. |
| 14 | Landing reach values (smoke and flash 1,000 units, recon 1,500). | Landing points are labelled ESTIMATE and carry a sensitivity note. |
