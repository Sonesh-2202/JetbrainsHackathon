# Demo Video Script — Skyline Scout (Target: 2:50)

> **Recording specs:** 1080p or 1280×720 (`1280x720` verified zero-overflow), no desktop notifications or personal tabs, clean audio, burned-in captions, no third-party trademarks or copyrighted music.

---

## 0:00 – 0:20 · The Coach's Problem (Hook)
- **Visual:** Open on `#/` ("Where they set up. How sure we are."), slowly scroll through the pinned **"The round, replayed"** section on Haven.
- **Voiceover:**
  "Before every VCT or Game Changers match, Cloud9 coaches spend hours scrubbing VODs to answer two simple questions: *where does the opponent put their setup utility, and how do they play the Operator?* Raw GRID feeds give us 160 gigabytes of JSON—but without statistical guardrails, raw heatmaps lie. That's why we built **Skyline Scout**."

---

## 0:20 – 1:15 · Scouting Board, Interactive Utility Map & 1 Hz Honesty
- **Click path:** Click **Open the scouting board** (`#/app`) -> hover **FlyQuest Red** row to show preview -> click **Map** (`#/app/52324/haven/utility?side=defender&class=placeable`).
- **Actions on screen:**
  1. Point to `88 / 141` rounds (`62%`, 95% CI `54–70%`) and `Cast timing: median -0:11 (86% pre-round)`.
  2. Click **Viper** -> hover/click the hottest cell (`74 casts`) to pin the binned readout bar.
  3. Toggle **Estimated landing (ESTIMATE)** (`Z` key) to show aim-ray projection clipped at walls, clearly marked `ESTIMATE`.
  4. Switch to **Cloud9** or **G2 Esports**, point to the hatched **1 Hz** bar (`VCT Americas 2025`), and click **Exclude 1 Hz data** to show live denominator & Wilson CI recomputation (`61 / 134` -> `35 / 35`).
- **Voiceover:**
  "On the Scouting Board we pick from 12 VCT Americas and Game Changers teams. For FlyQuest Red on Haven defense, Viper places utility in 88 of 141 rounds—86% before the barriers drop. Coaches can drill down by specific ability, by player handle, or toggle aim-projected landing estimates. And because VCT Americas 2025 matches were sampled at 1 Hz instead of 5 Hz, every meter flags its 1 Hz share with a hatched bar and lets you exclude 1 Hz series live."

---

## 1:15 – 1:55 · Operator, Economy & Head-to-Head Matchup Compare
- **Click path:** Press `3` (**Operator watch** on `#/app/52324/haven/operator`), then press `6` (**Matchup** on `#/app/79/vs/96/lotus`).
- **Actions on screen:**
  1. On Operator watch, highlight **Round Outcome Impact** (`With Operator 26 / 45, 58%` vs `Without Operator 53 / 96, 55%`), **Economy Tiers** (`Full > 17k: 44 / 105, 42%`), resolved player handles (`edith`, `melya`), and **By Planted Site** holds.
  2. On Matchup Compare (`Cloud9 vs G2 Esports · Lotus`), show Cloud9 attack recon (`137 / 155, 88%`) side-by-side against G2 defense placeables (`146 / 146, 100%`) and the head-to-head metrics table.
- **Voiceover:**
  "Operator Watch tracks buy rates by economy tier, round win impact, real player handles, mid-round handoffs caught from full-state snapshots, and forward versus passive holds by planted site. And in Matchup View, Cloud9 coaches can compare their own attack setups side-by-side against any opponent on the same map."

---

## 1:55 – 2:25 · Ranked Briefing, Self-Scouting & A4 Coaching Dossier
- **Click path:** Click **Briefing** (`#/app/52324/briefing`) -> click **Copy Markdown briefing** -> click **Print dossier** (`#/print/52324`) -> press `4` (**Mirror scout** `#/app/mirror/79`).
- **Voiceover:**
  "The Briefing ranks insights by their Wilson lower bound so small-sample flukes never outrank proven tendencies, pairs every counter-play option with why it might not hold, and exports straight to Markdown or a two-column A4 scouting dossier. And Mirror Scout turns the exact same pipeline on Cloud9 and Cloud9 GC so we catch our own habits first."

---

## 2:25 – 2:50 · JetBrains Tooling, Rigor & Impact Close
- **Visual:** Switch briefly to **PyCharm** showing `.idea/runConfigurations/`, `pytest -q` (`94 passed`), and `scripts/verify_rates.py` (`12 / 12 PASS`), then return to `#/method`.
- **Voiceover:**
  "Under the hood, Skyline Scout was built in PyCharm with shared run configurations and `.junie/guidelines.md`. Its Python pipeline streams 856 `.zst` series without disk decompression, matches 132 of 132 official scores, and ships as a pure static web app with zero raw data required—turning hours of manual VOD review into seconds of trustworthy preparation."
