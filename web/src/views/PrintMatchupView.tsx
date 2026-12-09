import { useMemo } from "react";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import type { IndexFile, MapsFile, TeamFile } from "../lib/data";
import { dateRange, fmtInt, pct, pctRange } from "../lib/format";
import { generateInsights } from "../lib/insights";
import { loadIndex, loadMapsMeta, loadTeam } from "../lib/loader";
import { mapsByRounds, playerLabel, playerSignatureHabits, siteNameForKey } from "../lib/selectors";
import { useAsync } from "../lib/useAsync";
import styles from "./Views.module.css";

interface PrintMatchupViewProps {
  teamAId: string;
  teamBId: string;
}

/** One-page A4 landscape Cloud9-vs-Opponent pre-match scouting dossier. */
export default function PrintMatchupView({ teamAId, teamBId }: PrintMatchupViewProps) {
  const teamA = useAsync<TeamFile>(() => loadTeam(teamAId), `team:${teamAId}`);
  const teamB = useAsync<TeamFile>(() => loadTeam(teamBId), `team:${teamBId}`);
  const maps = useAsync<MapsFile>(loadMapsMeta, "maps_meta");
  const index = useAsync<IndexFile>(loadIndex, "index");

  const threshold = index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8;

  const counterOptions = useMemo(() => {
    if (teamB.status !== "ready" || maps.status !== "ready") return [];
    const all = generateInsights(teamB.data, maps.data, threshold).filter((i) => !i.lowSample && i.option);
    const picked: typeof all = [];
    const seenKinds = new Set<string>();
    for (const item of all) {
      if (!seenKinds.has(item.kind)) {
        seenKinds.add(item.kind);
        picked.push(item);
        if (picked.length >= 5) return picked;
      }
    }
    for (const item of all) {
      if (!picked.includes(item)) {
        picked.push(item);
        if (picked.length >= 5) break;
      }
    }
    return picked;
  }, [teamB, maps, threshold]);

  if (teamA.status === "loading" || teamB.status === "loading" || maps.status === "loading") {
    return <Skeleton lines={6} label="Loading matchup dossier" />;
  }
  if (teamA.status === "error") return <ErrorState title="Team A unavailable" message={teamA.message} />;
  if (teamB.status === "error") return <ErrorState title="Team B unavailable" message={teamB.message} />;
  if (maps.status === "error") return <ErrorState title="Map metadata unavailable" message={maps.message} />;

  const a = teamA.data;
  const b = teamB.data;
  const sharedMaps = mapsByRounds(b).filter((m) => Boolean(a.maps[m]));
  const focusMaps = sharedMaps.length > 0 ? sharedMaps : mapsByRounds(b);
  const firstMap = focusMaps[0] ?? "lotus";

  const sharedRows = focusMaps.slice(0, 6).map((m) => {
    const ba = a.maps[m];
    const bb = b.maps[m];
    const geo = maps.data[m];
    const opA = ba?.operator.defender;
    const opB = bb?.operator.defender;
    const holdA = ba?.hold_mode["0-20s"];
    const holdB = bb?.hold_mode["0-20s"];
    const topPlantB = [...(bb?.plant_sites ?? [])].sort((x, y) => y.plants - x.plants)[0];
    return {
      map: m,
      roundsA: ba ? `${ba.rounds.attacker}/${ba.rounds.defender}` : "0/0",
      roundsB: bb ? `${bb.rounds.attacker}/${bb.rounds.defender}` : "0/0",
      opRateA: opA && opA.rounds > 0 ? `${opA.bought}/${opA.rounds} (${pct(opA.buy_rate)})` : "0",
      opRateB: opB && opB.rounds > 0 ? `${opB.bought}/${opB.rounds} (${pct(opB.buy_rate)})` : "0",
      fwdDelta: `${holdA && holdA.samples > 0 ? pct(holdA.share_forward) : "n/a"} vs ${holdB && holdB.samples > 0 ? pct(holdB.share_forward) : "n/a"}`,
      topSiteB: topPlantB ? `${siteNameForKey(geo, topPlantB.site)} (${pct(topPlantB.share)})` : "n/a",
    };
  });

  const opHoldersB: {
    map: string;
    handle: string;
    agent: string;
    roundsHeld: number;
    bought: number;
    rounds: number;
    pickup: string;
  }[] = [];
  for (const m of focusMaps) {
    const bb = b.maps[m];
    const op = bb?.operator.defender;
    if (!op || op.rounds < threshold || op.bought <= 0 || op.holders.length === 0) continue;
    const topH = op.holders[0];
    const topPick = op.handoff_targets?.[0];
    opHoldersB.push({
      map: m,
      handle: playerLabel(b, topH.player),
      agent: topH.agent,
      roundsHeld: topH.rounds,
      bought: op.bought,
      rounds: op.rounds,
      pickup: topPick ? `${playerLabel(b, topPick.player)} (${topPick.count})` : "none",
    });
  }

  const playerHabitsB = playerSignatureHabits(b, "all", threshold)
    .filter((h) => focusMaps.includes(h.map))
    .slice(0, 6);

  return (
    <div className={styles.print}>
      <header className={styles.printHead}>
        <div>
          <h1 className={`display ${styles.printTitle}`}>
            {a.name} vs {b.name} · Matchup Dossier
          </h1>
          <p className="mono">
            {a.name}: {a.coverage.series} series · {fmtInt(a.coverage.rounds)} rounds ({dateRange(a.coverage.started_min, a.coverage.started_max)}) · 1 Hz{" "}
            {pct(a.coverage.low_rate_share)}
            {" | "}
            {b.name}: {b.coverage.series} series · {fmtInt(b.coverage.rounds)} rounds ({dateRange(b.coverage.started_min, b.coverage.started_max)}) · 1 Hz{" "}
            {pct(b.coverage.low_rate_share)}
          </p>
        </div>
        <div className={`${styles.printActions} ${styles.noPrint}`}>
          <button type="button" className={`mono ${styles.printButton}`} onClick={() => window.print()}>
            Print / Save A4 PDF
          </button>
          <a className={`mono ${styles.printLink}`} href={`#/app/${teamAId}/vs/${teamBId}/${firstMap}`}>
            Back to matchup view
          </a>
        </div>
      </header>

      <div className={styles.printGrid}>
        <section>
          <h2 className="label">
            Shared Map Deltas ({sharedMaps.length > 0 ? `${sharedMaps.length} shared` : "opponent pool"})
          </h2>
          {sharedRows.length > 0 ? (
            <div className={styles.tableWrap} role="region" tabIndex={0} aria-label="Shared map deltas">
              <table className={styles.table}>
                <caption className="mono">
                  Attack/Defense rounds, Defense Operator buy rate, 0-20s Op forward share, and {b.name} top plant site.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Map</th>
                    <th scope="col">{a.name} Rds</th>
                    <th scope="col">{b.name} Rds</th>
                    <th scope="col">Def Op ({a.name} vs {b.name})</th>
                    <th scope="col">0-20s Fwd</th>
                    <th scope="col">{b.name} Top Plant</th>
                  </tr>
                </thead>
                <tbody>
                  {sharedRows.map((r) => (
                    <tr key={r.map}>
                      <td className="mono">{r.map}</td>
                      <td className="mono">{r.roundsA}</td>
                      <td className="mono">{r.roundsB}</td>
                      <td className="mono">
                        {r.opRateA} vs {r.opRateB}
                      </td>
                      <td className="mono">{r.fwdDelta}</td>
                      <td className="mono">{r.topSiteB}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No shared maps in this build" />
          )}

          <div className={styles.printSub}>
            <h2 className="label">{b.name} Player Signature Habits</h2>
            {playerHabitsB.length > 0 ? (
              <ul className={styles.printList}>
                {playerHabitsB.map((h) => (
                  <li key={`${h.map}-${h.side}-${h.player}-${h.agent}-${h.cls}`} className="mono">
                    <strong>
                      {h.handle} ({h.agent})
                    </strong>{" "}
                    on {h.map} {h.side === "attacker" ? "atk" : "def"}: {h.cls} in {h.roundsWith}/{h.roundsAvailable} (
                    {pct(h.share)}, CI {pctRange(h.wilson)})
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mono">No player utility habits clear the sample threshold.</p>
            )}
          </div>
        </section>

        <section>
          <h2 className="label">{b.name} Operator Holders (Handles)</h2>
          {opHoldersB.length > 0 ? (
            <div className={styles.tableWrap} role="region" tabIndex={0} aria-label="Opponent Operator holders">
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Map</th>
                    <th scope="col">Holder</th>
                    <th scope="col">Agent</th>
                    <th scope="col">Held / Def Rds</th>
                    <th scope="col">Mid-Round Pickup</th>
                  </tr>
                </thead>
                <tbody>
                  {opHoldersB.slice(0, 6).map((h) => (
                    <tr key={`${h.map}-${h.handle}`}>
                      <td className="mono">{h.map}</td>
                      <td className="mono">{h.handle}</td>
                      <td className="mono">{h.agent}</td>
                      <td className="mono">
                        {h.roundsHeld}/{h.rounds} ({pct(h.bought / h.rounds)} team buy)
                      </td>
                      <td className="mono">{h.pickup}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mono">No defense Operator buys above sample threshold ({threshold} rounds).</p>
          )}

          <div className={styles.printSub}>
            <h2 className="label">Top Counter-Play Options vs {b.name}</h2>
            {counterOptions.length > 0 ? (
              <ul className={styles.printList}>
                {counterOptions.map((item) => (
                  <li key={item.id} className="mono">
                    <strong>
                      {item.map} ({item.side}):
                    </strong>{" "}
                    {item.headline} ({pct(item.share)}, CI {pctRange(item.wilson)}) — <em>{item.option}</em>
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
          Data coordinates (u, v) are mirrored (det = -1) vs. the in-game minimap; site callouts A/B/C are verified per
          map.
        </p>
      </footer>
    </div>
  );
}
