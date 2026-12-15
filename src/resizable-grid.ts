import { STYLES } from './resizable-grid.styles';
import {
  Axis,
  Move,
  ResizableCell,
  ResizableLayout,
  Segment,
  applyMove,
  canRemoveCell,
  columns,
  joints,
  lineOf,
  planMove,
  removeCell,
  resolve,
  round,
  segments,
  splitCell,
  step,
  swapCells,
  validate,
} from './layout';

/** Detail of `cell-add`: the new cell, the cell it was split from, and how. */
export interface CellAddDetail {
  id: string;
  from: string;
  axis: Axis;
}

/** Detail of `cell-remove`: the removed cell. */
export interface CellRemoveDetail {
  id: string;
}

const icon = (path: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const TOOLS = [
  { action: 'move', label: 'Drag onto another cell to swap them', icon: icon('M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3') },
  { action: 'vertical', label: 'Split side by side', icon: icon('M5 5h14v14H5zM12 5v14') },
  { action: 'horizontal', label: 'Split one above the other', icon: icon('M5 5h14v14H5zM5 12h14') },
  { action: 'remove', label: 'Remove the cell', icon: icon('M7 7l10 10M17 7L7 17') },
];

/** A press held this long without moving takes the segment out of its line (ms). */
const LONG_PRESS = 450;
/** Pointer travel before a press becomes a drag (px). */
const DRAG_THRESHOLD = 3;
/** Pointer travel before a press on a cell's handle starts moving the cell (px): a click stays a click. */
const MOVE_THRESHOLD = 6;
/** Pressed inside a handle, these keep their own behaviour: no cell move. */
const INTERACTIVE = 'button, input, select, textarea, a[href], label, [contenteditable=""], [contenteditable="true"]';

interface Drag {
  pointerId: number;
  handle: HTMLElement;
  segment: Segment;
  move: Move;
  solo: boolean;
  origin: number;
  size: number;
  position: number;
  moved: boolean;
  snapped: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/** A cell taken by its handle, to be dropped on another one: they swap. */
interface CellMove {
  pointerId: number;
  source: string;
  target: string | null;
  x: number;
  y: number;
  active: boolean;
  /** Follows the pointer, the size of the cell, held where it was taken. */
  ghost: HTMLDivElement | null;
  offsetX: number;
  offsetY: number;
}

/**
 * `<resizable-grid>`: an area split into cells. Drag a line to resize every cell along it,
 * Alt + drag (or a long press) to move one segment alone; segments that line up snap into one line.
 * Each child goes in the cell named by its `slot` attribute.
 */
export class ResizableGrid extends HTMLElement {
  static readonly observedAttributes = ['layout', 'maximized', 'movable'];

  /** Gives the id of a cell created by a split; by default `cell-1`, `cell-2`… */
  createCellId: ((existing: readonly string[]) => string) | null = null;

  #cells: ResizableCell[] = [];
  #segments: Segment[] = [];
  readonly #grid: HTMLDivElement;
  readonly #cellElements = new Map<string, HTMLDivElement>();
  readonly #handles = new Map<string, HTMLDivElement>();
  #hovered: string | null = null;
  #focused: string | null = null;
  #alt = false;
  #drag: Drag | null = null;
  #cellMove: CellMove | null = null;
  #pulse = false;
  #resizeObserver: ResizeObserver | null = null;
  /** No layout given nor changed yet: the cells follow the children, one column per slot. */
  #auto = true;
  readonly #childObserver = new MutationObserver(() => this.#autoLayout());

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${STYLES}</style><div class="grid" part="grid"><div class="shield"></div></div>`;
    this.#grid = root.querySelector('.grid')!;
    this.#grid.addEventListener('click', event => this.#onToolClick(event));
    // The move tool, in the shadow, and the handles a content marks with data-cell-handle, in the light DOM.
    this.addEventListener('pointerdown', event => this.#onCellPointerDown(event));
  }

  connectedCallback(): void {
    const attribute = this.getAttribute('layout');
    if (!this.#cells.length && attribute) {
      this.#setLayout(attribute);
    }
    // The children may still be parsed after this element: the columns follow them until a layout comes.
    this.#autoLayout(false);
    this.#childObserver.observe(this, { childList: true });
    addEventListener('keydown', this.#onWindowKey);
    addEventListener('keyup', this.#onWindowKey);
    addEventListener('blur', this.#onWindowBlur);
    if (typeof ResizeObserver !== 'undefined') {
      this.#resizeObserver = new ResizeObserver(() => this.#render());
      this.#resizeObserver.observe(this);
    }
    this.#render();
  }

  disconnectedCallback(): void {
    removeEventListener('keydown', this.#onWindowKey);
    removeEventListener('keyup', this.#onWindowKey);
    removeEventListener('blur', this.#onWindowBlur);
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    this.#childObserver.disconnect();
    this.#endDrag(false);
    this.#endCellMove(false);
  }

  attributeChangedCallback(name: string, previous: string | null, value: string | null): void {
    if (name === 'layout' && value && value !== previous) {
      this.#setLayout(value);
    } else if (name === 'movable' && value !== previous) {
      this.#endCellMove(false);
      this.#render();
    } else if (name === 'maximized' && value !== previous) {
      this.#endDrag(false);
      this.#endCellMove(false);
      this.#render();
    }
  }

  // ------------------------------------------------------------------ public API

  /** The cells, their edges in percent; set it to load a saved layout. Each read is a copy. */
  get layout(): ResizableLayout {
    return { cells: this.#cells.map(cell => ({ ...cell })) };
  }

  set layout(layout: ResizableLayout) {
    this.#cells = validate(layout);
    this.#auto = false;
    this.#endDrag(false);
    this.#render();
  }

  /** Show the tools of the cells: split them, remove them. */
  get editable(): boolean {
    return this.hasAttribute('editable');
  }

  set editable(value: boolean) {
    this.toggleAttribute('editable', !!value);
  }

  /**
   * Cells can be moved: drag one by its handle (the move tool in edit mode, or any element of its content
   * marked `data-cell-handle`) onto another, and they swap places.
   */
  get movable(): boolean {
    return this.hasAttribute('movable');
  }

  set movable(value: boolean) {
    this.toggleAttribute('movable', !!value);
  }

  /**
   * Id of the cell shown alone, over the whole grid; `null` shows them all. The other cells stay
   * in place, hidden: nothing moves in the DOM, so an iframe does not reload and a widget keeps its state.
   * An id that names no cell shows the grid as usual.
   */
  get maximized(): string | null {
    return this.getAttribute('maximized') || null;
  }

  set maximized(id: string | null) {
    if (id) {
      this.setAttribute('maximized', id);
    } else {
      this.removeAttribute('maximized');
    }
  }

  /** Distance, in pixels, at which a segment snaps onto the one it lines up with; 0 turns it off. Default 12. */
  get snap(): number {
    return this.#number('snap', 12);
  }

  set snap(value: number) {
    this.setAttribute('snap', String(value));
  }

  /** Smallest width or height of a cell, in pixels. Default 48. */
  get minCellSize(): number {
    return this.#number('min-cell-size', 48);
  }

  set minCellSize(value: number) {
    this.setAttribute('min-cell-size', String(value));
  }

  /** Keyboard step, in percent of the grid (Shift: ten times more). Default 1. */
  get step(): number {
    return this.#number('step', 1);
  }

  set step(value: number) {
    this.setAttribute('step', String(value));
  }

  /** Splits a cell in two (`vertical`: side by side); returns the id of the new cell. */
  splitCell(id: string, axis: Axis): string | null {
    if (!this.#cells.some(cell => cell.id === id)) {
      return null;
    }
    const newId = this.#newCellId();
    this.#auto = false;
    this.#cells = splitCell(this.#cells, id, axis, newId);
    this.#render();
    this.#emit<CellAddDetail>('cell-add', { id: newId, from: id, axis });
    this.#emitLayout();
    return newId;
  }

  /** Swaps the places of two cells, each keeping its id and its content; `false` when one is missing. */
  swapCells(a: string, b: string): boolean {
    const next = swapCells(this.#cells, a, b);
    if (!next) {
      return false;
    }
    this.#auto = false;
    this.#cells = next;
    this.#render();
    this.#emitLayout();
    return true;
  }

  /** Removes a cell, its neighbours on one side taking its room; `false` when none can. */
  removeCell(id: string): boolean {
    const next = removeCell(this.#cells, id);
    if (!next) {
      return false;
    }
    this.#auto = false;
    this.#cells = next;
    this.#hovered = this.#focused = null;
    this.#render();
    this.#emit<CellRemoveDetail>('cell-remove', { id });
    this.#emitLayout();
    return true;
  }

  // ------------------------------------------------------------------ rendering

  #render(): void {
    const all = (this.#segments = segments(this.#cells));
    const size = this.#size();
    const maximized = this.#maximizedCell();
    this.#grid.classList.toggle('has-maximized', !!maximized);
    this.#renderCells(size, maximized);
    const active = this.#active(all);
    const activeKeys = new Set(active.map(s => s.key));
    const seen = new Set<string>();
    for (const segment of all) {
      seen.add(segment.key);
      const handle = this.#handles.get(segment.key) ?? this.#createHandle(segment.key);
      this.#placeHandle(handle, segment, all, size);
      handle.classList.toggle('active', activeKeys.has(segment.key));
    }
    for (const [key, handle] of this.#handles) {
      if (!seen.has(key)) {
        handle.remove();
        this.#handles.delete(key);
      }
    }
    this.#renderJoints(active);
  }

  #renderCells(size: { width: number; height: number }, maximized: string | null): void {
    const seen = new Set<string>();
    for (const cell of this.#cells) {
      seen.add(cell.id);
      const element = this.#cellElements.get(cell.id) ?? this.#createCell(cell.id);
      const alone = cell.id === maximized;
      const x = alone ? span(0, 100) : span(cell.left, cell.right);
      const y = alone ? span(0, 100) : span(cell.top, cell.bottom);
      Object.assign(element.style, { left: x.start, width: x.size, top: y.start, height: y.size });
      element.classList.toggle('maximized', alone);
      element.classList.toggle('behind', !!maximized && !alone);
      const tools = element.querySelector('.tools')!;
      const min = this.minCellSize;
      const fits = (from: number, to: number, total: number) => !total || ((to - from) / 100) * total >= 2 * min;
      tools.querySelector<HTMLElement>('[data-action=vertical]')!.hidden = !fits(cell.left, cell.right, size.width);
      tools.querySelector<HTMLElement>('[data-action=horizontal]')!.hidden = !fits(cell.top, cell.bottom, size.height);
      tools.querySelector<HTMLElement>('[data-action=remove]')!.hidden = !canRemoveCell(this.#cells, cell.id);
      tools.querySelector<HTMLElement>('[data-action=move]')!.hidden = !this.movable || this.#cells.length < 2;
    }
    for (const [id, element] of this.#cellElements) {
      if (!seen.has(id)) {
        element.remove();
        this.#cellElements.delete(id);
      }
    }
  }

  #createCell(id: string): HTMLDivElement {
    const element = document.createElement('div');
    element.className = 'cell';
    element.setAttribute('part', 'cell');
    element.dataset['id'] = id;
    element.innerHTML = `<slot></slot><div class="placeholder" part="placeholder"></div>`
      + `<div class="tools" part="tools">${TOOLS.map(t => `<button type="button" data-action="${t.action}" aria-label="${t.label}" title="${t.label}">${t.icon}</button>`).join('')}</div>`;
    const slot = element.querySelector('slot')!;
    slot.name = id;
    element.querySelector('.placeholder')!.textContent = id;
    const refresh = () => element.classList.toggle('empty', slot.assignedNodes().length === 0);
    slot.addEventListener('slotchange', refresh);
    this.#grid.append(element);
    this.#cellElements.set(id, element);
    refresh();
    return element;
  }

  #createHandle(key: string): HTMLDivElement {
    const handle = document.createElement('div');
    handle.className = 'handle';
    handle.setAttribute('part', 'handle');
    handle.dataset['key'] = key;
    handle.tabIndex = 0;
    handle.setAttribute('role', 'separator');
    handle.innerHTML = '<span class="grip" part="grip"></span>';
    handle.addEventListener('pointerdown', event => this.#onPointerDown(event, handle));
    handle.addEventListener('pointermove', event => this.#onPointerMove(event));
    handle.addEventListener('pointerup', event => this.#onPointerUp(event));
    handle.addEventListener('pointercancel', event => this.#onPointerUp(event));
    handle.addEventListener('lostpointercapture', event => this.#onPointerUp(event));
    handle.addEventListener('pointerenter', () => this.#setHovered(handle.dataset['key']!));
    handle.addEventListener('pointerleave', () => this.#setHovered(null));
    handle.addEventListener('focus', () => this.#setFocused(handle.dataset['key']!));
    handle.addEventListener('blur', () => this.#setFocused(null));
    handle.addEventListener('keydown', event => this.#onKeyDown(event, handle));
    this.#grid.append(handle);
    this.#handles.set(key, handle);
    return handle;
  }

  #placeHandle(handle: HTMLElement, segment: Segment, all: Segment[], size: { width: number; height: number }): void {
    const vertical = segment.axis === 'vertical';
    const along = span(segment.start, segment.end);
    const across = `calc(${segment.position}% - var(--_hit) / 2)`;
    Object.assign(handle.style, vertical
      ? { left: across, width: 'var(--_hit)', top: along.start, height: along.size }
      : { top: across, height: 'var(--_hit)', left: along.start, width: along.size });
    handle.classList.toggle('vertical', vertical);
    handle.classList.toggle('horizontal', !vertical);
    // A vertical line separates cells side by side: ARIA calls it a vertical separator.
    handle.setAttribute('aria-orientation', segment.axis);
    handle.setAttribute('aria-label', vertical ? 'Resize the cells on both sides' : 'Resize the cells above and below');
    const bounds = planMove(segment, all, false, this.#minPercent(segment.axis, size));
    handle.setAttribute('aria-valuenow', String(Math.round(segment.position)));
    handle.setAttribute('aria-valuemin', String(Math.round(bounds.min)));
    handle.setAttribute('aria-valuemax', String(Math.round(bounds.max)));
  }

  #renderJoints(active: Segment[]): void {
    this.#grid.querySelectorAll('.joint').forEach(joint => joint.remove());
    const pulse = this.#pulse;
    this.#pulse = false;
    if (active.length < 2) {
      return;
    }
    for (const point of joints(active)) {
      const joint = document.createElement('div');
      joint.className = pulse ? 'joint snapped' : 'joint';
      joint.setAttribute('part', 'joint');
      Object.assign(joint.style, { left: `${point.x}%`, top: `${point.y}%` });
      this.#grid.append(joint);
    }
  }

  /** The id of the cell shown alone, when it names one of the cells. */
  #maximizedCell(): string | null {
    const id = this.maximized;
    return id && this.#cells.some(cell => cell.id === id) ? id : null;
  }

  /** The segments shown as active: the one dragged, hovered or focused, with its line unless Alt is held. */
  #active(all: Segment[]): Segment[] {
    if (this.#drag) {
      return this.#drag.move.segments;
    }
    const key = this.#hovered ?? this.#focused;
    const segment = key ? all.find(s => s.key === key) : undefined;
    if (!segment) {
      return [];
    }
    return this.#alt ? [segment] : lineOf(segment, all);
  }

  // ------------------------------------------------------------------ pointer

  #onPointerDown(event: PointerEvent, handle: HTMLElement): void {
    if (event.button !== 0 || !event.isPrimary || this.#drag || this.#maximizedCell()) {
      return;
    }
    const segment = this.#segments.find(s => s.key === handle.dataset['key']);
    if (!segment) {
      return;
    }
    event.preventDefault();
    // Focused for the arrow keys that may follow, without the keyboard focus ring.
    handle.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    const vertical = segment.axis === 'vertical';
    const rect = this.#grid.getBoundingClientRect();
    const solo = event.altKey || this.#alt;
    const drag: Drag = {
      pointerId: event.pointerId,
      handle,
      segment,
      move: this.#plan(segment, solo),
      solo,
      origin: vertical ? event.clientX : event.clientY,
      size: vertical ? rect.width : rect.height,
      position: segment.position,
      moved: false,
      snapped: false,
      timer: undefined,
    };
    // On a touch screen, a long press takes the segment out of its line.
    if (event.pointerType === 'touch' && !solo) {
      drag.timer = setTimeout(() => {
        if (this.#drag === drag && !drag.moved) {
          drag.solo = true;
          drag.move = this.#plan(segment, true);
          navigator.vibrate?.(10);
          this.#render();
        }
      }, LONG_PRESS);
    }
    this.#drag = drag;
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone (a very short tap): the drag ends on its pointerup, if any.
    }
    this.#grid.classList.add('dragging', segment.axis);
    this.#render();
  }

  #onPointerMove(event: PointerEvent): void {
    const drag = this.#drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const pixels = (drag.segment.axis === 'vertical' ? event.clientX : event.clientY) - drag.origin;
    if (!drag.moved && Math.abs(pixels) < DRAG_THRESHOLD) {
      return;
    }
    drag.moved = true;
    clearTimeout(drag.timer);
    if (!drag.size) {
      return;
    }
    const { position, snapped } = resolve(drag.move, drag.move.from + (pixels / drag.size) * 100, (this.snap / drag.size) * 100);
    if (position === drag.position) {
      return;
    }
    this.#pulse = snapped && !drag.snapped;
    drag.snapped = snapped;
    drag.position = position;
    applyMove(drag.move, position);
    this.#render();
  }

  #onPointerUp(event: PointerEvent): void {
    if (this.#drag && event.pointerId === this.#drag.pointerId) {
      this.#endDrag(true);
    }
  }

  #endDrag(commit: boolean): void {
    const drag = this.#drag;
    if (!drag) {
      return;
    }
    this.#drag = null;
    clearTimeout(drag.timer);
    if (drag.handle.hasPointerCapture?.(drag.pointerId)) {
      drag.handle.releasePointerCapture(drag.pointerId);
    }
    this.#grid.classList.remove('dragging', 'vertical', 'horizontal');
    this.#render();
    if (commit && drag.position !== drag.move.from) {
      this.#emitLayout();
    }
  }

  // ------------------------------------------------------------------ moving a cell

  #onCellPointerDown(event: PointerEvent): void {
    if (!this.movable || event.button !== 0 || !event.isPrimary || this.#drag || this.#cellMove || this.#maximizedCell()) {
      return;
    }
    const path = event.composedPath();
    let tool = false;
    let handle = false;
    for (const node of path) {
      if (node === this || !(node instanceof Element)) {
        break;
      }
      tool = node.matches('button[data-action="move"]') && this.#grid.contains(node);
      handle = tool || node.hasAttribute('data-cell-handle');
      if (handle || node.matches(INTERACTIVE)) {
        break;
      }
    }
    // The cell: its element in the shadow (the move tool), or the slot of the child it is in (content).
    const cell = path.find((node): node is HTMLElement => node instanceof HTMLElement && node.parentElement === this.#grid && node.classList.contains('cell'));
    const child = path.find((node): node is Element => node instanceof Element && node.parentElement === this);
    const id = cell?.dataset['id'] ?? child?.getAttribute('slot');
    if (!handle || !id || !this.#cells.some(c => c.id === id)) {
      return;
    }
    if (tool) {
      event.preventDefault();
    }
    this.#cellMove = { pointerId: event.pointerId, source: id, target: null, x: event.clientX, y: event.clientY, active: false, ghost: null, offsetX: 0, offsetY: 0 };
    addEventListener('pointermove', this.#onCellPointerMove);
    addEventListener('pointerup', this.#onCellPointerUp);
    addEventListener('pointercancel', this.#onCellPointerCancel);
  }

  readonly #onCellPointerMove = (event: PointerEvent): void => {
    const move = this.#cellMove;
    if (!move || event.pointerId !== move.pointerId) {
      return;
    }
    if (!move.active) {
      if (Math.hypot(event.clientX - move.x, event.clientY - move.y) < MOVE_THRESHOLD) {
        return;
      }
      move.active = true;
      getSelection()?.removeAllRanges();
      this.#grid.classList.add('moving');
      move.ghost = this.#createGhost(move);
    }
    event.preventDefault();
    this.#placeGhost(move, event.clientX, event.clientY);
    const target = this.#cellAt(event.clientX, event.clientY);
    move.target = target !== move.source ? target : null;
    this.#renderCellMove();
  };

  readonly #onCellPointerUp = (event: PointerEvent): void => {
    if (this.#cellMove && event.pointerId === this.#cellMove.pointerId) {
      this.#endCellMove(true);
    }
  };

  readonly #onCellPointerCancel = (event: PointerEvent): void => {
    if (this.#cellMove && event.pointerId === this.#cellMove.pointerId) {
      this.#endCellMove(false);
    }
  };

  #endCellMove(commit: boolean): void {
    const move = this.#cellMove;
    if (!move) {
      return;
    }
    this.#cellMove = null;
    removeEventListener('pointermove', this.#onCellPointerMove);
    removeEventListener('pointerup', this.#onCellPointerUp);
    removeEventListener('pointercancel', this.#onCellPointerCancel);
    if (!move.active) {
      return;
    }
    // The click that ends the drag is not a click on what lies under the pointer.
    const swallow = (event: Event) => {
      event.stopPropagation();
      event.preventDefault();
    };
    addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', swallow, { capture: true }));
    this.#grid.classList.remove('moving');
    move.ghost?.remove();
    this.#renderCellMove();
    if (commit && move.target) {
      this.swapCells(move.source, move.target);
    }
  }

  /** A frame the size of the moved cell, held where the pointer took it. */
  #createGhost(move: CellMove): HTMLDivElement {
    const rect = this.#cellElements.get(move.source)!.getBoundingClientRect();
    move.offsetX = move.x - rect.left;
    move.offsetY = move.y - rect.top;
    const ghost = document.createElement('div');
    ghost.className = 'move-ghost';
    ghost.setAttribute('part', 'move-ghost');
    Object.assign(ghost.style, { width: `${rect.width}px`, height: `${rect.height}px` });
    this.#grid.append(ghost);
    return ghost;
  }

  #placeGhost(move: CellMove, x: number, y: number): void {
    if (move.ghost) {
      const grid = this.#grid.getBoundingClientRect();
      move.ghost.style.translate = `${x - grid.left - move.offsetX}px ${y - grid.top - move.offsetY}px`;
    }
  }

  /** The cell under a point of the page, from the layout: the content does not matter. */
  #cellAt(x: number, y: number): string | null {
    const rect = this.#grid.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return null;
    }
    const px = ((x - rect.left) / rect.width) * 100;
    const py = ((y - rect.top) / rect.height) * 100;
    return this.#cells.find(c => px >= c.left && px < c.right && py >= c.top && py < c.bottom)?.id ?? null;
  }

  #renderCellMove(): void {
    const move = this.#cellMove;
    for (const [id, element] of this.#cellElements) {
      element.classList.toggle('move-source', !!move?.active && id === move.source);
      element.classList.toggle('move-target', !!move?.active && id === move.target);
    }
  }

  // ------------------------------------------------------------------ keyboard

  #onKeyDown(event: KeyboardEvent, handle: HTMLElement): void {
    const segment = this.#segments.find(s => s.key === handle.dataset['key']);
    if (!segment || this.#drag || this.#maximizedCell()) {
      return;
    }
    const keys: Record<string, number> = segment.axis === 'vertical'
      ? { ArrowLeft: -1, ArrowRight: 1 }
      : { ArrowUp: -1, ArrowDown: 1 };
    const move = this.#plan(segment, event.altKey);
    let position: number;
    if (event.key in keys) {
      position = step(move, keys[event.key] * this.step * (event.shiftKey ? 10 : 1)).position;
    } else if (event.key === 'Home' || event.key === 'End') {
      position = round(event.key === 'Home' ? move.min : move.max);
    } else {
      return;
    }
    event.preventDefault();
    if (position !== move.from) {
      applyMove(move, position);
      this.#render();
      this.#emitLayout();
    }
  }

  readonly #onWindowKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && event.type === 'keydown' && this.#cellMove) {
      this.#endCellMove(false);
      event.stopPropagation();
      return;
    }
    if (event.key === 'Alt' && this.#alt !== (event.type === 'keydown')) {
      this.#alt = event.type === 'keydown';
      if (this.#hovered || this.#focused) {
        this.#render();
      }
    }
  };

  readonly #onWindowBlur = (): void => {
    if (this.#alt) {
      this.#alt = false;
      this.#render();
    }
  };

  #setHovered(key: string | null): void {
    if (this.#hovered !== key) {
      this.#hovered = key;
      this.#render();
    }
  }

  #setFocused(key: string | null): void {
    if (this.#focused !== key) {
      this.#focused = key;
      this.#render();
    }
  }

  // ------------------------------------------------------------------ edit tools

  #onToolClick(event: Event): void {
    const button = (event.target as Element).closest<HTMLElement>('button[data-action]');
    const id = button?.closest<HTMLElement>('.cell')?.dataset['id'];
    if (!button || !id) {
      return;
    }
    const action = button.dataset['action'];
    if (action === 'move') {
      return;
    }
    if (action === 'remove') {
      this.removeCell(id);
    } else {
      this.splitCell(id, action as Axis);
    }
  }

  // ------------------------------------------------------------------ helpers

  #plan(segment: Segment, solo: boolean): Move {
    return planMove(segment, this.#segments, solo, this.#minPercent(segment.axis, this.#size()));
  }

  #size(): { width: number; height: number } {
    const rect = this.#grid.getBoundingClientRect();
    return { width: rect.width, height: rect.height };
  }

  #minPercent(axis: Axis, size: { width: number; height: number }): number {
    const total = axis === 'vertical' ? size.width : size.height;
    return total ? (this.minCellSize / total) * 100 : 0;
  }

  #number(name: string, fallback: number): number {
    const value = parseFloat(this.getAttribute(name) ?? '');
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  }

  #setLayout(json: string): void {
    try {
      this.layout = JSON.parse(json) as ResizableLayout;
    } catch (error) {
      console.error(error instanceof SyntaxError ? `resizable-grid: the layout attribute is not JSON. ${error.message}` : error);
    }
  }

  #newCellId(): string {
    const existing = this.#cells.map(cell => cell.id);
    if (this.createCellId) {
      return this.createCellId(existing);
    }
    let n = existing.length + 1;
    while (existing.includes(`cell-${n}`)) {
      n++;
    }
    return `cell-${n}`;
  }

  #autoLayout(render = true): void {
    if (!this.#auto) {
      return;
    }
    const names = [...new Set([...this.children].map(child => child.getAttribute('slot')).filter((name): name is string => !!name))];
    const ids = names.length ? names : ['cell-1'];
    if (ids.join('\n') !== this.#cells.map(cell => cell.id).join('\n')) {
      this.#cells = columns(ids);
      if (render) {
        this.#render();
      }
    }
  }

  #emitLayout(): void {
    this.#auto = false;
    this.#emit<ResizableLayout>('layout-change', this.layout);
  }

  #emit<T>(type: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }));
  }
}

/** Start and size of a cell or a segment along one axis: no gutter on the border of the grid. */
function span(from: number, to: number): { start: string; size: string } {
  const insets = (from > 0 ? 1 : 0) + (to < 100 ? 1 : 0);
  return {
    start: from > 0 ? `calc(${from}% + var(--_half))` : '0px',
    size: `calc(${to - from}% - ${insets} * var(--_half))`,
  };
}

declare global {
  interface HTMLElementTagNameMap {
    'resizable-grid': ResizableGrid;
  }
  interface HTMLElementEventMap {
    'layout-change': CustomEvent<ResizableLayout>;
    'cell-add': CustomEvent<CellAddDetail>;
    'cell-remove': CustomEvent<CellRemoveDetail>;
  }
}
