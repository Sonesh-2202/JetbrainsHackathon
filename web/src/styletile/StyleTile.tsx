import { useEffect, useMemo, useState } from "react";
import { EvidenceMeter } from "../components/EvidenceMeter";
import { GLYPH_LABELS, GLYPH_NAMES, Glyph } from "../components/Glyphs";
import { Heatmap } from "../components/Heatmap";
import { Panel } from "../components/Panel";
import { countCells, type CellCounts } from "../lib/casts";
import { contrastRatio, cssOklch, oklchToRgba, rampAt, rgbaCss, toHex, type RampStop } from "../lib/color";
import { fetchJson, type IndexFile, type MapGeo, type MapsFile, type TeamFile, type UtilityRow } from "../lib/data";
import { EMBER_RAMP, GLACIER_RAMP, palette, type PaletteName } from "../lib/palette";
import styles from "./StyleTile.module.css";

/** The one pattern this tile shows. Every number on the heatmap and the evidence panel comes from it. */
const VIEW = {
  team: "52324",
  map: "haven",
  side: "defender",
  agent: "viper",
  cls: "placeable",
} as const;

interface Loaded {
  index: IndexFile;
  maps: MapsFile;
  team: TeamFile;
}

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: Loaded };

interface View {
  geo: MapGeo;
  counts: CellCounts;
  row: UtilityRow;
  roundsInMap: number;
  team: TeamFile;
  index: IndexFile;
}

type ViewResult = { ok: true; view: View } | { ok: false; message: string };

/** Picks the one row and grid for the tile, and refuses to draw if the two disagree. */
function buildView(data: Loaded): View {
  const geo = data.maps[VIEW.map];
  const entry = data.team.maps[VIEW.map];
  if (!geo || !entry) {
    throw new Error(`No ${VIEW.map} data for team ${VIEW.team}.`);
  }
  const row = entry.utility.find((r) => r.side === VIEW.side && r.agent === VIEW.agent && r.class === VIEW.cls);
  if (!row) {
    throw new Error(`No ${VIEW.agent} ${VIEW.cls} row for ${VIEW.side} on ${VIEW.map}.`);
  }
  const counts = countCells(entry.grids, (key) => key.startsWith(`${VIEW.side}|${VIEW.agent}|${VIEW.cls}|`));
  if (counts.total !== row.casts) {
    throw new Error(`Grid total ${counts.total} does not match row casts ${row.casts}.`);
  }
  const roundsInMap = entry.rounds[VIEW.side];
  if (roundsInMap !== row.rounds_available) {
    throw new Error(`Round denominator ${roundsInMap} does not match row ${row.rounds_available}.`);
  }
  return { geo, counts, row, roundsInMap, team: data.team, index: data.index };
}

function safeView(data: Loaded): ViewResult {
  try {
    return { ok: true, view: buildView(data) };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

const INK_950 = oklchToRgba(palette["ink-950"]);
const PALETTE_NAMES = Object.keys(palette) as PaletteName[];

interface SwatchInfo {
  name: PaletteName;
  css: string;
  hex: string;
  note: string;
}

function swatchInfo(name: PaletteName): SwatchInfo {
  const c = palette[name];
  const rgba = oklchToRgba(c);
  const decorative = "alpha" in c && c.alpha < 1;
  let note: string;
  if (name.startsWith("ink-")) {
    note = "Background surface, not used for text";
  } else if (decorative) {
    note = "Hairline, decorative, not used for text";
  } else {
    const ratio = contrastRatio(rgba, INK_950);
    note = `${ratio.toFixed(1)}:1 on ink-950 · ${gradeFor(ratio)}`;
  }
  return { name, css: cssOklch(c), hex: toHex(rgba), note };
}

function gradeFor(ratio: number): string {
  if (ratio >= 7) {
    return "AAA text";
  }
  if (ratio >= 4.5) {
    return "AA text";
  }
  if (ratio >= 3) {
    return "AA large text and UI only";
  }
  return "below 3:1";
}

const pctText = (x: number): number => Math.round(x * 100);

function rampGradient(stops: readonly RampStop[]): string {
  const steps = [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1];
  return `linear-gradient(to right, ${steps.map((t) => rgbaCss(rampAt(stops, t))).join(", ")})`;
}

export function StyleTile() {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let alive = true;
    Promise.all([
      fetchJson<IndexFile>("index.json"),
      fetchJson<MapsFile>("maps.json"),
      fetchJson<TeamFile>(`teams/${VIEW.team}.json`),
    ])
      .then(([index, maps, team]) => {
        if (alive) {
          setState({ status: "ready", data: { index, maps, team } });
        }
      })
      .catch((err: unknown) => {
        if (alive) {
          setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  const result = useMemo<ViewResult | null>(() => (state.status === "ready" ? safeView(state.data) : null), [state]);

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <span className={`display ${styles.wordmark}`}>Skyline Scout</span>
        <p className={`mono ${styles.provenance}`}>
          <span>Style tile · Tactical Broadcast</span>
          {result?.ok ? (
            <span>
              Pipeline {result.view.index.code_version} · cache {result.view.index.cache_key}
            </span>
          ) : null}
        </p>
      </header>

      <section className={styles.hero} aria-labelledby="headline">
        <h1 id="headline" className={`display ${styles.headline}`}>
          Where they set up. How sure we are.
        </h1>
        <p className={styles.lede}>
          {result?.ok ? result.view.team.name : "Opponent"} on Haven, defense: where Viper placed placeable utility,
          and how many rounds that pattern rests on.
        </p>
      </section>

      {state.status === "loading" ? <StatusPanel title="Loading aggregates" body="Reading the local build." /> : null}

      {state.status === "error" ? (
        <StatusPanel
          title="Could not load data"
          body={`${state.message} Run the pipeline build, then npm run data:sync in web/.`}
        />
      ) : null}

      {result && !result.ok ? (
        <StatusPanel title="Data does not match the tile" body={`${result.message} Nothing is drawn.`} />
      ) : null}

      {result?.ok ? <TileBody view={result.view} /> : null}

      <footer className={styles.footer}>
        <p>
          Built for the Cloud9 x JetBrains Sky's The Limit Hackathon 2026. Match data provided by GRID. VALORANT and
          League of Legends are trademarks of Riot Games, Inc. This project is not endorsed by Riot Games.
        </p>
        <p className="mono">
          Local build. Aggregates are read from web/public/data, which is gitignored until open question 2 is answered.
        </p>
      </footer>
    </div>
  );
}

function StatusPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className={styles.status}>
      <Panel>
        <p className="label">{title}</p>
        <p className={styles.statusBody}>{body}</p>
      </Panel>
    </div>
  );
}

function TileBody({ view }: { view: View }) {
  const { geo, counts, row, roundsInMap, team, index } = view;
  const swatches = useMemo(() => PALETTE_NAMES.map(swatchInfo), []);
  const lowSampleBelow = index.thresholds.low_sample_rounds;
  const castsText = row.casts.toLocaleString("en-US");
  const teamCasts = team.coverage.casts.toLocaleString("en-US");
  const teamLowRate = team.coverage.low_rate_casts.toLocaleString("en-US");
  const summary =
    `${team.name}, Haven, defense. Viper placeable casts: ${counts.total} in ${counts.cells.size} of 576 cells. ` +
    `Hottest cell ${counts.max} casts.`;

  return (
    <>
      <section className={styles.block} aria-labelledby="heatmap-heading">
        <h2 id="heatmap-heading" className={`label ${styles.blockLabel}`}>
          Heatmap
        </h2>
        <div className={styles.grid}>
          <div className={styles.span7}>
            <Panel active labelledBy="heatmap-title">
              <div className={styles.panelHead}>
                <div>
                  <p className="label">Cast position · primary view</p>
                  <h3 id="heatmap-title" className={`display ${styles.panelTitle}`}>
                    Haven · defense · Viper placeable
                  </h3>
                </div>
                <p className={`mono ${styles.tag}`}>{team.name.toUpperCase()} · OPPONENT</p>
              </div>

              <div className={styles.canvasWrap}>
                <Heatmap geo={geo} counts={counts} summary={summary} />
              </div>

              <div className={styles.legend}>
                <span className="mono">0</span>
                <div className={styles.rampBar} style={{ background: rampGradient(EMBER_RAMP) }} aria-hidden="true" />
                <span className="mono">{counts.max} casts per cell</span>
              </div>
              <p className={`mono ${styles.caption}`}>
                {castsText} casts in {counts.cells.size} of 576 cells, all time windows. Square-root scale, so low
                counts stay visible next to the hottest cell.
              </p>
              <p className={`mono ${styles.caption}`}>
                SITE 1 to {geo.sites.length} are numbered by plant count, SITE 1 is the busiest. Orientation: data axes,
                not checked against the in-game minimap.
              </p>
            </Panel>
          </div>

          <div className={styles.span5}>
            <Panel>
              <EvidenceMeter
                label="Evidence · Viper placeable · defense"
                count={row.rounds_with}
                of={row.rounds_available}
                unit="rounds with at least one Viper placeable cast"
                share={row.share}
                wilson={row.wilson}
                lowSampleBelow={lowSampleBelow}
                notes={[
                  "Placeable here is toxic-screen only. The buy-phase rule in docs/ability-class-check.md counts it as placeable.",
                  `Feed rate: ${teamLowRate} of ${teamCasts} casts for this team came from 1 Hz samples. Per-map counts are not in the aggregate yet.`,
                  `Checked on load: grid total ${counts.total} equals row casts ${row.casts}. Denominator ${roundsInMap} is the complete defense rounds on this map.`,
                ]}
              />
            </Panel>
          </div>
        </div>
      </section>

      <section className={styles.block} aria-labelledby="type-heading">
        <h2 id="type-heading" className={`label ${styles.blockLabel}`}>
          Type
        </h2>
        <div className={styles.grid}>
          <div className={styles.span7}>
            <Panel>
              <div className={styles.typeList}>
                <div className={styles.typeRow}>
                  <p className="label">Display, chosen · Big Shoulders Display 900</p>
                  <p className={`display ${styles.specimenDisplay}`}>
                    {row.rounds_with} / {row.rounds_available} rounds
                  </p>
                </div>
                <div className={styles.typeRow}>
                  <p className="label">Candidate · Archivo 900, width 62</p>
                  <p className={styles.specimenArchivo}>
                    {row.rounds_with} / {row.rounds_available} rounds
                  </p>
                </div>
                <div className={styles.typeRow}>
                  <p className="label">Text · Schibsted Grotesk 400, 17 px, 1.6</p>
                  <p className={styles.specimenText}>
                    Coaches need the pattern first, then the rounds behind it, then the caveats. Every figure carries its
                    denominator.
                  </p>
                </div>
                <div className={styles.typeRow}>
                  <p className="label">Data · JetBrains Mono 400, tabular, slashed zero</p>
                  <p className={`mono ${styles.specimenMono}`}>
                    n = {row.rounds_available} · {pctText(row.share)}% · CI {pctText(row.wilson[0])}–{pctText(row.wilson[1])}%
                  </p>
                </div>
              </div>
            </Panel>
          </div>

          <div className={styles.span5}>
            <Panel>
              <p className="label">Color · OKLCH tokens, contrast on ink-950</p>
              <ul className={styles.swatches}>
                {swatches.map((s) => (
                  <li key={s.name} className={styles.swatch}>
                    <span className={styles.chip} style={{ background: s.css }} aria-hidden="true" />
                    <span className={styles.swatchText}>
                      <span className="mono">--{s.name}</span>
                      <span className={`mono ${styles.swatchMeta}`}>
                        {s.hex} · {s.css}
                      </span>
                      <span className={`mono ${styles.swatchMeta}`}>{s.note}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <div className={styles.ramps}>
                <div>
                  <p className={`label ${styles.rampLabel}`}>Ember · opponent heatmap</p>
                  <div className={styles.rampBar} style={{ background: rampGradient(EMBER_RAMP) }} aria-hidden="true" />
                </div>
                <div>
                  <p className={`label ${styles.rampLabel}`}>Glacier · self-scout heatmap, proposed</p>
                  <div className={styles.rampBar} style={{ background: rampGradient(GLACIER_RAMP) }} aria-hidden="true" />
                </div>
              </div>
            </Panel>
          </div>
        </div>
      </section>

      <section className={styles.block} aria-labelledby="shape-heading">
        <h2 id="shape-heading" className={`label ${styles.blockLabel}`}>
          Panel and glyphs
        </h2>
        <div className={styles.grid}>
          <div className={styles.span5}>
            <div className={styles.shapeList}>
              <Panel>
                <p className="label">Default</p>
                <p className={styles.specimenText}>1 px rule, 12 px notch top-right, no shadow, 2 px radius.</p>
              </Panel>
              <Panel active>
                <p className="label">Active · corner brackets</p>
                <p className={styles.specimenText}>Marks the view in focus. Brackets are the only extra mark.</p>
              </Panel>
              <Panel>
                <p className="label">Focus · 2 px ring, 3 px offset</p>
                <div className={styles.forcedFocus}>
                  <span className={`mono ${styles.specimenMono}`}>Focusable row</span>
                </div>
              </Panel>
            </div>
          </div>

          <div className={styles.span7}>
            <Panel>
              <p className="label">Glyphs · 24 px grid, 1.5 px stroke, square caps</p>
              <ul className={styles.glyphs}>
                {GLYPH_NAMES.map((name) => (
                  <li key={name} className={styles.glyph}>
                    <span className={styles.glyphIcon}>
                      <Glyph name={name} size={32} />
                    </span>
                    <span className="mono">{GLYPH_LABELS[name]}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      </section>
    </>
  );
}
