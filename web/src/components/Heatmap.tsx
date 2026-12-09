import { useEffect, useRef, useState, type MouseEvent } from "react";
import { oklchToRgba, rgbaCss } from "../lib/color";
import type { CellCounts } from "../lib/casts";
import type { MapGeo } from "../lib/data";
import { pct } from "../lib/format";
import { palette, type PaletteName } from "../lib/palette";
import { rampColour, type RampVariant } from "../lib/ramps";
import { siteLabel, zoneLabelText } from "../lib/selectors";
import styles from "./Heatmap.module.css";

/** Cast counts are binned on a 24 x 24 grid. The silhouette uses the 128 grid from the pipeline. */
export const CAST_GRID = 24;

export type Scale = "sqrt" | "linear";

interface HeatmapProps {
  geo: MapGeo;
  counts: CellCounts;
  scale: Scale;
  /** Smoothed display only. Counts and evidence are unchanged. */
  smooth: boolean;
  /** Share of each cell's casts that come from 1 Hz series. Drawn as hatching when given. */
  hatch?: ReadonlyMap<number, number> | null;
  palette?: RampVariant;
  /** Text equivalent of the key insight, read by screen readers. */
  summary: string;
  /** Show interactive cell hover/click readout below the canvas. */
  interactive?: boolean;
  /** Unit label in the interactive readout (default "casts"). */
  unitLabel?: string;
}

const fill = (name: PaletteName): string => rgbaCss(oklchToRgba(palette[name]));

function pointerToCell(e: MouseEvent<HTMLCanvasElement>): number | null {
  const rect = e.currentTarget.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const u = (e.clientX - rect.left) / rect.width;
  const v = 1 - (e.clientY - rect.top) / rect.height;
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const col = Math.min(CAST_GRID - 1, Math.max(0, Math.floor(u * CAST_GRID)));
  const row = Math.min(CAST_GRID - 1, Math.max(0, Math.floor(v * CAST_GRID)));
  return row * CAST_GRID + col;
}

export function Heatmap({
  geo,
  counts,
  scale,
  smooth,
  hatch,
  palette: variant = "ember",
  summary,
  interactive = false,
  unitLabel = "casts",
}: HeatmapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverCell, setHoverCell] = useState<number | null>(null);
  const [pinnedCell, setPinnedCell] = useState<number | null>(null);
  const activeCell = interactive ? (pinnedCell ?? hoverCell) : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return undefined;
    }
    let frame = 0;
    const redraw = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        drawHeatmap(canvas, geo, counts, scale, smooth, hatch ?? null, variant, activeCell, pinnedCell !== null),
      );
    };
    redraw();
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas);
    void document.fonts.ready.then(redraw);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [geo, counts, scale, smooth, hatch, variant, activeCell, pinnedCell]);

  const [minX, minY, maxX, maxY] = geo.bounds;
  const aspect = (maxX - minX) / (maxY - minY);

  const canvas = (
    <canvas
      ref={canvasRef}
      className={styles.canvas}
      role="img"
      aria-label={summary}
      style={{ aspectRatio: String(aspect) }}
      onPointerMove={interactive ? (e) => setHoverCell(pointerToCell(e)) : undefined}
      onPointerLeave={interactive ? () => setHoverCell(null) : undefined}
      onClick={
        interactive
          ? (e) => {
              const cell = pointerToCell(e);
              if (cell !== null) {
                setPinnedCell((prev) => (prev === cell ? null : cell));
              }
            }
          : undefined
      }
    />
  );

  if (!interactive) {
    return canvas;
  }

  const inspectCell = pinnedCell ?? hoverCell;
  const cellCount = inspectCell !== null ? (counts.cells.get(inspectCell) ?? 0) : 0;
  const cellZone = inspectCell !== null ? zoneLabelText(geo, geo.zones?.labels[inspectCell] ?? "") : "";
  const cellHatch = inspectCell !== null ? hatch?.get(inspectCell) : undefined;
  const col = inspectCell !== null ? inspectCell % CAST_GRID : 0;
  const row = inspectCell !== null ? Math.floor(inspectCell / CAST_GRID) : 0;

  return (
    <div className={styles.wrap}>
      {canvas}
      <div className={`mono ${styles.readout}`} aria-live="polite">
        {inspectCell !== null ? (
          <>
            <span>
              {pinnedCell !== null ? "PINNED " : ""}CELL ({col}, {row})
              {cellZone ? ` · ${cellZone}` : ""} · {cellCount} {unitLabel}
              {counts.total > 0 ? ` (${pct(cellCount / counts.total)})` : ""}
              {cellHatch !== undefined ? ` · 1 Hz ${pct(cellHatch)}` : ""}
            </span>
            {pinnedCell !== null ? (
              <button type="button" className={`mono ${styles.clearPin}`} onClick={() => setPinnedCell(null)}>
                Unpin
              </button>
            ) : null}
          </>
        ) : (
          <span className={styles.muted}>Hover or click any cell on the map to inspect binned counts.</span>
        )}
      </div>
    </div>
  );
}

/** Colour for a cell count, on the chosen scale. Scale changes only the mapping, never the count. */
export function cellT(count: number, max: number, scale: Scale): number {
  if (max <= 0) {
    return 0;
  }
  return scale === "sqrt" ? Math.sqrt(count / max) : count / max;
}

function drawHatching(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, share: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = `rgba(243, 240, 230, ${(0.2 + 0.5 * share).toFixed(3)})`;
  ctx.lineWidth = 1;
  const step = 5;
  for (let k = -h; k < w + h; k += step) {
    ctx.beginPath();
    ctx.moveTo(x + k, y + h);
    ctx.lineTo(x + k + h, y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws the 128 x 128 walkable map silhouette onto `ctx`. Row 0 is the bottom of the map. */
export function drawWalkable(
  ctx: CanvasRenderingContext2D,
  geo: MapGeo,
  cssW: number,
  cssH: number,
  color: string = fill("ink-700"),
): void {
  const sb = geo.bins;
  const sw = cssW / sb;
  const sh = cssH / sb;
  ctx.fillStyle = color;
  for (const idx of geo.walkable) {
    const row = Math.floor(idx / sb);
    const col = idx % sb;
    ctx.fillRect(col * sw, cssH - (row + 1) * sh, sw + 0.5, sh + 0.5);
  }
}

function drawHeatmap(
  canvas: HTMLCanvasElement,
  geo: MapGeo,
  counts: CellCounts,
  scale: Scale,
  smooth: boolean,
  hatch: ReadonlyMap<number, number> | null,
  variant: RampVariant,
  activeCell: number | null,
  isPinned: boolean,
): void {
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

  drawWalkable(ctx, geo, cssW, cssH);

  const gw = cssW / CAST_GRID;
  const gh = cssH / CAST_GRID;
  if (smooth) {
    // Bilinear upsampling of the 24 x 24 cells, for display. Canvas y grows downwards, so row 0 goes to the bottom.
    const off = document.createElement("canvas");
    off.width = CAST_GRID;
    off.height = CAST_GRID;
    const octx = off.getContext("2d");
    if (octx) {
      const img = octx.createImageData(CAST_GRID, CAST_GRID);
      for (const [idx, n] of counts.cells) {
        const row = Math.floor(idx / CAST_GRID);
        const col = idx % CAST_GRID;
        const c = rampColour(variant, cellT(n, counts.max, scale));
        const o = ((CAST_GRID - 1 - row) * CAST_GRID + col) * 4;
        img.data[o] = Math.round(c.r * 255);
        img.data[o + 1] = Math.round(c.g * 255);
        img.data[o + 2] = Math.round(c.b * 255);
        img.data[o + 3] = Math.round(c.alpha * 255);
      }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(off, 0, 0, cssW, cssH);
    }
  } else {
    for (const [idx, n] of counts.cells) {
      const row = Math.floor(idx / CAST_GRID);
      const col = idx % CAST_GRID;
      ctx.fillStyle = rgbaCss(rampColour(variant, cellT(n, counts.max, scale)));
      ctx.fillRect(col * gw, cssH - (row + 1) * gh, gw, gh);
    }
  }

  if (hatch) {
    for (const [idx, s] of hatch) {
      const row = Math.floor(idx / CAST_GRID);
      const col = idx % CAST_GRID;
      drawHatching(ctx, col * gw, cssH - (row + 1) * gh, gw, gh, s);
    }
  }

  if (counts.topCell >= 0) {
    const row = Math.floor(counts.topCell / CAST_GRID);
    const col = counts.topCell % CAST_GRID;
    ctx.fillStyle = fill("ink-950");
    ctx.font = `700 ${Math.max(11, Math.round(cssW / 34))}px "JetBrains Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(counts.max), (col + 0.5) * gw, cssH - (row + 0.5) * gh);
  }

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
    ctx.fillText(siteLabel(site), onRight ? x - s - 6 : x + s + 6, y);
  }

  if (activeCell !== null && activeCell >= 0) {
    const row = Math.floor(activeCell / CAST_GRID);
    const col = activeCell % CAST_GRID;
    ctx.strokeStyle = isPinned ? fill(variant === "glacier" ? "sky" : "signal") : fill("bone-100");
    ctx.lineWidth = isPinned ? 2 : 1.5;
    ctx.strokeRect(col * gw + 0.5, cssH - (row + 1) * gh + 0.5, Math.max(1, gw - 1), Math.max(1, gh - 1));
  }
}
