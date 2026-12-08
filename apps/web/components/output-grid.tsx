'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3 } from 'lucide-react';
import { monthLabel } from '@oceanpick/shared';
import { cn } from '@/lib/utils';
import { kg, usd, usd0, usd2, num0, pct } from '@/lib/format';
import { ScrollX } from '@/components/ui/scroll-x';
import { ProgramLabel } from '@/components/program-label';
import { useResizableColumn } from '@/components/resizable-column';
import { useMonthRange } from '@/components/month-range';
import { weightedTotal, type Aggregate, type GridRow } from '@/lib/grid-csv';
import type { CellStyle, LegendItem } from '@/lib/grid-export';
import { ExportMenu } from '@/components/export-menu';
import { nextSort, type GridSort, type GridSortCol } from '@/lib/grid-sort';

export type { GridRow, Aggregate };

/**
 * Formatters and colour scales are resolved HERE, from a serializable key —
 * this is a client component, and functions can't cross the server→client
 * boundary (the output pages are server components).
 */
const FMT = { kg, usd, usd0, usd2, num0, pct } as const;
export type FmtKey = keyof typeof FMT;

const COLOR = {
  // Fulfilment heatmap: deliberate data-viz colours, not theme tokens.
  fulfilment: (v: number | null): string =>
    v == null
      ? 'text-muted-foreground/40'
      : v >= 0.95
        ? 'bg-green-100 text-green-800'
        : v >= 0.8
          ? 'bg-amber-100 text-amber-800'
          : 'bg-red-100 text-red-800',
} as const;
export type ColorKey = keyof typeof COLOR;

/**
 * The same scales as hex, for exports (Excel and the print sheet can't read
 * Tailwind classes). Values are Tailwind's own -100 / -800 shades, so a
 * download matches the screen.
 */
const EXPORT_COLOR: Record<ColorKey, { cell: (v: number | null) => CellStyle | null; legend: LegendItem[] }> = {
  fulfilment: {
    cell: (v) =>
      v == null
        ? null
        : v >= 0.95
          ? { bg: '#dcfce7', fg: '#166534' }
          : v >= 0.8
            ? { bg: '#fef3c7', fg: '#92400e' }
            : { bg: '#fee2e2', fg: '#991b1b' },
    legend: [
      { label: '≥ 95% fulfilled', bg: '#dcfce7' },
      { label: '80–95%', bg: '#fef3c7' },
      { label: '< 80%', bg: '#fee2e2' },
    ],
  },
};

/**
 * Read-only wide grid used by the output pages: frozen first column, one column
 * per month, an optional total column, and optional column totals. The
 * month-range filter narrows which columns render, and the Export menu follows
 * it: a download carries the months on screen, not the whole horizon.
 */
export function OutputGrid({
  planStartDate,
  horizon,
  rows,
  format,
  aggregate = 'sum',
  colorFor,
  rightLabel = '60mo total',
  showColumnTotals = true,
  hideTotals = false,
  firstColLabel = 'Program',
  unit,
  extraCols,
  onRangeChange,
  cellTitle,
  cellBg,
  exportAs,
  sort = null,
  onSortChange,
}: {
  planStartDate: string;
  horizon: number;
  rows: GridRow[];
  format: FmtKey;
  /**
   * How the total column and TOTAL row are arrived at. 'sum' adds; 'ratio'
   * takes a weighted average over each row's `weights`, which is the only
   * honest way to total a $/kg rate.
   */
  aggregate?: Aggregate;
  colorFor?: ColorKey;
  rightLabel?: string;
  showColumnTotals?: boolean;
  hideTotals?: boolean;
  firstColLabel?: string;
  /**
   * What the month cells are measured in ("kg FP", "kg WR", "$", "$/kg FP" …).
   * Shown as a chip in the frozen header and appended to the total column, and
   * used as the export subtitle when none is given — the formatter alone never
   * says FP vs WR or per-kg.
   */
  unit?: string;
  /**
   * Extra descriptive columns between the frozen label and the months, filled
   * from each row's `extra` array (positional). Deliberately NOT frozen — the
   * label column is what you need while scrolling right, and pinning several
   * more would eat the width the months need.
   */
  extraCols?: { label: string; align?: 'left' | 'right'; width?: string; unit?: string }[];
  /**
   * Reports the visible month range, so a page's own headline figures can total
   * the same window the grid is showing instead of the whole horizon.
   */
  onRangeChange?: (fromMonth: number, toMonth: number) => void;
  /** Optional per-cell hover text, keyed `${rowKey}:${month}` (e.g. an inquiry breakdown). */
  cellTitle?: Map<string, string>;
  /** Optional per-cell CSS `background` (e.g. a fulfilment gradient), keyed `${rowKey}:${month}`. */
  cellBg?: Map<string, string>;
  /**
   * Show an Export menu (CSV / Excel / PDF) beside the month selector. It
   * exports the months on screen, with this grid's colours — the menu lives
   * here, rather than on the page, because this is where both are known.
   * `legend` defaults to the colour scale's own when `colorFor` is set.
   */
  exportAs?: { filename: string; title: string; subtitle?: string; legend?: LegendItem[] };
  /**
   * Column sorting. When `onSortChange` is given, the name, month and total
   * headers become click-to-sort buttons. The grid only draws the headers;
   * the parent sorts `rows` (lib/grid-sort), so its Export menu gets the same
   * order as the screen.
   */
  sort?: GridSort;
  onSortChange?: (sort: GridSort) => void;
}) {
  // A page-level MonthRangeProvider, where there is one, filters every grid on
  // the page at once; this grid's own selector then has nothing left to do and
  // is dropped rather than shown as a second, contradictory control.
  const shared = useMonthRange();
  const [ownFrom, setOwnFrom] = useState(1);
  const [ownTo, setOwnTo] = useState(horizon);
  const fromMonth = shared ? Math.min(shared.from, horizon) : ownFrom;
  const toMonth = shared ? Math.min(shared.to, horizon) : ownTo;

  // Held in a ref so an inline callback from the parent can't re-fire this on
  // every render.
  const onRangeRef = useRef(onRangeChange);
  onRangeRef.current = onRangeChange;
  useEffect(() => { onRangeRef.current?.(fromMonth, toMonth); }, [fromMonth, toMonth]);

  const months = Array.from({ length: horizon }, (_, i) => i + 1);
  const visibleMonths = months.filter((m) => m >= fromMonth && m <= toMonth);
  const fullRange = fromMonth === 1 && toMonth === horizon;

  // Picking a start month proposes the twelve months from it — a year is how
  // these grids are read. Only a proposal: the end month can be moved after,
  // and Reset puts the whole horizon back.
  const onFrom = (v: number) => { setOwnFrom(v); setOwnTo(Math.min(v + 11, horizon)); };
  const onTo = (v: number) => { setOwnTo(v); if (v < fromMonth) setOwnFrom(v); };

  const fmt = FMT[format];
  const color = colorFor ? COLOR[colorFor] : undefined;

  // Totals cover the visible range, so a row total always matches the cells beside it.
  const ratio = aggregate === 'ratio';
  const rowTotal = (r: GridRow) =>
    ratio ? weightedTotal(r, visibleMonths) : visibleMonths.reduce((s: number, mo) => s + (r.values[mo - 1] ?? 0), 0);

  /**
   * A month's figure across every row. Summing is right for dollars and kilos;
   * for a rate it is nonsense, so those re-derive the rate from the underlying
   * quantities — Σ(rate × kg) ÷ Σkg, i.e. total dollars over total kilos. A
   * heavy program therefore pulls the average its way, as it should.
   */
  const colTotal = (mo: number): number | null => {
    if (!ratio) return rows.reduce((s: number, r) => s + (r.values[mo - 1] ?? 0), 0);
    let num = 0;
    let den = 0;
    for (const r of rows) {
      const w = r.weights?.[mo - 1] ?? 0;
      if (!w) continue;
      num += (r.values[mo - 1] ?? 0) * w;
      den += w;
    }
    return den > 0 ? num / den : null;
  };

  /** The bottom-right cell: every row over every visible month, aggregated once. */
  const grandTotal = (): number | null => {
    if (!ratio) return rows.reduce((s: number, r) => s + ((rowTotal(r) as number) ?? 0), 0);
    let num = 0;
    let den = 0;
    for (const r of rows) {
      for (const mo of visibleMonths) {
        const w = r.weights?.[mo - 1] ?? 0;
        if (!w) continue;
        num += (r.values[mo - 1] ?? 0) * w;
        den += w;
      }
    }
    return den > 0 ? num / den : null;
  };
  // A vertical divider at each fiscal-year boundary (M13, M25, …) to orient the eye.
  const yearStart = (mo: number) => mo > 1 && (mo - 1) % 12 === 0;
  // 15rem, the width this column has always had; drag its header edge to change it.
  const nameCol = useResizableColumn('output-grid', 240);
  const stickyCol =
    'sticky left-0 z-10 transition-shadow group-data-[scrolled=true]/scrollx:shadow-[6px_0_8px_-6px_rgba(0,0,0,0.18)]';

  // Click-to-sort headers, only when the parent sorts (onSortChange given).
  const sortable = !!onSortChange;
  const ariaSort = (col: GridSortCol) =>
    !sortable ? undefined : sort?.col === col ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  const sortBtn = (col: GridSortCol, children: React.ReactNode, align: 'left' | 'right' = 'right') => {
    if (!sortable) return children;
    const on = sort?.col === col;
    const Icon = sort?.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        onClick={() => onSortChange(nextSort(sort, col))}
        title="Sort by this column (click again to reverse, a third time to clear)"
        className={cn(
          'inline-flex items-center gap-1 hover:text-foreground',
          align === 'right' && 'flex-row-reverse',
          on && 'text-foreground'
        )}
      >
        <span>{children}</span>
        {on && <Icon className="h-3 w-3 shrink-0" />}
      </button>
    );
  };

  return (
    <div className="space-y-2">
      {(!shared || exportAs) && (
      <div className="flex flex-wrap items-center gap-1.5">
        {!shared && (
        <>
        <span className="text-xs font-medium text-muted-foreground">Months</span>
        <select value={fromMonth} onChange={(e) => onFrom(Number(e.target.value))} className={filterCls} aria-label="From month">
          {months.map((mo) => <option key={mo} value={mo}>{monthLabel(planStartDate, mo)}</option>)}
        </select>
        <span className="text-xs text-muted-foreground">to</span>
        <select value={toMonth} onChange={(e) => onTo(Number(e.target.value))} className={filterCls} aria-label="To month">
          {months.map((mo) => <option key={mo} value={mo}>{monthLabel(planStartDate, mo)}</option>)}
        </select>
        {!fullRange && (
          <>
            <button
              type="button"
              onClick={() => { setOwnFrom(1); setOwnTo(horizon); }}
              className="text-xs font-medium text-primary hover:underline"
            >
              Reset
            </button>
            <span className="text-xs text-muted-foreground">Showing {visibleMonths.length} of {horizon} months.</span>
          </>
        )}
        </>
        )}
        {exportAs && rows.length > 0 && (
          <div className="ml-auto">
            <ExportMenu
              build={() => ({
                ...exportAs,
                subtitle: exportAs.subtitle ?? unit,
                legend: exportAs.legend ?? (colorFor ? EXPORT_COLOR[colorFor].legend : undefined),
                firstCol: firstColLabel,
                extraCols: extraCols?.map((c) => (c.unit ? `${c.label} (${c.unit})` : c.label)),
                planStartDate,
                horizon,
                rows,
                range: { from: fromMonth, to: toMonth },
                format,
                aggregate,
                rowTotals: !hideTotals,
                columnTotals: !hideTotals && showColumnTotals,
                cellStyle: (r, mo) => {
                  const bg = cellBg?.get(`${r.key}:${mo}`);
                  if (bg) return { bg, fg: '#1e293b' };
                  return colorFor ? EXPORT_COLOR[colorFor].cell(r.values[mo - 1] ?? null) : null;
                },
              })}
            />
          </div>
        )}
      </div>
      )}

      <ScrollX className="max-h-[70vh] rounded-lg border border-border">
        <table className="w-max text-xs">
          {/*
            The month row stays put while you scroll. Sticky goes on the cells,
            not <thead>, and their background must be OPAQUE or rows show through
            underneath. The frozen first column's header sits at z-30 so it wins
            over both the sticky row and the sticky column.
          */}
          <thead className="bg-muted text-muted-foreground">
            <tr>
              <th style={nameCol.style} aria-sort={ariaSort('label')} className={cn(stickyCol, 'sticky top-0 z-30 border-b border-border bg-muted px-3 py-2 text-left font-semibold')}>
                {sortBtn('label', firstColLabel, 'left')}
                {unit && <span className="ml-2 rounded border border-border bg-card px-1.5 py-px text-[10px] font-normal text-muted-foreground">{unit}</span>}
                {nameCol.handle}
              </th>
              {extraCols?.map((c) => (
                <th
                  key={c.label}
                  className={cn(
                    'sticky top-0 z-20 whitespace-nowrap border-b border-r border-border bg-muted px-3 py-2 font-semibold',
                    c.align === 'right' ? 'text-right' : 'text-left',
                    c.width
                  )}
                >
                  {c.unit ? `${c.label} (${c.unit})` : c.label}
                </th>
              ))}
              {visibleMonths.map((mo) => (
                <th key={mo} aria-sort={ariaSort(mo)} className={cn('sticky top-0 z-20 min-w-[4.5rem] border-b border-border bg-muted px-2 py-2 text-right font-medium', yearStart(mo) && 'border-l border-border')}>{sortBtn(mo, monthLabel(planStartDate, mo))}</th>
              ))}
              {!hideTotals && (
                <th aria-sort={ariaSort('total')} className="sticky top-0 z-20 min-w-[6rem] border-b border-l border-border bg-muted px-3 py-2 text-right font-semibold">
                  {sortBtn('total', <>
                    {fullRange ? (ratio ? 'Weighted avg' : rightLabel) : ratio ? 'Range avg' : 'Range total'}
                    {unit && <span className="ml-1 font-normal text-muted-foreground/80">({unit})</span>}
                  </>)}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t hover:bg-muted/30">
                <td style={nameCol.style} className={cn(stickyCol, 'border-r bg-card px-3 py-1.5')}>
                  <ProgramLabel name={r.label} detail={r.sublabel} />
                </td>
                {extraCols?.map((c, i) => (
                  <td
                    key={c.label}
                    className={cn(
                      'whitespace-nowrap border-r px-3 py-1.5 text-muted-foreground',
                      c.align === 'right' ? 'text-right tabular-nums' : 'text-left'
                    )}
                  >
                    {r.extra?.[i] ?? ''}
                  </td>
                ))}
                {visibleMonths.map((mo) => {
                  const key = `${r.key}:${mo}`;
                  const tip = cellTitle?.get(key);
                  const bg = cellBg?.get(key);
                  return (
                    <td
                      key={mo}
                      title={tip}
                      style={bg ? { background: bg, color: '#1e293b' } : undefined}
                      className={cn('px-2 py-1.5 text-right tabular-nums', yearStart(mo) && 'border-l border-border/60', color?.(r.values[mo - 1] ?? null), tip && 'cursor-help', tip && !bg && 'underline decoration-dotted decoration-muted-foreground/40 underline-offset-2')}
                    >
                      {fmt(r.values[mo - 1] ?? null)}
                    </td>
                  );
                })}
                {!hideTotals && <td className="border-l px-3 py-1.5 text-right font-semibold tabular-nums">{fmt(rowTotal(r))}</td>}
              </tr>
            ))}
            {!hideTotals && showColumnTotals && rows.length > 0 && (
              <tr className="border-t-2 bg-muted/40 font-semibold">
                <td className={cn(stickyCol, 'bg-muted/40 px-3 py-1.5')} title={ratio ? 'Total dollars ÷ total kilos — not the average of the rows' : undefined}>
                  {ratio ? 'WEIGHTED AVG' : 'TOTAL'}
                </td>
                {extraCols?.map((c) => <td key={c.label} className="border-r px-3 py-1.5" />)}
                {visibleMonths.map((mo) => (
                  <td key={mo} className={cn('px-2 py-1.5 text-right tabular-nums', yearStart(mo) && 'border-l border-border/60')}>{fmt(colTotal(mo))}</td>
                ))}
                <td className="border-l px-3 py-1.5 text-right tabular-nums">{fmt(grandTotal())}</td>
              </tr>
            )}
          </tbody>
        </table>
      </ScrollX>
    </div>
  );
}

const filterCls = 'rounded-md border px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary';

/** Shared empty state when a plan hasn't been computed yet. */
export function NotComputed() {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-muted/20 px-6 py-14 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <BarChart3 className="h-5 w-5" />
      </span>
      <p className="text-sm font-medium">No computed results yet</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        Set your inputs, then click <b className="text-foreground">Recalculate</b> (top bar) to generate this view.
      </p>
    </div>
  );
}
