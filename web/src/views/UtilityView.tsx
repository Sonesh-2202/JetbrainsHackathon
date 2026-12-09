import { useEffect, useState } from "react";
import { EvidenceMeter } from "../components/EvidenceMeter";
import { classToGlyph, Glyph } from "../components/Glyphs";
import { CAST_GRID, Heatmap, type Scale } from "../components/Heatmap";
import { HitMarker } from "../components/HitMarker";
import { ScaleLegend } from "../components/ScaleLegend";
import { SideToggle, ToggleChip, WindowScrubber } from "../components/Chips";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import type { IndexFile, MapBody, MapGeo, Side, TeamFile } from "../lib/data";
import { fmtInt, pct } from "../lib/format";
import { loadIndex, loadMapGeo, loadTeam } from "../lib/loader";
import { prefColourBlind, prefExcl1Hz, resolveBoolPref, setPrefColourBlind, setPrefExcl1Hz } from "../lib/prefs";
import {
  agentsFor,
  binSizeMetres,
  bodyFor,
  bodyForPatch,
  classesFor,
  filteredCellCounts,
  filteredOneHzCellShare,
  formatSeconds,
  mapsByRounds,
  metaShiftDeltas,
  patchesForMap,
  patchRowView,
  playerLabel,
  playersFor,
  SIDE_LABEL,
  siteNameForKey,
  slugsFor,
  WINDOWS,
  type WindowFilter,
  windowTotals,
} from "../lib/selectors";
import { useAsync } from "../lib/useAsync";
import { navigate, parseHash, setQuery, useRoute } from "../router";
import styles from "./Views.module.css";

interface UtilityViewProps {
  teamId: string;
  /** The map to show. Null means the team's most-played map. */
  map: string | null;
  mirror?: boolean;
}

const CLASS_LABEL: Record<string, string> = {
  placeable: "Placeable",
  "semi-placeable": "Semi-placeable",
  recon: "Recon",
  smoke: "Smoke",
  flash: "Flash",
  other: "Other",
  ultimate: "Ultimate",
};

function InsightRow({
  agent,
  cls,
  count,
  of,
  share,
  onShow,
}: {
  agent: string;
  cls: string;
  count: number;
  of: number;
  share: number | null;
  onShow: () => void;
}) {
  const [hit, setHit] = useState(0);
  return (
    <li className={styles.insight}>
      <div>
        <p className="mono">
          <span className={styles.inlineGlyph} aria-hidden="true">
            <Glyph name={classToGlyph(cls)} size={13} />
          </span>{" "}
          {agent.toUpperCase()} · {CLASS_LABEL[cls] ?? cls}
        </p>
        <p className={`mono ${styles.insightNumber}`}>
          {count} / {of} rounds · {share === null ? "n/a" : pct(share)}
        </p>
      </div>
      <HitMarker trigger={hit}>
        <button
          type="button"
          className={`mono ${styles.showButton}`}
          onClick={() => {
            setHit((h) => h + 1);
            onShow();
          }}
        >
          Show on map
        </button>
      </HitMarker>
    </li>
  );
}

export default function UtilityView({ teamId, map: requestedMap, mirror = false }: UtilityViewProps) {
  const route = useRoute();
  const q = route.query;
  const side: Side = q.get("side") === "attacker" ? "attacker" : "defender";
  const agentParam = q.get("agent") ?? "all";
  const clsParam = q.get("class") ?? "placeable";
  const slugParam = q.get("ability") ?? "all";
  const playerParam = q.get("player") ?? "all";
  const patchParam = q.get("patch") ?? "all";
  const windowParam = q.get("window");
  const windowFilter: WindowFilter = (WINDOWS as readonly string[]).includes(windowParam ?? "")
    ? (windowParam as WindowFilter)
    : "all";
  const excluded = resolveBoolPref(q.get("excl1hz"), prefExcl1Hz());
  const scale: Scale = q.get("scale") === "linear" ? "linear" : "sqrt";
  const smooth = q.get("smooth") === "1";
  const hatchOn = q.get("hatch") === "1";
  const estimate = q.get("view") === "estimate";
  const colourBlind = resolveBoolPref(q.get("cb"), prefColourBlind());
  const playing = q.get("play") === "1";

  const team = useAsync<TeamFile>(() => loadTeam(teamId), `team:${teamId}`);
  const resolvedMap = team.status === "ready" ? (requestedMap ?? mapsByRounds(team.data)[0] ?? "") : (requestedMap ?? "");
  const mapGeo = useAsync<MapGeo | null>(
    () => (resolvedMap ? loadMapGeo(resolvedMap) : Promise.resolve(null)),
    resolvedMap ? `map:${resolvedMap}` : "map:none",
  );
  const index = useAsync<IndexFile>(loadIndex, "index");

  // Replay: steps through the windows in order, then stops on the last window.
  useEffect(() => {
    if (!playing) {
      return undefined;
    }
    const id = window.setInterval(() => {
      const current = parseHash(window.location.hash).query.get("window");
      const at = WINDOWS.indexOf((current ?? "pre-round") as (typeof WINDOWS)[number]);
      if (at < 0 || at >= WINDOWS.length - 1) {
        setQuery({ play: null, window: WINDOWS[WINDOWS.length - 1] });
        return;
      }
      setQuery({ window: WINDOWS[at + 1] });
    }, 1200);
    return () => window.clearInterval(id);
  }, [playing]);

  if (team.status === "loading" || mapGeo.status === "loading") {
    return <Skeleton lines={6} label="Loading utility map" />;
  }
  if (team.status === "error") {
    return <ErrorState title="This team is not in the build" message={team.message} />;
  }
  if (mapGeo.status === "error") {
    return <ErrorState title="Map geometry is missing" message={mapGeo.message} />;
  }
  const t = team.data;
  const teamMaps = mapsByRounds(t);
  const map = resolvedMap;
  const geo = mapGeo.data;
  if (!map || !t.maps[map] || !geo) {
    return (
      <EmptyState title={`No data for ${map} in this build`}>
        <p>
          Pick another map with the bracket keys, or open <a href="#/app">scout select</a>.
        </p>
      </EmptyState>
    );
  }

  const switchMap = (nextMap: string) => {
    if (mirror) {
      setQuery({ map: nextMap });
    } else {
      navigate(`#/app/${teamId}/${nextMap}/utility${q.toString() ? `?${q}` : ""}`);
    }
  };

  const mode = excluded ? "excl1hz" : "all";
  const rawBody = bodyFor(t, map, mode) as MapBody | null;
  const mapPatches = patchesForMap(rawBody);
  const activePatch = patchParam !== "all" && mapPatches.includes(patchParam) ? patchParam : "all";
  const isPatched = activePatch !== "all";
  const body = (isPatched ? bodyForPatch(t, map, mode, activePatch) : rawBody) as MapBody | null;
  const lowSampleBelow = index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8;
  const reach = index.status === "ready" ? index.data.thresholds.landing_reach_units : {};
  const semiSlugs = index.status === "ready" ? (index.data.semi_placeable ?? ["nanoswarm", "poison-cloud"]) : ["nanoswarm", "poison-cloud"];

  const toggleExcl = () => {
    const next = !excluded;
    setPrefExcl1Hz(next);
    setQuery({ excl1hz: next ? "1" : "0" });
  };
  const toggleCb = () => {
    const next = !colourBlind;
    setPrefColourBlind(next);
    setQuery({ cb: next ? "1" : "0" });
  };

  const mapStrip = (
    <div className={styles.controls} role="group" aria-label="Map">
      {teamMaps.map((m) => (
        <ToggleChip key={m} pressed={m === map} onPress={() => switchMap(m)}>
          {m}
        </ToggleChip>
      ))}
    </div>
  );

  const toggles = (
    <div className={styles.controls}>
      <SideToggle side={side} onChange={(s) => setQuery({ side: s, ability: null, player: null })} />
      <ToggleChip pressed={excluded} onPress={toggleExcl}>
        Exclude 1 Hz data
      </ToggleChip>
      <ToggleChip pressed={estimate && !isPatched} onPress={() => setQuery({ view: estimate ? null : "estimate" })} disabled={isPatched}>
        Estimated landing (ESTIMATE)
      </ToggleChip>
      <ToggleChip pressed={scale === "linear"} onPress={() => setQuery({ scale: scale === "linear" ? null : "linear" })}>
        Linear scale
      </ToggleChip>
      <ToggleChip pressed={smooth} onPress={() => setQuery({ smooth: smooth ? null : "1" })}>
        Smoothed display
      </ToggleChip>
      <ToggleChip pressed={colourBlind} onPress={toggleCb}>
        Colour-blind ramp
      </ToggleChip>
      <ToggleChip pressed={hatchOn && !isPatched} onPress={() => setQuery({ hatch: hatchOn ? null : "1" })} disabled={excluded || estimate || isPatched}>
        1 Hz hatching layer
      </ToggleChip>
    </div>
  );

  const patchStrip = mapPatches.length > 0 ? (
    <div className={styles.controls} role="group" aria-label="Patch filter">
      <ToggleChip pressed={activePatch === "all"} onPress={() => setQuery({ patch: null })}>
        All patches ({mapPatches.length})
      </ToggleChip>
      {mapPatches.map((p) => {
        const d = rawBody?.patches?.[p];
        const rds = (d?.rounds.attacker ?? 0) + (d?.rounds.defender ?? 0);
        return (
          <ToggleChip
            key={p}
            pressed={activePatch === p}
            onPress={() => setQuery({ patch: activePatch === p ? null : p, ability: null, player: null })}
          >
            {p} ({rds} rds)
          </ToggleChip>
        );
      })}
    </div>
  ) : null;

  if (!body) {
    return (
      <div className={styles.page}>
        <header className={styles.pageHead}>
          <p className="label">{mirror ? "Mirror scout" : "Utility map"}</p>
          <h1 className={`display ${styles.h1}`}>
            {t.name} · {map}
          </h1>
        </header>
        {mapStrip}
        {toggles}
        {patchStrip}
        <EmptyState title="No rounds are left after excluding 1 Hz data on this map">
          <p>
            Every complete round on this map comes from a 1 Hz series. Turn <strong>Exclude 1 Hz data</strong> off to
            see all rounds.
          </p>
        </EmptyState>
      </div>
    );
  }

  const agents = agentsFor(body, side);
  const baseClasses = classesFor(body, side);
  const hasSemi = !isPatched && slugsFor(body, side, null, "semi-placeable", semiSlugs).length > 0;
  const classes = hasSemi ? [...baseClasses, "semi-placeable"] : baseClasses;
  const agent = agentParam !== "all" && agents.includes(agentParam) ? agentParam : null;
  const cls = classes.includes(clsParam) ? clsParam : (classes[0] ?? "placeable");
  const slugs = isPatched ? [] : slugsFor(body, side, agent, cls, semiSlugs);
  const slug = slugParam !== "all" && slugs.includes(slugParam) ? slugParam : null;
  const players = isPatched ? [] : playersFor(body, side, agent, cls);
  const player = playerParam !== "all" && players.includes(playerParam) ? playerParam : null;

  const effectiveEstimate = estimate && !isPatched;
  const filterOpts = { agent, cls, slug, player, window: windowFilter, semiSlugs };
  const row = patchRowView(t, map, mode, activePatch, side, agent, cls, slug, player, lowSampleBelow, semiSlugs);
  const counts = filteredCellCounts(body, effectiveEstimate ? "landing" : "cast", side, filterOpts);
  const hatch = hatchOn && !excluded && !effectiveEstimate && !isPatched ? filteredOneHzCellShare(t, map, side, filterOpts) : null;
  const totals = windowTotals(body, side, agent, cls === "semi-placeable" ? null : cls);
  const bin = binSizeMetres(geo, CAST_GRID);
  const agentLabel = agent ? agent.toUpperCase() : "ALL AGENTS";
  const playerTag = player ? ` · ${playerLabel(t, player)}` : "";
  const slugTag = slug ? ` · ${slug}` : "";
  const patchTag = isPatched ? ` · PATCH ${activePatch}` : "";
  const selectionLabel = `${agentLabel}${playerTag} · ${CLASS_LABEL[cls] ?? cls}${slugTag}${patchTag}`;
  const winLabel = windowFilter === "all" ? "all windows" : windowFilter;
  const summary =
    `${t.name}, ${map}, ${SIDE_LABEL[side]}, ${selectionLabel}, ${winLabel}: ` +
    `${counts.total} ${effectiveEstimate ? "estimated landings" : "casts"} in ${counts.cells.size} of 576 cells. ` +
    `Hottest cell ${counts.max}.`;

  const insightRows = body.utility
    .filter((r) => r.side === side && (cls === "semi-placeable" ? r.class === "placeable" || r.class === "smoke" : r.class === cls))
    .sort((a, b) => b.rounds_with - a.rounds_with)
    .slice(0, 10);
  const reachUnits = reach[cls];
  const timing = rawBody?.timing_stats?.[`${side}|${cls}`];
  const patchList = Object.entries(rawBody?.patches ?? {}).sort((a, b) => b[0].localeCompare(a[0]));
  const plantSites = side === "attacker" ? (rawBody?.plant_sites ?? []) : [];
  const metaShifts =
    rawBody && mapPatches.length >= 2
      ? metaShiftDeltas(rawBody, mapPatches[0], mapPatches[mapPatches.length - 1], lowSampleBelow).slice(0, 6)
      : [];

  return (
    <div className={`${styles.page} ${mirror ? styles.sky : ""}`}>
      <header className={styles.pageHead}>
        <h1 className={`display ${styles.h1}`}>
          {t.name} · {map} · {SIDE_LABEL[side]}
        </h1>
        <p className={`mono ${styles.lede}`}>
          {fmtInt(body.rounds[side])} complete {SIDE_LABEL[side].toLowerCase()} rounds on {map}
          {isPatched ? ` on patch ${activePatch}` : ""}.{" "}
          {excluded ? "1 Hz data is excluded: every count and interval below uses 5 Hz and unknown series only." : ""}
        </p>
        {mirror ? (
          <p className={styles.banner}>ARE WE PREDICTABLE?</p>
        ) : null}
      </header>

      {mapStrip}
      {toggles}
      {patchStrip}

      <div className={styles.split}>
        <section className={styles.mapPanel} aria-labelledby="map-heading">
          <div className={styles.mapHead}>
            <h2 id="map-heading" className="label">
              {effectiveEstimate ? "Estimated landing · ESTIMATE" : "Cast position · primary view"}
            </h2>
            <p className={`mono ${styles.tag}`}>
              {selectionLabel} · {counts.total} {effectiveEstimate ? "landings" : "casts"}
            </p>
          </div>

          <div className={styles.canvasWrap}>
            <Heatmap
              geo={geo}
              counts={counts}
              scale={scale}
              smooth={smooth}
              hatch={hatch}
              palette={colourBlind ? "cividis" : mirror ? "glacier" : "ember"}
              summary={summary}
              interactive
            />
          </div>

          <ScaleLegend
            scale={scale}
            hottest={counts.max}
            total={counts.total}
            cellsUsed={counts.cells.size}
            bin={bin}
            variant={colourBlind ? "cividis" : mirror ? "glacier" : "ember"}
          />

          <p className={`mono ${styles.caption}`}>
            Concentration: {fmtInt(counts.max)} of {fmtInt(counts.total)} {effectiveEstimate ? "landings" : "casts"} in one cell
            {counts.total > 0 ? ` (${pct(counts.max / counts.total)})` : ""}.{" "}
            {smooth ? "Smoothed for display only. Counts are unchanged." : ""}{" "}
            {hatch ? "Hatching: share of the cell's casts from 1 Hz series." : ""}
          </p>
          {effectiveEstimate ? (
            <p className={`mono ${styles.caption}`}>
              Estimate: landing points use an assumed reach, not measured data. Reach for {CLASS_LABEL[cls] ?? cls}:{" "}
              {reachUnits ? `${fmtInt(reachUnits)} units (assumed)` : "none, placeables are placed where cast"}.
            </p>
          ) : null}
          {plantSites.length > 0 ? (
            <p className={`mono ${styles.caption}`}>
              Attack plants:{" "}
              {plantSites
                .map((p) => `${siteNameForKey(geo, p.site)} ${p.plants} (${pct(p.share)} · win ${pct(p.win_rate)})`)
                .join(" · ")}
            </p>
          ) : null}
          {patchList.length > 0 ? (
            <p className={`mono ${styles.caption}`}>
              Patches on {map}:{" "}
              {patchList
                .map(([p, d]) => `${p} (${(d.rounds.attacker ?? 0) + (d.rounds.defender ?? 0)} rds)`)
                .join(" · ")}
            </p>
          ) : null}
          <p className={`mono ${styles.caption}`}>
            Sites labeled A / B / C per map. Data axes are mirrored (det = -1) vs. the in-game minimap; see Methodology.
          </p>
        </section>

        <aside className={styles.intel} aria-label="Evidence">
          <EvidenceMeter
            label={`Evidence · ${selectionLabel} · ${SIDE_LABEL[side]}`}
            count={row.count}
            of={row.of}
            unit={
              slug
                ? `rounds with at least one ${slug} cast`
                : player
                  ? `rounds with ${cls} cast by ${playerLabel(t, player)}`
                  : agent
                    ? `rounds with at least one ${cls} cast by ${agent}`
                    : `rounds with at least one ${cls} cast by any agent`
            }
            share={row.share}
            wilson={row.wilson}
            lowSampleBelow={lowSampleBelow}
            oneHz={row.oneHz}
            excluded={excluded}
            estimate={effectiveEstimate}
            notes={[
              `${fmtInt(row.casts)} casts in this selection, ${windowFilter === "all" ? "all windows" : windowFilter}.`,
              ...(timing
                ? [
                    `Cast timing (${CLASS_LABEL[cls] ?? cls}): median ${formatSeconds(timing.median)} (IQR ${formatSeconds(timing.p25)} to ${formatSeconds(timing.p75)}), ${pct(timing.pre_round_share)} pre-round.`,
                  ]
                : []),
              `Denominator ${row.of}: complete ${SIDE_LABEL[side].toLowerCase()} rounds on ${map}${excluded ? ", 5 Hz and unknown only" : ""}.`,
            ]}
          />

          <p className={`mono ${styles.caption}`}>
            <a href={`#/app/${teamId}/briefing`}>Ranked insights and counter-play for this team</a>
            {" · "}
            <a href={`#/app/${mirror ? teamId : "79"}/vs/${teamId}/${map}`}>Compare vs Cloud9</a>
          </p>
          <section aria-labelledby="time-heading" className={styles.intelBlock}>
            <h2 id="time-heading" className="label">
              Replay by window
            </h2>
            <WindowScrubber
              value={windowFilter}
              totals={totals}
              onChange={(w) => setQuery({ window: w === "all" ? null : w })}
              playing={playing}
              onTogglePlay={() => setQuery({ play: playing ? null : "1", window: playing ? windowFilter : "pre-round" })}
            />
          </section>

          <section aria-labelledby="rows-heading" className={styles.intelBlock}>
            <h2 id="rows-heading" className="label">
              Filters · {CLASS_LABEL[cls] ?? cls} on {SIDE_LABEL[side].toLowerCase()}
            </h2>
            <div className={styles.chips}>
              <ToggleChip pressed={agent === null} onPress={() => setQuery({ agent: null, ability: null, player: null })}>
                All agents
              </ToggleChip>
              {agents.map((a) => (
                <ToggleChip key={a} pressed={agent === a} onPress={() => setQuery({ agent: a, ability: null, player: null })}>
                  {a}
                </ToggleChip>
              ))}
            </div>
            <div className={styles.chips}>
              {classes.map((c) => (
                <ToggleChip
                  key={c}
                  pressed={cls === c}
                  icon={<Glyph name={classToGlyph(c)} size={13} />}
                  onPress={() => setQuery({ class: c, ability: null })}
                >
                  {CLASS_LABEL[c] ?? c}
                </ToggleChip>
              ))}
            </div>
            {slugs.length > 0 ? (
              <div className={styles.chips} role="group" aria-label="Specific ability">
                <ToggleChip pressed={slug === null} onPress={() => setQuery({ ability: null })}>
                  All abilities
                </ToggleChip>
                {slugs.map((s) => (
                  <ToggleChip
                    key={s}
                    pressed={slug === s}
                    icon={<Glyph name={classToGlyph(cls, s)} size={12} />}
                    onPress={() => setQuery({ ability: slug === s ? null : s, player: null })}
                  >
                    {s}
                  </ToggleChip>
                ))}
              </div>
            ) : null}
            {players.length > 0 ? (
              <div className={styles.chips} role="group" aria-label="Player">
                <ToggleChip pressed={player === null} onPress={() => setQuery({ player: null })}>
                  All players
                </ToggleChip>
                {players.map((pid) => (
                  <ToggleChip
                    key={pid}
                    pressed={player === pid}
                    onPress={() => setQuery({ player: player === pid ? null : pid, ability: null })}
                  >
                    {playerLabel(t, pid)}
                  </ToggleChip>
                ))}
              </div>
            ) : null}
            <ol className={styles.insights}>
              {insightRows.length === 0 ? (
                <li className="mono">No {cls} casts for this side on {map}.</li>
              ) : (
                insightRows.map((r) => (
                  <InsightRow
                    key={`${r.agent}-${r.class}`}
                    agent={r.agent}
                    cls={r.class}
                    count={r.rounds_with}
                    of={r.rounds_available}
                    share={r.share}
                    onShow={() => setQuery({ agent: r.agent, class: r.class, ability: null, player: null })}
                  />
                ))
              )}
            </ol>
            {metaShifts.length > 0 ? (
              <div className={styles.metaShiftBox}>
                <h3 className="label">
                  Meta-shift · {mapPatches[0]} vs {mapPatches[mapPatches.length - 1]}
                </h3>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th scope="col">Pattern</th>
                        <th scope="col">{mapPatches[0]}</th>
                        <th scope="col">{mapPatches[mapPatches.length - 1]}</th>
                        <th scope="col">Delta</th>
                      </tr>
                    </thead>
                    <tbody>
                      {metaShifts.map((m) => {
                        const pp = Math.round(m.deltaPp * 100);
                        return (
                          <tr key={`${m.side}-${m.label}`}>
                            <td className="mono">
                              {m.side === "attacker" ? "ATK" : "DEF"} · {m.label}
                            </td>
                            <td className="mono">
                              {m.baseCount}/{m.baseOf} ({pct(m.baseShare)})
                            </td>
                            <td className="mono">
                              {m.targetCount}/{m.targetOf} ({pct(m.targetShare)})
                            </td>
                            <td className="mono">
                              {pp >= 0 ? `+${pp}pp` : `${pp}pp`}
                              {m.lowSample ? " (low n)" : ""}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
