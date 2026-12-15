/**
 * The layout engine, free of any DOM: cells are rectangles that tile the grid,
 * everything else (segments, lines, what can move and where) is derived from them.
 */

/**
 * A cell of the grid: its edges in percent of the grid, from 0 to 100.
 * Any other property (what a dashboard shows in it, say) is kept as it is, saved and loaded with the layout.
 */
export interface ResizableCell {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  [key: string]: unknown;
}

/** The cells of a grid; together they cover it exactly, without overlapping. */
export interface ResizableLayout {
  cells: ResizableCell[];
}

/** `vertical`: a line at an x position, between cells side by side; `horizontal`: at a y position. */
export type Axis = 'vertical' | 'horizontal';

/**
 * The smallest piece of a dividing line that can move alone: every cell touching it,
 * on either side, lies entirely along it. Its ends are crossings, or the border of the grid.
 */
export interface Segment {
  axis: Axis;
  /** x (vertical) or y (horizontal) of the segment, in percent. */
  position: number;
  /** Where it starts and ends along the line, in percent. */
  start: number;
  end: number;
  /** Cells on the left (vertical) or above (horizontal). */
  before: ResizableCell[];
  /** Cells on the right (vertical) or below (horizontal). */
  after: ResizableCell[];
  /** Stable while the segment moves: its axis and the cells on both sides. */
  key: string;
}

/** A move of one segment, or of the whole line it belongs to. */
export interface Move {
  axis: Axis;
  segments: Segment[];
  before: ResizableCell[];
  after: ResizableCell[];
  /** Position when the move started. */
  from: number;
  /** Bounds keeping every cell at its minimum size. */
  min: number;
  max: number;
  /** Positions of the collinear segments it touches: reaching one aligns them into one line. */
  snaps: number[];
}

/** Positions closer than this are the same position (percent). */
const TOLERANCE = 1e-3;

export const samePosition = (a: number, b: number): boolean => Math.abs(a - b) < TOLERANCE;

/** Positions are kept to 1/10000 of a percent: aligned lines share the exact same number. */
export const round = (value: number): number => Math.round(value * 1e4) / 1e4;

interface Edges {
  low: 'left' | 'top';
  high: 'right' | 'bottom';
  from: 'top' | 'left';
  to: 'bottom' | 'right';
}

export function edges(axis: Axis): Edges {
  return axis === 'vertical'
    ? { low: 'left', high: 'right', from: 'top', to: 'bottom' }
    : { low: 'top', high: 'bottom', from: 'left', to: 'right' };
}

const AXES: Axis[] = ['vertical', 'horizontal'];

/** Every segment of the grid, the border excluded. */
export function segments(cells: readonly ResizableCell[]): Segment[] {
  const result: Segment[] = [];
  for (const axis of AXES) {
    const e = edges(axis);
    const positions: number[] = [];
    for (const cell of cells) {
      const p = cell[e.high];
      if (p < 100 - TOLERANCE && !positions.some(q => samePosition(q, p))) {
        positions.push(p);
      }
    }
    for (const position of positions) {
      const touching = [
        ...cells.filter(c => samePosition(c[e.high], position)).map(c => ({ cell: c, side: 'before' as const })),
        ...cells.filter(c => samePosition(c[e.low], position)).map(c => ({ cell: c, side: 'after' as const })),
      ].sort((a, b) => a.cell[e.from] - b.cell[e.from]);
      let current: Segment | null = null;
      for (const { cell, side } of touching) {
        // Cells that overlap along the line hold their pieces together: one segment.
        if (current && cell[e.from] < current.end - TOLERANCE) {
          current.end = Math.max(current.end, cell[e.to]);
          current[side].push(cell);
        } else {
          current = { axis, position, start: cell[e.from], end: cell[e.to], before: [], after: [], key: '' };
          current[side].push(cell);
          result.push(current);
        }
      }
    }
  }
  for (const s of result) {
    s.key = `${s.axis}:${ids(s.before)}|${ids(s.after)}`;
  }
  return result;
}

const ids = (cells: readonly ResizableCell[]): string => cells.map(c => c.id).sort().join(',');

/** Whether two segments are on the same line and meet end to end. */
function touches(a: Segment, b: Segment): boolean {
  return a.axis === b.axis && samePosition(a.position, b.position)
    && (samePosition(a.end, b.start) || samePosition(a.start, b.end));
}

/** The line of a segment: it and the segments aligned with it that it meets, step by step. */
export function lineOf(segment: Segment, all: readonly Segment[]): Segment[] {
  const line = [segment];
  for (let i = 0; i < line.length; i++) {
    for (const other of all) {
      if (!line.some(s => s.key === other.key) && touches(line[i], other)) {
        line.push(other);
      }
    }
  }
  return line.sort((a, b) => a.start - b.start);
}

/** Points where two segments of the same line meet: where the line holds together. */
export function joints(line: readonly Segment[]): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  for (const a of line) {
    for (const b of line) {
      if (a !== b && touches(a, b) && samePosition(a.end, b.start)) {
        points.push(a.axis === 'vertical' ? { x: a.position, y: a.end } : { x: a.end, y: a.position });
      }
    }
  }
  return points;
}

/**
 * Prepares a move: of the segment alone (`solo`), else of its whole line.
 * `minSize` is the smallest width (vertical) or height (horizontal) of a cell, in percent.
 */
export function planMove(segment: Segment, all: readonly Segment[], solo: boolean, minSize = 0): Move {
  const moving = solo ? [segment] : lineOf(segment, all);
  const keys = new Set(moving.map(s => s.key));
  const e = edges(segment.axis);
  const before = unique(moving.flatMap(s => s.before));
  const after = unique(moving.flatMap(s => s.after));
  const from = segment.position;
  let min = Math.max(...before.map(c => c[e.low])) + minSize;
  let max = Math.min(...after.map(c => c[e.high])) - minSize;
  // Cells already below their minimum size: they may still grow back, never shrink further.
  min = Math.min(min, from);
  max = Math.max(max, from);
  const start = Math.min(...moving.map(s => s.start));
  const end = Math.max(...moving.map(s => s.end));
  const snaps = all
    .filter(o => o.axis === segment.axis && !keys.has(o.key)
      && (samePosition(o.end, start) || samePosition(o.start, end)))
    .map(o => o.position);
  return { axis: segment.axis, segments: moving, before, after, from, min, max, snaps };
}

const unique = <T>(items: T[]): T[] => [...new Set(items)];

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Where a move to `target` lands: within its bounds, on an aligned segment when closer than `snapDistance`. */
export function resolve(move: Move, target: number, snapDistance: number): { position: number; snapped: boolean } {
  const position = clamp(target, move.min, move.max);
  let best: number | null = null;
  for (const s of move.snaps) {
    if (s >= move.min && s <= move.max && Math.abs(s - position) <= snapDistance
      && (best === null || Math.abs(s - position) < Math.abs(best - position))) {
      best = s;
    }
  }
  return best === null ? { position: round(position), snapped: false } : { position: best, snapped: true };
}

/** A keyboard step from where the move started: it stops on an aligned segment it would pass. */
export function step(move: Move, delta: number): { position: number; snapped: boolean } {
  const target = clamp(move.from + delta, move.min, move.max);
  const low = Math.min(move.from, target);
  const high = Math.max(move.from, target);
  const passed = move.snaps
    .filter(s => s > low + TOLERANCE && s <= high + TOLERANCE)
    .sort((a, b) => Math.abs(a - move.from) - Math.abs(b - move.from));
  return passed.length ? { position: passed[0], snapped: true } : { position: round(target), snapped: false };
}

/** Moves the cells on both sides of the moving segments to `position`. */
export function applyMove(move: Move, position: number): void {
  const e = edges(move.axis);
  for (const cell of move.before) {
    cell[e.high] = position;
  }
  for (const cell of move.after) {
    cell[e.low] = position;
  }
}

/**
 * Splits a cell in two: `vertical` puts the halves side by side (a new vertical segment),
 * `horizontal` one above the other. The first half keeps the id.
 */
export function splitCell(cells: readonly ResizableCell[], id: string, axis: Axis, newId: string): ResizableCell[] {
  const e = edges(axis);
  return cells.flatMap(cell => {
    if (cell.id !== id) {
      return [{ ...cell }];
    }
    const middle = round((cell[e.low] + cell[e.high]) / 2);
    // The new half is a new cell: the other properties stay with the first one.
    const { left, top, right, bottom } = cell;
    return [{ ...cell, [e.high]: middle }, { id: newId, left, top, right, bottom, [e.low]: middle }];
  });
}

/**
 * The cells that take the room of a removed cell: those on one of its sides,
 * provided they lie within that side, so that they can grow into it and stay rectangles.
 * A single neighbour spanning the whole side is preferred.
 */
function absorbers(cells: readonly ResizableCell[], cell: ResizableCell): { cells: ResizableCell[]; edge: 'left' | 'top' | 'right' | 'bottom'; to: number } | null {
  const sides = [
    { mine: 'left', theirs: 'right', from: 'top', to: 'bottom' },
    { mine: 'right', theirs: 'left', from: 'top', to: 'bottom' },
    { mine: 'top', theirs: 'bottom', from: 'left', to: 'right' },
    { mine: 'bottom', theirs: 'top', from: 'left', to: 'right' },
  ] as const;
  const options = sides.flatMap(side => {
    const neighbours = cells.filter(c => c !== cell && samePosition(c[side.theirs], cell[side.mine])
      && c[side.from] < cell[side.to] - TOLERANCE && c[side.to] > cell[side.from] + TOLERANCE);
    const fits = neighbours.length > 0
      && neighbours.every(c => c[side.from] >= cell[side.from] - TOLERANCE && c[side.to] <= cell[side.to] + TOLERANCE);
    return fits ? [{ cells: neighbours, edge: side.theirs, to: cell[side.theirs] }] : [];
  });
  return options.sort((a, b) => a.cells.length - b.cells.length)[0] ?? null;
}

/** Whether a cell can be removed: its neighbours on one side can take its room. */
export function canRemoveCell(cells: readonly ResizableCell[], id: string): boolean {
  const cell = cells.find(c => c.id === id);
  return !!cell && cells.length > 1 && absorbers(cells, cell) !== null;
}

/** Removes a cell, its neighbours on one side taking its room; `null` when none can. */
export function removeCell(cells: readonly ResizableCell[], id: string): ResizableCell[] | null {
  const copy = cells.map(c => ({ ...c }));
  const cell = copy.find(c => c.id === id);
  const taking = cell && copy.length > 1 ? absorbers(copy, cell) : null;
  if (!cell || !taking) {
    return null;
  }
  for (const c of taking.cells) {
    c[taking.edge] = taking.to;
  }
  return copy.filter(c => c !== cell);
}

/**
 * Swaps the places of two cells: each takes the rectangle of the other, keeping its id and its other
 * properties. Always a valid layout; `null` when one of them is missing, or both are the same.
 */
export function swapCells(cells: readonly ResizableCell[], a: string, b: string): ResizableCell[] | null {
  const first = cells.find(c => c.id === a);
  const second = cells.find(c => c.id === b);
  if (!first || !second || first === second) {
    return null;
  }
  const place = ({ left, top, right, bottom }: ResizableCell) => ({ left, top, right, bottom });
  return cells.map(c => (c === first ? { ...c, ...place(second) } : c === second ? { ...c, ...place(first) } : { ...c }));
}

/** Equal columns, one per id. */
export function columns(ids: readonly string[]): ResizableCell[] {
  return ids.map((id, i) => ({
    id,
    left: round((i * 100) / ids.length),
    right: round(((i + 1) * 100) / ids.length),
    top: 0,
    bottom: 100,
  }));
}

/** Checks that the cells tile the grid (unique ids, inside it, no overlap, nothing left uncovered); returns a copy. */
export function validate(layout: ResizableLayout): ResizableCell[] {
  if (!layout || !Array.isArray(layout.cells) || !layout.cells.length) {
    throw new Error('resizable-grid: a layout needs at least one cell.');
  }
  const cells = layout.cells.map(c => ({
    ...c,
    id: String(c.id),
    left: round(+c.left),
    top: round(+c.top),
    right: round(+c.right),
    bottom: round(+c.bottom),
  }));
  const seen = new Set<string>();
  let area = 0;
  for (const c of cells) {
    if (seen.has(c.id)) {
      throw new Error(`resizable-grid: the cell id "${c.id}" is used twice.`);
    }
    seen.add(c.id);
    const values = [c.left, c.top, c.right, c.bottom];
    if (values.some(v => !Number.isFinite(v) || v < -TOLERANCE || v > 100 + TOLERANCE) || c.right <= c.left || c.bottom <= c.top) {
      throw new Error(`resizable-grid: the cell "${c.id}" is not a rectangle inside the grid (0 to 100).`);
    }
    area += (c.right - c.left) * (c.bottom - c.top);
  }
  for (let i = 0; i < cells.length; i++) {
    for (let j = i + 1; j < cells.length; j++) {
      const a = cells[i];
      const b = cells[j];
      if (a.left < b.right - TOLERANCE && b.left < a.right - TOLERANCE && a.top < b.bottom - TOLERANCE && b.top < a.bottom - TOLERANCE) {
        throw new Error(`resizable-grid: the cells "${a.id}" and "${b.id}" overlap.`);
      }
    }
  }
  if (Math.abs(area - 10000) > 0.5) {
    throw new Error('resizable-grid: the cells leave part of the grid uncovered.');
  }
  return cells;
}
