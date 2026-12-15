import { afterEach, describe, expect, it } from 'vitest';
import './index';
import type { ResizableGrid } from './resizable-grid';
import type { ResizableLayout } from './layout';

const LAYOUT: ResizableLayout = {
  cells: [
    { id: 'a', left: 0, top: 0, right: 60, bottom: 50, widget: 'chart' },
    { id: 'b', left: 60, top: 0, right: 100, bottom: 50 },
    { id: 'c', left: 0, top: 50, right: 30, bottom: 100 },
    { id: 'd', left: 30, top: 50, right: 100, bottom: 100 },
  ],
};

function mount(html: string): ResizableGrid {
  document.body.innerHTML = html;
  const grid = document.querySelector('resizable-grid')!;
  // happy-dom lays nothing out: the grid gets a size of 1000 x 500.
  const inner = grid.shadowRoot!.querySelector('.grid') as HTMLElement;
  inner.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 1000, height: 500, right: 1000, bottom: 500, toJSON: () => ({}) });
  return grid;
}

const handles = (grid: ResizableGrid) => [...grid.shadowRoot!.querySelectorAll<HTMLElement>('.handle')];
const handle = (grid: ResizableGrid, key: string) => handles(grid).find(h => h.dataset['key'] === key)!;
const edges = (grid: ResizableGrid) => grid.layout.cells.map(c => `${c.id}:${c.left},${c.top},${c.right},${c.bottom}`);

function pointer(target: HTMLElement, type: string, clientX: number, clientY: number, init: PointerEventInit = {}) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, pointerId: 1, isPrimary: true, button: 0, clientX, clientY, pointerType: 'mouse', ...init }));
}

describe('resizable-grid', () => {
  afterEach(() => (document.body.innerHTML = ''));

  it('makes equal columns of its children without a layout, as they come', async () => {
    const grid = mount('<resizable-grid><div slot="left"></div><div slot="right"></div></resizable-grid>');
    await new Promise(resolve => setTimeout(resolve));
    expect(edges(grid)).toEqual(['left:0,0,50,100', 'right:50,0,100,100']);
    expect(handles(grid).length).toBe(1);
    const third = document.createElement('div');
    third.slot = 'third';
    grid.append(third);
    await new Promise(resolve => setTimeout(resolve));
    expect(grid.layout.cells.map(c => c.id)).toEqual(['left', 'right', 'third']);
  });

  it('loads a layout from its attribute, extra properties included', () => {
    const grid = mount(`<resizable-grid layout='${JSON.stringify(LAYOUT)}'></resizable-grid>`);
    expect(grid.layout).toEqual(LAYOUT);
    expect(handles(grid).map(h => h.dataset['key']).sort()).toEqual([
      'horizontal:a,b|c,d', 'vertical:a|b', 'vertical:c|d',
    ]);
    const separator = handle(grid, 'vertical:a|b');
    expect(separator.getAttribute('role')).toBe('separator');
    expect(separator.getAttribute('aria-valuenow')).toBe('60');
  });

  it('refuses a layout that leaves a hole', () => {
    const grid = mount('<resizable-grid></resizable-grid>');
    expect(() => (grid.layout = { cells: [{ id: 'a', left: 0, top: 0, right: 50, bottom: 100 }] })).toThrow(/uncovered/);
  });

  it('drags a segment until it snaps on the one it meets, then the line moves as one', () => {
    const grid = mount('<resizable-grid></resizable-grid>');
    grid.layout = LAYOUT;
    const changes: ResizableLayout[] = [];
    grid.addEventListener('layout-change', e => changes.push(e.detail));

    // a|b from 600px to 310px: within 12px of c|d at 300px, it snaps.
    const top = handle(grid, 'vertical:a|b');
    pointer(top, 'pointerdown', 600, 100);
    pointer(top, 'pointermove', 450, 100);
    pointer(top, 'pointermove', 310, 100);
    pointer(top, 'pointerup', 310, 100);
    expect(edges(grid)).toEqual(['a:0,0,30,50', 'b:30,0,100,50', 'c:0,50,30,100', 'd:30,50,100,100']);
    expect(changes.length).toBe(1);

    // Now one line: dragging its top segment moves the bottom one too.
    const line = handle(grid, 'vertical:a|b');
    pointer(line, 'pointerdown', 300, 100);
    pointer(line, 'pointermove', 400, 100);
    pointer(line, 'pointerup', 400, 100);
    expect(edges(grid)).toEqual(['a:0,0,40,50', 'b:40,0,100,50', 'c:0,50,40,100', 'd:40,50,100,100']);

    // Alt: the bottom segment alone.
    const bottom = handle(grid, 'vertical:c|d');
    pointer(bottom, 'pointerdown', 400, 400, { altKey: true });
    pointer(bottom, 'pointermove', 500, 400, { altKey: true });
    pointer(bottom, 'pointerup', 500, 400, { altKey: true });
    expect(edges(grid)).toEqual(['a:0,0,40,50', 'b:40,0,100,50', 'c:0,50,50,100', 'd:50,50,100,100']);
  });

  it('keeps cells at their minimum size while dragging', () => {
    const grid = mount('<resizable-grid min-cell-size="100"></resizable-grid>');
    grid.layout = LAYOUT;
    const top = handle(grid, 'vertical:a|b');
    pointer(top, 'pointerdown', 600, 100);
    pointer(top, 'pointermove', 990, 100);
    pointer(top, 'pointerup', 990, 100);
    expect(grid.layout.cells[0].right).toBe(90);
  });

  it('moves a line with the keyboard', () => {
    const grid = mount('<resizable-grid step="2"></resizable-grid>');
    grid.layout = LAYOUT;
    let changes = 0;
    grid.addEventListener('layout-change', () => changes++);
    const top = handle(grid, 'vertical:a|b');
    top.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(grid.layout.cells[0].right).toBe(58);
    top.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    expect(grid.layout.cells[0].right).toBe(38);
    // Up and down do nothing on a vertical line.
    top.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(changes).toBe(2);
  });

  it('splits and removes cells from their tools', () => {
    const grid = mount('<resizable-grid editable></resizable-grid>');
    grid.layout = LAYOUT;
    const events: string[] = [];
    grid.addEventListener('cell-add', e => events.push(`add ${e.detail.id} from ${e.detail.from} ${e.detail.axis}`));
    grid.addEventListener('cell-remove', e => events.push(`remove ${e.detail.id}`));
    grid.addEventListener('layout-change', () => events.push('change'));
    const tool = (id: string, action: string) =>
      grid.shadowRoot!.querySelector<HTMLButtonElement>(`.cell[data-id="${id}"] button[data-action="${action}"]`)!;

    tool('b', 'horizontal').click();
    expect(edges(grid)).toContain('b:60,0,100,25');
    expect(edges(grid)).toContain('cell-5:60,25,100,50');
    tool('cell-5', 'remove').click();
    expect(grid.layout.cells.length).toBe(4);
    expect(events).toEqual(['add cell-5 from b horizontal', 'change', 'remove cell-5', 'change']);
  });

  it('names new cells with createCellId', () => {
    const grid = mount('<resizable-grid></resizable-grid>');
    grid.createCellId = existing => `w${existing.length}`;
    expect(grid.splitCell('cell-1', 'vertical')).toBe('w1');
    expect(grid.splitCell('nope', 'vertical')).toBeNull();
  });

  it('marks an empty cell, until content comes in its slot', async () => {
    const grid = mount('<resizable-grid editable><div slot="cell-1">content</div></resizable-grid>');
    const id = grid.splitCell('cell-1', 'vertical')!;
    const cell = (name: string) => grid.shadowRoot!.querySelector(`.cell[data-id="${name}"]`)!;
    expect(cell(id).classList.contains('empty')).toBe(true);
    expect(cell('cell-1').classList.contains('empty')).toBe(false);
    const content = document.createElement('div');
    content.slot = id;
    grid.append(content);
    await new Promise(resolve => setTimeout(resolve));
    expect(cell(id).classList.contains('empty')).toBe(false);
  });

  it('shows one cell alone with maximized, moving nothing in the DOM', () => {
    const grid = mount(`<resizable-grid editable><section slot="a"></section><div slot="b"></div></resizable-grid>`);
    grid.layout = LAYOUT;
    const content = grid.querySelector('section')!;
    const cell = (id: string) => grid.shadowRoot!.querySelector<HTMLElement>(`.cell[data-id="${id}"]`)!;
    const inner = grid.shadowRoot!.querySelector('.grid')!;
    const before = cell('a').style.width;

    grid.maximized = 'a';
    expect(grid.getAttribute('maximized')).toBe('a');
    expect(cell('a').classList.contains('maximized')).toBe(true);
    expect(cell('a').style.left).toBe('0px');
    expect(cell('a').style.width).toBe('calc(100% - 0 * var(--_half))');
    expect(['b', 'c', 'd'].every(id => cell(id).classList.contains('behind'))).toBe(true);
    expect(inner.classList.contains('has-maximized')).toBe(true);
    // The content stays where it was: an iframe is not reloaded.
    expect(content.parentElement).toBe(grid);
    expect(content.slot).toBe('a');
    // The layout is untouched, and the lines do not move while a cell is maximized.
    expect(edges(grid)).toEqual(['a:0,0,60,50', 'b:60,0,100,50', 'c:0,50,30,100', 'd:30,50,100,100']);
    const top = handle(grid, 'vertical:a|b');
    top.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    pointer(top, 'pointerdown', 600, 100);
    pointer(top, 'pointermove', 400, 100);
    pointer(top, 'pointerup', 400, 100);
    expect(grid.layout.cells[0].right).toBe(60);

    grid.maximized = null;
    expect(grid.hasAttribute('maximized')).toBe(false);
    expect(cell('a').style.width).toBe(before);
    expect(cell('b').classList.contains('behind')).toBe(false);
    expect(inner.classList.contains('has-maximized')).toBe(false);
  });

  it('shows the grid as usual when maximized names no cell', () => {
    const grid = mount('<resizable-grid maximized="nope"></resizable-grid>');
    grid.layout = LAYOUT;
    expect(grid.maximized).toBe('nope');
    expect(grid.shadowRoot!.querySelectorAll('.cell.behind').length).toBe(0);
    // It applies as soon as a cell takes that id.
    grid.layout = { cells: LAYOUT.cells.map(c => (c.id === 'd' ? { ...c, id: 'nope' } : c)) };
    expect(grid.shadowRoot!.querySelectorAll('.cell.behind').length).toBe(3);
  });

  describe('moving cells', () => {
    // A: 0-600 x 0-250, B: 600-1000 x 0-250, C: 0-300 x 250-500, D: 300-1000 x 250-500.
    const movable = () => {
      const grid = mount(`<resizable-grid movable>
        <section slot="a"><h3 data-cell-handle>A <button>menu</button></h3></section>
        <section slot="b"><h3 data-cell-handle>B</h3></section>
        <section slot="c"></section><section slot="d"></section>
      </resizable-grid>`);
      grid.layout = LAYOUT;
      const events: string[] = [];
      grid.addEventListener('layout-change', () => events.push('layout-change'));
      return { grid, events, title: (id: string) => grid.querySelector<HTMLElement>(`[slot="${id}"] h3`)! };
    };
    const tool = (grid: ResizableGrid, id: string) => grid.shadowRoot!.querySelector<HTMLElement>(`.cell[data-id="${id}"] [data-action="move"]`)!;
    const classes = (grid: ResizableGrid, name: string) => [...grid.shadowRoot!.querySelectorAll<HTMLElement>(`.cell.${name}`)].map(c => c.dataset['id']);

    it('swaps two cells with swapCells, each keeping its content', () => {
      const { grid, events } = movable();
      const content = grid.querySelector('[slot="a"]');
      expect(grid.swapCells('a', 'd')).toBe(true);
      expect(edges(grid)).toEqual(['a:30,50,100,100', 'b:60,0,100,50', 'c:0,50,30,100', 'd:0,0,60,50']);
      expect(grid.layout.cells[0].widget).toBe('chart');
      expect(grid.querySelector('[slot="a"]')).toBe(content);
      expect(events).toEqual(['layout-change']);
      expect(grid.swapCells('a', 'nope')).toBe(false);
    });

    it('drags a cell by a handle of its content onto another: they swap', () => {
      const { grid, events, title } = movable();
      pointer(title('a'), 'pointerdown', 100, 20);
      pointer(title('a'), 'pointermove', 110, 30);
      expect(classes(grid, 'move-source')).toEqual(['a']);
      pointer(title('a'), 'pointermove', 800, 100);
      expect(classes(grid, 'move-target')).toEqual(['b']);
      // A ghost follows the pointer, held where the cell was taken.
      const ghost = grid.shadowRoot!.querySelector<HTMLElement>('.move-ghost')!;
      expect(ghost.style.translate).toBe('700px 80px');
      pointer(title('a'), 'pointerup', 800, 100);
      expect(grid.shadowRoot!.querySelector('.move-ghost')).toBeNull();
      expect(edges(grid).slice(0, 2)).toEqual(['a:60,0,100,50', 'b:0,0,60,50']);
      expect(events).toEqual(['layout-change']);
      expect(classes(grid, 'move-source')).toEqual([]);
      expect(classes(grid, 'move-target')).toEqual([]);
    });

    it('drags a cell by its move tool, and keeps it in place when dropped on itself or with Escape', () => {
      const { grid, events } = movable();
      grid.editable = true;
      pointer(tool(grid, 'c'), 'pointerdown', 150, 400);
      pointer(tool(grid, 'c'), 'pointermove', 500, 400);
      expect(classes(grid, 'move-target')).toEqual(['d']);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      pointer(tool(grid, 'c'), 'pointerup', 500, 400);
      pointer(tool(grid, 'c'), 'pointerdown', 150, 400);
      pointer(tool(grid, 'c'), 'pointermove', 200, 450);
      pointer(tool(grid, 'c'), 'pointerup', 200, 450);
      expect(edges(grid)).toEqual(LAYOUT.cells.map(c => `${c.id}:${c.left},${c.top},${c.right},${c.bottom}`));
      expect(events).toEqual([]);
    });

    it('moves nothing unless movable, nor from a button inside a handle, nor on a mere click', () => {
      const { grid, events, title } = movable();
      expect(tool(grid, 'a').hidden).toBe(false);
      grid.movable = false;
      expect(tool(grid, 'a').hidden).toBe(true);
      const drag = (from: HTMLElement) => {
        pointer(from, 'pointerdown', 100, 20);
        pointer(from, 'pointermove', 800, 100);
        pointer(from, 'pointerup', 800, 100);
      };
      drag(title('a'));
      grid.movable = true;
      drag(title('a').querySelector('button')!);
      pointer(title('a'), 'pointerdown', 100, 20);
      pointer(title('a'), 'pointerup', 102, 21);
      expect(events).toEqual([]);
      expect(classes(grid, 'move-source')).toEqual([]);
    });
  });
});
