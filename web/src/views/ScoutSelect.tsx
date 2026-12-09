import { useMemo, useState } from "react";
import { Heatmap } from "../components/Heatmap";
import { ToggleChip } from "../components/Chips";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import { countCells } from "../lib/casts";
import type { IndexFile, MapGeo, TeamFile } from "../lib/data";
import { fmtInt, monthRange, pct } from "../lib/format";
import { loadIndex, loadMapGeo, loadTeam } from "../lib/loader";
import { bodyFor, mapsByRounds } from "../lib/selectors";
import { useAsync } from "../lib/useAsync";
import styles from "./Views.module.css";

type IndexTeam = IndexFile["teams"][number];

/** Heatmap of every cast for the team's most-played map. Loaded only while a row is hovered. */
function Preview({ team }: { team: string }) {
  const data = useAsync<TeamFile>(() => loadTeam(team), `team:${team}`);
  const top = data.status === "ready" ? (mapsByRounds(data.data)[0] ?? "") : "";
  const geo = useAsync<MapGeo | null>(() => (top ? loadMapGeo(top) : Promise.resolve(null)), top ? `map:${top}` : "map:none");
  if (data.status === "error" || geo.status === "error") {
    return <ErrorState title="Preview unavailable" message="The team file could not be read." />;
  }
  if (data.status !== "ready" || geo.status !== "ready") {
    return <Skeleton lines={2} label="Preview" />;
  }
  const body = top ? bodyFor(data.data, top, "all") : null;
  if (!top || !body || !geo.data) {
    return <EmptyState title="No maps for this team" />;
  }
  const counts = countCells(body.grids, () => true);
  return (
    <figure className={styles.preview}>
      <Heatmap
        geo={geo.data}
        counts={counts}
        scale="sqrt"
        smooth={false}
        summary={`${data.data.name} on ${top}, all casts: ${counts.total} casts in ${counts.cells.size} cells.`}
      />
      <figcaption className="mono">
        {top.toUpperCase()} · both sides · all windows · {fmtInt(counts.total)} casts
      </figcaption>
    </figure>
  );
}

function Row({ t, hovered, onHover }: { t: IndexTeam; hovered: boolean; onHover: (id: string | null) => void }) {
  const first = t.maps[0];
  const href = first ? `#/app/${t.team_id}/${first}/utility` : "#/app";
  const briefingHref = `#/app/${t.team_id}/briefing`;
  const printHref = `#/print/${t.team_id}`;
  const isGc = ["3429", "52324", "55261", "55796"].includes(t.team_id);
  const vsBase = t.mode === "self" ? (t.team_id === "3429" ? "52324" : "96") : (isGc ? "3429" : "79");
  const vsHref = first ? `#/app/${t.mode === "self" ? t.team_id : vsBase}/vs/${t.mode === "self" ? vsBase : t.team_id}/${first}` : "#/app";
  return (
    <tr
      onMouseEnter={() => onHover(t.team_id)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(t.team_id)}
      onBlur={() => onHover(null)}
      data-hovered={hovered}
    >
      <th scope="row">
        <a href={href} className={styles.teamLink}>
          {t.name}
        </a>
        <span className={`mono ${styles.idText}`}>ID {t.team_id}</span>
      </th>
      <td className="mono">{t.series}</td>
      <td className="mono">{t.games}</td>
      <td className="mono">{fmtInt(t.rounds)}</td>
      <td className="mono">{t.maps.length}</td>
      <td className="mono">{monthRange(t.started_min, t.started_max)}</td>
      <td>
        <div className={styles.flagCell}>
          <span className={styles.hatchBar} style={{ width: `${Math.round(t.low_rate_share * 100)}%` }} aria-hidden="true" />
          <span className="mono">
            1 Hz {pct(t.low_rate_share)} of casts ({fmtInt(t.casts_1hz)} of {fmtInt(t.casts)})
          </span>
        </div>
      </td>
      <td>
        <div className={styles.rowActions}>
          <a href={href} className={`mono ${styles.openLink}`}>
            Map
          </a>
          <a href={briefingHref} className={`mono ${styles.actionLink}`}>
            Briefing
          </a>
          <a href={vsHref} className={`mono ${styles.actionLink}`}>
            Vs
          </a>
          <a href={`#/print/${t.mode === "self" ? t.team_id : vsBase}/vs/${t.mode === "self" ? vsBase : t.team_id}`} className={`mono ${styles.actionLink}`}>
            Vs Dossier
          </a>
          <a href={printHref} className={`mono ${styles.actionLink}`}>
            Dossier
          </a>
        </div>
      </td>
    </tr>
  );
}

export default function ScoutSelect() {
  const index = useAsync<IndexFile>(loadIndex, "index");
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState<string | null>(null);
  const [showSelf, setShowSelf] = useState(true);

  const teams = index.status === "ready" ? index.data.teams : [];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return teams.filter((t) => !q || t.name.toLowerCase().includes(q) || t.team_id === q);
  }, [teams, query]);

  if (index.status === "loading") return <Skeleton lines={6} label="Loading scout select" />;
  if (index.status === "error") return <ErrorState title="Could not load the scout list" message={index.message} />;

  const opponents = filtered.filter((t) => t.mode === "opponent").sort((a, b) => b.rounds - a.rounds);
  const self = filtered.filter((t) => t.mode === "self").sort((a, b) => b.rounds - a.rounds);

  const table = (rows: IndexTeam[], id: string, label: string, tone: "signal" | "sky") => (
    <section className={styles.block} aria-labelledby={id}>
      <h2 id={id} className={`label ${tone === "sky" ? styles.skyLabel : styles.signalLabel}`}>
        {label}
      </h2>
      {rows.length === 0 ? (
        <EmptyState title="No teams match this search">
          <p>Clear the search box to see every team in this build.</p>
        </EmptyState>
      ) : (
        <div className={styles.tableWrap} role="region" tabIndex={0} aria-label="Scrollable table">
          <table className={styles.table}>
            <caption className="mono">Sorted by complete rounds. Hover a row for its heatmap preview.</caption>
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Series</th>
                <th scope="col">Games</th>
                <th scope="col">Rounds</th>
                <th scope="col">Maps</th>
                <th scope="col">Dates</th>
                <th scope="col">Sampling</th>
                <th scope="col">
                  <span className="mono">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <Row key={t.team_id} t={t} hovered={hovered === t.team_id} onHover={setHovered} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <h1 className={`display ${styles.h1}`}>Pick a team, then a map</h1>
        <p className={styles.lede}>
          Each row shows its coverage and the share of casts sampled at 1 Hz. Choose a team to open its utility map.
        </p>
        <div className={styles.controls}>
          <label className={styles.search}>
            <span className="label">Search teams</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Name or team ID"
              className={styles.input}
            />
          </label>
          <ToggleChip pressed={showSelf} onPress={() => setShowSelf((v) => !v)}>
            Show self-scout group
          </ToggleChip>
        </div>
      </header>

      <div className={styles.split}>
        <div className={styles.grow}>
          {table(opponents, "opponents-heading", "Opponents", "signal")}
          {showSelf ? table(self, "self-heading", "Self-scout · Cloud9 and Cloud9 GC", "sky") : null}
        </div>
        <aside className={styles.side} aria-label="Heatmap preview">
          <p className="label">Preview</p>
          {hovered ? (
            <Preview team={hovered} />
          ) : (
            <p className={styles.lede}>Hover a row to see its cast heatmap for both sides.</p>
          )}
          <p className={`mono ${styles.note}`}>
            The 1 Hz share is per team, from the export. Each utility map shows its own 1 Hz chip.
          </p>
        </aside>
      </div>
    </div>
  );
}

