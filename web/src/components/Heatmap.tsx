import { useEffect, useRef } from "react";
import type { CellCounts } from "../lib/casts";
import type { MapGeo } from "../lib/data";
import { oklchToRgba, rampAt, rgbaCss } from "../lib/color";
import { EMBER_RAMP, palette, type PaletteName } from "../lib/palette";
import styles from "./Heatmap.module.css";

/** Cast counts are binned on a 24 x 24 grid. The silhouette uses the 128 grid from the pipeline. */
const CAST_GRID = 24;

const fill = (name: PaletteName): string => rgbaCss(oklchToRgba(palette[name]));

interface HeatmapProps {
  geo: MapGeo;
  counts: CellCounts;
  /** Text equivalent of the key insight, read by screen readers. */
  summary: string;
}

/**
 * Cast-position heatmap on the walkable silhouette. Row 0 of every grid is the bottom of the map.
 * Cell colour uses a square-root scale, so low counts stay visible next to the hottest cell.
 */
export function Heatmap({ geo, counts, summary }: HeatmapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return undefined;
    }
    let frame = 0;
    const redraw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => drawHeatmap(canvas, geo, counts));
    };
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    void document.fonts.ready.then(redraw);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [geo, counts]);

  const [minX, minY, maxX, maxY] = geo.bounds;
  const aspect = (maxX - minX) / (maxY - minY);

  return (
    <canvas
      ref={canvasRef}
      className={styles.canvas}
      role="img"
      aria-label={summary}
      style={{ aspectRatio: String(aspect) }}
    />
  );
}

function drawHeatmap(canvas: HTMLCanvasElement, geo: MapGeo, counts: CellCounts): void {
  const cssW = canvas.clientWidth;
  const cssH = canvas.clientHeight;
  if (cssW === 0 || cssH === 0) {
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // Walkable silhouette (128 grid). Cells are drawn with a small overlap to avoid seams.
  const sb = geo.bins;
  const sw = cssW / sb;
  const sh = cssH / sb;
  ctx.fillStyle = fill("ink-700");
  for (const idx of geo.walkable) {
    const row = Math.floor(idx / sb);
    const col = idx % sb;
    ctx.fillRect(col * sw, cssH - (row + 1) * sh, sw + 0.5, sh + 0.5);
  }

  // Cast cells (24 grid), square-root scale against the hottest cell.
  const gw = cssW / CAST_GRID;
  const gh = cssH / CAST_GRID;
  for (const [idx, n] of counts.cells) {
    const row = Math.floor(idx / CAST_GRID);
    const col = idx % CAST_GRID;
    const t = counts.max > 0 ? Math.sqrt(n / counts.max) : 0;
    ctx.fillStyle = rgbaCss(rampAt(EMBER_RAMP, t));
    ctx.fillRect(col * gw, cssH - (row + 1) * gh, gw, gh);
  }

  // Count on the hottest cell, so the top value reads without the legend.
  if (counts.topCell >= 0) {
    const row = Math.floor(counts.topCell / CAST_GRID);
    const col = counts.topCell % CAST_GRID;
    ctx.fillStyle = fill("ink-950");
    ctx.font = `700 ${Math.max(11, Math.round(cssW / 34))}px "JetBrains Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(counts.max), (col + 0.5) * gw, cssH - (row + 0.5) * gh);
  }

  // Site brackets. Site numbers come from plant counts (SITE 1 is the busiest).
  const toX = (u: number): number => u * cssW;
  const toY = (v: number): number => (1 - v) * cssH;
  const s = 10;
  const arm = 5;
  ctx.strokeStyle = fill("bone-100");
  ctx.fillStyle = fill("bone-100");
  ctx.lineWidth = 1.5;
  ctx.font = `500 ${Math.max(10, Math.round(cssW / 40))}px "JetBrains Mono", monospace`;
  ctx.textBaseline = "middle";
  for (const site of geo.sites) {
    const x = toX(site.u);
    const y = toY(site.v);
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    ctx.beginPath();
    for (const [dx, dy] of corners) {
      ctx.moveTo(x + dx * s, y + dy * (s - arm));
      ctx.lineTo(x + dx * s, y + dy * s);
      ctx.lineTo(x + dx * (s - arm), y + dy * s);
    }
    ctx.stroke();
    const onRight = site.u > 0.72;
    ctx.textAlign = onRight ? "right" : "left";
    ctx.fillText(`SITE ${site.number}`, onRight ? x - s - 6 : x + s + 6, y);
  }
}
