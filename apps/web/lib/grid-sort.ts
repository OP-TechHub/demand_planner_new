import { weightedTotal, type Aggregate, type GridRow } from '@/lib/grid-csv';

/**
 * Column sorting and row filters for the output grids (60 Months, Revenue &
 * Cost, Order Book). Pure functions: the grids hold the state, and the same
 * sorted, filtered rows feed both the table and the Export menu, so a download
 * comes out in the order on screen.
 */

/** Which column the grid is sorted by: the name column, the total, or a month (1-based). */
export type GridSortCol = 'label' | 'total' | number;
export type GridSort = { col: GridSortCol; dir: 'asc' | 'desc' } | null;

/**
 * The next state when a header is clicked. Figures start high→low (the biggest
 * programs are usually the question); names start A→Z. The third click goes
 * back to the page's own order.
 */
export function nextSort(cur: GridSort, col: GridSortCol): GridSort {
  const first = col === 'label' ? 'asc' : 'desc';
  if (!cur || cur.col !== col) return { col, dir: first };
  if (cur.dir === first) return { col, dir: first === 'asc' ? 'desc' : 'asc' };
  return null;
}

/**
 * Rows that are not programs — the Secondary products and Other products lines
 * on Revenue & Cost (keys `__secondary__…` / `__other__…`). They stay beneath
 * the programs whatever the sort, just above TOTAL.
 */
export const isPinnedRow = (r: GridRow) => r.key.startsWith('__');

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** The figure the grid's total column shows for this row over these months. */
export function rowTotalOver(r: GridRow, months: number[], aggregate: Aggregate = 'sum'): number | null {
  if (aggregate === 'ratio') return weightedTotal(r, months);
  return months.reduce((s: number, mo) => s + (r.values[mo - 1] ?? 0), 0);
}

/**
 * Sort rows by a column. Stable, so ties keep the page's own order; blanks
 * (null) always sort last in either direction. Pinned rows are kept at the
 * bottom in their original order. A month that has left the visible range no
 * longer has a header to sort by, so the rows come back unsorted.
 */
export function sortGridRows(rows: GridRow[], sort: GridSort, visibleMonths: number[], aggregate: Aggregate = 'sum'): GridRow[] {
  if (!sort) return rows;
  if (typeof sort.col === 'number' && !visibleMonths.includes(sort.col)) return rows;

  const body = rows.filter((r) => !isPinnedRow(r));
  const pinned = rows.filter(isPinnedRow);
  const sign = sort.dir === 'asc' ? 1 : -1;
  const col = sort.col;

  let sorted: GridRow[];
  if (col === 'label') {
    sorted = body
      .map((r, i) => ({ r, i }))
      .sort((a, b) =>
        sign * (collator.compare(a.r.label, b.r.label) || collator.compare(a.r.sublabel ?? '', b.r.sublabel ?? '')) || a.i - b.i
      )
      .map((x) => x.r);
  } else {
    const valueOf = (r: GridRow): number | null =>
      col === 'total' ? rowTotalOver(r, visibleMonths, aggregate) : (r.values[col - 1] ?? null);
    sorted = body
      .map((r, i) => ({ r, i, v: valueOf(r) }))
      .sort((a, b) => {
        if (a.v == null && b.v == null) return a.i - b.i;
        if (a.v == null) return 1;
        if (b.v == null) return -1;
        return sign * (a.v - b.v) || a.i - b.i;
      })
      .map((x) => x.r);
  }
  return [...sorted, ...pinned];
}

/** True when the row has nothing (0 or blank) in any month from `from` to `to`. */
export function isZeroRow(r: GridRow, from: number, to: number): boolean {
  for (let mo = from; mo <= to; mo++) {
    const v = r.values[mo - 1];
    if (v != null && v !== 0) return false;
  }
  return true;
}

/** The customers among the program rows (a program row's label is its customer), A→Z. */
export function customerOptions(rows: GridRow[]): string[] {
  const set = new Set<string>();
  for (const r of rows) if (!isPinnedRow(r)) set.add(r.label);
  return [...set].sort(collator.compare);
}

/** Program rows for the given customers; an empty list means every row. Pinned rows belong to no customer. */
export function filterByCustomer(rows: GridRow[], customers: string[]): GridRow[] {
  if (customers.length === 0) return rows;
  const set = new Set(customers);
  return rows.filter((r) => !isPinnedRow(r) && set.has(r.label));
}
