import { describe, expect, it } from 'vitest';
import {
  ResizableCell,
  applyMove,
  canRemoveCell,
  joints,
  lineOf,
  planMove,
  removeCell,
  resolve,
  segments,
  splitCell,
  step,
  swapCells,
  validate,
} from './layout';

const cell = (id: string, left: number, top: number, right: number, bottom: number): ResizableCell => ({ id, left, top, right, bottom });

/** A short description of the segments: axis initial, position, start-end. */
const describeSegments = (cells: ResizableCell[]) =>
  segments(cells).map(s => `${s.axis[0]}${s.position}:${s.start}-${s.end}`).sort();

const find = (cells: ResizableCell[], axis: 'vertical' | 'horizontal', position: number, start: number) =>
  segments(cells).find(s => s.axis === axis && s.position === position && s.start === start)!;

describe('segments and lines', () => {
  // Top half split at 66, bottom half split at 33, a horizontal line across.
  const offset = () => [cell('A', 0, 0, 66, 50), cell('B', 66, 0, 100, 50), cell('C', 0, 50, 33, 100), cell('D', 33, 50, 100, 100)];

  it('finds a whole horizontal line when nothing crosses it', () => {
    expect(describeSegments(offset())).toEqual(['h50:0-100', 'v33:50-100', 'v66:0-50']);
  });

  it('snaps a vertical segment on the one it meets, then moves them as one line', () => {
    const cells = offset();
    const top = find(cells, 'vertical', 66, 0);
    const move = planMove(top, segments(cells), false);
    expect(move.segments).toEqual([top]);
    expect(move.snaps).toEqual([33]);
    const landed = resolve(move, 35, 3);
    expect(landed).toEqual({ position: 33, snapped: true });
    applyMove(move, landed.position);

    // A crossing now: both lines are made of two segments.
    expect(describeSegments(cells)).toEqual(['h50:0-33', 'h50:33-100', 'v33:0-50', 'v33:50-100']);
    const all = segments(cells);
    const line = lineOf(find(cells, 'vertical', 33, 0), all);
    expect(line.length).toBe(2);
    expect(joints(line)).toEqual([{ x: 33, y: 50 }]);

    // Dragging the line moves the four cells.
    const whole = planMove(find(cells, 'vertical', 33, 0), all, false);
    applyMove(whole, 40);
    expect(cells.map(c => [c.id, c.left, c.right])).toEqual([['A', 0, 40], ['B', 40, 100], ['C', 0, 40], ['D', 40, 100]]);
  });

  it('takes a segment out of its line on its own (solo)', () => {
    const cells = offset();
    applyMove(planMove(find(cells, 'vertical', 66, 0), segments(cells), false), 33);
    // The right half of the horizontal line goes up alone.
    const right = find(cells, 'horizontal', 50, 33);
    const solo = planMove(right, segments(cells), true);
    expect(solo.segments).toEqual([right]);
    applyMove(solo, 30);
    // The vertical line is whole again: a T on each side, no crossing.
    expect(describeSegments(cells)).toEqual(['h30:33-100', 'h50:0-33', 'v33:0-100']);
  });

  it('follows the scenario of the k, l, m and n points', () => {
    // c on top, f | g in the middle, i at the bottom.
    let cells = [cell('c', 0, 0, 100, 30), cell('f', 0, 30, 50, 60), cell('g', 50, 30, 100, 60), cell('i', 0, 60, 100, 100)];
    expect(describeSegments(cells)).toEqual(['h30:0-100', 'h60:0-100', 'v50:30-60']);

    // A cell added in the bottom row, its segment moved away, then back onto dg.
    cells = splitCell(cells, 'i', 'vertical', 'l');
    applyMove(planMove(find(cells, 'vertical', 50, 60), segments(cells), true), 25);
    expect(describeSegments(cells)).toEqual(['h30:0-100', 'h60:0-100', 'v25:60-100', 'v50:30-60']);
    const kl = planMove(find(cells, 'vertical', 25, 60), segments(cells), false);
    applyMove(kl, resolve(kl, 48, 3).position);

    // m: ce, fh as a line, dm, ml, fm and mh all move.
    expect(describeSegments(cells)).toEqual(['h30:0-100', 'h60:0-50', 'h60:50-100', 'v50:30-60', 'v50:60-100']);

    // mh moved alone: dm, mn and nl are no longer segments of their own, only the whole line moves.
    applyMove(planMove(find(cells, 'horizontal', 60, 50), segments(cells), true), 45);
    expect(describeSegments(cells)).toEqual(['h30:0-100', 'h45:50-100', 'h60:0-50', 'v50:30-100']);
  });
});

describe('moves', () => {
  const two = () => [cell('A', 0, 0, 50, 100), cell('B', 50, 0, 100, 100)];

  it('keeps the cells at their minimum size', () => {
    const cells = two();
    const move = planMove(segments(cells)[0], segments(cells), false, 10);
    expect([move.min, move.max]).toEqual([10, 90]);
    expect(resolve(move, 2, 0).position).toBe(10);
    expect(resolve(move, 99, 0).position).toBe(90);
  });

  it('lets a cell below its minimum size grow back, never shrink', () => {
    const cells = [cell('A', 0, 0, 5, 100), cell('B', 5, 0, 100, 100)];
    const move = planMove(segments(cells)[0], segments(cells), false, 10);
    expect([move.min, move.max]).toEqual([5, 90]);
  });

  it('stops a keyboard step on the segment it would pass', () => {
    const cells = [cell('A', 0, 0, 40, 50), cell('B', 40, 0, 100, 50), cell('C', 0, 50, 45, 100), cell('D', 45, 50, 100, 100)];
    const move = planMove(find(cells, 'vertical', 40, 0), segments(cells), false);
    expect(step(move, 10)).toEqual({ position: 45, snapped: true });
    expect(step(move, -10)).toEqual({ position: 30, snapped: false });
  });
});

describe('editing', () => {
  it('splits a cell, the new half getting no extra property', () => {
    const cells = splitCell([{ ...cell('A', 0, 0, 100, 100), widget: 'chart' }], 'A', 'horizontal', 'B');
    expect(cells).toEqual([{ ...cell('A', 0, 0, 100, 50), widget: 'chart' }, cell('B', 0, 50, 100, 100)]);
  });

  it('removes a cell, a neighbour taking its room', () => {
    const cells = [cell('A', 0, 0, 50, 100), cell('B', 50, 0, 100, 50), cell('C', 50, 50, 100, 100)];
    expect(removeCell(cells, 'B')).toEqual([cell('A', 0, 0, 50, 100), cell('C', 50, 0, 100, 100)]);
    // A: B and C together take the left half.
    expect(removeCell(cells, 'A')).toEqual([cell('B', 0, 0, 100, 50), cell('C', 0, 50, 100, 100)]);
  });

  it('refuses to remove a cell when no side can take its room', () => {
    // A pinwheel: the middle cell has neighbours sticking out on every side.
    const cells = [
      cell('N', 0, 0, 70, 30), cell('E', 70, 0, 100, 70), cell('S', 30, 70, 100, 100), cell('W', 0, 30, 30, 100), cell('M', 30, 30, 70, 70),
    ];
    expect(canRemoveCell(cells, 'M')).toBe(false);
    expect(removeCell(cells, 'M')).toBeNull();
    expect(canRemoveCell(cells, 'N')).toBe(true);
    expect(canRemoveCell([cell('A', 0, 0, 100, 100)], 'A')).toBe(false);
  });

  it('swaps two cells: each takes the place of the other, keeping its id and its properties', () => {
    const cells = [{ ...cell('A', 0, 0, 60, 100), widget: 'chart' }, cell('B', 60, 0, 100, 50), cell('C', 60, 50, 100, 100)];
    const swapped = swapCells(cells, 'A', 'C')!;
    expect(swapped).toEqual([{ ...cell('A', 60, 50, 100, 100), widget: 'chart' }, cell('B', 60, 0, 100, 50), cell('C', 0, 0, 60, 100)]);
    expect(validate({ cells: swapped })).toHaveLength(3);
    expect(swapCells(cells, 'A', 'A')).toBeNull();
    expect(swapCells(cells, 'A', 'Z')).toBeNull();
  });
});

describe('validate', () => {
  it('keeps the extra properties of a saved layout', () => {
    expect(validate({ cells: [{ ...cell('A', 0, 0, 100, 100), widget: 'map' }] })).toEqual([{ ...cell('A', 0, 0, 100, 100), widget: 'map' }]);
  });

  it('refuses holes, overlaps, duplicates and cells outside the grid', () => {
    expect(() => validate({ cells: [cell('A', 0, 0, 50, 100)] })).toThrow(/uncovered/);
    expect(() => validate({ cells: [cell('A', 0, 0, 60, 100), cell('B', 40, 0, 100, 100)] })).toThrow(/overlap/);
    expect(() => validate({ cells: [cell('A', 0, 0, 50, 100), cell('A', 50, 0, 100, 100)] })).toThrow(/twice/);
    expect(() => validate({ cells: [cell('A', 0, 0, 120, 100)] })).toThrow(/inside/);
    expect(() => validate({ cells: [] })).toThrow(/at least one/);
  });
});
