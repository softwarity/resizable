# Release Notes

## NEXT RELEASE

---

## 1.2.3

### Fixes

- **The package carries its own version again**: the previous release was published with the number of the one before in its file header.

---

## 1.2.2

### Security

- **Published without a stored token** - the package now reaches npm through trusted publishing: npm accepts it only from this repository's release job, once approved, with its provenance. Nothing changes in how it is used.

---

## 1.2.1

### Features

- **Moving a cell shows it**: a frame the size of the cell follows the pointer, held where the cell was taken (`::part(move-ghost)`, `--resizable-ghost-background`).

---

## 1.2.0

### Features

- **`movable`**: drag a cell by its handle onto another, and they swap places, each keeping its content (nothing moves in the DOM, an iframe does not reload). The handles: a move tool in edit mode, and any element of the content marked `data-cell-handle`. Off by default.
- **`swapCells(a, b)`**: the same, from code.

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
