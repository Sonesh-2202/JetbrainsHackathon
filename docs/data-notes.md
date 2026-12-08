# Data notes (observed facts)

Everything below was observed by running the scripts in `scripts/explore/` on 2026-12-06, unless it is marked *documented* (from the data repo's README) or *proposed* (a judgment we still need to check). The scripts print only aggregate counts. Plots go to the gitignored `scratch/` folder.

## Local layout
- The data repo is a sparse checkout **inside** the project at `./stl-hackathon-2026-grid-starter` (gitignored). Folders: `val/`, `val-ability-supplements/`, `meta/`. The `lol/` folder was removed from the working tree with `git sparse-checkout set`. Its blobs still sit in the clone's `.git` (about 1.3 GB in total); only a fresh `--filter=blob:none --sparse` clone would reclaim that space.
- `pipeline.io.resolve_data_dir()` checks `STL_DATA_DIR`, then `./stl-hackathon-2026-grid-starter`, then `../stl-hackathon-2026-grid-starter`.
- Python 3.15.2 has `compression.zstd`. Streaming the 76-series sample took 19 s with 8 worker processes on a 32-thread machine.

## Index and meta (`scripts/explore`, ad hoc)
- `val/series.csv`: 857 rows. Columns: `series_id, event, stage, scheduled_start, teams, file, ability_supplement`.
- `meta/games.csv` (val): 2,081 games, all `finished=True`. 1,983 have `session_valid=True` and **98 have `False`**.
- **`team{1,2}_side` in games.csv is the side at the END of the game, not the starting side.** For example, in game `f3a3f70a…` (MIBR 21 vs Sentinels 19) MIBR is listed as `attacker`, but it defended in rounds 1–12. Per-round sides must come from the round segments.
- Maps (games): haven 419, lotus 338, split 233, ascent 190, pearl 182, bind 140, sunset 140, icebox 119, fracture 94, corrode 86, breeze 81, abyss 56, summit 3.
- Patch is in `games.csv.patch` (e.g. `11.00`, `10.11`, `12.07`) and in the feed as `game.titleVersion.name`.
- There are 29 VALORANT agents in `characters.csv`. The IDs equal the lowercase names: astra, breach, brimstone, chamber, clove, cypher, deadlock, fade, gekko, harbor, iso, jett, kay/o, killjoy, miks, neon, omen, phoenix, raze, reyna, sage, skye, sova, tejo, veto, viper, vyse, waylay, yoru.

## Cloud9 teams (join by ID)
| Team | team_id | Series | Games | Events |
|---|---|---|---|---|
| Cloud9 | `79` | 19 | 45 | VCT Americas Kickoff / Stage 1 / Stage 2 2025. **15 series at 1 Hz, 4 at 5 Hz** (rate is set per series) |
| Cloud9 GC | `3429` | 9 | 21 | Game Changers NA Split 2 2026 (5 Hz) |

Cloud9 opponents by valid rounds played: NRG (97) 169 rounds / 8 games, Sentinels (1079) 152 / 7, G2 Esports (96) 142 / 7, MIBR (1) (81) 137 / 6, Leviatán Esports (1611) 107 / 5, Evil Geniuses (281) 93 / 4, FURIA (99) 79 / 4, 100 Thieves (337) 48 / 2, 2GAME eSports (53367) 34 / 2.
Cloud9 GC opponents: SEN Otters (55796) 66 / 3, :3 (55261) 63 / 3, HIMMERS (57787) 62 / 3, The Spiders (57794) 47 / 2, FlyQuest Red (52324) 46 / 2, SwimTrek Blue 43, Los Chudeles 40, Revitalize GC 39, ROSO GC 36.

These are rounds **against Cloud9**. For scouting, an opponent's full history matters more. Teams with the most valid rounds overall: Made In Brazil (53638) 2,455; Team Liquid Visa (53005) 2,158; VISA KRÜ Blaze (3416) 2,011; MYVRA 1,690; Ghost Gaming 1,582; GIANTX (2) 1,576; **G2 Esports (96) 1,534; Sentinels (1079) 1,520**; Akave 1,501; Leviatan (3773) 1,495. Note that "Leviatan" (3773) and "Leviatán Esports" (1611) are different team IDs.

## Feed structure (series 2972877 in full; 76-series sample for counts)
- An envelope holds 1–2 events. `seriesState` is **absent** (no key at all) on some events, e.g. `grid-started-feed`.
- **There are no movement/tick events.** Player `position` `{x, y}` appears inside `seriesState.games[-1].teams[].players[]` on every in-game event, with all 10 players included even in partial states (3,030 of 3,033 events in 2972877). It only changes when an event fires: during live rounds, a player's position changes every **1.6 s at the median and 6 s at p90**. Positions therefore come from event snapshots, not a continuous track.
- Event types in the sample (counts across 76 series): `player-used-ability` 126,157; `player-damaged-player` 104,355; `player-killed-player` 27,086; `game-set-gameClock` 11,043; `player-pickedUp-item` 7,720; `player-dropped-item` 3,814; `game-started-round` 3,907; `round-started-freezetime` 3,907; `round-ended-freezetime` 3,883; `game-ended-round` 3,870; `team-won-round` 3,871; `player-completed-plantBomb` 2,710; `player-completed-defuseBomb` 747; `player-completed-explodeBomb` 342; plus timeouts, revives, map picks/bans, `grid-(in)validated-series`, etc.
- Series state keys: `id, title, format, started, startedAt, finished, valid, forfeited, teams, games, draftActions, duration`.
- Game keys: `id, statePath, sequenceNumber, map, titleVersion, type, started, finished, forfeited, paused, startedAt, clock, structures, nonPlayerCharacters, teams, segments, draftActions, duration`.
- `game.map = {id, name, bounds: {min: {x, y}, max: {x, y}}}`. In the sample, each map had exactly one bounds value.
- Team-in-game keys include `id, name, side ("attacker"/"defender"), won, score, money, loadoutValue, netWorth, kills, deaths, weaponKills{weapon: n}, players[]`.
- Player-in-game keys include `id, name, participationStatus, character{id, name}, money, loadoutValue, inventory{items[]}, abilities[{id, name, charges, ready}], position{x, y}, alive, currentHealth, currentArmor, ultimatePoints`.

## Rounds
- The round lifecycle is `game-started-round` → `round-started-freezetime` → `round-ended-freezetime` → (live) → `game-ended-round` + `team-won-round`. Round segments have `id` `round-N`, `type: "round"` and a `sequenceNumber`. Each round segment contains a `freezetime-N` sub-segment.
- **Per-round side** is in `segments[round].teams[].side`, and the winner is `teams[].won` with a `winType`. Observed winType values: `opponentEliminated`, `bombExploded`, `bombDefused`, `timeExpired`.
- Half swap and overtime, observed in a 40-round game: sides swap after round 12, then **alternate every round from 25 onward**. Rounds are numbered continuously, so OT has no separate flag. Derive it from the round number (> 24).
- Live phase: the median time from `round-ended-freezetime` to `game-ended-round` is 82.5 s and the max is 149.8 s.
- **Ability casts also happen during freezetime**: 794 of 3,913 casts in series 2748765. These are mostly setup utility, so the pipeline must keep buy-phase casts and give them time-in-round < 0 or a "pre-round" bucket.

## Phase 1 observations (2026-12-06, `pipeline/rounds.py`, `pipeline/utility.py`)
- **Round IDs repeat across games.** `round-N` is only unique within a game, so rounds are keyed by (game ID, round ID).
- **Freezetime events swap actor and target.** `round-started-freezetime` and `round-ended-freezetime` have the round as **actor** and the `freezetime-1` segment as **target**. Other round events have the round as target.
- **Map names are lowercase** in both the feed and `meta/games.csv` (for example `lotus`, `haven`).
- **Rounds without a winner.** Some rounds have a live start and a `game-ended-round`, but no `team-won-round`. In series 2773235 (game `4cff9fca`), rounds 14 and 19 show this. Round 14 ends at the same instant as its freezetime, so it may be a restarted round. The score check still passes with these rounds excluded from win counts. Series 2833547 round 20 shows the same pattern. The pipeline keeps them as incomplete rounds.
- **Ability casts carry team and side** in `player-used-ability` → `actor.state` (`teamId`, `side`). The team ID is what the supplement join uses.
- **Rolled-back games.** `series-!started-game` reversals name a game ID that never appears in `meta/games.csv`. Those games' ability casts are all reversed by the replay. In the 60-series sample, 232 raw casts from 9 rolled-back games are all removed, so no effective cast falls in a game missing from meta. Every cast in the 285 `in_grid` supplement rows that did not match an effective feed event is a cancelled event. None are missing from the feed.
- **Invalid sessions.** 98 VALORANT games in `meta/games.csv` have `session_valid = False`. All 98 have roster rows, so the missing-roster pattern does not explain them. In the 60-series sample, 289 rounds and 8,914 utility casts belong to invalid-session games. The join drops them, and the report counts them.
- **Score check.** Rounds won by each team match `meta/games.csv` `team{1,2}_score` for every valid game in 60 sampled series (132 / 132), with reversals resolved first.

## Phase 2 observations (2026-12-06, `pipeline/aggregate.py`, `pipeline/operator.py`, `pipeline/mapdata.py`)
- **Agent of a cast.** The `player-used-ability` actor state has `game`, `id`, `name`, `side` and `teamId`, but no character. The agent comes from `character.id` on the player entry in any `seriesState` (partial or full). The pipeline takes the first value seen per player ID in each series. Every event with an in-game state lists 10 player positions (4,242 such events in series 2748743).
- **Operator.** The item is `{"id": "operator", "quantity", "equipped", "stashed", "name", "statePath"}`. A holder has `quantity` 1. The inventory at `round-ended-freezetime` (full state in every case we checked) is the freezetime-end snapshot. In the 13 Cloud9 Lotus series, all 688 such events are full states with inventories.
- **Plant position.** `player-completed-plantBomb` carries the planter's position at `actor.state.game.position`. The event is a full state.
- **Bomb sites.** Plant points, normalized per map, cluster well at a radius of 0.20. At 0.05 Lotus splits into 14 clusters. The chosen radius and the sweep are in `docs/validation.md`. Site numbers follow plant counts, not letters.
- **Team names** come from the first row of `meta/games.csv` where the ID appears. A team's name can change between events (ID 55796 is listed as "Equinox" here and as "SEN Otters" in the table above), so join on ID only.

### Demo opponents (chosen 2026-12-06, from `meta/games.csv` valid games)
Rule for VCT: teams that played Cloud9 at least 6 valid games, ranked by total valid rounds, top three. Rule for Game Changers: the Cloud9 GC opponent with the most total valid rounds.

| Subject | Opponent | ID | Games vs subject | Total valid rounds |
|---|---|---|---:|---:|
| Cloud9 (self) | G2 Esports | 96 | 7 | 1,534 |
| Cloud9 (self) | Sentinels | 1079 | 7 | 1,520 |
| Cloud9 (self) | MIBR (1) | 81 | 6 | 1,187 |
| Cloud9 GC (self) | FlyQuest Red | 52324 | 2 | 1,313 |

Cloud9 (79) and Cloud9 GC (3429) are the self-scouting subjects. NRG meets the 6-game rule (8 games, 1,026 rounds) but falls outside the top three, so it is the next candidate if more VCT coverage is wanted. Open question 13 asks the human to confirm the selection.

## Reversals (`!` events)
- Out of 3,340 reversal events in a sample of about 143 series, **every one** matches an earlier event with the same base type, `actor.id` and `target.id`, and the match is always the latest one or one step back. The depth-1 cases come from two reversals in the same envelope being emitted in forward order. Rule: a `!` event undoes the most recent un-reversed event with the same (base type, actor id, target id).
- A reversal has its **own new event ID**. It doesn't reference the original's ID.
- Reversals come in bursts that share one `occurredAt` and unwind recent events, for example a whole round start plus purchases, or a game start (`series-!started-game`).

## Weapons and the Operator
- Inventory items look like `{"id": "operator", "name": "...", "quantity", "equipped", "stashed"}`. Item IDs seen in full states: `classic, heavyshield, lightshield, phantom, vandal, shorty, melee, sheriff, ghost, guardian, spike, operator, bandit, spectre, marshal, stinger, judge, bulldog, frenzy`. The **Operator ID is `operator`**, and the Odin wasn't seen in this sample.
- `weaponKills` uses the same IDs as keys.
- Operator holders at `round-ended-freezetime` are readable from the full state. Example: in 2748765, MIBR's aspas (jett) had the Operator in 23 defense rounds.
- Pick-ups and drops: `player-pickedUp-item` / `player-dropped-item` with `target.id = <item id>` only fire for `spike` in the real VALORANT feeds (0 `operator` item events across 12 FlyQuest Red Haven series). Mid-round Operator handoffs are observed from `includesFullState` live-round snapshots (`player-completed-plantBomb`, `game-ended-round`) when the freezetime-end holder no longer holds `operator` and a teammate now holds it.

## Bomb plants
- `player-completed-plantBomb` is a full-state event. The planter's position is `actor.state.game.position`. **The event has no site label**, only `objectives` with completion counts, so sites must be found by clustering plant positions.
- In the visual check, plants form 3 clusters on Lotus and Haven and 2 on Ascent, which matches the expected site counts. We still need to name the clusters (A/B/C) ourselves, which is a judgment call.

## Coordinates (visual check `scratch/orientation_check.png`, not committed)
- All 25,950 `ok` supplement cast positions on Lotus, Ascent and Haven (12 series each) fall inside `map.bounds`.
- Plotted with x to the right and y up, cast density traces corridor-like silhouettes, and plant clusters sit at the map edges. **We haven't checked whether this orientation is mirrored compared with the in-game minimap**, and without official art we can't. The UI should only claim internal consistency.

## Ability supplement (76-series sample)
- Quality: `ok` 135,568, `gap_exceeded` 850, `missing_after` 27. No `missing_before` or `missing_both` showed up in the sample.
- `in_grid`: true 125,836, false 10,609. Join rate: 125,836 of 126,157 GRID `player-used-ability` events (99.75%) have a supplement row. The remainder may be reversed casts or excluded maps (not checked yet).
- `charges_consumed`: 1 → 135,339; 2 → 1,030; 3 → 69; 4 → 6; 5 → 1.
- **Slot `PASSIVE` exists** (Astra `stars`, 8,305 rows), although the supplement README lists only ABILITY_1/2, GRENADE and ULTIMATE.
- Frame gap: the median is 200 ms in every event **except VCT Americas Kickoff / Stage 1 / Stage 2 2025, which have a 1,000 ms median** (confirmed per event). Most VCT Americas 2025 series are 1 Hz, but not all: 9 Stage 2 2025 series are 5 Hz. Rate is set per series (phase 3), so Cloud9 has both 1 Hz and 5 Hz series.
- In 853 GRID casts, the (game id from `seriesStateDelta`, player id) pair had no `rosters.csv` row. Investigated in Phase 1: these casts come from rolled-back games that are not in `meta/`, and the replay removes them (see "Phase 1 observations"). Agents should come from the feed's `character` field, not from `rosters.csv`.

## Ability slugs by agent (GRID feed, 76-series sample, counts)
astra: stars 7641, nebula-dissipate 2974, nova-pulse 541, gravity-well 430 · breach: fault-line 2314, flashpoint 2086, aftershock 1070, rolling-thunder 221 · brimstone: sky-smoke 980, stim-beacon 277, incendiary 150, orbital-strike 48 · chamber: headhunter 903, trademark 853, rendezvous 780, tour-de-force 2 · clove: ruse 459, meddle 62, pick-me-up 48, not-dead-yet 19 · cypher: trapwire 4262, cyber-cage 3032, spycam 2573, neural-theft 254 · deadlock: sonic-sensor 551, gravnet 398, barrier-mesh 248, annihilation 51 · fade: prowler 3221, haunt 2796, seize 1207, nightfall 285 · gekko: dizzy 131, mosh-pit 52, wingman 47, thrash 15 · harbor: cove 135, high-tide 122, cascade 89, storm-surge 45, reckoning 22 · iso: double-tap 259, undercut 213, contingency 111, kill-contract 56 · jett: tailwind 1878, cloudburst 1427, updraft 530 · kay/o: zero-point 1418, flash-drive 1190, frag-ment 575, null-cmd 122 · killjoy: nanoswarm 1872, turret 1848, alarmbot 1450, lockdown 136 · miks: waveform 92, m-pulse 36, harmonize 26, bassquake 7 · neon: high-gear 6108, relay-bolt 1972, fast-lane 1109 · omen: dark-cover 12798, paranoia 3553, shrouded-step 3172, from-the-shadows 424 · phoenix: curveball 694, hot-hands 359, blaze 220 · raze: blast-pack 1444, paint-shells 1132, boom-bot 815, showstopper 208 · reyna: leer 171, devour 51 · sage: slow-orb 466, barrier-orb 267, healing-orb 165, resurrection 53 · skye: guiding-light 863, trailblazer 375, regrowth 98, seekers 64 · sova: recon-bolt 4636, shock-bolt 2895, owl-drone 2297, hunter's-fury 397 · tejo: guided-salvo 1932, stealth-drone 1036, special-delivery 757, armageddon 169 · veto: crosscut 61, chokehold 39, interceptor 32 · viper: toxic-screen 3196, poison-cloud 2584, snake-bite 1606, viper's-pit 104 · vyse: razorvine 1766, arc-rose 1572, shear 1297, steel-garden 129 · waylay: refract 802, saturate 493, light-speed 444, convergent-paths 100 · yoru: gatecrash 2798, blindside 1679, fakeout 1030, dimensional-drift 232.

## Ability classes (*proposed*, to confirm before `config/abilities.yaml`)
The data gives slugs, agents and slots, but **not** ability behavior. The classes below are a judgment based on the slugs and need human review. Each gets a data check in Phase 1: placeables should cluster tightly at the same spots across rounds and be cast largely in freezetime.
- **Placeable / sentinel setup:** cypher trapwire, cyber-cage, spycam · killjoy alarmbot, turret, nanoswarm · chamber trademark · vyse razorvine, shear, arc-rose · deadlock sonic-sensor, barrier-mesh · sage barrier-orb · veto *(to be determined from data)*
- **Recon:** sova recon-bolt, owl-drone · fade haunt, prowler · skye trailblazer · kay/o zero-point · tejo stealth-drone · gekko wingman · iso *(to be determined)*
- **Smoke:** omen dark-cover · brimstone sky-smoke · astra nebula-dissipate · viper toxic-screen, poison-cloud · harbor cove, high-tide · clove ruse · jett cloudburst · waylay *(to be determined)*
- **Flash:** breach flashpoint · kay/o flash-drive · skye guiding-light · phoenix curveball · yoru blindside · reyna leer
- Everything else is classed as **other** (damage, movement, ultimates). Ultimates stay a separate class.

## Opponents to use in the demo (*proposed*, finalized in Phase 2)
- **VCT side (C9 = 79):** G2 Esports (96) and Sentinels (1079). Each has played Cloud9 at least 7 times and has more than 1,500 valid rounds in the data.
- **GC side (C9 GC = 3429):** the opponent with the most Game Changers NA history, to be picked in Phase 2 by total rounds.
- Self-scouting: Cloud9 (79) has 45 games, with Lotus (13) and Haven (8) the most played. 15 of its 19 series are 1 Hz (75.8% of its casts), so the UI must show the low-rate flag.
