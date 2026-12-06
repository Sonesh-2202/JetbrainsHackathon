# Design references (FRONTEND_FINAL_PROMPT.md section 3.3)

Collected 2026-12-06 with `web_fetch`. Each row was opened and read as text. `web_fetch` returns text, not
screenshots, so every "move" below comes from what the page says, not from how it looks. Visual
moves (type sizes, layout, density) still need a look at the live pages before the design review gate.

Rule for every move: borrow the principle, never the asset, name, colour or wording.

## Opened and used

| # | Source | Category | What the page said that we borrow | What to avoid |
|---|---|---|---|---|
| 1 | https://playvalorant.com/en-gb/news/game-updates/preview-the-future-of-valorant-s-interface/ | Genre (Riot UI direction) | "increased the screen's contrast, pushed color values, and simplified our shape language"; "removed a lot of visual clutter"; decorative elements that "didn't really serve a purpose" are cut; motion design to "boost game flow". | Agent art, player cards, banners, Riot's palette and fonts. |
| 2 | https://buck.co/work/valorant-champions | Genre (VCT 2023 identity) | A "bespoke type system" and an "animation language" for moving through information; the "one more" rallying-cry framing. | The 3D perspective grid and tunnel visuals, which belong to that brand. |
| 3 | https://contra.com/p/bkRFPQMb-valorant-champions-tour-21 | Genre (VCT /21 motion identity) | "A typography first territory": type as the main composition tool; kinetic type as a repeated device; an "acoustic visualisation" reference for structure. | Video-led hero and film pacing. A data page must not move like a trailer. |
| 4 | https://www.gravenoisemedia.com/?p=148356 (reached through a 301 from gbhbl.com) | Genre (third-party essay) | "important gameplay elements never compete visually with decorative details"; ability effects use "distinct colors and shapes". | Low trust: it is an opinion essay with a betting-platform mention. Use as a restatement only. |
| 5 | https://www.webdesignhot.com/design.md/valorant/ | Genre (third-party catalogue entry) | Hard 0 to 4 px corners, hairline rules, dense stat blocks, condensed caps for display. | Its hex values and font names are Riot's. Secondary description, not checked against Riot's CSS. |
| 6 | https://www.vlr.gg/ | Esports stats | Dense match rows: time, team tags, score, status tags, and team counts in brackets. | Ad-heavy density. Our evidence panel must state its denominator in words, not rely on row density. |
| 7 | https://blast.tv/ | Esports stats hub | A game switcher plus named stats sections ("Player Stats", "Team Stats") as the top-level structure; dated tournament rows. | Multi-game clutter. We have one product. |
| 8 | https://baseballsavant.mlb.com/ | Sports analytics (homepage only) | A named visualisation product with its own section. Thin evidence: the heatmap treatment was not visible in the text. | Anything beyond the structure. Treat as partly verified. |
| 9 | https://ourworldindata.org/ | Analytics (homepage only) | State the data licence on the front page ("All free: open access and openly licensed"). | Large article grids. Thin evidence beyond the licence line. |
| 10 | https://www.datawrapper.de/ | Analytics product | One theme applied to every chart, so each chart stays on brand; a live preview beside the editor. | Marketing layout. |
| 11 | https://tympanus.net/codrops/2026/12/04/6g-studio-portfolio/ | Scroll storytelling (Codrops case study) | Written motion and UI rules kept as the build's memory (for example, "never change how a typeface looks, only its size or letter spacing"). Stack: Vite, TypeScript, GSAP, no framework. | The 3D avatar and free-fall concept. Eurostile. Text was cut off before the end of the article. |
| 12 | https://github.com/pbakaus/impeccable | Tooling (anti-slop) | PRODUCT.md and DESIGN.md as the context files every later command reads; 62 deterministic detector rules; the README lists Kiro as supported. The README also says the default output is a cream page with a thin serif and pill buttons, which is the set of defaults we avoid. | Running `npx impeccable install` without reading it first. Not done yet. |

## Opened, index only (no move taken)

- https://tympanus.net/codrops/ : demo hub. Used only to find article 11.
- https://www.awwwards.com/ : award listing. No design move taken.
- https://linear.app/method : process pages, no UI. Dropped.

## Not opened

| Source | Result |
|---|---|
| https://behance.net/gallery/181640297/Valorant-VCT23-Branding-Refresh (and www.behance.net) | HTTP 403 Forbidden. The VCT23 refresh is not verified. |
| https://liquipedia.net/valorant/Main_Page | HTTP 403 Forbidden. |
| https://www.hltv.org/ | Returned only the match-filter widget, no stats content. |
| https://statsbomb.com/ | Redirected to hudl.com, a different origin, which was not followed. |
| https://fbref.com/ | HTTP 403 Forbidden. |
| https://understat.com/ | "We will come back soon". |
| https://gsap.com/showcase/ | Returned the page title only. |
| https://lenis.darkroomengineering.com/ | DNS lookup failed. Lenis is used from its npm package and GitHub instead, not fetched here. |

## Result

Twelve entries were opened and read. Ten give a move taken from the page text. Entries 8 and 9 are homepage-only
and give partial evidence. The Section 3.3 minimum is 12 references, so the count is met, but two of them are
thin. Entries 4 and 5 are third-party secondary sources and are used for principles only. No source was checked
visually.
