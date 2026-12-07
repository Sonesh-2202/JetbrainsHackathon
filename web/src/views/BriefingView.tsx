import { useMemo } from "react";
import { ErrorState, EmptyState, Skeleton } from "../components/States";
import { Panel } from "../components/Panel";
import type { IndexFile, MapsFile, TeamFile } from "../lib/data";
import { fmtInt, pct, pctRange } from "../lib/format";
import { loadIndex, loadMaps, loadTeam } from "../lib/loader";
import { generateInsights, type Insight } from "../lib/insights";
import { useAsync } from "../lib/useAsync";
import { SELF_TEAMS } from "../lib/teams";
import styles from "./Briefing.module.css";

const KIND_LABEL: Record<Insight["kind"], string> = {
  utility: "Utility",
  timing: "Timing",
  concentration: "Concentration",
  operator: "Operator",
  hold: "Hold",
  avoided: "Avoided cells",
};

function target(teamId: string, item: Insight): string {
  const base = `#/app/${teamId}/${item.map}`;
  const side = `side=${item.side}`;
  if (item.kind === "operator" || item.kind === "hold") return `${base}/operator?${side}`;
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

function InsightCard({ teamId, item }: { teamId: string; item: Insight }) {
  return (
    <li className={styles.card}>
      <p className={`mono ${styles.kind}`}>
        {KIND_LABEL[item.kind]} · {item.side === "attacker" ? "attack" : "defense"} · {item.map}
        {item.lowSample ? " · LOW SAMPLE" : ""}
      </p>
      <p className={styles.headline}>{item.headline}</p>
      <Evidence item={item} />
      <p className={styles.caveat}>Why it may not hold: {item.caveat}</p>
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
        Option to test · {KIND_LABEL[item.kind]} · {item.map}
        {item.lowSample ? " · LOW SAMPLE" : ""}
      </p>
      <p className={styles.headline}>{item.headline}</p>
      <p className={styles.option}>{item.option}</p>
      <Evidence item={item} />
      <p className={styles.caveat}>Why it may not hold: {item.caveat}</p>
      <a className={`mono ${styles.open}`} href={target(teamId, item)}>
        Show on map
      </a>
    </li>
  );
}

export default function BriefingView({ teamId }: { teamId: string }) {
  const team = useAsync<TeamFile>(() => loadTeam(teamId), `team:${teamId}`);
  const maps = useAsync<MapsFile>(loadMaps, "maps");
  const index = useAsync<IndexFile>(loadIndex, "index");
  const isSelf = SELF_TEAMS.includes(teamId);
  const items = useMemo<Insight[]>(() => {
    if (team.status !== "ready" || maps.status !== "ready") return [];
    const threshold = index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8;
    return generateInsights(team.data, maps.data, threshold);
  }, [team, maps, index]);

  if (team.status === "loading" || maps.status === "loading" || index.status === "loading") {
    return <Skeleton lines={6} label="Loading the briefing" />;
  }
  if (team.status === "error") return <ErrorState title="This team is not in the build" message={team.message} />;
  if (maps.status === "error") return <ErrorState title="Map geometry is missing" message={maps.message} />;
  if (index.status === "error") return <ErrorState title="Index is missing" message={index.message} />;

  const t = team.data;
  const sampled = items.filter((i) => !i.lowSample);
  const low = items.filter((i) => i.lowSample);
  const counter = sampled.filter((i) => i.option !== undefined);
  const plain = sampled.filter((i) => i.option === undefined);
  const titleA = isSelf ? "Our predictable tendencies" : "Ranked insights";
  const titleB = isSelf ? "What to keep an eye on in our own play" : "Counter-play: options to test";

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
      </header>

      <section className={styles.block} aria-labelledby="ranked">
        <h2 id="ranked" className="label">
          {titleA} · {sampled.length}
        </h2>
        {plain.length === 0 ? (
          <EmptyState title="No insight clears the sample line in this build" />
        ) : (
          <ol className={styles.list}>
            {plain.map((item) => (
              <InsightCard key={item.id} teamId={teamId} item={item} />
            ))}
          </ol>
        )}
      </section>

      <section className={styles.block} aria-labelledby="counter">
        <h2 id="counter" className="label">
          {titleB} · {counter.length}
        </h2>
        <p className={styles.note}>
          Each option is a suggestion to test in practice. Nothing here is a lineup, a coordinate or a guarantee.
        </p>
        {counter.length === 0 ? (
          <EmptyState title="No option clears the sample line">
            <p>Lower-volume opponents produce fewer options. Pick another opponent from the scout select.</p>
          </EmptyState>
        ) : (
          <ol className={styles.list}>
            {counter.map((item) => (
              <CounterCard key={item.id} teamId={teamId} item={item} />
            ))}
          </ol>
        )}
      </section>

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
