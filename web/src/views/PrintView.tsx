import { EmptyState, ErrorState, Skeleton } from "../components/States";
import type { IndexFile, TeamFile, UtilityRow } from "../lib/data";
import { dateRange, fmtInt, pctRange, pct } from "../lib/format";
import { loadIndex, loadTeam } from "../lib/loader";
import { useAsync } from "../lib/useAsync";
import { wilsonInterval } from "../lib/stats";
import styles from "./Views.module.css";

/** One-page report, A4 landscape. The print stylesheet inverts the palette and keeps every flag. */
export default function PrintView({ teamId }: { teamId: string }) {
  const team = useAsync<TeamFile>(() => loadTeam(teamId), `team:${teamId}`);
  const index = useAsync<IndexFile>(loadIndex, "index");
  if (team.status === "loading") return <Skeleton lines={5} label="Loading report" />;
  if (team.status === "error") return <ErrorState title="Report unavailable" message={team.message} />;
  const t = team.data;
  const c = t.coverage;
  const rows: { map: string; row: UtilityRow; oneHz: number }[] = [];
  for (const [map, body] of Object.entries(t.maps)) {
    const one = t.by_rate["1hz"].maps[map];
    for (const row of body.utility) {
      if (row.class !== "placeable" || row.rounds_available < 8) continue;
      rows.push({ map, row, oneHz: one?.utility.find((r) => r.side === row.side && r.agent === row.agent && r.class === row.class)?.rounds_with ?? 0 });
    }
  }
  rows.sort((a, b) => b.row.share - a.row.share);
  const top = rows.slice(0, 8);
  const threshold = index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8;

  return (
    <div className={styles.print}>
      <header className={styles.printHead}>
        <div>
          <h1 className={`display ${styles.printTitle}`}>{t.name}</h1>
          <p className="mono">
            {c.series} series · {fmtInt(c.rounds)} rounds · {dateRange(c.started_min, c.started_max)} · patches{" "}
            {c.patches.join(", ")}
          </p>
        </div>
        <p className="mono">
          1 Hz: {pct(c.low_rate_share)} of casts ({fmtInt(c.casts_by_rate["1hz"])} of {fmtInt(c.casts)}) for the team.
          The 1 Hz rounds column shows each row&apos;s share from 1 Hz series.
        </p>
      </header>

      <div className={styles.tableWrap} role="region" tabIndex={0} aria-label="Scrollable table">
      <table className={styles.table}>
        <caption className="mono">
          Placeable utility, highest share first. Pattern rounds, denominator, 95% Wilson interval, 1 Hz rounds.
        </caption>
        <thead>
          <tr>
            <th scope="col">Map</th>
            <th scope="col">Side</th>
            <th scope="col">Agent</th>
            <th scope="col">Rounds</th>
            <th scope="col">Share</th>
            <th scope="col">95% CI</th>
            <th scope="col">1 Hz rounds</th>
            <th scope="col">Flag</th>
          </tr>
        </thead>
        <tbody>
          {top.map(({ map, row, oneHz }) => (
            <tr key={`${map}-${row.side}-${row.agent}`}>
              <td className="mono">{map}</td>
              <td className="mono">{row.side}</td>
              <td className="mono">{row.agent}</td>
              <td className="mono">
                {row.rounds_with} / {row.rounds_available}
              </td>
              <td className="mono">{pct(row.share)}</td>
              <td className="mono">{pctRange(wilsonInterval(row.rounds_with, row.rounds_available))}</td>
              <td className="mono">{oneHz}</td>
              <td className="mono">{row.rounds_available < threshold ? "Low sample" : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {top.length === 0 ? <EmptyState title="No placeable rows reach the sample threshold" /> : null}

      <footer className={styles.printFoot}>
        <p>
          Built for the Cloud9 x JetBrains Sky&apos;s The Limit Hackathon 2026. Match data provided by GRID. VALORANT and
          League of Legends are trademarks of Riot Games, Inc. This project is not endorsed by Riot Games.
        </p>
        <p>Orientation: data axes, not checked against the in-game minimap. Sites are numbered by plant count.</p>
      </footer>
    </div>
  );
}

