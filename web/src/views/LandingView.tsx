import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import Lenis from "lenis";
import type { CellCounts } from "../lib/casts";
import { gsap, ScrollTrigger, useGSAP } from "../lib/motion";
import { EvidenceMeter } from "../components/EvidenceMeter";
import { Heatmap } from "../components/Heatmap";
import { EmptyState, ErrorState, Skeleton } from "../components/States";
import { CAST_GRID } from "../components/Heatmap";
import type { IndexFile, MapGeo, MapsFile, TeamFile } from "../lib/data";
import { fmtInt, pct, pctRange } from "../lib/format";
import { loadIndex, loadMaps, loadTeam } from "../lib/loader";
import { bodyFor, cellCounts, rowView, WINDOWS, windowTotals, type WindowKey } from "../lib/selectors";
import { useAsync } from "../lib/useAsync";
import styles from "./Landing.module.css";

const FLYQUEST = "52324";
const CLOUD9 = "79";
const BOOT_KEY = "skyline-boot-seen";

const reducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Replay layers for the three hold windows. Each layer is faded by the scroll position. */
function replayWeights(p: number): [number, number, number] {
  const centres = [1 / 6, 1 / 2, 5 / 6];
  return centres.map((c) => Math.max(0, 1 - Math.abs(p - c) / (1 / 3))) as [number, number, number];
}

function ReplayCanvas({
  geo,
  layers,
  weightsRef,
  drawRef,
}: {
  geo: MapGeo;
  layers: CellCounts[];
  weightsRef: MutableRefObject<[number, number, number]>;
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
      const alpha = weightsRef.current[i];
      if (alpha <= 0) return;
      for (const [cell, n] of layer.cells) {
        const row = Math.floor(cell / CAST_GRID);
        const col = cell % CAST_GRID;
        const t = layer.max > 0 ? Math.sqrt(n / layer.max) : 0;
        ctx.fillStyle = `rgba(${Math.round(240 - 60 * t)}, ${Math.round(90 + 110 * t)}, ${Math.round(40 + 60 * t)}, ${(alpha * (0.25 + 0.75 * t)).toFixed(3)})`;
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
    // draw reads refs and props that change only when the data changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, layers]);
  return (
    <canvas
      ref={ref}
      className={styles.replayCanvas}
      role="img"
      aria-label="Haven, defense, Viper placeable casts by time in round. Scroll or use the buttons to change the window."
      style={{ aspectRatio: String((geo.bounds[2] - geo.bounds[0]) / (geo.bounds[3] - geo.bounds[1])) }}
    />
  );
}

export default function LandingView() {
  const rootRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<(() => void) | null>(null);
  const team = useAsync<TeamFile>(() => loadTeam(FLYQUEST), "team:52324");
  const cloud = useAsync<TeamFile>(() => loadTeam(CLOUD9), "team:79");
  const maps = useAsync<MapsFile>(loadMaps, "maps");
  const index = useAsync<IndexFile>(loadIndex, "index");
  const [boot, setBoot] = useState<boolean>(() => !reducedMotion() && sessionStorage.getItem(BOOT_KEY) !== "1");
  const [manualWindow, setManualWindow] = useState<WindowKey>("0-20s");
  const weightsRef = useRef<[number, number, number]>([1, 0, 0]);
  const [hoverWindow, setHoverWindow] = useState<WindowKey | null>(null);

  const data = useMemo(() => {
    if (team.status !== "ready" || maps.status !== "ready" || index.status !== "ready") return null;
    const t = team.data;
    const body = bodyFor(t, "haven", "all");
    if (!body) return null;
    const threshold = index.data.thresholds.low_sample_rounds;
    // Viper placeable only, the same pattern as the approved style tile.
    const evidence = rowView(t, "haven", "all", "defender", "viper", "placeable", threshold);
    const layers = WINDOWS.slice(1).map((w) => cellCounts(body, "cast", "defender", "viper", "placeable", w));
    const windowTot = windowTotals(body, "defender", "viper", "placeable");
    const op = body.operator.defender;
    const hold = body.hold_mode;
    const top = body.utility
      .filter((r) => r.side === "defender" && r.class === "placeable")
      .sort((a, b) => b.rounds_with - a.rounds_with)[0];
    const all = cellCounts(body, "cast", "defender", "viper", "placeable", "all");
    return { t, body, evidence, layers, windowTot, op, hold, top, all, geo: maps.data.haven, threshold };
  }, [team, maps, index]);

  const cloudView = useMemo(() => {
    if (cloud.status !== "ready" || maps.status !== "ready" || index.status !== "ready") return null;
    const body = bodyFor(cloud.data, "lotus", "all");
    if (!body) return null;
    const top = body.utility
      .filter((r) => r.side === "defender" && r.class === "placeable")
      .sort((a, b) => b.rounds_with - a.rounds_with)[0];
    return { top, rounds: body.rounds.defender, name: cloud.data.name, threshold: index.data.thresholds.low_sample_rounds };
  }, [cloud, maps, index]);

  // Boot: once per session, under one second, skippable with any key or click. Never under reduced motion.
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

  // Smooth scroll on this page only. One ticker drives Lenis and ScrollTrigger; never run in the app.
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

  // Round replayed: pinned for 140 percent of a screen, scrubbed by scroll.
  useGSAP(
    () => {
      if (!data) return;
      const mm = gsap.matchMedia();
      mm.add("(min-width: 900px) and (prefers-reduced-motion: no-preference)", () => {
        const st = ScrollTrigger.create({
          trigger: "#replay",
          start: "top top",
          end: "+=140%",
          pin: true,
          scrub: 0.6,
          onUpdate: (self) => {
            weightsRef.current = replayWeights(self.progress);
            drawRef.current?.();
          },
        });
        return () => st.kill();
      });
      mm.add("(max-width: 899px), (prefers-reduced-motion: reduce)", () => {
        weightsRef.current = replayWeights(0.5);
      });
      return () => mm.revert();
    },
    { scope: rootRef, dependencies: [data] },
  );

  if (team.status === "loading" || maps.status === "loading" || index.status === "loading") {
    return (
      <div className={styles.page}>
        <Skeleton lines={5} label="Loading the briefing" />
      </div>
    );
  }
  if (team.status === "error" || maps.status === "error" || index.status === "error") {
    const message = team.status === "error" ? team.message : maps.status === "error" ? maps.message : index.status === "error" ? index.message : "";
    return <ErrorState title="The briefing data is missing" message={message} />;
  }
  if (!data) {
    return <EmptyState title="No Haven data in this build" />;
  }

  const i = index.data;
  const windowForHover = hoverWindow ?? manualWindow;
  const holdMode = data.hold[windowForHover];
  const reduced = reducedMotion();
  const layerTotal = data.layers.map((l) => l.total);

  return (
    <div className={styles.page} ref={rootRef}>
      {boot ? (
        <div className={styles.boot} aria-hidden="true">
          <p className={`display ${styles.bootWord}`}>Skyline Scout</p>
          <p className="mono">
            {i.teams.length} teams · {i.teams.reduce((s, t) => s + t.series, 0)} series · {fmtInt(i.teams.reduce((s, t) => s + t.rounds, 0))} rounds loaded
          </p>
        </div>
      ) : null}

      <nav className={styles.topnav} aria-label="Landing">
        <span className={`display ${styles.wordmark}`}>Skyline Scout</span>
        <a className="mono" href="#/app">
          Open scouting board
        </a>
        <a className="mono" href="#/method">
          Method
        </a>
      </nav>

      <section className={styles.hero} aria-labelledby="headline">
        <h1 id="headline" className={`display ${styles.headline}`}>
          <span>Where they</span> <span>set up.</span> <span>How sure we are.</span>
        </h1>
        <p className={styles.lede}>
          Opponent utility placement by map and side, with the rounds behind every number. The example is FlyQuest Red on
          Haven, defense, Viper placeable utility.
        </p>
        <div className={styles.ctas}>
          <a className={`mono ${styles.primary}`} href="#/app">
            Open scouting board
          </a>
          <a className={`mono ${styles.secondary}`} href="#/method">
            How the numbers are made
          </a>
        </div>
        <figure className={styles.heroFigure}>
          <Heatmap
            geo={data.geo}
            counts={data.all}
            scale="sqrt"
            smooth={false}
            summary={`FlyQuest Red, Haven, defense, all placeable casts: ${data.all.total} casts in ${data.all.cells.size} cells.`}
          />
          <figcaption className="mono">
            n = {data.evidence.of} rounds · {data.evidence.count} with a Viper placeable cast · {pct(data.evidence.share)}
          </figcaption>
        </figure>
      </section>

      <section id="replay" className={styles.replay} aria-labelledby="replay-heading">
        <h2 id="replay-heading" className="label">
          The round, replayed
        </h2>
        <ReplayCanvas geo={data.geo} layers={data.layers} weightsRef={weightsRef} drawRef={drawRef} />
        <p className={`mono ${styles.clock}`}>
          0 to 20 s: {fmtInt(data.windowTot["0-20s"])} casts · 20 to 40 s: {fmtInt(data.windowTot["20-40s"])} casts · 40 s and later: {fmtInt(data.windowTot["40s+"])} casts
        </p>
        {reduced ? (
          <div className={styles.windowButtons} role="group" aria-label="Time window">
            {(["0-20s", "20-40s", "40s+"] as WindowKey[]).map((w) => (
              <button
                key={w}
                type="button"
                className={`mono ${styles.windowButton}`}
                aria-pressed={manualWindow === w}
                onClick={() => {
                  setManualWindow(w);
                  weightsRef.current = [w === "0-20s" ? 1 : 0, w === "20-40s" ? 1 : 0, w === "40s+" ? 1 : 0];
                  drawRef.current?.();
                }}
              >
                {w}
              </button>
            ))}
          </div>
        ) : null}
        <p className={`mono ${styles.caption}`}>Layer totals: {layerTotal.map(fmtInt).join(" · ")} casts.</p>
      </section>

      <section className={styles.operator} aria-labelledby="operator-heading">
        <h2 id="operator-heading" className="label">
          Operator watch · Haven defense
        </h2>
        <div className={styles.reticleRow}>
          <svg viewBox="0 0 200 200" className={styles.reticle} role="img" aria-label="Three rings, one per hold window">
            {(["40s+", "20-40s", "0-20s"] as WindowKey[]).map((w, k) => (
              <circle
                key={w}
                cx="100"
                cy="100"
                r={30 + k * 28}
                className={w === windowForHover ? styles.ringOn : styles.ring}
                onPointerEnter={() => setHoverWindow(w)}
                onPointerLeave={() => setHoverWindow(null)}
                onClick={() => setManualWindow(w)}
              />
            ))}
          </svg>
          <div className={styles.operatorFacts}>
            <p className="mono">Window {windowForHover}</p>
            <p>
              Operator bought in {data.op ? `${data.op.bought} of ${data.op.rounds} rounds` : "no rounds"}
              {data.op ? ` (${pct(data.op.buy_rate)}, 95% CI ${pctRange(data.op.wilson)})` : ""}.
            </p>
            <p>
              Main holder: {data.op?.holders[0] ? `${data.op.holders[0].agent} (player ${data.op.holders[0].player}), ${data.op.holders[0].rounds} rounds` : "none recorded"}.
            </p>
            <p>
              Handoffs: {data.op?.handoffs_in_round ?? 0} inside rounds, {data.op?.handoffs_between_rounds ?? 0} between rounds.
            </p>
            <p className="mono">
              {holdMode
                ? `Forward ${holdMode.forward} · Passive ${holdMode.passive} position samples (${holdMode.share_forward === null ? "n/a" : pct(holdMode.share_forward)} forward).`
                : "No hold samples in this window."}
            </p>
            <p className={`mono ${styles.caption}`}>Denominators are position samples, not rounds.</p>
          </div>
        </div>
      </section>

      <section className={styles.evidence} aria-labelledby="evidence-heading">
        <h2 id="evidence-heading" className="label">
          Evidence
        </h2>
        <div className={styles.evidenceBody}>
          <EvidenceMeter
            label="Example · FlyQuest Red · Haven · defense"
            count={data.evidence.count}
            of={data.evidence.of}
            unit="rounds with at least one Viper placeable cast"
            share={data.evidence.share}
            wilson={data.evidence.wilson}
            lowSampleBelow={data.threshold}
            oneHz={data.evidence.oneHz}
            excluded={false}
          />
          <p className={styles.evidenceNote}>
            Every number on this page is a count from the export with its denominator. Samples below the low-sample line are
            flagged where they appear, and the 1 Hz share is always on the chip.
          </p>
        </div>
      </section>

      <section className={styles.mirror} aria-labelledby="mirror-heading">
        <h2 id="mirror-heading" className={`display ${styles.mirrorTitle}`}>
          Are we predictable?
        </h2>
        {cloudView?.top ? (
          <p className="mono">
            {cloudView.name} on Lotus, defense: {cloudView.top.agent} placeable in {cloudView.top.rounds_with} of{" "}
            {cloudView.top.rounds_available} rounds ({pct(cloudView.top.share)}, 95% CI {pctRange(cloudView.top.wilson)}).
            {cloudView.top.rounds_available < cloudView.threshold ? " Low sample." : ""}
          </p>
        ) : (
          <p className="mono">Cloud9 example not available in this build.</p>
        )}
        <p>The same two views run for Cloud9 and Cloud9 GC in the sky palette, so the team can check its own habits.</p>
        <a className="mono" href="#/app/mirror/79">
          Open mirror scout
        </a>
      </section>

      <section className={styles.hood} aria-labelledby="hood-heading">
        <h2 id="hood-heading" className="label">
          Under the hood
        </h2>
        <Schematic />
        <p>
          Stream the feed, derive rounds, join utility casts to the ability supplement, then aggregate counts with
          denominators. Landing points are estimates and are labelled as such.
        </p>
        <p className="mono">
          JetBrains tooling: this repository commits its IDE project configuration under .idea. A full account of which
          JetBrains and Junie tools were used, and for what, is still to be written.
        </p>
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

/** Pipeline schematic. Its lines draw on scroll; reduced motion shows them drawn. */
function Schematic() {
  const ref = useRef<SVGSVGElement>(null);
  useGSAP(
    () => {
      const lines = ref.current?.querySelectorAll<SVGPathElement>("path[data-draw]");
      if (!lines || lines.length === 0) return;
      const mm = gsap.matchMedia();
      mm.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.fromTo(
          lines,
          { strokeDashoffset: 1 },
          { strokeDashoffset: 0, ease: "none", stagger: 0.2, scrollTrigger: { trigger: ref.current, start: "top 80%", end: "bottom 40%", scrub: true } },
        );
      });
      return () => mm.revert();
    },
    { scope: ref },
  );
  const stages = ["Stream", "Rounds", "Utility and Operator", "Aggregates", "Scouting board"];
  return (
    <svg ref={ref} viewBox="0 0 900 120" className={styles.schematic} role="img" aria-label={`Pipeline: ${stages.join(", then ")}`}>
      {stages.map((s, k) => (
        <g key={s}>
          <rect x={k * 186} y={30} width={150} height={60} className={styles.stage} />
          <text x={k * 186 + 75} y={66} textAnchor="middle" className={styles.stageText}>
            {s}
          </text>
          {k < stages.length - 1 ? (
            <path data-draw d={`M ${k * 186 + 150} 60 L ${(k + 1) * 186} 60`} pathLength={1} className={styles.line} />
          ) : null}
        </g>
      ))}
    </svg>
  );
}
