import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { EvidenceMeter } from "../components/EvidenceMeter";
import { CAST_GRID, Heatmap } from "../components/Heatmap";
import { Panel } from "../components/Panel";
import { ErrorState, Skeleton } from "../components/States";
import type { CellCounts } from "../lib/casts";
import { rampAt } from "../lib/color";
import type { LandingFile, MapGeo } from "../lib/data";
import { fmtInt, pct, pctRange } from "../lib/format";
import { loadLanding } from "../lib/loader";
import { EMBER_RAMP } from "../lib/palette";
import { cellCounts, WINDOWS, windowTotals } from "../lib/selectors";
import { useAsync } from "../lib/useAsync";
import styles from "./Landing.module.css";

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
  const landing = useAsync<LandingFile>(loadLanding, "landing");
  const [active, setActive] = useState(0);
  const [manual, setManual] = useState(0);
  const [hoverWindow, setHoverWindow] = useState<number | null>(null);

  const data = useMemo(() => {
    if (landing.status !== "ready" || !landing.data.hero) return null;
    const { body, one_hz_body, geo } = landing.data.hero;
    const threshold = landing.data.thresholds.low_sample_rounds;
    const row = body.utility.find((r) => r.side === "defender" && r.agent === "viper" && r.class === "placeable");
    const oneHzRow = one_hz_body?.utility.find(
      (r) => r.side === "defender" && r.agent === "viper" && r.class === "placeable",
    );
    const evidence = {
      count: row?.rounds_with ?? 0,
      of: row?.rounds_available ?? body.rounds.defender ?? 0,
      share: row?.share ?? null,
      wilson: row?.wilson ?? ([0, 1] as const),
      oneHz: oneHzRow?.rounds_with ?? 0,
    };
    const layers = WINDOWS.map((w) => cellCounts(body, "cast", "defender", "viper", "placeable", w));
    const totals = windowTotals(body, "defender", "viper", "placeable");
    const all = cellCounts(body, "cast", "defender", "viper", "placeable", "all");
    const op = body.operator.defender;
    return { body, evidence, layers, totals, all, op, geo, threshold, hold: body.hold_mode };
  }, [landing]);

  const cloudView = useMemo(() => {
    if (landing.status !== "ready" || !landing.data.mirror) return null;
    const { name, top } = landing.data.mirror;
    return { top, name, threshold: landing.data.thresholds.low_sample_rounds };
  }, [landing]);

  // Smooth scroll and SplitText headline reveal: lazy-loaded so the initial mobile paint does not wait for GSAP/Lenis.
  useEffect(() => {
    if (reducedMotion()) return undefined;
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    void Promise.all([import("lenis"), import("../lib/motion")]).then(([{ default: Lenis }, { gsap, ScrollTrigger, SplitText }]) => {
      if (cancelled) return;
      const lenis = new Lenis({ lerp: 0.1, autoRaf: false });
      const tick = (time: number) => lenis.raf(time * 1000);
      lenis.on("scroll", ScrollTrigger.update);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      const mm = gsap.matchMedia();
      mm.add("(min-width: 900px) and (prefers-reduced-motion: no-preference)", () => {
        let split: InstanceType<typeof SplitText> | null = null;
        if (headlineRef.current) {
          void document.fonts.ready.then(() => {
            if (cancelled || !headlineRef.current) return;
            split = SplitText.create(headlineRef.current, {
              type: "lines",
              mask: "lines",
              autoSplit: true,
              onSplit: (s) => gsap.from(s.lines, { yPercent: 110, duration: 0.9, ease: "power3.out", stagger: 0.07 }),
            });
          });
        }
        return () => split?.revert();
      });

      cleanup = () => {
        mm.revert();
        gsap.ticker.remove(tick);
        lenis.destroy();
      };
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  // Round replayed: a 150 percent pin on wide screens. The map scrubs through the four windows and
  // the counters beside it follow. Narrow or reduced-motion screens use the tabs instead.
  useEffect(() => {
    if (!data || !replayRef.current || reducedMotion()) return undefined;
    if (!window.matchMedia("(min-width: 900px) and (prefers-reduced-motion: no-preference)").matches) return undefined;
    let cancelled = false;
    let kill: (() => void) | undefined;
    void import("../lib/motion").then(({ gsap, ScrollTrigger }) => {
      if (cancelled || !replayRef.current) return;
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
      kill = () => mm.revert();
    });
    return () => {
      cancelled = true;
      kill?.();
    };
  }, [data]);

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

  if (landing.status === "error") {
    return <ErrorState title="The briefing data is missing" message={landing.message} />;
  }
  if (landing.status === "ready" && !data) {
    return <ErrorState title="No Haven data in this build" message="Run the pipeline build, then npm run data:sync." />;
  }

  const holdKeys = ["0-20s", "20-40s", "40s+"] as const;
  const holdWindow = holdKeys[Math.max(0, Math.min(2, opWindow - 1))];
  const hold = data?.hold[holdWindow];
  const evidence = data?.evidence;
  const maxTotal = data ? Math.max(1, ...WINDOWS.map((w) => data.totals[w])) : 1;

  return (
    <div className={styles.page} ref={rootRef}>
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
          {data && evidence ? (
            <>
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
            </>
          ) : (
            <Skeleton lines={3} label="Loading the example" />
          )}
        </Panel>
      </section>

      {data && evidence ? (
        <>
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
                    Most Viper placeables are set in the buy phase. Counts are casts, not rounds. Denominator for the
                    rounds is {evidence.of}.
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
                  <svg
                    viewBox="0 0 200 200"
                    className={styles.reticle}
                    role="group"
                    aria-label="Three rings, one per hold window. Click a ring to read that window."
                  >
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
                      Main holder:{" "}
                      {data.op?.holders[0] ? `${data.op.holders[0].agent}, ${data.op.holders[0].rounds} rounds` : "none recorded"}
                      . Handoffs: {data.op?.handoffs_in_round ?? 0} inside rounds,{" "}
                      {data.op?.handoffs_between_rounds ?? 0} between rounds.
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
        </>
      ) : (
        <div className={styles.replayPlaceholder} aria-hidden="true" />
      )}

      <section className={styles.mirror} aria-labelledby="mirror-heading">
        <div className={styles.mirrorInner}>
          <h2 id="mirror-heading" className={`display ${styles.mirrorTitle}`}>
            Are we predictable?
          </h2>
          <div>
            {cloudView?.top ? (
              <p className="mono">
                {cloudView.name} on Lotus, defense: {cloudView.top.agent} placeable in {cloudView.top.rounds_with} of{" "}
                {cloudView.top.rounds_available} rounds ({pct(cloudView.top.share)}, 95% CI{" "}
                {pctRange(cloudView.top.wilson)}).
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
  useEffect(() => {
    if (!ref.current || reducedMotion()) return undefined;
    let cancelled = false;
    let revert: (() => void) | undefined;
    void import("../lib/motion").then(({ gsap }) => {
      if (cancelled || !ref.current) return;
      const lines = ref.current.querySelectorAll<SVGPathElement>("path[data-draw]");
      if (lines.length === 0) return;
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
      revert = () => mm.revert();
    });
    return () => {
      cancelled = true;
      revert?.();
    };
  }, []);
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
