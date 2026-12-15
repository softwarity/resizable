<p align="center">
  <a href="https://www.softwarity.io/">
    <img src="https://www.softwarity.io/img/softwarity.svg" alt="Softwarity" height="60">
  </a>
</p>

# @softwarity/resizable

<p align="center">
  <a href="https://www.npmjs.com/package/@softwarity/resizable">
    <img src="https://img.shields.io/npm/v/@softwarity/resizable?color=blue&label=npm" alt="npm version">
  </a>
  <a href="https://github.com/softwarity/resizable/blob/main/LICENSE">
    <img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="license">
  </a>
  <a href="https://github.com/softwarity/resizable/actions/workflows/main.yml">
    <img src="https://github.com/softwarity/resizable/actions/workflows/main.yml/badge.svg" alt="build status">
  </a>
</p>

A Web Component that splits an area into resizable cells, for dashboards and editors. Drag a line to resize every cell along it, or a single segment of it; segments that line up snap into one line. Cells split and merge, and the layout saves and loads as JSON. No dependency, any framework.

**[Live demo](https://softwarity.github.io/resizable/)** | **[Release notes](RELEASE_NOTES.md)**

## Gestures

- **Drag a line**: every segment aligned with it, end to end, moves along; all the cells on both sides resize.
- **Alt + drag**, or a **long press** on a touch screen: the segment alone. It leaves its line, which breaks at its crossings.
- **Snap**: bring a segment close to the one it meets end to end; it lines up and they become one line again.
- **Keyboard**: Tab to a line, arrows to move it (Shift: by 10), Alt + arrows for the segment alone, Home / End to its bounds.
- **Edit mode** (`editable`): the hovered cell shows its tools, to split it side by side or one above the other, or to remove it.
- **Move a cell** (`movable`): drag a cell by its handle onto another, and they swap places, each keeping its content. The handles: the move tool in edit mode, and any element of the content marked `data-cell-handle` (a widget's header). A frame the size of the cell follows the pointer; Escape cancels.
- **One cell alone** (`maximized`): a cell over the whole grid, the others hidden in place. Nothing moves in the DOM, so an iframe does not reload and a widget keeps its state.

A segment is the smallest piece of a line that can move alone: every cell touching it, on either side, lies along it. Where a perpendicular line meets it from one side only (a T), the cells overlap the junction, and the line moves as a whole.

## Installation

```bash
npm install @softwarity/resizable
```

Or from a CDN:

```html
<script type="module" src="https://unpkg.com/@softwarity/resizable"></script>
```

## Usage

Each child goes in the cell named by its `slot`. Without a layout, the children make equal columns.

```html
<resizable-grid editable style="height: 600px"
  layout='{"cells": [
    { "id": "chart", "left": 0,  "top": 0,  "right": 60,  "bottom": 100 },
    { "id": "kpi",   "left": 60, "top": 0,  "right": 100, "bottom": 40 },
    { "id": "notes", "left": 60, "top": 40, "right": 100, "bottom": 100 }
  ]}'>
  <my-chart slot="chart"></my-chart>
  <my-kpi slot="kpi"></my-kpi>
  <textarea slot="notes"></textarea>
</resizable-grid>
```

## Save and load

The layout is plain JSON: the edges of each cell in percent, from 0 to 100. Any other property of a cell (the widget a dashboard shows in it, say) is kept.

```ts
import '@softwarity/resizable';

const grid = document.querySelector('resizable-grid')!;

// Save on every change made by the user
grid.addEventListener('layout-change', event => {
  localStorage.setItem('dashboard', JSON.stringify(event.detail));
});

// Load
const saved = localStorage.getItem('dashboard');
if (saved) {
  grid.layout = JSON.parse(saved);
}

// A split made a new cell: give it something to show
grid.addEventListener('cell-add', event => {
  const picker = document.createElement('my-widget-picker');
  picker.slot = event.detail.id;
  grid.append(picker);
});

// A cell was removed: drop its content
grid.addEventListener('cell-remove', event => {
  grid.querySelector(`[slot="${event.detail.id}"]`)?.remove();
});
```

A layout must cover the grid exactly: setting one with a hole, an overlap or a duplicate id throws.

## Angular

```ts
import { Component, CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import '@softwarity/resizable';
import type { ResizableLayout } from '@softwarity/resizable';

@Component({
  selector: 'app-dashboard',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <resizable-grid [layout]="layout()" (layout-change)="save($event.detail)" editable>
      @for (cell of layout().cells; track cell.id) {
        <app-widget [slot]="cell.id" [type]="cell['widget']" />
      }
    </resizable-grid>
  `,
})
export class Dashboard {
  readonly layout = signal<ResizableLayout>(JSON.parse(localStorage.getItem('dashboard') ?? 'null') ?? DEFAULT_LAYOUT);

  save(layout: ResizableLayout) {
    localStorage.setItem('dashboard', JSON.stringify(layout));
  }
}
```

## API

### Attributes and properties

| Attribute | Property | Default | Description |
|-----------|----------|---------|-------------|
| `layout` | `layout` | equal columns | The cells, their edges in percent: JSON in the attribute, an object in the property. Reading the property gives a copy; setting it loads a layout |
| `editable` | `editable` | `false` | Shows the tools of the hovered cell: split, remove |
| `movable` | `movable` | `false` | Cells can be moved: drag one by its handle (the move tool, or content marked `data-cell-handle`) onto another, and they swap |
| `snap` | `snap` | `12` | Distance in pixels at which a segment snaps onto the one it lines up with; `0` turns it off |
| `min-cell-size` | `minCellSize` | `48` | Smallest width or height of a cell, in pixels |
| `step` | `step` | `1` | Keyboard step in percent; Shift moves ten times more |
| `maximized` | `maximized` | `null` | Id of a cell shown alone, over the whole grid; the lines do not move meanwhile. Not part of the layout |
| | `createCellId` | `cell-N` | Function giving the id of a cell created by a split |

### Methods

| Method | Description |
|--------|-------------|
| `swapCells(a, b)` | Swaps the places of two cells, each keeping its id and its content (nothing moves in the DOM). `false` when one is missing |
| `splitCell(id, axis)` | Splits a cell in two: `'vertical'` side by side, `'horizontal'` one above the other. Returns the id of the new cell |
| `removeCell(id)` | Removes a cell, its neighbours on one side taking its room. Returns `false` when no side can (its tool is then hidden) |

### Events

| Event | Detail | Description |
|-------|--------|-------------|
| `layout-change` | `ResizableLayout` | The user changed the layout: a drag ended, a key moved a line, a cell was split or removed. Not sent when the layout is set by code |
| `cell-add` | `{ id, from, axis }` | A split made the cell `id` out of `from` |
| `cell-remove` | `{ id }` | The cell `id` was removed; its content stays in the page, unassigned |

### Theming

| CSS custom property | Default | Description |
|---------------------|---------|-------------|
| `--resizable-gutter` | `8px` | Space between cells, where the lines are |
| `--resizable-line-color` | 10% black / 12% white | The line in the gutter |
| `--resizable-grip-color` | 30% black / 34% white | The grip in the middle of each segment |
| `--resizable-active-color` | `#2563eb` / `#60a5fa` | The line hovered, focused or dragged, and its joints |
| `--resizable-cell-radius` | `0` | Corner radius of the cells |
| `--resizable-cell-background` | `transparent` | Background of the cells |
| `--resizable-tools-background`, `--resizable-tools-color` | white / dark gray | The edit tools of a cell |
| `--resizable-ghost-background` | 18% of the active color | The frame following the pointer while a cell moves |

Light and dark follow `color-scheme`. Parts: `grid`, `cell`, `handle`, `grip`, `joint`, `tools`, `placeholder`.

## License

Apache-2.0
