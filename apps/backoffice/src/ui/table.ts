import { h } from './dom.js';

/**
 * A table of the back-office: a caption, column headers, the first cell of a row as its header,
 * numbers aligned right, a tone per cell (ok, warn, danger). Under 640 px the rows become cards,
 * each value preceded by its column name (`data-label`, see the style sheet).
 */
export type CellTone = 'ok' | 'warn' | 'danger' | 'neutral';

export interface TableColumn {
  readonly label: string;
  readonly numeric?: boolean;
  /** Long text: the cell wraps instead of widening the table. */
  readonly wrap?: boolean;
}

export type TableCell = string | Node | { readonly content: string | Node; readonly tone: CellTone };

function cellParts(cell: TableCell): { content: string | Node; tone: CellTone | null } {
  if (typeof cell === 'string' || cell instanceof Node) return { content: cell, tone: null };
  return { content: cell.content, tone: cell.tone };
}

export function dataTable(caption: string, label: string, columns: readonly TableColumn[], rows: readonly (readonly TableCell[])[]): HTMLElement {
  const table = h(
    'table',
    {},
    h('caption', {}, caption),
    h('thead', {}, h('tr', {}, columns.map((column) => h('th', { scope: 'col', class: [column.numeric === true ? 'numeric' : '', column.wrap === true ? 'wrap' : ''].filter((name) => name !== '').join(' ') || null }, column.label)))),
    h(
      'tbody',
      {},
      rows.map((row) =>
        h(
          'tr',
          {},
          row.map((cell, index) => {
            const column = columns[index];
            const { content, tone } = cellParts(cell);
            const className = [column?.numeric === true ? 'numeric' : '', column?.wrap === true ? 'wrap' : '', tone === null || tone === 'neutral' ? '' : `tone-${tone}`].filter((name) => name !== '').join(' ') || null;
            return index === 0 ? h('th', { scope: 'row', class: className }, content) : h('td', { class: className, 'data-label': column?.label ?? '' }, content);
          }),
        ),
      ),
    ),
  );
  return h('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': label }, table);
}
