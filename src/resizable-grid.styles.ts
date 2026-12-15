export const STYLES = `
:host {
  --_gutter: var(--resizable-gutter, 8px);
  --_half: calc(var(--_gutter) / 2);
  --_hit: max(var(--_gutter), 12px);
  --_line: var(--resizable-line-color, light-dark(rgb(0 0 0 / 10%), rgb(255 255 255 / 12%)));
  --_grip: var(--resizable-grip-color, light-dark(rgb(0 0 0 / 30%), rgb(255 255 255 / 34%)));
  --_active: var(--resizable-active-color, light-dark(#2563eb, #60a5fa));
  display: block;
  position: relative;
  min-height: 160px;
  contain: layout;
}

:host([hidden]) {
  display: none;
}

.grid {
  position: absolute;
  inset: 0;
}

.cell {
  position: absolute;
  display: flex;
  box-sizing: border-box;
  overflow: hidden;
  border-radius: var(--resizable-cell-radius, 0);
  background: var(--resizable-cell-background, transparent);
}

::slotted(*) {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

/* An empty cell in edit mode: a dashed frame with its id. */
.placeholder {
  display: none;
}

:host([editable]) .cell.empty .placeholder {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  margin: 2px;
  border: 1.5px dashed var(--_grip);
  border-radius: max(0px, calc(var(--resizable-cell-radius, 0px) - 2px));
  color: var(--_grip);
  font: 500 12px/1 system-ui, sans-serif;
}

/* Edit tools, in the middle of the hovered cell: clear of the headers and footers of its content. */
.tools {
  position: absolute;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  z-index: 1;
  display: none;
  gap: 2px;
  padding: 4px;
  border-radius: 10px;
  background: var(--resizable-tools-background, light-dark(rgb(255 255 255 / 94%), rgb(36 36 40 / 94%)));
  box-shadow: 0 1px 2px rgb(0 0 0 / 20%), 0 2px 8px rgb(0 0 0 / 12%);
}

:host([editable]) .cell:hover .tools,
:host([editable]) .cell:focus-within .tools {
  display: flex;
}

:host([editable]) .grid.dragging .tools {
  display: none;
}

.tools button {
  all: unset;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 7px;
  color: var(--resizable-tools-color, light-dark(#3a3a3f, #e4e4e7));
  cursor: pointer;
}

.tools button:hover {
  background: light-dark(rgb(0 0 0 / 7%), rgb(255 255 255 / 10%));
}

.tools button:focus-visible {
  outline: 2px solid var(--_active);
  outline-offset: -2px;
}

.tools button[hidden] {
  display: none;
}

.tools svg {
  width: 18px;
  height: 18px;
}

/* One cell over the whole grid: the others stay where they are, hidden, so nothing reloads. */
.cell.behind {
  visibility: hidden;
}

.has-maximized .handle,
.has-maximized .joint,
:host([editable]) .grid.has-maximized .cell .tools {
  display: none;
}

/* Handles: a thin line along the gutter, a grip in the middle of each segment. */
.handle {
  position: absolute;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  outline: none;
  -webkit-tap-highlight-color: transparent;
}

.handle.vertical {
  cursor: col-resize;
}

.handle.horizontal {
  cursor: row-resize;
}

.handle::before {
  content: '';
  position: absolute;
  border-radius: 1px;
  background: var(--_line);
  transition: background-color 150ms;
}

.handle.vertical::before {
  top: 0;
  bottom: 0;
  left: calc(50% - 1px);
  width: 2px;
}

.handle.horizontal::before {
  left: 0;
  right: 0;
  top: calc(50% - 1px);
  height: 2px;
}

.grip {
  position: relative;
  border-radius: 3px;
  background: var(--_grip);
  transition: background-color 150ms, width 150ms, height 150ms;
}

.handle.vertical .grip {
  width: 4px;
  height: min(28px, 50%);
}

.handle.horizontal .grip {
  width: min(28px, 50%);
  height: 4px;
}

.handle.active::before {
  background: var(--_active);
}

.handle.active .grip {
  background: var(--_active);
}

.handle.vertical.active .grip {
  width: 6px;
  height: min(36px, 60%);
}

.handle.horizontal.active .grip {
  width: min(36px, 60%);
  height: 6px;
}

.handle:focus-visible .grip {
  outline: 2px solid var(--_active);
  outline-offset: 3px;
}

/* Where the segments of the moving line hold together. */
.joint {
  position: absolute;
  z-index: 3;
  width: 10px;
  height: 10px;
  margin: -5px 0 0 -5px;
  box-sizing: border-box;
  border: 2px solid var(--_active);
  border-radius: 50%;
  background: var(--resizable-joint-background, Canvas);
  pointer-events: none;
}

.joint.snapped {
  animation: snap 320ms ease-out;
}

@keyframes snap {
  0% { transform: scale(2.2); }
  100% { transform: scale(1); }
}

/* Over the cells while dragging: iframes and other content do not catch the pointer. */
.shield {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: none;
}

.dragging .shield {
  display: block;
}

.moving .shield {
  display: block;
  cursor: grabbing;
}

.moving .tools {
  display: none !important;
}

.tools button[data-action="move"] {
  cursor: grab;
  touch-action: none;
}

/* Moving a cell: where it comes from, and the cell it swaps with. */
.move-ghost {
  position: absolute;
  top: 0;
  left: 0;
  z-index: 4;
  box-sizing: border-box;
  border: 2px solid var(--_active);
  border-radius: var(--resizable-cell-radius, 0);
  background: var(--resizable-ghost-background, color-mix(in srgb, var(--_active) 18%, transparent));
  box-shadow: 0 8px 28px rgb(0 0 0 / 28%);
  pointer-events: none;
}

.cell.move-source {
  opacity: 0.45;
}

.cell.move-target::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 2;
  border: 2px solid var(--_active);
  border-radius: inherit;
  background: color-mix(in srgb, var(--_active) 14%, transparent);
  pointer-events: none;
}

.dragging.vertical .shield {
  cursor: col-resize;
}

.dragging.horizontal .shield {
  cursor: row-resize;
}

@media (prefers-reduced-motion: reduce) {
  .handle::before, .grip { transition: none; }
  .joint.snapped { animation: none; }
}
`;
