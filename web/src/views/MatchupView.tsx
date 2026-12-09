import { EvidenceMeter } from "../components/EvidenceMeter";
import { classToGlyph, Glyph } from "../components/Glyphs";
import { CAST_GRID, Heatmap } from "../components/Heatmap";
import { ScaleLegend } from "../components/ScaleLegend";
import { SideToggle, ToggleChip } from "../components/Chips";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import type { IndexFile, MapBody, MapGeo, Side, TeamFile } from "../lib/data";
import { fmtInt, pct, pctRange } from "../lib/format";
import { loadIndex, loadMapGeo, loadTeam } from "../lib/loader";
import { prefColourBlind, prefExcl1Hz, resolveBoolPref, setPrefColourBlind, setPrefExcl1Hz } from "../lib/prefs";
import {
  binSizeMetres,
  bodyFor,
  cellCounts,
  formatSeconds,
  mapsByRounds,
  rowView,
  SIDE_LABEL,
  siteNameForKey,
} from "../lib/selectors";
import { SELF_TEAMS } from "../lib/teams";
import { useAsync } from "../lib/useAsync";
import { navigate, setQuery, useRoute } from "../router";
import styles from "./Views.module.css";

interface MatchupViewProps {
  teamAId: string;
  teamBId: string;
  map: string;
}

const COMPARE_CLASSES = ["placeable", "recon", "smoke", "flash"] as const;

export default function MatchupView({ teamAId, teamBId, map }: MatchupViewProps) {
  const route = useRoute();
  const q = route.query;
  const sideA: Side = q.get("sideA") === "defender" ? "defender" : "attacker";
  const sideB: Side = q.get("sideB") === "attacker" ? "attacker" : "defender";
  const clsA = q.get("clsA") ?? "recon";
  const clsB = q.get("clsB") ?? "placeable";
  const excluded = resolveBoolPref(q.get("excl1hz"), prefExcl1Hz());
  const colourBlind = resolveBoolPref(q.get("cb"), prefColourBlind());

  const index = useAsync<IndexFile>(loadIndex, "index");
  const teamA = useAsync<TeamFile>(() => loadTeam(teamAId), `team:${teamAId}`);
  const teamB = useAsync<TeamFile>(() => loadTeam(teamBId), `team:${teamBId}`);
  const mapGeo = useAsync<MapGeo>(() => loadMapGeo(map), `map:${map}`);

  if (index.status === "loading" || teamA.status === "loading" || teamB.status === "loading" || mapGeo.status === "loading") {
    return <Skeleton lines={6} label="Loading matchup comparison" />;
  }
  if (index.status === "error") return <ErrorState title="Index is missing" message={index.message} />;
  if (teamA.status === "error") return <ErrorState title="Team A is not in the build" message={teamA.message} />;
  if (teamB.status === "error") return <ErrorState title="Team B is not in the build" message={teamB.message} />;
  if (mapGeo.status === "error") return <ErrorState title="Map geometry is missing" message={mapGeo.message} />;

  const a = teamA.data;
  const b = teamB.data;
  const geo = mapGeo.data;
  const mode = excluded ? "excl1hz" : "all";
  const bodyA = bodyFor(a, map, mode);
  const bodyB = bodyFor(b, map, mode);
  const lowSampleBelow = index.data.thresholds.low_sample_rounds;
  const sharedMaps = mapsByRounds(a).filter((m) => Boolean(b.maps[m]));
  const allMaps = sharedMaps.length > 0 ? sharedMaps : mapsByRounds(b);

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

  const teamsList = index.data.teams;

  const summaryPanel = (
    team: TeamFile,
    body: MapBody | null,
    side: Side,
    cls: string,
    slot: "A" | "B",
    isSelf: boolean,
  ) => {
    if (!body) {
      return (
        <section className={styles.mapPanel}>
          <h2 className="label">{team.name}</h2>
          <EmptyState title={`No rounds on ${map} in this rate mode`} />
        </section>
      );
    }
    const row = rowView(team, map, mode, side, null, cls, lowSampleBelow);
    const counts = cellCounts(body, "cast", side, null, cls, "all");
    const bin = binSizeMetres(geo, CAST_GRID);
    const ramp = colourBlind ? "cividis" : isSelf ? "glacier" : "ember";
    return (
      <section className={styles.mapPanel} aria-label={`${team.name} ${SIDE_LABEL[side]}`}>
        <div className={styles.mapHead}>
          <h2 className="label">
            {team.name} · {SIDE_LABEL[side]} · {cls}
          </h2>
          <p className={`mono ${styles.tag}`}>
            {fmtInt(counts.total)} casts · {fmtInt(body.rounds[side])} rounds
          </p>
        </div>
        <div className={styles.controls}>
          <SideToggle side={side} onChange={(s) => setQuery(slot === "A" ? { sideA: s } : { sideB: s })} />
          {COMPARE_CLASSES.map((c) => (
            <ToggleChip
              key={c}
              pressed={cls === c}
              icon={<Glyph name={classToGlyph(c)} size={12} />}
              onPress={() => setQuery(slot === "A" ? { clsA: c } : { clsB: c })}
            >
              {c}
            </ToggleChip>
          ))}
        </div>
        <div className={styles.canvasWrap}>
          <Heatmap
            geo={geo}
            counts={counts}
            scale="sqrt"
            smooth={false}
            palette={ramp}
            summary={`${team.name}, ${map}, ${SIDE_LABEL[side]}, ${cls}: ${counts.total} casts`}
            interactive
          />
        </div>
        <ScaleLegend scale="sqrt" hottest={counts.max} total={counts.total} cellsUsed={counts.cells.size} bin={bin} variant={ramp} />
        <EvidenceMeter
          label={`${team.name} · ${cls} · ${SIDE_LABEL[side]}`}
          count={row.count}
          of={row.of}
          unit={`rounds with at least one ${cls} cast`}
          share={row.share}
          wilson={row.wilson}
          lowSampleBelow={lowSampleBelow}
          oneHz={row.oneHz}
          excluded={excluded}
        />
      </section>
    );
  };

  const opA = bodyA?.operator.defender;
  const opB = bodyB?.operator.defender;
  const impA = bodyA?.operator_impact?.defender;
  const impB = bodyB?.operator_impact?.defender;
  const holdA = bodyA?.hold_mode["0-20s"];
  const holdB = bodyB?.hold_mode["0-20s"];
  const timingA = bodyA?.timing_stats?.[`${sideA}|${clsA}`];
  const timingB = bodyB?.timing_stats?.[`${sideB}|${clsB}`];
  const topPlantA = [...(bodyA?.plant_sites ?? [])].sort((x, y) => y.plants - x.plants)[0];
  const topPlantB = [...(bodyB?.plant_sites ?? [])].sort((x, y) => y.plants - x.plants)[0];

  const qs = q.toString() ? `?${q}` : "";

  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <h1 className={`display ${styles.h1}`}>
          {a.name} vs {b.name} · {map}
        </h1>
        <p className={`mono ${styles.lede}`}>
          Side-by-side map comparison on shared data. Defaults pair Team A attack setup against Team B defense setup.
        </p>
      </header>

      <div className={styles.controls} role="group" aria-label="Shared maps">
        {allMaps.map((m) => (
          <ToggleChip key={m} pressed={m === map} onPress={() => navigate(`#/app/${teamAId}/vs/${teamBId}/${m}${qs}`)}>
            {m}
          </ToggleChip>
        ))}
      </div>

      <div className={styles.controls}>
        <label className={styles.selectLabel}>
          <span className="label">Team A</span>
          <select
            className={`mono ${styles.select}`}
            value={teamAId}
            onChange={(e) => navigate(`#/app/${e.target.value}/vs/${teamBId}/${map}${qs}`)}
          >
            {teamsList.map((t) => (
              <option key={t.team_id} value={t.team_id}>
                {t.name} ({t.rounds} rds)
              </option>
            ))}
          </select>
        </label>
        <label className={styles.selectLabel}>
          <span className="label">Team B</span>
          <select
            className={`mono ${styles.select}`}
            value={teamBId}
            onChange={(e) => navigate(`#/app/${teamAId}/vs/${e.target.value}/${map}${qs}`)}
          >
            {teamsList.map((t) => (
              <option key={t.team_id} value={t.team_id}>
                {t.name} ({t.rounds} rds)
              </option>
            ))}
          </select>
        </label>
        <ToggleChip pressed={excluded} onPress={toggleExcl}>
          Exclude 1 Hz data
        </ToggleChip>
        <ToggleChip pressed={colourBlind} onPress={toggleCb}>
          Colour-blind ramp
        </ToggleChip>
        <a className={`mono ${styles.openLink}`} href={`#/print/${teamAId}/vs/${teamBId}`}>
          Print matchup dossier
        </a>
      </div>

      <div className={styles.matchupGrid}>
        {summaryPanel(a, bodyA, sideA, clsA, "A", SELF_TEAMS.includes(teamAId))}
        {summaryPanel(b, bodyB, sideB, clsB, "B", SELF_TEAMS.includes(teamBId))}
      </div>

      <section className={styles.block} aria-labelledby="delta-heading">
        <h2 id="delta-heading" className="label">
          Head-to-head metrics · {map}
        </h2>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className="mono">Every metric shows raw counts and denominators from the export.</caption>
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col">{a.name}</th>
                <th scope="col">{b.name}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Complete rounds (Atk / Def)</th>
                <td className="mono">{bodyA ? `${bodyA.rounds.attacker} / ${bodyA.rounds.defender}` : "n/a"}</td>
                <td className="mono">{bodyB ? `${bodyB.rounds.attacker} / ${bodyB.rounds.defender}` : "n/a"}</td>
              </tr>
              <tr>
                <th scope="row">Defense Operator buy rate</th>
                <td className="mono">
                  {opA ? `${opA.bought} / ${opA.rounds} (${pct(opA.buy_rate)}, CI ${pctRange(opA.wilson)})` : "0 rounds"}
                </td>
                <td className="mono">
                  {opB ? `${opB.bought} / ${opB.rounds} (${pct(opB.buy_rate)}, CI ${pctRange(opB.wilson)})` : "0 rounds"}
                </td>
              </tr>
              <tr>
                <th scope="row">Defense Op win rate (with vs without)</th>
                <td className="mono">
                  {impA ? `${pct(impA.with_op_win_rate)} (n=${impA.with_op_rounds}) vs ${pct(impA.without_op_win_rate)}` : "n/a"}
                </td>
                <td className="mono">
                  {impB ? `${pct(impB.with_op_win_rate)} (n=${impB.with_op_rounds}) vs ${pct(impB.without_op_win_rate)}` : "n/a"}
                </td>
              </tr>
              <tr>
                <th scope="row">0-20s Defender Op forward hold</th>
                <td className="mono">
                  {holdA && holdA.samples > 0 ? `${holdA.forward} / ${holdA.samples} samples (${pct(holdA.share_forward)})` : "n/a"}
                </td>
                <td className="mono">
                  {holdB && holdB.samples > 0 ? `${holdB.forward} / ${holdB.samples} samples (${pct(holdB.share_forward)})` : "n/a"}
                </td>
              </tr>
              <tr>
                <th scope="row">Selected utility median cast time</th>
                <td className="mono">
                  {timingA ? `${formatSeconds(timingA.median)} (${pct(timingA.pre_round_share)} pre-round)` : "n/a"}
                </td>
                <td className="mono">
                  {timingB ? `${formatSeconds(timingB.median)} (${pct(timingB.pre_round_share)} pre-round)` : "n/a"}
                </td>
              </tr>
              <tr>
                <th scope="row">Top attack plant site</th>
                <td className="mono">
                  {topPlantA
                    ? `${siteNameForKey(geo, topPlantA.site)} · ${topPlantA.plants} (${pct(topPlantA.share)}, win ${pct(topPlantA.win_rate)})`
                    : "n/a"}
                </td>
                <td className="mono">
                  {topPlantB
                    ? `${siteNameForKey(geo, topPlantB.site)} · ${topPlantB.plants} (${pct(topPlantB.share)}, win ${pct(topPlantB.win_rate)})`
                    : "n/a"}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
