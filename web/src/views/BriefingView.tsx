import { useMemo, useState } from "react";
import { ToggleChip } from "../components/Chips";
import { classToGlyph, Glyph } from "../components/Glyphs";
import { ErrorState, EmptyState, Skeleton } from "../components/States";
import { Panel } from "../components/Panel";
import type { IndexFile, MapsFile, TeamFile } from "../lib/data";
import { fmtInt, pct, pctRange } from "../lib/format";
import { loadIndex, loadMapsMeta, loadTeam } from "../lib/loader";
import { generateInsightsForPatch, type Insight } from "../lib/insights";
import { mapsByRounds, metaShiftDeltas, patchesForMap, playerLabel, playerSignatureHabits, sortPatches } from "../lib/selectors";
import { useAsync } from "../lib/useAsync";
import { SELF_TEAMS } from "../lib/teams";
import styles from "./Briefing.module.css";
import viewStyles from "./Views.module.css";

const KIND_LABEL: Record<Insight["kind"], string> = {
  utility: "Utility",
  timing: "Timing",
  concentration: "Concentration",
  operator: "Operator",
  op_impact: "Op impact",
  hold: "Hold",
  handoff: "Handoff",
  site_skew: "Plant sites",
  avoided: "Avoided cells",
};

const CATEGORIES = [
  { key: "all", label: "All kinds" },
  { key: "utility", label: "Utility & timing" },
  { key: "operator", label: "Operator" },
  { key: "sites", label: "Sites & gaps" },
] as const;

type CategoryFilter = (typeof CATEGORIES)[number]["key"];

function matchesCategory(kind: Insight["kind"], cat: CategoryFilter): boolean {
  if (cat === "all") return true;
  if (cat === "utility") return kind === "utility" || kind === "timing" || kind === "concentration";
  if (cat === "operator") return kind === "operator" || kind === "op_impact" || kind === "hold" || kind === "handoff";
  return kind === "site_skew" || kind === "avoided";
}

function glyphForInsight(item: Insight) {
  if (item.kind === "operator" || item.kind === "op_impact" || item.kind === "hold" || item.kind === "handoff") {
    return "operator" as const;
  }
  if (item.kind === "utility") {
    return classToGlyph(item.id.split("|")[5] ?? "placeable");
  }
  if (item.kind === "timing" || item.kind === "concentration") return "trap" as const;
  return "recon" as const;
}

function target(teamId: string, item: Insight): string {
  const base = `#/app/${teamId}/${item.map}`;
  const side = `side=${item.side}`;
  if (item.kind === "operator" || item.kind === "op_impact" || item.kind === "hold" || item.kind === "handoff") {
    const extra = item.kind === "hold" ? `&window=${encodeURIComponent(item.id.split("|")[4] ?? "0-20s")}` : "";
    return `${base}/operator?${side}${extra}`;
  }
  if (item.kind === "utility") {
    const agent = item.id.split("|")[4];
    const cls = item.id.split("|")[5];
    return `${base}/utility?${side}&agent=${agent}&class=${cls}`;
  }
  return `${base}/utility?${side}&class=placeable`;
}

function Evidence({ item }: { item: Insight }) {
  return (
    <p className={`mono ${styles.evidence}`}>
      n = {item.of} · {item.count} of {item.of} · {pct(item.share)} (95% CI {pctRange(item.wilson)}) · from{" "}
      {item.source}
    </p>
  );
}

function VodRoundRefs({ item }: { item: Insight }) {
  if (!item.roundRefs || item.roundRefs.length === 0) return null;
  return (
    <details className={styles.vodDetails}>
      <summary className={`mono ${styles.vodSummary}`}>
        VOD rounds ({item.roundRefs.length})
      </summary>
      <ul className={`mono ${styles.vodList}`}>
        {item.roundRefs.map((ref) => (
          <li key={`${ref.series_id}-${ref.game_number}-${ref.round_number}`} className={styles.vodTag}>
            S{ref.series_id} · G{ref.game_number} · R{ref.round_number}
          </li>
        ))}
      </ul>
    </details>
  );
}

function InsightCard({ teamId, item }: { teamId: string; item: Insight }) {
  return (
    <li className={styles.card}>
      <p className={`mono ${styles.kind}`}>
        <span className={styles.kindGlyph} aria-hidden="true">
          <Glyph name={glyphForInsight(item)} size={13} />
        </span>
        {KIND_LABEL[item.kind]} · {item.side === "attacker" ? "attack" : "defense"} · {item.map}
        {item.lowSample ? " · LOW SAMPLE" : ""}
      </p>
      <p className={styles.headline}>{item.headline}</p>
      <Evidence item={item} />
      <p className={styles.caveat}>Why it may not hold: {item.caveat}</p>
      <VodRoundRefs item={item} />
      <a className={`mono ${styles.open}`} href={target(teamId, item)}>
        Show on map
      </a>
    </li>
  );
}

function CounterCard({ teamId, item }: { teamId: string; item: Insight }) {
  return (
    <li className={styles.card}>
      <p className={`mono ${styles.kind}`}>
        <span className={styles.kindGlyph} aria-hidden="true">
          <Glyph name={glyphForInsight(item)} size={13} />
        </span>
        Option to test · {KIND_LABEL[item.kind]} · {item.map}
        {item.lowSample ? " · LOW SAMPLE" : ""}
      </p>
      <p className={styles.headline}>{item.headline}</p>
      <p className={styles.option}>{item.option}</p>
      <Evidence item={item} />
      <p className={styles.caveat}>Why it may not hold: {item.caveat}</p>
      <VodRoundRefs item={item} />
      <a className={`mono ${styles.open}`} href={target(teamId, item)}>
        Show on map
      </a>
    </li>
  );
}

function toMarkdown(teamName: string, plain: Insight[], counter: Insight[]): string {
  const lines = [`# ${teamName} — Skyline Scout Briefing`, "", "## Key Tendencies"];
  for (const item of plain) {
    lines.push(`- **${item.map} (${item.side})**: ${item.headline} (${item.count}/${item.of}, ${pct(item.share)}, 95% CI ${pctRange(item.wilson)})`);
  }
  lines.push("", "## Counter-Play Options");
  for (const item of counter) {
    lines.push(`- **${item.map} (${item.side})**: ${item.headline}`);
    if (item.option) lines.push(`  - *Option:* ${item.option}`);
    lines.push(`  - *Caveat:* ${item.caveat}`);
  }
  return lines.join("\n");
}

export default function BriefingView({ teamId }: { teamId: string }) {
  const team = useAsync<TeamFile>(() => loadTeam(teamId), `team:${teamId}`);
  const maps = useAsync<MapsFile>(loadMapsMeta, "maps_meta");
  const index = useAsync<IndexFile>(loadIndex, "index");
  const [mapFilter, setMapFilter] = useState<string>("all");
  const [patchFilter, setPatchFilter] = useState<string>("all");
  const [catFilter, setCatFilter] = useState<CategoryFilter>("all");
  const [showAllPlain, setShowAllPlain] = useState(false);
  const [showAllCounter, setShowAllCounter] = useState(false);
  const [showAllPlayers, setShowAllPlayers] = useState(false);
  const [copied, setCopied] = useState(false);
  const isSelf = SELF_TEAMS.includes(teamId);
  const threshold = index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8;
  const items = useMemo<Insight[]>(() => {
    if (team.status !== "ready" || maps.status !== "ready") return [];
    const patches = sortPatches(team.data.coverage.patches);
    const activePatch = patchFilter === "all" || patches.includes(patchFilter) ? patchFilter : "all";
    return generateInsightsForPatch(team.data, maps.data, threshold, activePatch);
  }, [team, maps, threshold, patchFilter]);

  if (team.status === "loading" || maps.status === "loading" || index.status === "loading") {
    return <Skeleton lines={6} label="Loading the briefing" />;
  }
  if (team.status === "error") return <ErrorState title="This team is not in the build" message={team.message} />;
  if (maps.status === "error") return <ErrorState title="Map geometry is missing" message={maps.message} />;
  if (index.status === "error") return <ErrorState title="Index is missing" message={index.message} />;

  const t = team.data;
  const teamMaps = mapsByRounds(t);
  const activeMap = mapFilter === "all" || teamMaps.includes(mapFilter) ? mapFilter : "all";
  const allPatches = sortPatches(t.coverage.patches);
  const activePatch = patchFilter === "all" || allPatches.includes(patchFilter) ? patchFilter : "all";
  const scoped = items.filter((i) => (activeMap === "all" || i.map === activeMap) && matchesCategory(i.kind, catFilter));
  const sampled = scoped.filter((i) => !i.lowSample);
  const low = scoped.filter((i) => i.lowSample);
  const counterAll = sampled.filter((i) => i.option !== undefined);
  const plainAll = sampled.filter((i) => i.option === undefined);
  const plain = showAllPlain ? plainAll : plainAll.slice(0, 8);
  const counter = showAllCounter ? counterAll : counterAll.slice(0, 6);
  const titleA = isSelf ? "Our predictable tendencies" : "Ranked insights";
  const titleB = isSelf ? "What to keep an eye on in our own play" : "Counter-play: options to test";
  const firstMap = activeMap === "all" ? (teamMaps[0] ?? "lotus") : activeMap;
  const isGc = ["3429", "52324", "55261", "55796"].includes(teamId);
  const vsBase = isSelf ? (teamId === "3429" ? "52324" : "96") : (isGc ? "3429" : "79");
  const vsA = isSelf ? teamId : vsBase;
  const vsB = isSelf ? vsBase : teamId;

  const habitsAll = playerSignatureHabits(t, activeMap, threshold);
  const habits = showAllPlayers ? habitsAll.slice(0, 20) : habitsAll.slice(0, 6);
  const opHolders: { map: string; side: string; handle: string; agent: string; rounds: number; totalOp: number }[] = [];
  for (const m of activeMap === "all" ? teamMaps : [activeMap]) {
    const b = t.maps[m];
    if (!b) continue;
    for (const side of ["defender", "attacker"] as const) {
      const op = b.operator[side];
      if (!op || op.bought <= 0) continue;
      for (const h of op.holders) {
        opHolders.push({ map: m, side, handle: playerLabel(t, h.player), agent: h.agent, rounds: h.rounds, totalOp: op.bought });
      }
    }
  }
  opHolders.sort((a, b) => b.rounds - a.rounds);

  const shiftMap = activeMap !== "all" ? activeMap : (teamMaps.find((m) => patchesForMap(t.maps[m]).length >= 2) ?? null);
  const shiftBody = shiftMap ? t.maps[shiftMap] : null;
  const shiftPatches = patchesForMap(shiftBody);
  const shiftRows =
    shiftBody && shiftPatches.length >= 2
      ? metaShiftDeltas(shiftBody, shiftPatches[0], shiftPatches[shiftPatches.length - 1], threshold).slice(0, 6)
      : [];

  const copyBriefing = () => {
    const md = toMarkdown(t.name, plain, counter);
    void navigator.clipboard?.writeText(md).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <h1 className={`display ${styles.h1}`}>
          {t.name} · briefing
        </h1>
        <p className={`mono ${styles.lede}`}>
          {fmtInt(t.coverage.series)} series, {fmtInt(t.coverage.rounds)} rounds, {pct(t.coverage.low_rate_share)} of casts
          from 1 Hz series. Every insight shows its count, its denominator and its interval. Ranking uses the lower bound
          of the interval, so small samples do not outrank large ones.
        </p>
        <div className={styles.filters} role="group" aria-label="Filter briefing by map">
          <ToggleChip pressed={activeMap === "all"} onPress={() => setMapFilter("all")}>
            All maps
          </ToggleChip>
          {teamMaps.map((m) => (
            <ToggleChip key={m} pressed={activeMap === m} onPress={() => setMapFilter(m)}>
              {m}
            </ToggleChip>
          ))}
        </div>
        <div className={styles.filters} role="group" aria-label="Filter briefing by patch">
          <ToggleChip pressed={activePatch === "all"} onPress={() => setPatchFilter("all")}>
            All patches ({allPatches.length})
          </ToggleChip>
          {allPatches.map((p) => (
            <ToggleChip key={p} pressed={activePatch === p} onPress={() => setPatchFilter(activePatch === p ? "all" : p)}>
              {p}
            </ToggleChip>
          ))}
        </div>
        <div className={styles.filters} role="group" aria-label="Filter briefing by category">
          {CATEGORIES.map((c) => (
            <ToggleChip key={c.key} pressed={catFilter === c.key} onPress={() => setCatFilter(c.key)}>
              {c.label}
            </ToggleChip>
          ))}
          <button type="button" className={`mono ${styles.more}`} onClick={copyBriefing}>
            {copied ? "Copied Markdown" : "Copy Markdown briefing"}
          </button>
          <a className={`mono ${styles.open}`} href={`#/print/${teamId}`}>
            Print dossier
          </a>
          <a className={`mono ${styles.open}`} href={`#/print/${vsA}/vs/${vsB}`}>
            Matchup dossier
          </a>
          <a className={`mono ${styles.open}`} href={`#/app/${vsA}/vs/${vsB}/${firstMap}`}>
            Matchup compare
          </a>
        </div>
      </header>

      <section className={styles.block} aria-labelledby="ranked">
        <h2 id="ranked" className="label">
          {titleA} · {plainAll.length}
        </h2>
        {plainAll.length === 0 ? (
          <EmptyState title="No insight clears the sample line in this build" />
        ) : (
          <>
            <ol className={styles.list}>
              {plain.map((item) => (
                <InsightCard key={item.id} teamId={teamId} item={item} />
              ))}
            </ol>
            {plainAll.length > 8 ? (
              <button
                type="button"
                className={`mono ${styles.more}`}
                onClick={() => setShowAllPlain((v) => !v)}
              >
                {showAllPlain ? "Show top 8 insights" : `Show all ${plainAll.length} insights`}
              </button>
            ) : null}
          </>
        )}
      </section>

      <section className={styles.block} aria-labelledby="counter">
        <h2 id="counter" className="label">
          {titleB} · {counterAll.length}
        </h2>
        <p className={styles.note}>
          Each option is a suggestion to test in practice. Nothing here is a lineup, a coordinate or a guarantee.
        </p>
        {counterAll.length === 0 ? (
          <EmptyState title="No option clears the sample line">
            <p>Lower-volume opponents produce fewer options. Pick another opponent from the scout select.</p>
          </EmptyState>
        ) : (
          <>
            <ol className={styles.list}>
              {counter.map((item) => (
                <CounterCard key={item.id} teamId={teamId} item={item} />
              ))}
            </ol>
            {counterAll.length > 6 ? (
              <button
                type="button"
                className={`mono ${styles.more}`}
                onClick={() => setShowAllCounter((v) => !v)}
              >
                {showAllCounter ? "Show top 6 options" : `Show all ${counterAll.length} options`}
              </button>
            ) : null}
          </>
        )}
      </section>

      <section className={styles.block} aria-labelledby="players-heading">
        <h2 id="players-heading" className="label">
          Player signature habits · {activeMap === "all" ? "all maps" : activeMap}
        </h2>
        {habits.length === 0 && opHolders.length === 0 ? (
          <EmptyState title="No player habits recorded for this selection" />
        ) : (
          <>
            <ol className={styles.list}>
              {habits.map((h) => (
                <li key={`${h.map}-${h.side}-${h.player}-${h.agent}-${h.cls}`} className={styles.card}>
                  <p className={`mono ${styles.kind}`}>
                    <span className={styles.kindGlyph} aria-hidden="true">
                      <Glyph name={classToGlyph(h.cls)} size={13} />
                    </span>
                    {h.handle} · {h.agent} · {h.cls} · {h.side === "attacker" ? "attack" : "defense"} · {h.map}
                    {h.lowSample ? " · LOW SAMPLE" : ""}
                  </p>
                  <p className={styles.headline}>
                    {h.handle} ({h.agent}) uses {h.cls} utility in {h.roundsWith} of {h.roundsAvailable} {h.side === "attacker" ? "attack" : "defense"} rounds on {h.map}.
                  </p>
                  <p className={`mono ${styles.evidence}`}>
                    {fmtInt(h.casts)} casts · {pct(h.share)} (95% CI {pctRange(h.wilson)}) · player ID {h.player}
                  </p>
                  <a
                    className={`mono ${styles.open}`}
                    href={`#/app/${teamId}/${h.map}/utility?side=${h.side}&player=${h.player}&agent=${h.agent}&class=${h.cls}`}
                  >
                    Show {h.handle} on map
                  </a>
                </li>
              ))}
            </ol>
            {habitsAll.length > 6 ? (
              <button type="button" className={`mono ${styles.more}`} onClick={() => setShowAllPlayers((v) => !v)}>
                {showAllPlayers ? "Show top 6 player habits" : `Show top ${Math.min(20, habitsAll.length)} player habits`}
              </button>
            ) : null}
            {opHolders.length > 0 ? (
              <Panel>
                <p className={`mono ${styles.evidence}`}>
                  Primary Operator holders:{" "}
                  {opHolders
                    .slice(0, 6)
                    .map((h) => `${h.handle} (${h.agent}, ${h.map} ${h.side === "defender" ? "def" : "atk"}: ${h.rounds}/${h.totalOp} Op buys)`)
                    .join(" · ")}
                </p>
              </Panel>
            ) : null}
          </>
        )}
      </section>

      {shiftRows.length > 0 && shiftMap ? (
        <section className={styles.block} aria-labelledby="metashift-heading">
          <h2 id="metashift-heading" className="label">
            Meta-shift on {shiftMap} · patch {shiftPatches[0]} vs {shiftPatches[shiftPatches.length - 1]}
          </h2>
          <div className={viewStyles.tableWrap}>
            <table className={viewStyles.table}>
              <caption className="mono">
                Largest share changes between earliest ({shiftPatches[0]}) and latest ({shiftPatches[shiftPatches.length - 1]}) patch on {shiftMap}.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Side · Pattern</th>
                  <th scope="col">Patch {shiftPatches[0]}</th>
                  <th scope="col">Patch {shiftPatches[shiftPatches.length - 1]}</th>
                  <th scope="col">Shift</th>
                </tr>
              </thead>
              <tbody>
                {shiftRows.map((m) => {
                  const pp = Math.round(m.deltaPp * 100);
                  return (
                    <tr key={`${m.side}-${m.label}`}>
                      <td className="mono">
                        {m.side === "attacker" ? "Attack" : "Defense"} · {m.label}
                      </td>
                      <td className="mono">
                        {m.baseCount} / {m.baseOf} ({pct(m.baseShare)}, CI {pctRange(m.baseWilson)})
                      </td>
                      <td className="mono">
                        {m.targetCount} / {m.targetOf} ({pct(m.targetShare)}, CI {pctRange(m.targetWilson)})
                      </td>
                      <td className={`mono ${pp >= 0 ? styles.deltaPos : styles.deltaNeg}`}>
                        {pp >= 0 ? `+${pp} pp` : `${pp} pp`}
                        {m.lowSample ? " (low n)" : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {low.length > 0 ? (
        <section className={styles.block} aria-labelledby="low">
          <h2 id="low" className="label">
            Below the low-sample line · {low.length}
          </h2>
          <Panel>
            <ul className={styles.lowList}>
              {low.map((item) => (
                <li key={item.id} className="mono">
                  {item.headline} n = {item.of}.
                </li>
              ))}
            </ul>
          </Panel>
        </section>
      ) : null}
    </div>
  );
}
