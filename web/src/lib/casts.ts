import type { CellEntry } from "./data";

export interface CellCounts {
  /** Cell index (row * 24 + col, row 0 at the bottom) to summed count. */
  readonly cells: ReadonlyMap<number, number>;
  readonly total: number;
  readonly max: number;
  readonly topCell: number;
}

/**
 * Sums cast counts over every grid key that passes `keep`. Keys are "side|agent|class|window",
 * so the window is summed too (all time windows together).
 */
export function countCells(
  grids: Record<string, readonly CellEntry[]>,
  keep: (key: string) => boolean,
): CellCounts {
  const cells = new Map<number, number>();
  for (const [key, entries] of Object.entries(grids)) {
    if (!keep(key)) {
      continue;
    }
    for (const [cell, count] of entries) {
      cells.set(cell, (cells.get(cell) ?? 0) + count);
    }
  }
  let total = 0;
  let max = 0;
  let topCell = -1;
  for (const [cell, count] of cells) {
    total += count;
    if (count > max) {
      max = count;
      topCell = cell;
    }
  }
  return { cells, total, max, topCell };
}

