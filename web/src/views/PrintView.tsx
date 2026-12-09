import { useMemo } from "react";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import type { IndexFile, MapsFile, TeamFile, UtilityRow } from "../lib/data";
import { dateRange, fmtInt, pct, pctRange } from "../lib/format";
import { generateInsights } from "../lib/insights";
import { loadIndex, loadMapsMeta, loadTeam } from "../lib/loader";
import { playerLabel, siteNameForKey } from "../lib/selectors";
import { wilsonInterval } from "../lib/stats";
import { useAsync } from "../lib/useAsync";
import styles from "./Views.module.css";

/** One-page coach match dossier, A4 landscape. Light print stylesheet with full denominators and flags. */
export default function PrintView({ teamId }: { teamId: string }) {
  const team = useAsync<TeamFile>(() => loadTeam(teamId), `team:${teamId}`);
  const maps = useAsync<MapsFile>(loadMapsMeta, "maps_meta");
  const index = useAsync<IndexFile>(loadIndex, "index");

  const threshold = index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8;
  const counterOptions = useMemo(() => {
    if (team.status !== "ready" || maps.status !== "ready") return [];
    return generateInsights(team.data, maps.data, threshold)
      .filter((i) => !i.lowSample && i.option)
      .slice(0, 4);
  }, [team, maps, threshold]);

  if (team.status === "loading" || maps.status === "loading") return <Skeleton lines={5} label="Loading dossier" />;
  if (team.status === "error") return <ErrorState title="Report unavailable" message={team.message} />;
  if (maps.status === "error") return <ErrorState title="Map metadata unavailable" message={maps.message} />;

  const t = team.data;
  const c = t.coverage;
  const rows: { map: string; row: UtilityRow; oneHz: number }[] = [];
  const opRows: {
    map: string;
    bought: number;
    rounds: number;
    buyRate: number;
    holder: string;
    forwardShare: number | null;
    winRate: number | null;
  }[] = [];
  const plantRows: { map: string; summary: string }[] = [];

  for (const [map, body] of Object.entries(t.maps)) {
    const one = t.by_rate["1hz"].maps[map];
    for (const row of body.utility) {
      if ((row.class !== "placeable" && row.class !== "recon") || row.rounds_available < threshold) continue;
      rows.push({
        map,
        row,
        oneHz: one?.utility.find((r) => r.side === row.side && r.agent === row.agent && r.class === row.class)?.rounds_with ?? 0,
      });
    }
    const op = body.operator.defender;
    if (op && op.rounds >= threshold && op.bought > 0) {
      const topH = op.holders[0];
      const holdEarly = body.hold_mode["0-20s"];
      const imp = body.operator_impact?.defender;
      opRows.push({
        map,
        bought: op.bought,
        rounds: op.rounds,
        buyRate: op.buy_rate,
        holder: topH ? `${playerLabel(t, topH.player)} (${topH.agent})` : "n/a",
        forwardShare: holdEarly?.share_forward ?? null,
        winRate: imp?.with_op_win_rate ?? null,
      });
    }
    if (body.plant_sites && body.plant_sites.length > 0) {
      const geo = maps.data[map];
      plantRows.push({
        map,
        summary: body.plant_sites
          .map((p) => `${siteNameForKey(geo, p.site)}: ${p.plants} (${pct(p.share)})`)
          .join(" · "),
      });
    }
  }
  rows.sort((a, b) => b.row.share - a.row.share);
  opRows.sort((a, b) => b.buyRate - a.buyRate);
  const top = rows.slice(0, 8);
  const topOps = opRows.slice(0, 5);
  const topPlants = plantRows.slice(0, 4);

  return (
    <div className={styles.print}>
      <header className={styles.printHead}>
        <div>
          <h1 className={`display ${styles.printTitle}`}>{t.name} · Scouting Dossier</h1>
          <p className="mono">
            {c.series} series · {fmtInt(c.rounds)} rounds · {dateRange(c.started_min, c.started_max)} · patches{" "}
            {c.patches.join(", ")}
          </p>
        </div>
        <p className="mono">
          1 Hz: {pct(c.low_rate_share)} of casts ({fmtInt(c.casts_by_rate["1hz"])} of {fmtInt(c.casts)}) for the team.
        </p>
      </header>

      <div className={styles.printGrid}>
        <section>
          <h2 className="label">Top Placeable &amp; Recon Setups</h2>
          <div className={styles.tableWrap} role="region" tabIndex={0} aria-label="Utility table">
            <table className={styles.table}>
              <caption className="mono">Highest share first (n &gt;= {threshold} rounds).</caption>
              <thead>
                <tr>
                  <th scope="col">Map</th>
                  <th scope="col">Side</th>
                  <th scope="col">Agent · Class</th>
                  <th scope="col">Rounds</th>
                  <th scope="col">Share (95% CI)</th>
                  <th scope="col">1 Hz</th>
                </tr>
              </thead>
              <tbody>
                {top.map(({ map, row, oneHz }) => (
                  <tr key={`${map}-${row.side}-${row.agent}-${row.class}`}>
                    <td className="mono">{map}</td>
                    <td className="mono">{row.side}</td>
                    <td className="mono">
                      {row.agent} · {row.class}
                    </td>
                    <td className="mono">
                      {row.rounds_with} / {row.rounds_available}
                    </td>
                    <td className="mono">
                      {pct(row.share)} ({pctRange(wilsonInterval(row.rounds_with, row.rounds_available))})
                    </td>
                    <td className="mono">{oneHz}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {top.length === 0 ? <EmptyState title="No setup rows reach the sample threshold" /> : null}

          {topPlants.length > 0 ? (
            <div className={styles.printSub}>
              <h2 className="label">Attack Plant Distribution</h2>
              <ul className={styles.printList}>
                {topPlants.map((p) => (
                  <li key={p.map} className="mono">
                    <strong>{p.map}:</strong> {p.summary}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        <section>
          <h2 className="label">Defense Operator Profile</h2>
          {topOps.length > 0 ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Map</th>
                    <th scope="col">Bought</th>
                    <th scope="col">Main Holder</th>
                    <th scope="col">0-20s Fwd</th>
                    <th scope="col">Op Win</th>
                  </tr>
                </thead>
                <tbody>
                  {topOps.map((op) => (
                    <tr key={op.map}>
                      <td className="mono">{op.map}</td>
                      <td className="mono">
                        {op.bought}/{op.rounds} ({pct(op.buyRate)})
                      </td>
                      <td className="mono">{op.holder}</td>
                      <td className="mono">{pct(op.forwardShare)}</td>
                      <td className="mono">{pct(op.winRate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mono">No defense Operator buys above sample threshold.</p>
          )}

          <div className={styles.printSub}>
            <h2 className="label">Counter-Play Options to Test</h2>
            {counterOptions.length > 0 ? (
              <ul className={styles.printList}>
                {counterOptions.map((item) => (
                  <li key={item.id} className="mono">
                    <strong>
                      {item.map} ({item.side}):
                    </strong>{" "}
                    {item.headline} — <em>{item.option}</em>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mono">No counter-play options reach the sample threshold.</p>
            )}
          </div>
        </section>
      </div>

      <footer className={styles.printFoot}>
        <p>
          Built for the Cloud9 x JetBrains Sky&apos;s The Limit Hackathon 2026. Match data provided by GRID. VALORANT and
          League of Legends are trademarks of Riot Games, Inc. This project is not endorsed by Riot Games.
        </p>
        <p>
          Data coordinates (u, v) are mirrored (det = -1) vs. the in-game minimap; site callouts A / B / C are verified
          per map.
        </p>
      </footer>
    </div>
  );
}

