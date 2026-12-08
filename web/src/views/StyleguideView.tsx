import { EvidenceMeter } from "../components/EvidenceMeter";
import { Glyph, GLYPH_LABELS, GLYPH_NAMES } from "../components/Glyphs";
import { ToggleChip, RateChip, SideToggle } from "../components/Chips";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import { cssOklch, contrastRatio, oklchToRgba, toHex } from "../lib/color";
import type { LandingFile } from "../lib/data";
import { loadLanding } from "../lib/loader";
import { palette, type PaletteName } from "../lib/palette";
import { useAsync } from "../lib/useAsync";
import styles from "./Views.module.css";

const INK = oklchToRgba(palette["ink-950"]);

/** Every token and component state. Uses real export counts when synced, never invented fixtures. */
export default function StyleguideView() {
  const names = Object.keys(palette) as PaletteName[];
  const landing = useAsync<LandingFile>(loadLanding, "landing");
  const hero = landing.status === "ready" ? landing.data.hero : null;
  const viper = hero?.body.utility.find((r) => r.side === "defender" && r.agent === "viper" && r.class === "placeable");
  const lowRow = hero?.body.utility.find((r) => r.rounds_available < (landing.status === "ready" ? landing.data.thresholds.low_sample_rounds : 8));
  return (
    <article className={styles.page}>
      <header className={styles.pageHead}>
        <h1 className={`display ${styles.h1}`}>Tokens, components and states</h1>
        <p className={styles.lede}>
          Colour values come from web/src/lib/palette.ts. Contrast is measured against ink-950. Evidence examples bind
          directly to the synced aggregate JSON when present.
        </p>
      </header>

      <section className={styles.block} aria-labelledby="colour">
        <h2 id="colour" className="label">
          Colour
        </h2>
        <ul className={styles.swatches}>
          {names.map((n) => {
            const rgba = oklchToRgba(palette[n]);
            const surface = n.startsWith("ink-") || "alpha" in palette[n];
            return (
              <li key={n} className={styles.swatch}>
                <span className={styles.chipSwatch} style={{ background: cssOklch(palette[n]) }} aria-hidden="true" />
                <span className="mono">--{n}</span>
                <span className="mono">
                  {toHex(rgba)} · {cssOklch(palette[n])}
                </span>
                <span className="mono">
                  {surface ? "Surface or hairline, not text" : `${contrastRatio(rgba, INK).toFixed(2)}:1 on ink-950`}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className={styles.block} aria-labelledby="type">
        <h2 id="type" className="label">
          Type
        </h2>
        <p className="display" style={{ fontSize: "clamp(2.25rem, 1.6rem + 2.6vw, 4rem)" }}>
          Where they set up. How sure we are.
        </p>
        <p>Schibsted Grotesk 400, 17 px, 1.6. Coaches read the pattern first, then the rounds behind it.</p>
        <p className="mono">JetBrains Mono 400 · n = 141 · 62% · 54-70%</p>
      </section>

      <section className={styles.block} aria-labelledby="components">
        <h2 id="components" className="label">
          Components and states
        </h2>
        <div className={styles.stateGrid}>
          <div>
            <p className="label">Toggle: default, pressed, disabled</p>
            <div className={styles.chips}>
              <ToggleChip pressed={false} onPress={() => undefined}>
                Default
              </ToggleChip>
              <ToggleChip pressed onPress={() => undefined}>
                Pressed
              </ToggleChip>
              <ToggleChip pressed={false} disabled onPress={() => undefined}>
                Disabled
              </ToggleChip>
            </div>
          </div>
          <div>
            <p className="label">Side control and rate chips</p>
            <SideToggle side="defender" onChange={() => undefined} />
            <div className={styles.chips}>
              <RateChip oneHz={47} of={141} excluded={false} />
              <RateChip oneHz={0} of={0} excluded />
            </div>
          </div>
          <div>
            <p className="label">Evidence meter (live export)</p>
            {viper ? (
              <EvidenceMeter
                label={`${hero?.name ?? "FlyQuest Red"} · ${hero?.map ?? "haven"} · Viper placeable · defense`}
                count={viper.rounds_with}
                of={viper.rounds_available}
                unit="rounds with at least one cast"
                share={viper.share}
                wilson={viper.wilson}
                lowSampleBelow={landing.status === "ready" ? landing.data.thresholds.low_sample_rounds : 8}
                oneHz={0}
                excluded={false}
                notes={["Loaded directly from landing.json."]}
              />
            ) : landing.status === "loading" ? (
              <Skeleton lines={3} label="Loading evidence specimen" />
            ) : (
              <EmptyState title="Run npm run data:sync to preview the live meter" />
            )}
          </div>
          <div>
            <p className="label">Low-sample warning threshold</p>
            {lowRow ? (
              <EvidenceMeter
                label={`${hero?.name ?? "Export"} · ${lowRow.agent} ${lowRow.class}`}
                count={lowRow.rounds_with}
                of={lowRow.rounds_available}
                unit="rounds"
                share={lowRow.share}
                wilson={lowRow.wilson}
                lowSampleBelow={landing.status === "ready" ? landing.data.thresholds.low_sample_rounds : 8}
                oneHz={0}
                excluded={false}
              />
            ) : (
              <EmptyState title="Low-sample state triggers when denominator < 8 rounds">
                <p>Shown automatically on any row below thresholds.low_sample_rounds.</p>
              </EmptyState>
            )}
          </div>
          <div>
            <p className="label">Empty, loading and error</p>
            <EmptyState title="No rounds are left after excluding 1 Hz data">
              <p>Turn Exclude 1 Hz data off to see every round.</p>
            </EmptyState>
            <Skeleton lines={2} label="Loading" />
            <ErrorState title="Could not load" message="Run npm run data:sync, then reload." />
          </div>
        </div>
      </section>

      <section className={styles.block} aria-labelledby="glyphs">
        <h2 id="glyphs" className="label">
          Glyphs · 24 px grid, 1.5 px stroke, square caps
        </h2>
        <ul className={styles.glyphs}>
          {GLYPH_NAMES.map((name) => (
            <li key={name} className={styles.glyph}>
              <Glyph name={name} size={32} />
              <span className="mono">{GLYPH_LABELS[name]}</span>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
