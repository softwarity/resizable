# Release Notes

## NEXT RELEASE

---

## 1.1.0

### Features

- **`maximized`** (attribute and property): shows one cell alone, over the whole grid. The other cells stay in place, hidden: nothing moves in the DOM, so an iframe does not reload and a widget keeps its state. The lines do not move meanwhile; an id that names no cell shows the grid as usual.

---

## 1.0.0

### Features

- **`<resizable-grid>`**: a Web Component that splits an area into resizable cells, without dependency.
  - Drag a line to resize every cell along it; Alt + drag (or a long press) moves one segment alone.
  - Segments that line up snap into one line (`snap`, in pixels).
  - Keyboard: arrows, Shift, Alt, Home and End on a focused line.
  - `editable`: split a cell side by side or one above the other, remove it; `cell-add` and `cell-remove` events.
  - `layout` (attribute or property) saves and loads the cells as JSON, extra properties included; `layout-change` on every change made by the user.
  - `min-cell-size`, `step`, `createCellId`; theming through `--resizable-*` properties and parts.
