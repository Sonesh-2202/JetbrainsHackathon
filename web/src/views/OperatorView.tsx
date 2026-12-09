import { EvidenceMeter } from "../components/EvidenceMeter";
import { Glyph } from "../components/Glyphs";
import { CAST_GRID, Heatmap } from "../components/Heatmap";
import { ScaleLegend } from "../components/ScaleLegend";
import { SideToggle, ToggleChip } from "../components/Chips";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import { countCells } from "../lib/casts";
import type { IndexFile, MapGeo, Side, TeamFile } from "../lib/data";
import { fmtInt, pct, pctRange } from "../lib/format";
import { loadIndex, loadMapGeo, loadTeam } from "../lib/loader";
import { prefColourBlind, prefExcl1Hz, resolveBoolPref, setPrefColourBlind, setPrefExcl1Hz } from "../lib/prefs";
import { binSizeMetres, bodyFor, mapsByRounds, oneHzBody, playerLabel, SIDE_LABEL, siteNameForKey, type WindowKey } from "../lib/selectors";
import { wilsonInterval } from "../lib/stats";
import { useAsync } from "../lib/useAsync";
import { navigate, setQuery, useRoute } from "../router";
import styles from "./Views.module.css";

const HOLD_WINDOWS: WindowKey[] = ["0-20s", "20-40s", "40s+"];
const ECON_TIERS = [
  { key: "eco", label: "Eco (<= 8k)" },
  { key: "half", label: "Half (8k-17k)" },
  { key: "full", label: "Full (> 17k)" },
] as const;

interface OperatorViewProps {
  teamId: string;
  map: string;
}

export default function OperatorView({ teamId, map }: OperatorViewProps) {
  const route = useRoute();
  const q = route.query;
  const side: Side = q.get("side") === "attacker" ? "attacker" : "defender";
  const excluded = resolveBoolPref(q.get("excl1hz"), prefExcl1Hz());
  const colourBlind = resolveBoolPref(q.get("cb"), prefColourBlind());
  const wParam = q.get("window") ?? "0-20s";
  const holdWindow: WindowKey = (HOLD_WINDOWS as string[]).includes(wParam) ? (wParam as WindowKey) : "0-20s";

  const team = useAsync<TeamFile>(() => loadTeam(teamId), `team:${teamId}`);
  const mapGeo = useAsync<MapGeo>(() => loadMapGeo(map), `map:${map}`);
  const index = useAsync<IndexFile>(loadIndex, "index");

  if (team.status === "loading" || mapGeo.status === "loading") {
    return <Skeleton lines={6} label="Loading operator watch" />;
  }
  if (team.status === "error") return <ErrorState title="This team is not in the build" message={team.message} />;
  if (mapGeo.status === "error") return <ErrorState title="Map geometry is missing" message={mapGeo.message} />;

  const t = team.data;
  const teamMaps = mapsByRounds(t);
  const geo = mapGeo.data;
  const mode = excluded ? "excl1hz" : "all";
  const body = bodyFor(t, map, mode);
  const one = oneHzBody(t, map);
  const lowSampleBelow = index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8;
  const rampVariant = colourBlind ? "cividis" : "ember";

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
        <ToggleChip
          key={m}
          pressed={m === map}
          onPress={() => navigate(`#/app/${teamId}/${m}/operator${q.toString() ? `?${q}` : ""}`)}
        >
          {m}
        </ToggleChip>
      ))}
    </div>
  );

  const controls = (
    <div className={styles.controls}>
      <SideToggle side={side} onChange={(s) => setQuery({ side: s })} />
      <ToggleChip pressed={excluded} onPress={toggleExcl}>
        Exclude 1 Hz data
      </ToggleChip>
      <ToggleChip pressed={colourBlind} onPress={toggleCb}>
        Colour-blind ramp
      </ToggleChip>
    </div>
  );

  if (!body || !geo) {
    return (
      <div className={styles.page}>
        <header className={styles.pageHead}>
          <p className="label">Operator watch</p>
          <h1 className={`display ${styles.h1}`}>
            {t.name} · {map}
          </h1>
        </header>
        {mapStrip}
        {controls}
        <EmptyState title={`No data for ${map} with this selection`}>
          <p>Turn Exclude 1 Hz data off, or pick another map with the bracket keys.</p>
        </EmptyState>
      </div>
    );
  }

  const op = body.operator[side];
  const impact = body.operator_impact?.[side];
  const econ = body.economy?.[side];
  const holdBySite = side === "defender" ? Object.entries(body.hold_by_site ?? {}).sort((a, b) => a[0].localeCompare(b[0])) : [];
  const oneHzOp = one?.operator[side];
  const holdCounts = countCells(body.hold_grids, (key) => key === `${side}|${holdWindow}`);
  const modeRow = body.hold_mode[holdWindow];
  const bin = binSizeMetres(geo, CAST_GRID);
  const buyWilson = op ? wilsonInterval(op.bought, op.rounds) : ([0, 1] as const);
  const holdSummary =
    `${t.name}, ${map}, ${SIDE_LABEL[side]} hold positions, ${holdWindow}: ` +
    `${holdCounts.total} position samples in ${holdCounts.cells.size} cells.`;

  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <h1 className={`display ${styles.h1}`}>
          <span className={styles.inlineGlyph} aria-hidden="true">
            <Glyph name="operator" size={24} />
          </span>{" "}
          {t.name} · {map} · Operator
        </h1>
        <p className={`mono ${styles.lede}`}>
          A round counts as bought when a team member holds an Operator at freezetime end. Hold positions are event
          snapshots during live rounds, so their denominators are position samples, not rounds.
        </p>
      </header>

      {mapStrip}
      {controls}

      <div className={styles.split}>
        <div className={styles.grow}>
          <section className={styles.block} aria-labelledby="buy-heading">
            <h2 id="buy-heading" className="label">
              Buy rate · {SIDE_LABEL[side]}
            </h2>
            {op ? (
              <EvidenceMeter
                label={`Operator bought · ${SIDE_LABEL[side]} · ${map}`}
                count={op.bought}
                of={op.rounds}
                unit="rounds with an Operator at freezetime end"
                share={op.rounds > 0 ? op.bought / op.rounds : null}
                wilson={buyWilson}
                lowSampleBelow={lowSampleBelow}
                oneHz={excluded ? 0 : (oneHzOp?.bought ?? 0)}
                excluded={excluded}
                notes={[
                  `Handoffs inside a round: ${op.handoffs_in_round}. Handoffs between rounds: ${op.handoffs_between_rounds}.`,
                ]}
              />
            ) : (
              <EmptyState title="No Operator purchases recorded for this side">
                <p>The team bought no Operator on this side on {map} in the selected data.</p>
              </EmptyState>
            )}
          </section>

          {impact ? (
            <section className={styles.block} aria-labelledby="impact-heading">
              <h2 id="impact-heading" className="label">
                Round outcome impact · {SIDE_LABEL[side]}
              </h2>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <caption className="mono">Complete rounds with vs without an Operator at freezetime end.</caption>
                  <thead>
                    <tr>
                      <th scope="col">Loadout</th>
                      <th scope="col">Rounds won</th>
                      <th scope="col">Win rate</th>
                      <th scope="col">95% CI</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">With Operator</th>
                      <td className="mono">{impact.with_op_wins} / {impact.with_op_rounds}</td>
                      <td className="mono">{pct(impact.with_op_win_rate)}</td>
                      <td className="mono">{pctRange(impact.with_op_wilson)}</td>
                    </tr>
                    <tr>
                      <th scope="row">Without Operator</th>
                      <td className="mono">{impact.without_op_wins} / {impact.without_op_rounds}</td>
                      <td className="mono">{pct(impact.without_op_win_rate)}</td>
                      <td className="mono">{pctRange(impact.without_op_wilson)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {econ ? (
            <section className={styles.block} aria-labelledby="econ-heading">
              <h2 id="econ-heading" className="label">
                Economy tiers · {SIDE_LABEL[side]}
              </h2>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <caption className="mono">Team loadoutValue at freezetime end.</caption>
                  <thead>
                    <tr>
                      <th scope="col">Tier</th>
                      <th scope="col">Rounds</th>
                      <th scope="col">Round wins</th>
                      <th scope="col">Operator bought</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ECON_TIERS.map(({ key, label }) => {
                      const row = econ[key];
                      if (!row || row.rounds === 0) return null;
                      return (
                        <tr key={key}>
                          <th scope="row">{label}</th>
                          <td className="mono">{row.rounds}</td>
                          <td className="mono">
                            {row.wins} / {row.rounds} ({pct(row.win_rate)})
                          </td>
                          <td className="mono">
                            {row.op_bought} / {row.rounds} ({pct(row.op_rate)})
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          <section className={styles.block} aria-labelledby="holders-heading">
            <h2 id="holders-heading" className="label">
              Holders and handoffs
            </h2>
            {op && op.holders.length > 0 ? (
              <table className={styles.table}>
                <caption className="mono">Holder rounds are rounds in which this player held the Operator.</caption>
                <thead>
                  <tr>
                    <th scope="col">Player</th>
                    <th scope="col">Agent</th>
                    <th scope="col">Rounds held</th>
                    <th scope="col">Share of purchases</th>
                  </tr>
                </thead>
                <tbody>
                  {op.holders.map((h) => (
                    <tr key={`${h.player}-${h.agent}`}>
                      <td className="mono">{playerLabel(t, h.player)}</td>
                      <td className="mono">{h.agent}</td>
                      <td className="mono">{h.rounds}</td>
                      <td className="mono">{op.bought > 0 ? pct(h.rounds / op.bought) : "n/a"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mono">No holders recorded.</p>
            )}
            <div className={styles.flow} role="group" aria-label="Handoff counts">
              <span className="mono">Main holder</span>
              <span className="mono" aria-hidden="true">
                → {op?.handoffs_in_round ?? 0} in round →
              </span>
              <span className="mono">Next holder</span>
              <span className="mono" aria-hidden="true">
                → {op?.handoffs_between_rounds ?? 0} between rounds →
              </span>
              <span className="mono">Next round</span>
            </div>
            {op?.handoff_targets && op.handoff_targets.length > 0 ? (
              <p className={`mono ${styles.caption}`}>
                Mid-round pickups:{" "}
                {op.handoff_targets
                  .slice(0, 4)
                  .map((target) => `${playerLabel(t, target.player)} (${target.agent}): ${target.count}`)
                  .join(" · ")}
                .
              </p>
            ) : null}
            <p className={`mono ${styles.caption}`}>
              Player handles come from meta/players.csv with feed fallback. Agents come from the feed&apos;s character field.
            </p>
          </section>
        </div>

        <aside className={styles.intel} aria-label="Hold positions">
          <section aria-labelledby="hold-heading" className={styles.intelBlock}>
            <h2 id="hold-heading" className="label">
              Hold positions · {SIDE_LABEL[side]}
            </h2>
            {side === "defender" ? (
              <>
                <div className={styles.chips}>
                  {HOLD_WINDOWS.map((w) => (
                    <ToggleChip key={w} pressed={holdWindow === w} onPress={() => setQuery({ window: w })}>
                      {w}
                    </ToggleChip>
                  ))}
                </div>
                <div className={styles.canvasWrap}>
                  <Heatmap
                    geo={geo}
                    counts={holdCounts}
                    scale="sqrt"
                    smooth={false}
                    palette={rampVariant}
                    summary={holdSummary}
                    interactive
                    unitLabel="samples"
                  />
                </div>
                <ScaleLegend
                  scale="sqrt"
                  hottest={holdCounts.max}
                  total={holdCounts.total}
                  cellsUsed={holdCounts.cells.size}
                  bin={bin}
                  variant={rampVariant}
                  unit="samples"
                />
                {modeRow ? (
                  <div className={styles.forward}>
                    <p className={`mono ${styles.bigMono}`}>
                      Forward {modeRow.forward} · Passive {modeRow.passive}
                    </p>
                    <p className="mono">
                      Forward share {modeRow.share_forward === null ? "n/a" : pct(modeRow.share_forward)} of{" "}
                      {modeRow.samples} position samples in {holdWindow}.
                    </p>
                    {modeRow.low_sample ? (
                      <p className={`mono ${styles.warn}`}>
                        Low sample: fewer than {lowSampleBelow} samples in this window.
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <EmptyState title="No hold samples for this window" />
                )}
                {holdBySite.length > 0 ? (
                  <p className={`mono ${styles.caption}`}>
                    By planted site:{" "}
                    {holdBySite
                      .map(([siteId, s]) => `${siteNameForKey(geo, siteId)}: ${s.forward} fwd / ${s.passive} pas (${pct(s.share_forward)})`)
                      .join(" · ")}
                  </p>
                ) : null}
                <p className={`mono ${styles.caption}`}>
                  Forward = within the forward distance of the planted site. Passive = further away. Denominator:
                  position samples.
                </p>
              </>
            ) : (
              <EmptyState title="Hold positions are recorded for defense only">
                <p>Attack-side Operator positions are not part of the export.</p>
              </EmptyState>
            )}
          </section>
          <p className={`mono ${styles.caption}`}>
            Hold windows start at 0 s after the live round starts. Buy-phase positions are not recorded as holds.{" "}
            {fmtInt(holdCounts.total)} samples shown in this window.
          </p>
        </aside>
      </div>
    </div>
  );
}
