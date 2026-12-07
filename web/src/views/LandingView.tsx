import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import Lenis from "lenis";
import { gsap, ScrollTrigger, SplitText, useGSAP } from "../lib/motion";
import { EvidenceMeter } from "../components/EvidenceMeter";
import { CAST_GRID, Heatmap } from "../components/Heatmap";
import { Panel } from "../components/Panel";
import { ErrorState, Skeleton } from "../components/States";
import type { CellCounts } from "../lib/casts";
import { rampAt } from "../lib/color";
import type { IndexFile, MapGeo, MapsFile, TeamFile } from "../lib/data";
import { fmtInt, pct, pctRange } from "../lib/format";
import { loadIndex, loadMaps, loadTeam } from "../lib/loader";
import { EMBER_RAMP } from "../lib/palette";
import { bodyFor, cellCounts, rowView, WINDOWS, windowTotals } from "../lib/selectors";
import { useAsync } from "../lib/useAsync";
import styles from "./Landing.module.css";

const FLYQUEST = "52324";
const CLOUD9 = "79";
const BOOT_KEY = "skyline-boot-seen";
const WINDOW_NAMES = ["Buy phase", "0 to 20 s", "20 to 40 s", "40 s and later"];

const reducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Four window layers (buy phase, then the three live windows). Each is faded by scroll position. */
export function replayWeights(p: number): number[] {
  const centres = [0.125, 0.375, 0.625, 0.875];
  return centres.map((c) => Math.max(0, 1 - Math.abs(p - c) / 0.25));
}

const argmax = (xs: number[]): number => xs.reduce((best, x, i) => (x > xs[best] ? i : best), 0);

function ReplayCanvas({
  geo,
  layers,
  weightsRef,
  drawRef,
}: {
  geo: MapGeo;
  layers: CellCounts[];
  weightsRef: MutableRefObject<number[]>;
  drawRef: MutableRefObject<(() => void) | null>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const draw = (): void => {
    const canvas = ref.current;
    if (!canvas) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const sb = geo.bins;
    ctx.fillStyle = "#262e3a";
    for (const idx of geo.walkable) {
      ctx.fillRect((idx % sb) * (w / sb), h - (Math.floor(idx / sb) + 1) * (h / sb), w / sb + 0.5, h / sb + 0.5);
    }
    const gw = w / CAST_GRID;
    const gh = h / CAST_GRID;
    layers.forEach((layer, i) => {
      const weight = weightsRef.current[i] ?? 0;
      if (weight <= 0) return;
      for (const [cell, n] of layer.cells) {
        const row = Math.floor(cell / CAST_GRID);
        const col = cell % CAST_GRID;
        const t = layer.max > 0 ? Math.sqrt(n / layer.max) : 0;
        const c = rampAt(EMBER_RAMP, t);
        ctx.fillStyle = `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${(weight * c.alpha).toFixed(3)})`;
        ctx.fillRect(col * gw, h - (row + 1) * gh, gw, gh);
      }
    });
  };
  useEffect(() => {
    drawRef.current = draw;
    draw();
    const ro = new ResizeObserver(draw);
    if (ref.current) ro.observe(ref.current);
    return () => {
      ro.disconnect();
      drawRef.current = null;
    };
    // draw reads refs and props that only change with the data
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, layers]);
  return (
    <canvas
      ref={ref}
      className={styles.replayCanvas}
      role="img"
      aria-label="Haven, defense, Viper placeable casts by time in round. The active window is listed beside the map."
      style={{ aspectRatio: String((geo.bounds[2] - geo.bounds[0]) / (geo.bounds[3] - geo.bounds[1])) }}
    />
  );
}

export default function LandingView() {
  const rootRef = useRef<HTMLDivElement>(null);
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const replayRef = useRef<HTMLElement>(null);
  const drawRef = useRef<(() => void) | null>(null);
  const weightsRef = useRef<number[]>([1, 0, 0, 0]);
  const team = useAsync<TeamFile>(() => loadTeam(FLYQUEST), "team:52324");
  const cloud = useAsync<TeamFile>(() => loadTeam(CLOUD9), "team:79");
  const maps = useAsync<MapsFile>(loadMaps, "maps");
  const index = useAsync<IndexFile>(loadIndex, "index");
  const [boot, setBoot] = useState<boolean>(() => !reducedMotion() && sessionStorage.getItem(BOOT_KEY) !== "1");
  const [active, setActive] = useState(0);
  const [manual, setManual] = useState(0);
  const [hoverWindow, setHoverWindow] = useState<number | null>(null);

  const data = useMemo(() => {
    if (team.status !== "ready" || maps.status !== "ready" || index.status !== "ready") return null;
    const t = team.data;
    const body = bodyFor(t, "haven", "all");
    if (!body) return null;
    const threshold = index.data.thresholds.low_sample_rounds;
    const evidence = rowView(t, "haven", "all", "defender", "viper", "placeable", threshold);
    const layers = WINDOWS.map((w) => cellCounts(body, "cast", "defender", "viper", "placeable", w));
    const totals = windowTotals(body, "defender", "viper", "placeable");
    const all = cellCounts(body, "cast", "defender", "viper", "placeable", "all");
    const op = body.operator.defender;
    return { body, evidence, layers, totals, all, op, geo: maps.data.haven, threshold, hold: body.hold_mode };
  }, [team, maps, index]);

  const cloudView = useMemo(() => {
    if (cloud.status !== "ready" || index.status !== "ready") return null;
    const body = bodyFor(cloud.data, "lotus", "all");
    if (!body) return null;
    const top = body.utility
      .filter((r) => r.side === "defender" && r.class === "placeable")
      .sort((a, b) => b.rounds_with - a.rounds_with)[0];
    return { top, name: cloud.data.name, threshold: index.data.thresholds.low_sample_rounds };
  }, [cloud, index]);

  // Boot: once per session, under about a second, skippable by key or pointer. Never under reduced motion.
  useEffect(() => {
    if (!boot) return undefined;
    const done = () => {
      sessionStorage.setItem(BOOT_KEY, "1");
      setBoot(false);
    };
    const t = window.setTimeout(done, 1100);
    window.addEventListener("keydown", done, { once: true });
    window.addEventListener("pointerdown", done, { once: true });
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", done);
      window.removeEventListener("pointerdown", done);
    };
  }, [boot]);

  // Smooth scroll on this page only. One ticker drives Lenis and ScrollTrigger.
  useEffect(() => {
    if (reducedMotion()) return undefined;
    const lenis = new Lenis({ lerp: 0.1, autoRaf: false });
    const tick = (time: number) => lenis.raf(time * 1000);
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    return () => {
      gsap.ticker.remove(tick);
      lenis.destroy();
    };
  }, []);

  // Headline: SplitText lines rise through a mask once the fonts are ready. Reduced motion shows it at once.
  useGSAP(
    () => {
      if (!headlineRef.current) return undefined;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        let split: SplitText | null = null;
        void document.fonts.ready.then(() => {
          if (!headlineRef.current) return;
          split = SplitText.create(headlineRef.current, {
            type: "lines",
            mask: "lines",
            autoSplit: true,
            onSplit: (s) => gsap.from(s.lines, { yPercent: 110, duration: 0.9, ease: "power3.out", stagger: 0.07 }),
          });
        });
        return () => split?.revert();
      });
      return () => mm.revert();
    },
    { scope: rootRef, dependencies: [data] },
  );

  // Round replayed: a 150 percent pin on wide screens. The map scrubs through the four windows and
  // the counters beside it follow. Narrow or reduced-motion screens use the tabs instead.
  useGSAP(
    () => {
      if (!data || !replayRef.current) return undefined;
      const mm = gsap.matchMedia();
      mm.add("(min-width: 900px) and (prefers-reduced-motion: no-preference)", () => {
        let last = -1;
        const st = ScrollTrigger.create({
          trigger: replayRef.current,
          start: "top top",
          end: "+=150%",
          pin: true,
          scrub: 0.6,
          onUpdate: (self) => {
            weightsRef.current = replayWeights(self.progress);
            drawRef.current?.();
            const idx = argmax(weightsRef.current);
            if (idx !== last) {
              last = idx;
              setActive(idx);
            }
          },
        });
        return () => st.kill();
      });
      return () => mm.revert();
    },
    { scope: rootRef, dependencies: [data] },
  );

  // Static replay (narrow screens and reduced motion): one layer at a time, chosen with the tabs.
  useEffect(() => {
    if (!data) return;
    const wide = window.matchMedia("(min-width: 900px) and (prefers-reduced-motion: no-preference)").matches;
    if (wide) return;
    weightsRef.current = [0, 1, 2, 3].map((i) => (i === manual ? 1 : 0));
    drawRef.current?.();
    setActive(manual);
  }, [manual, data]);

  // Operator reticle: hovering a ring shows its window. Clicking a ring pins it as the window to read.
  const opWindow = hoverWindow ?? manual;

  if (team.status === "loading" || maps.status === "loading" || index.status === "loading") {
    // Same hero and replay space as the loaded page, so the data arriving does not move the layout.
    return (
      <div className={styles.page}>
        <nav className={styles.topnav} aria-label="Landing">
          <a href="#/" className={`display ${styles.wordmark}`}>
            Skyline Scout
          </a>
        </nav>
        <section className={styles.hero} aria-labelledby="headline">
          <div className={styles.heroCopy}>
              <h1 id="headline" className={`display ${styles.headline}`}>
              Where they set up. How sure we are.
            </h1>
            <p className={styles.lede}>
              Each number is a count from the export, shown with its denominator, its interval and the share of rounds
              sampled at 1 Hz.
            </p>
          </div>
          <div className={styles.heroPanel}>
            <Skeleton lines={3} label="Loading the example" />
          </div>
        </section>
        <div className={styles.replayPlaceholder} aria-hidden="true" />
      </div>
    );
  }
  if (team.status === "error" || maps.status === "error" || index.status === "error") {
    const message =
      team.status === "error" ? team.message : maps.status === "error" ? maps.message : index.status === "error" ? index.message : "";
    return <ErrorState title="The briefing data is missing" message={message} />;
  }
  if (!data) return <ErrorState title="No Haven data in this build" message="Run the pipeline build, then npm run data:sync." />;

  const i = index.data;
  const holdKeys = ["0-20s", "20-40s", "40s+"] as const;
  const holdWindow = holdKeys[Math.max(0, Math.min(2, opWindow - 1))];
  const hold = data.hold[holdWindow];
  const evidence = data.evidence;
  const maxTotal = Math.max(1, ...WINDOWS.map((w) => data.totals[w]));

  return (
    <div className={styles.page} ref={rootRef}>
      {boot ? (
        <div className={styles.boot} aria-hidden="true">
          <p className={`display ${styles.bootWord}`}>Skyline Scout</p>
          <p className="mono">
            {i.teams.length} teams · {i.teams.reduce((s, t) => s + t.series, 0)} series ·{" "}
            {fmtInt(i.teams.reduce((s, t) => s + t.rounds, 0))} rounds loaded
          </p>
        </div>
      ) : null}

      <nav className={styles.topnav} aria-label="Landing">
        <a href="#/" className={`display ${styles.wordmark}`}>
          Skyline Scout
        </a>
        <div className={styles.navLinks}>
          <a href="#/app">Scouting board</a>
          <a href="#/method">Method</a>
          <a href="#/credits">Credits</a>
        </div>
      </nav>

      <section className={styles.hero} aria-labelledby="headline">
        <div className={styles.heroCopy}>
          <h1 id="headline" ref={headlineRef} className={`display ${styles.headline}`}>
            Where they set up. How sure we are.
          </h1>
          <p className={styles.lede}>
            Each number is a count from the export, shown with its denominator, its interval and the share of rounds
            sampled at 1 Hz. The example is FlyQuest Red on Haven, defense: Viper placeable utility.
          </p>
          <div className={styles.ctas}>
            <a className={`mono ${styles.primary}`} href="#/app">
              Open the scouting board
            </a>
            <a className={`mono ${styles.secondary}`} href="#/method">
              How the numbers are made
            </a>
          </div>
        </div>
        <Panel className={styles.heroPanel}>
          <Heatmap
            geo={data.geo}
            counts={data.all}
            scale="sqrt"
            smooth={false}
            summary={`FlyQuest Red, Haven, defense, Viper placeable casts: ${data.all.total} casts in ${data.all.cells.size} cells.`}
          />
          <p className={`mono ${styles.heroCaption}`}>
            n = {evidence.of} rounds · {evidence.count} with a Viper placeable cast · {pct(evidence.share)} (95% CI{" "}
            {pctRange(evidence.wilson)})
          </p>
        </Panel>
      </section>

      <section id="replay" ref={replayRef} className={styles.replay} aria-labelledby="replay-heading">
        <div className={styles.replayInner}>
          <div className={styles.replayMap}>
            <h2 id="replay-heading" className="label">
              The round, replayed
            </h2>
            <ReplayCanvas geo={data.geo} layers={data.layers} weightsRef={weightsRef} drawRef={drawRef} />
            <div className={styles.tabs} role="group" aria-label="Time window">
              {WINDOW_NAMES.map((name, k) => (
                <button
                  key={name}
                  type="button"
                  className={`mono ${styles.tab}`}
                  aria-pressed={manual === k}
                  onClick={() => setManual(k)}
                >
                  {name}
                </button>
              ))}
            </div>
          </div>
          <ol className={styles.counters} aria-label="Casts by window">
            {WINDOWS.map((w, k) => (
              <li key={w} className={`${styles.counter} ${active === k ? styles.counterOn : ""}`}>
                <span className="mono">{WINDOW_NAMES[k]}</span>
                <span className={`display ${styles.counterNumber}`}>{fmtInt(data.totals[w])}</span>
                <span className={styles.bar} aria-hidden="true">
                  <span style={{ width: `${(data.totals[w] / maxTotal) * 100}%` }} />
                </span>
                <span className="mono">casts, Viper placeable, defense</span>
              </li>
            ))}
            <li className={styles.counterNote}>
              <p className="mono">
                Most Viper placeables are set in the buy phase. Counts are casts, not rounds. Denominator for the rounds
                is {evidence.of}.
              </p>
            </li>
          </ol>
        </div>
      </section>

      <section className={styles.operator} aria-labelledby="operator-heading">
        <div className={styles.twoCol}>
          <Panel>
            <h2 id="operator-heading" className="label">
              Operator watch · Haven, defense
            </h2>
            <div className={styles.reticleRow}>
              <svg viewBox="0 0 200 200" className={styles.reticle} role="group" aria-label="Three rings, one per hold window. Click a ring to read that window.">
                {[2, 1, 0].map((k) => (
                  <circle
                    key={k}
                    cx="100"
                    cy="100"
                    r={24 + k * 26}
                    className={opWindow === k + 1 ? styles.ringOn : styles.ring}
                    tabIndex={0}
                    role="button"
                    aria-label={`${holdKeys[k]} hold window`}
                    onPointerEnter={() => setHoverWindow(k + 1)}
                    onPointerLeave={() => setHoverWindow(null)}
                    onFocus={() => setHoverWindow(k + 1)}
                    onBlur={() => setHoverWindow(null)}
                    onClick={() => setManual(k + 1)}
                  />
                ))}
              </svg>
              <div className={styles.opFacts}>
                <p className={`display ${styles.opNumber}`}>
                  {data.op ? `${data.op.bought} / ${data.op.rounds}` : "n/a"}
                </p>
                <p className="mono">
                  rounds with an Operator at freezetime end
                  {data.op ? `, ${pct(data.op.buy_rate)} (95% CI ${pctRange(data.op.wilson)})` : ""}
                </p>
                <p>
                  Main holder: {data.op?.holders[0] ? `${data.op.holders[0].agent}, ${data.op.holders[0].rounds} rounds` : "none recorded"}.
                  Handoffs: {data.op?.handoffs_in_round ?? 0} inside rounds, {data.op?.handoffs_between_rounds ?? 0} between rounds.
                </p>
                <p className="mono">
                  {holdWindow} window: forward {hold?.forward ?? 0}, passive {hold?.passive ?? 0} position samples
                  {hold?.share_forward != null ? ` (${pct(hold.share_forward)} forward)` : ""}.
                </p>
                <p className={`mono ${styles.muted}`}>Hold denominators are position samples, not rounds.</p>
              </div>
            </div>
          </Panel>

          <Panel>
            <h2 id="evidence-heading" className="label">
              Evidence, with its sample
            </h2>
            <EvidenceMeter
              label="FlyQuest Red · Haven · defense · Viper placeable"
              count={evidence.count}
              of={evidence.of}
              unit="rounds with at least one Viper placeable cast"
              share={evidence.share}
              wilson={evidence.wilson}
              lowSampleBelow={data.threshold}
              oneHz={evidence.oneHz}
              excluded={false}
            />
          </Panel>
        </div>
      </section>

      <section className={styles.mirror} aria-labelledby="mirror-heading">
        <div className={styles.mirrorInner}>
          <h2 id="mirror-heading" className={`display ${styles.mirrorTitle}`}>
            Are we predictable?
          </h2>
          <div>
            {cloudView?.top ? (
              <p className="mono">
                {cloudView.name} on Lotus, defense: {cloudView.top.agent} placeable in {cloudView.top.rounds_with} of{" "}
                {cloudView.top.rounds_available} rounds ({pct(cloudView.top.share)}, 95% CI {pctRange(cloudView.top.wilson)}).
                {cloudView.top.rounds_available < cloudView.threshold ? " Low sample." : ""}
              </p>
            ) : (
              <p className="mono">Cloud9 example not available in this build.</p>
            )}
            <p className={styles.mirrorCopy}>
              The same two views run for Cloud9 and Cloud9 GC, in the sky palette, so the team can check its own habits
              with the same evidence.
            </p>
            <a className={`mono ${styles.secondary}`} href="#/app/mirror/79">
              Open mirror scout
            </a>
          </div>
        </div>
      </section>

      <section className={styles.hood} aria-labelledby="hood-heading">
        <h2 id="hood-heading" className="label">
          Under the hood
        </h2>
        <Schematic />
        <div className={styles.hoodCopy}>
          <p>
            Stream the feed, derive rounds, join utility casts to the ability supplement, then aggregate counts with
            denominators. Landing points are estimates and are labelled as such.
          </p>
          <p className="mono">
            JetBrains tooling: this repository commits its IDE project configuration under .idea. A full account of which
            JetBrains and Junie tools were used, and for what, is still to be written.
          </p>
        </div>
      </section>

      <footer className={styles.footer}>
        <p>
          Built for the Cloud9 x JetBrains Sky&apos;s The Limit Hackathon 2026. Match data provided by GRID. VALORANT and
          League of Legends are trademarks of Riot Games, Inc. This project is not endorsed by Riot Games.
        </p>
        <p className="mono">
          <a href="#/method">Method</a> · <a href="#/credits">Credits</a> · <a href="#/styleguide">Styleguide</a>
        </p>
      </footer>
    </div>
  );
}

/** Pipeline schematic. Its lines draw on scroll. Reduced motion shows them drawn. */
function Schematic() {
  const ref = useRef<SVGSVGElement>(null);
  useGSAP(
    () => {
      const lines = ref.current?.querySelectorAll<SVGPathElement>("path[data-draw]");
      if (!lines || lines.length === 0) return undefined;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          lines,
          { strokeDashoffset: 1 },
          {
            strokeDashoffset: 0,
            ease: "none",
            stagger: 0.2,
            scrollTrigger: { trigger: ref.current, start: "top 80%", end: "bottom 40%", scrub: true },
          },
        );
      });
      return () => mm.revert();
    },
    { scope: ref },
  );
  const stages = ["Stream", "Rounds", "Casts", "Aggregates", "Board"];
  const step = 176;
  return (
    <svg ref={ref} viewBox={`0 0 ${step * 4 + 160} 110`} className={styles.schematic} role="img" aria-label={`Pipeline: ${stages.join(", then ")}`}>
      {stages.map((s, k) => (
        <g key={s}>
          <rect x={k * step} y={24} width={160} height={62} className={styles.stage} />
          <text x={k * step + 80} y={60} textAnchor="middle" className={styles.stageText}>
            {s}
          </text>
          {k < stages.length - 1 ? (
            <path data-draw d={`M ${k * step + 160} 55 L ${(k + 1) * step} 55`} pathLength={1} className={styles.line} />
          ) : null}
        </g>
      ))}
    </svg>
  );
}
