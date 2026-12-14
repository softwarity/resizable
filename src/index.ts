import { ResizableGrid } from './resizable-grid';

export { ResizableGrid } from './resizable-grid';
export type { CellAddDetail, CellRemoveDetail } from './resizable-grid';
export type { Axis, ResizableCell, ResizableLayout } from './layout';

if (!customElements.get('resizable-grid')) {
  customElements.define('resizable-grid', ResizableGrid);
}
