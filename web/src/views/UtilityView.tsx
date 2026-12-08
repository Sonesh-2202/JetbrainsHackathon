import { useEffect, useState } from "react";
import { EvidenceMeter } from "../components/EvidenceMeter";
import { Heatmap, type Scale } from "../components/Heatmap";
import { HitMarker } from "../components/HitMarker";
import { ScaleLegend } from "../components/ScaleLegend";
import { SideToggle, ToggleChip, WindowScrubber } from "../components/Chips";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import type { MapBody, Side, TeamFile } from "../lib/data";
import { fmtInt, pct } from "../lib/format";
import { loadIndex, loadMapGeo, loadTeam } from "../lib/loader";
import {
  agentsFor,
  binSizeMetres,
  bodyFor,
  cellCounts,
  classesFor,
  mapsByRounds,
  oneHzCellShare,
  rowView,
  SIDE_LABEL,
  WINDOWS,
  type WindowFilter,
  windowTotals,
} from "../lib/selectors";
import { useAsync } from "../lib/useAsync";
import { navigate, parseHash, setQuery, useRoute } from "../router";
import { CAST_GRID } from "../components/Heatmap";
import type { IndexFile, MapGeo } from "../lib/data";
import styles from "./Views.module.css";

interface UtilityViewProps {
  teamId: string;
  /** The map to show. Null means the team's most-played map. */
  map: string | null;
  mirror?: boolean;
}

const CLASS_LABEL: Record<string, string> = {
  placeable: "Placeable",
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
  const windowParam = q.get("window");
  const windowFilter: WindowFilter = (WINDOWS as readonly string[]).includes(windowParam ?? "")
    ? (windowParam as WindowFilter)
    : "all";
  const excluded = q.get("excl1hz") === "1";
  const scale: Scale = q.get("scale") === "linear" ? "linear" : "sqrt";
  const smooth = q.get("smooth") === "1";
  const hatchOn = q.get("hatch") === "1";
  const estimate = q.get("view") === "estimate";
  const colourBlind = q.get("cb") === "1";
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
  const body = bodyFor(t, map, mode) as MapBody | null;
  const lowSampleBelow = index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8;
  const reach = index.status === "ready" ? index.data.thresholds.landing_reach_units : {};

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
      <SideToggle side={side} onChange={(s) => setQuery({ side: s })} />
      <ToggleChip pressed={excluded} onPress={() => setQuery({ excl1hz: excluded ? null : "1" })}>
        Exclude 1 Hz data
      </ToggleChip>
      <ToggleChip pressed={estimate} onPress={() => setQuery({ view: estimate ? null : "estimate" })}>
        Estimated landing (ESTIMATE)
      </ToggleChip>
      <ToggleChip pressed={scale === "linear"} onPress={() => setQuery({ scale: scale === "linear" ? null : "linear" })}>
        Linear scale
      </ToggleChip>
      <ToggleChip pressed={smooth} onPress={() => setQuery({ smooth: smooth ? null : "1" })}>
        Smoothed display
      </ToggleChip>
      <ToggleChip pressed={colourBlind} onPress={() => setQuery({ cb: colourBlind ? null : "1" })}>
        Colour-blind ramp
      </ToggleChip>
      <ToggleChip pressed={hatchOn} onPress={() => setQuery({ hatch: hatchOn ? null : "1" })} disabled={excluded || estimate}>
        1 Hz hatching layer
      </ToggleChip>
    </div>
  );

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
        {mapStrip}
      {toggles}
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
  const classes = classesFor(body, side);
  const agent = agentParam !== "all" && agents.includes(agentParam) ? agentParam : null;
  const cls = classes.includes(clsParam) ? clsParam : (classes[0] ?? "placeable");
  const row = rowView(t, map, mode, side, agent, cls, lowSampleBelow);
  const counts = cellCounts(body, estimate ? "landing" : "cast", side, agent, cls, windowFilter);
  const hatch = hatchOn && !excluded && !estimate ? oneHzCellShare(t, map, side, agent, cls, windowFilter) : null;
  const totals = windowTotals(body, side, agent, cls);
  const bin = binSizeMetres(geo, CAST_GRID);
  const agentLabel = agent ? agent.toUpperCase() : "ALL AGENTS";
  const selectionLabel = `${agentLabel} · ${CLASS_LABEL[cls] ?? cls}`;
  const winLabel = windowFilter === "all" ? "all windows" : windowFilter;
  const summary =
    `${t.name}, ${map}, ${SIDE_LABEL[side]}, ${selectionLabel}, ${winLabel}: ` +
    `${counts.total} ${estimate ? "estimated landings" : "casts"} in ${counts.cells.size} of 576 cells. ` +
    `Hottest cell ${counts.max}.`;

  const insightRows = body.utility
    .filter((r) => r.side === side && r.class === cls)
    .sort((a, b) => b.rounds_with - a.rounds_with)
    .slice(0, 10);
  const reachUnits = reach[cls];

  return (
    <div className={`${styles.page} ${mirror ? styles.sky : ""}`}>
      <header className={styles.pageHead}>
        <h1 className={`display ${styles.h1}`}>
          {t.name} · {map} · {SIDE_LABEL[side]}
        </h1>
        <p className={`mono ${styles.lede}`}>
          {fmtInt(body.rounds[side])} complete {SIDE_LABEL[side].toLowerCase()} rounds on {map}.{" "}
          {excluded ? "1 Hz data is excluded: every count and interval below uses 5 Hz and unknown series only." : ""}
        </p>
        {mirror ? (
          <p className={styles.banner}>ARE WE PREDICTABLE?</p>
        ) : null}
      </header>

      {mapStrip}
      {toggles}

      <div className={styles.split}>
        <section className={styles.mapPanel} aria-labelledby="map-heading">
          <div className={styles.mapHead}>
            <h2 id="map-heading" className="label">
              {estimate ? "Estimated landing · ESTIMATE" : "Cast position · primary view"}
            </h2>
            <p className={`mono ${styles.tag}`}>
              {selectionLabel} · {counts.total} {estimate ? "landings" : "casts"}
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
            Concentration: {fmtInt(counts.max)} of {fmtInt(counts.total)} {estimate ? "landings" : "casts"} in one cell
            {counts.total > 0 ? ` (${pct(counts.max / counts.total)})` : ""}.{" "}
            {smooth ? "Smoothed for display only. Counts are unchanged." : ""}{" "}
            {hatch ? "Hatching: share of the cell's casts from 1 Hz series." : ""}
          </p>
          {estimate ? (
            <p className={`mono ${styles.caption}`}>
              Estimate: landing points use an assumed reach, not measured data. Reach for {CLASS_LABEL[cls] ?? cls}:{" "}
              {reachUnits ? `${fmtInt(reachUnits)} units (assumed)` : "none, placeables are placed where cast"}.
            </p>
          ) : null}
          <p className={`mono ${styles.caption}`}>
            SITE 1 to {geo.sites.length} are numbered by plant count. Orientation: data axes, not checked against the
            in-game minimap.
          </p>
        </section>

        <aside className={styles.intel} aria-label="Evidence">
          <EvidenceMeter
            label={`Evidence · ${selectionLabel} · ${SIDE_LABEL[side]}`}
            count={row.count}
            of={row.of}
            unit={
              agent
                ? `rounds with at least one ${cls} cast by ${agent}`
                : `rounds with at least one ${cls} cast by any agent`
            }
            share={row.share}
            wilson={row.wilson}
            lowSampleBelow={lowSampleBelow}
            oneHz={row.oneHz}
            excluded={excluded}
            estimate={estimate}
            notes={[
              `${fmtInt(row.casts)} casts in this selection, ${windowFilter === "all" ? "all windows" : windowFilter}.`,
              `Denominator ${row.of}: complete ${SIDE_LABEL[side].toLowerCase()} rounds on ${map}${excluded ? ", 5 Hz and unknown only" : ""}.`,
            ]}
          />

          <p className={`mono ${styles.caption}`}>
            <a href={`#/app/${teamId}/briefing`}>Ranked insights and counter-play for this team</a>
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
              Agents with {CLASS_LABEL[cls] ?? cls} on {SIDE_LABEL[side].toLowerCase()}
            </h2>
            <div className={styles.chips}>
              <ToggleChip pressed={agent === null} onPress={() => setQuery({ agent: null })}>
                All agents
              </ToggleChip>
              {agents.map((a) => (
                <ToggleChip key={a} pressed={agent === a} onPress={() => setQuery({ agent: a })}>
                  {a}
                </ToggleChip>
              ))}
            </div>
            <div className={styles.chips}>
              {classes.map((c) => (
                <ToggleChip key={c} pressed={cls === c} onPress={() => setQuery({ class: c })}>
                  {CLASS_LABEL[c] ?? c}
                </ToggleChip>
              ))}
            </div>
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
                    onShow={() => setQuery({ agent: r.agent, class: r.class })}
                  />
                ))
              )}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
