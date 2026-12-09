import { EmptyState, ErrorState, Skeleton } from "../components/States";
import type { IndexFile, ValidationFile } from "../lib/data";
import { fmtInt, pct } from "../lib/format";
import { loadIndex, loadValidation } from "../lib/loader";
import { useAsync } from "../lib/useAsync";
import styles from "./Views.module.css";

export default function MethodView() {
  const index = useAsync<IndexFile>(loadIndex, "index");
  const validation = useAsync<ValidationFile>(loadValidation, "validation");

  return (
    <article className={styles.page}>
      <header className={styles.pageHead}>
        <h1 className={`display ${styles.h1}`}>How each number is made</h1>
        <p className={styles.lede}>
          Every figure in the app is a count from a binned export, with its denominator. This page says what each count
          means and where it can mislead.
        </p>
      </header>

      <section className={styles.block} aria-labelledby="defs">
        <h2 id="defs" className="label">
          Definitions
        </h2>
        <dl className={styles.defs}>
          <dt>Round</dt>
          <dd>One complete round of one game. Rounds are keyed by game and round number, because round numbers repeat across games.</dd>
          <dt>Side</dt>
          <dd>Attack or defense on that round, read from the round&apos;s own team sides (not the final side of the game).</dd>
          <dt>Time window</dt>
          <dd>Seconds from the live start of the round: buy phase (before live start), 0 to 20 s, 20 to 40 s, 40 s and later.</dd>
          <dt>Forward and passive</dt>
          <dd>A defender hold sample is forward when it stands within the forward distance of the planted site centre.</dd>
          <dt>Cast position</dt>
          <dd>Where the caster stood when the ability was cast. This is the primary view.</dd>
          <dt>Estimated landing</dt>
          <dd>A point projected along the aim ray, clipped at walls. It uses an assumed reach. It is labelled ESTIMATE.</dd>
        </dl>
      </section>

      <section className={styles.block} aria-labelledby="formulas">
        <h2 id="formulas" className="label">
          Formulas
        </h2>
        <p className="mono">share = rounds with the pattern / complete rounds on that side and map</p>
        <p className="mono">interval = Wilson score, 95 percent (z = 1.96)</p>
        <p className="mono">low sample: denominator below {index.status === "ready" ? index.data.thresholds.low_sample_rounds : 8} rounds</p>
        <p className="mono">heatmap scale: square root of count over the hottest cell, or linear on request</p>
      </section>

      <section className={styles.block} aria-labelledby="estimates">
        <h2 id="estimates" className="label">
          Estimate method and sensitivity
        </h2>
        <p>
          Landing points walk along the aim ray and stop at the first wall or after the assumed reach. Reach values are
          assumptions, because the feed has no landing data:
        </p>
        {index.status === "ready" ? (
          <ul className="mono">
            {Object.entries(index.data.thresholds.landing_reach_units).map(([k, v]) => (
              <li key={k}>
                {k}: {fmtInt(v)} units (assumed)
              </li>
            ))}
          </ul>
        ) : null}
        <p>
          Sensitivity has not been tested. A different reach moves the landing points, and the clipped share changes
          with it. Read landing views as a direction, not a position.
        </p>
      </section>

      <section className={styles.block} aria-labelledby="limits">
        <h2 id="limits" className="label">
          Data limits
        </h2>
        {index.status === "ready" ? (
          <table className={styles.table}>
            <caption className="mono">Share of each team&apos;s casts sampled at 1 Hz (series rule).</caption>
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Casts</th>
                <th scope="col">1 Hz casts</th>
                <th scope="col">1 Hz share</th>
              </tr>
            </thead>
            <tbody>
              {index.data.teams.map((t) => (
                <tr key={t.team_id}>
                  <th scope="row">{t.name}</th>
                  <td className="mono">{fmtInt(t.casts)}</td>
                  <td className="mono">{fmtInt(t.casts_1hz)}</td>
                  <td className="mono">{pct(t.low_rate_share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <ul>
          <li>
            The sampling rate belongs to each series. Movement is sampled at 1 Hz in some series and about 5 Hz in others.
            Every cast takes its series rate, so the 1 Hz share here is per team, not per cast.
          </li>
          <li>
            Some rounds have no recorded winner (series 2773235 rounds 14 and 19, series 2833547 round 20). They stay in the
            round count and are left out of win denominators.
          </li>
          <li>
            Rolled-back games are removed by the event replay. Invalid-session games are dropped and counted in the build.
          </li>
          <li>
            Bomb sites are clustered by plant count (site-1 busiest) and mapped to verified A / B / C callouts in{" "}
            <code>config/callouts.yaml</code>. Plotting Unreal Engine left-handed XY as right-handed (u, v) mirrors
            (det = -1) each layout relative to the top-down in-game minimap across all 13 maps.
          </li>
          <li>Operator hold shares are position samples, not rounds.</li>
        </ul>
      </section>

      <section className={styles.block} aria-labelledby="validation">
        <h2 id="validation" className="label">
          Validation
        </h2>
        <ul>
          <li>Phase 1: 132 of 132 valid games match the official score, over a 60-series sample (docs/validation.md).</li>
          <li>Phase 2: 8 of 8 Cloud9 Lotus values agree with an independent code path (scripts/verify_aggregates.py).</li>
          <li>Operator hand-verification: pending. It is a human task and is not claimed here.</li>
        </ul>
        <h3 className="label">1 Hz against 5 Hz, at the 24 x 24 bin size</h3>
        {validation.status === "loading" ? <Skeleton lines={3} label="Loading validation" /> : null}
        {validation.status === "error" ? (
          <ErrorState title="Validation file missing" message={validation.message} />
        ) : null}
        {validation.status === "ready" ? <ValidationTable data={validation.data} /> : null}
      </section>
    </article>
  );
}

function ValidationTable({ data }: { data: ValidationFile }) {
  const ok = data.rows.filter((r) => r.status === "ok");
  if (ok.length === 0) {
    return <EmptyState title="No pair had enough casts at both rates" />;
  }
  const above = ok.filter((r) => r.tvd !== null && r.baseline_tvd_p95 !== null && r.tvd > r.baseline_tvd_p95).length;
  const s = data.summary;
  return (
    <>
      <p>
        {s.pairs_ok} of {s.pairs_tested} team, map and side pairs have at least {data.min_casts} casts at both rates. Median
        r {s.median_r}, median TVD {s.median_tvd}, median ratio {s.median_ratio}, median top-10 overlap{" "}
        {s.median_top10_overlap}. {above} of {ok.length} tested pairs are above the 95th percentile of the pooled null.
      </p>
      <p className="mono">
        Null: both samples drawn from the pooled distribution with the same sizes, 500 draws, seed 20261206. Confounded
        with event and opponent: read as an observational check.
      </p>
      <div className={styles.tableWrap} role="region" tabIndex={0} aria-label="Scrollable table">
        <table className={styles.table}>
          <caption className="mono">Pairs with enough casts at both rates. Low-n pairs are listed in the data file.</caption>
          <thead>
            <tr>
              <th scope="col">Team</th>
              <th scope="col">Map</th>
              <th scope="col">Side</th>
              <th scope="col">n 1 Hz</th>
              <th scope="col">n 5 Hz</th>
              <th scope="col">r</th>
              <th scope="col">TVD</th>
              <th scope="col">Null p95</th>
              <th scope="col">Ratio</th>
              <th scope="col">Top-10</th>
            </tr>
          </thead>
          <tbody>
            {ok.map((r) => (
              <tr key={`${r.team_id}-${r.map}-${r.side}`}>
                <th scope="row">{r.team_name}</th>
                <td className="mono">{r.map}</td>
                <td className="mono">{r.side}</td>
                <td className="mono">{r.n_1hz}</td>
                <td className="mono">{r.n_5hz}</td>
                <td className="mono">{r.pearson_r}</td>
                <td className="mono">{r.tvd}</td>
                <td className="mono">{r.baseline_tvd_p95}</td>
                <td className="mono">{r.ratio}</td>
                <td className="mono">{r.top10_overlap}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

