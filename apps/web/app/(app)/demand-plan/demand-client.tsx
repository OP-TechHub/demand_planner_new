'use client';

import { useMemo, useState, useTransition, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Download, Upload, LineChart } from 'lucide-react';
import {
  ALLOC_PATHS,
  ALLOC_PATH_LABEL,
  monthLabel,
  programPath,
  type AllocPath,
  type DemandCell,
  type Program,
} from '@oceanpick/shared';
import { cn } from '@/lib/utils';
import { toCsv, downloadCsv } from '@/lib/csv';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ScrollX } from '@/components/ui/scroll-x';
import { useResizableColumn } from '@/components/resizable-column';
import { WideGridImport } from '@/components/wide-grid-import';
import { usePasteGrid, pasteCellCls, PendingPasteBar } from '@/components/paste-grid';
import { toast } from '@/components/ui/toast';
import { DemandEditor } from './demand-editor';
import { importDemand, saveDemandCells } from './actions';
import { PendingChanges, type DemandRequest } from './pending-changes';

export type FulfilCell = { program_id: string; month_index: number; demand_fp: number; rolling_fp: number };
/** Whole round a program-month drew on one sourcing path — offset 0 = its own month, n = borrowed from n months back. */
export type AllocLine = { program_id: string; month_index: number; path: AllocPath; offset: number; wr: number };

export function DemandClient({
  planId,
  planStartDate,
  horizon,
  programs,
  demandRows,
  fulfilment,
  wrLines,
  bucketNames,
  canEdit,
  canExport,
  needsApproval,
  canApprove,
  meId,
  pendingRequests,
  recentRequests,
}: {
  planId: string;
  planStartDate: string;
  horizon: number;
  programs: Program[];
  demandRows: DemandCell[];
  fulfilment: FulfilCell[];
  wrLines: AllocLine[];
  bucketNames: Record<string, string>;
  canEdit: boolean;
  /** Granted per user by an admin — editing a plan and taking a copy of it away are different rights. */
  canExport: boolean;
  /** This user's edits are held for approval instead of written (non-admin on an official plan). */
  needsApproval: boolean;
  canApprove: boolean;
  meId: string;
  pendingRequests: DemandRequest[];
  recentRequests: DemandRequest[];
}) {
  const router = useRouter();
  // Cells with a pending proposal, to outline them in the grid. Later requests win.
  const proposed = useMemo(() => {
    const m = new Map<string, { value: number | null; by: string }>();
    for (const r of pendingRequests) for (const c of r.cells) m.set(`${c.program_id}:${c.month_index}`, { value: c.demand_fp, by: r.requested_by === meId ? 'you' : r.requester });
    return m;
  }, [pendingRequests, meId]);
  const [editing, setEditing] = useState<Program | null>(null);
  const [importing, setImporting] = useState(false);
  const [customer, setCustomer] = useState('all');
  const [search, setSearch] = useState('');
  const [statusView, setStatusView] = useState<StatusView>('active');
  const [fromMonth, setFromMonth] = useState(1);
  const [toMonth, setToMonth] = useState(horizon);

  const months = useMemo(() => Array.from({ length: horizon }, (_, i) => i + 1), [horizon]);
  // The columns actually rendered — the month-range filter narrows the 60-wide grid.
  const visibleMonths = useMemo(
    () => months.filter((m) => m >= fromMonth && m <= toMonth),
    [months, fromMonth, toMonth]
  );
  const fullRange = fromMonth === 1 && toMonth === horizon;

  // Picking a start month proposes the twelve months from it, as the output
  // grids do — a year is how the plan is read. Only a proposal: the end month
  // can be moved after, and Reset puts the whole horizon back. Moving the end
  // before the start pulls the start back with it.
  const onFrom = (v: number) => { setFromMonth(v); setToMonth(Math.min(v + 11, horizon)); };
  const onTo = (v: number) => { setToMonth(v); if (v < fromMonth) setFromMonth(v); };

  const yearStart = (mo: number) => mo > 1 && (mo - 1) % 12 === 0;
  // Two frozen left columns: Customer (left 0, 12rem by default) then Product
  // (16rem), which is pinned at the Customer column's width so dragging one
  // wider carries the other along. The scroll shadow rides Product only.
  const cust = useResizableColumn('demand-customer', 192);
  const prod = useResizableColumn('demand-product', 256);
  const custCol = 'sticky left-0 z-10';
  const prodCol =
    'sticky z-10 transition-shadow group-data-[scrolled=true]/scrollx:shadow-[6px_0_8px_-6px_rgba(0,0,0,0.18)]';
  const custStyle = cust.style;
  const prodStyle: CSSProperties = { ...prod.style, left: cust.width };

  // override lookup: `${programId}:${month}` -> demand_fp
  const overrides = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of demandRows) m.set(`${r.program_id}:${r.month_index}`, r.demand_fp);
    return m;
  }, [demandRows]);

  // An unsaved change on the grid wins, so the totals move as you paste. A
  // cleared cell drops its override and shows the baseline again.
  const effective = (p: Program, month: number) => {
    const pv = paste.pendingValue(p.id, month);
    if (pv !== undefined) return pv ?? p.max_monthly_demand_fp;
    return overrides.get(`${p.id}:${month}`) ?? p.max_monthly_demand_fp;
  };

  // Fulfilment from the last recompute: `${programId}:${month}` -> {demand, fulfilled}.
  const fulfil = useMemo(() => {
    const m = new Map<string, { demand: number; fulfilled: number }>();
    for (const f of fulfilment) m.set(`${f.program_id}:${f.month_index}`, { demand: f.demand_fp, fulfilled: f.rolling_fp });
    return m;
  }, [fulfilment]);
  const hasFulfil = fulfilment.length > 0;

  // Whole-round lines per program-month, own month first then nearest borrow.
  const wrByCell = useMemo(() => {
    const m = new Map<string, AllocLine[]>();
    for (const l of wrLines) {
      const k = `${l.program_id}:${l.month_index}`;
      const arr = m.get(k);
      if (arr) arr.push(l); else m.set(k, [l]);
    }
    const rank = (p: AllocPath) => ALLOC_PATHS.indexOf(p);
    for (const arr of m.values()) arr.sort((a, b) => a.offset - b.offset || rank(a.path) - rank(b.path));
    return m;
  }, [wrLines]);

  // "Whole round used: …" then one line per bucket / path / source month, with
  // the yield that turned that WR into FP.
  const wrBreakdown = (p: Program, mo: number): string => {
    const lines = wrByCell.get(`${p.id}:${mo}`) ?? [];
    if (lines.length === 0) return 'No whole round allocated';
    const kg = (n: number) => Math.round(n).toLocaleString();
    const total = lines.reduce((s, l) => s + l.wr, 0);
    const out = [`Whole round used: ${kg(total)} kg WR`];
    for (const l of lines) {
      const info = programPath(p, l.path);
      const name = (info.bucket_id && bucketNames[info.bucket_id]) || 'Unknown bucket';
      const y = Number(info.yield ?? 0);
      const src = l.offset === 0 ? 'same month' : `borrowed from ${monthLabel(planStartDate, mo - l.offset)}`;
      out.push(`• ${name} (${ALLOC_PATH_LABEL[l.path].toLowerCase()}, yield ${(y * 100).toFixed(1)}%): ${kg(l.wr)} kg WR → ${kg(l.wr * y)} kg FP · ${src}`);
    }
    return out.join('\n');
  };

  // A green→red gradient cell (green = fulfilled fraction) + hover breakdown.
  const fulfilCell = (p: Program, mo: number): { style?: CSSProperties; title?: string } => {
    const f = fulfil.get(`${p.id}:${mo}`);
    if (!f || f.demand <= 0) return {};
    const ful = Math.min(f.fulfilled, f.demand);
    const s = Math.round(Math.max(0, Math.min(1, ful / f.demand)) * 100);
    return {
      style: { background: `linear-gradient(90deg, #bbf7d0 0 ${s}%, #fecaca ${s}% 100%)`, color: '#1e293b' },
      title:
        `Fulfilled ${Math.round(ful).toLocaleString()} of ${Math.round(f.demand).toLocaleString()} kg FP (${s}%)` +
        (f.demand - ful > 0.5 ? ` — short ${Math.round(f.demand - ful).toLocaleString()} kg` : '') +
        `\n${wrBreakdown(p, mo)}`,
    };
  };

  const customers = useMemo(
    () => Array.from(new Set(programs.map((p) => p.customer).filter(Boolean))).sort(),
    [programs]
  );

  // Row counts per status view, for the tab badges.
  const counts = useMemo(
    () => ({
      active: programs.filter((p) => p.status === 'active').length,
      pipeline: programs.filter((p) => p.status === 'pipeline').length,
      all: programs.length,
    }),
    [programs]
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return programs.filter((p) => {
      if (statusView !== 'all' && p.status !== statusView) return false;
      if (customer !== 'all' && p.customer !== customer) return false;
      if (q && !`${p.item_code} ${p.item_description} ${p.customer}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [programs, statusView, customer, search]);

  // Select month cells, then Ctrl+V a block copied from Excel (it lands from
  // the top-left cell rightwards and down) or Delete to clear them.
  const rowIds = useMemo(() => visible.map((p) => p.id), [visible]);
  const paste = usePasteGrid({ rowIds, months: visibleMonths, enabled: canEdit });
  const [savingPaste, startSavePaste] = useTransition();
  function savePaste() {
    const cells = paste.entries.map((e) => ({ program_id: e.rowId, month_index: e.month, demand_fp: e.value }));
    startSavePaste(async () => {
      const res = await saveDemandCells(planId, cells);
      if (res.error) { toast.error(res.error); return; }
      toast.success(res.pending
        ? `Sent ${res.count} cell${res.count === 1 ? '' : 's'} for approval`
        : `Saved ${res.count} cell${res.count === 1 ? '' : 's'}`);
      paste.discard();
      router.refresh();
    });
  }

  // TOTAL row: sum of effective demand across in-scope (non-inactive) visible
  // programs — so the 'All' view still excludes inactive from the total.
  const totals = useMemo(
    () => visibleMonths.map((mo) => visible.filter((p) => p.status !== 'inactive').reduce((s, p) => s + effective(p, mo), 0)),
    [visibleMonths, visible, overrides, paste.entries] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Per-program total, over the VISIBLE months — so it always adds up to the
  // cells beside it rather than to a 60-month figure the grid isn't showing.
  const rowTotal = (p: Program) => visibleMonths.reduce((s, mo) => s + effective(p, mo), 0);
  const grandTotal = totals.reduce((s, t) => s + t, 0);

  const totalLabel =
    statusView === 'active' ? 'TOTAL (Active)'
    : statusView === 'pipeline' ? 'TOTAL (Pipeline)'
    : 'TOTAL (Active + Pipeline)';

  // Exports the currently visible set — so the status tab splits it: Active,
  // Pipeline, or All export separately (filename reflects which). Values are the
  // effective demand shown on screen (override where set, else baseline). The
  // month range round-trips through import, which maps columns by month heading.
  function onExport() {
    const header = ['item_code', 'item_description', ...visibleMonths.map((mo) => monthLabel(planStartDate, mo))];
    const data = visible.map((p) => [
      p.item_code,
      p.item_description,
      ...visibleMonths.map((mo) => effective(p, mo)),
    ]);
    downloadCsv(`demand-plan-${statusView}.csv`, toCsv([header, ...data]));
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Monthly Demand Plan</h1>
        <div className="flex items-center gap-2">
          {canExport && (
            <Button variant="outline" size="sm" onClick={onExport} title={`Export the ${EXPORT_LABEL[statusView]} programs shown`}>
              <Download />Export {EXPORT_LABEL[statusView]}
            </Button>
          )}
          {canEdit && (
            <Button variant="outline" size="sm" onClick={() => setImporting(true)}><Upload />Import CSV</Button>
          )}
        </div>
      </div>

      <div className="flex w-max items-center gap-0.5 rounded-lg border border-border bg-muted/30 p-0.5 text-sm">
        {STATUS_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setStatusView(t.key)}
            className={cn(
              'rounded-md px-3 py-1 font-medium transition-colors',
              statusView === t.key ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {t.label}
            <span className={cn('ml-1.5 text-xs', statusView === t.key ? 'text-muted-foreground' : 'opacity-70')}>
              {counts[t.key]}
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select value={customer} onChange={(e) => setCustomer(e.target.value)} className={filterCls}>
          <option value="all">All customers</option>
          {customers.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer or product…"
          className={cn(filterCls, 'min-w-[14rem]')}
        />

        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Months</span>
          <select value={fromMonth} onChange={(e) => onFrom(Number(e.target.value))} className={filterCls} aria-label="From month">
            {months.map((mo) => <option key={mo} value={mo}>{monthLabel(planStartDate, mo)}</option>)}
          </select>
          <span className="text-xs text-muted-foreground">to</span>
          <select value={toMonth} onChange={(e) => onTo(Number(e.target.value))} className={filterCls} aria-label="To month">
            {months.map((mo) => <option key={mo} value={mo}>{monthLabel(planStartDate, mo)}</option>)}
          </select>
          {!fullRange && (
            <button
              type="button"
              onClick={() => { setFromMonth(1); setToMonth(horizon); }}
              className="text-xs font-medium text-primary hover:underline"
            >
              Reset
            </button>
          )}
        </div>

        <span className="text-xs text-muted-foreground">
          {!fullRange && <>Showing {visibleMonths.length} of {horizon} months. </>}
          Effective demand (kg FP) — override where set, else program baseline; the right-hand total covers the months shown.
          {canEdit ? ' Click a program to edit its timeline. Click or drag across month cells to select them, then paste (Ctrl+V) from Excel or press Delete to clear back to baseline.' : ''}
          {needsApproval ? ' Your changes are sent to an approver and apply only once accepted.' : ''}
        </span>
      </div>

      <PendingChanges
        requests={pendingRequests}
        recent={recentRequests}
        meId={meId}
        canApprove={canApprove}
        programs={programs}
        demandRows={demandRows}
        planStartDate={planStartDate}
      />

      {programs.length === 0 ? (
        <EmptyState
          icon={LineChart}
          title="No programs to plan demand for"
          description="Demand is set per program. Add programs first, then set their monthly demand here."
          action={
            <Link
              href="/programs"
              className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Go to Programs
            </Link>
          }
        />
      ) : (
        <>
        <PendingPasteBar count={paste.entries.length} saving={savingPaste} onSave={savePaste} onDiscard={paste.discard} />
        <ScrollX className="max-h-[70vh] rounded-lg border border-border">
          <table className="w-max text-xs">
            {/*
              The month row stays put while you scroll the 60-wide grid. Sticky is
              on the cells, not <thead>, and their background must be OPAQUE or
              rows show through underneath. The two frozen columns sit at z-30 so
              their header cells win over both the sticky row and the sticky column.
            */}
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th style={custStyle} className={cn(custCol, 'sticky top-0 z-30 border-b border-border bg-muted px-3 py-2 text-left font-semibold')}>
                  Customer
                  {cust.handle}
                </th>
                <th style={prodStyle} className={cn(prodCol, 'sticky top-0 z-30 border-b border-border bg-muted px-3 py-2 text-left font-semibold')}>
                  Product
                  {prod.handle}
                </th>
                {visibleMonths.map((mo) => (
                  <th key={mo} className={cn('sticky top-0 z-20 min-w-[4.5rem] border-b border-border bg-muted px-2 py-2 text-right font-medium', yearStart(mo) && 'border-l border-border')}>
                    {monthLabel(planStartDate, mo)}
                  </th>
                ))}
                <th className="sticky top-0 z-20 min-w-[6.5rem] border-b border-l border-border bg-muted px-3 py-2 text-right font-semibold">
                  {fullRange ? `${horizon}mo total (kg FP)` : 'Range total (kg FP)'}
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p, ri) => (
                <tr
                  key={p.id}
                  className={cn('border-t hover:bg-muted/30', canEdit && 'cursor-pointer', p.status === 'inactive' && 'opacity-60')}
                  onClick={canEdit ? () => setEditing(p) : undefined}
                >
                  <td
                    style={custStyle}
                    className={cn(
                      custCol,
                      'truncate border-l-4 border-r bg-card px-3 py-1.5 font-medium',
                      STATUS_ACCENT[p.status]
                    )}
                    title={`${p.customer} · ${p.status}`}
                  >
                    {p.customer}
                  </td>
                  <td
                    style={prodStyle}
                    className={cn(prodCol, 'truncate border-r bg-card px-3 py-1.5 text-muted-foreground')}
                    title={p.item_description}
                  >
                    {p.item_description}
                    {statusView === 'all' && (
                      <span className={cn(
                        'ml-1.5 rounded px-1 py-0.5 text-[10px] font-medium uppercase tracking-wide',
                        STATUS_BADGE[p.status]
                      )}>
                        {p.status}
                      </span>
                    )}
                  </td>
                  {visibleMonths.map((mo, ci) => {
                    const isOverride = overrides.has(`${p.id}:${mo}`);
                    const pasted = paste.pendingValue(p.id, mo) !== undefined;
                    const awaiting = proposed.get(`${p.id}:${mo}`);
                    // The fulfilment gradient is an inline background, which would hide both tints.
                    const f = pasted || paste.isSelected(ri, ci) ? {} : fulfilCell(p, mo);
                    return (
                      <td
                        key={mo}
                        {...paste.cellProps(ri, ci)}
                        style={f.style}
                        className={cn(
                          'px-2 py-1.5 text-right tabular-nums',
                          yearStart(mo) && 'border-l border-border/60',
                          isOverride && !f.style && !pasted && 'font-semibold text-primary',
                          canEdit && pasteCellCls.base,
                          pasted && pasteCellCls.pending,
                          awaiting && !pasted && 'outline-dashed outline-2 -outline-offset-2 outline-warning',
                          paste.isSelected(ri, ci) && pasteCellCls.selected
                        )}
                        title={
                          pasted ? 'Changed — not saved yet'
                          : awaiting ? `Awaiting approval: ${(awaiting.value ?? p.max_monthly_demand_fp).toLocaleString()}${awaiting.value === null ? ' (baseline)' : ''}, proposed by ${awaiting.by}`
                          : f.title ?? (isOverride ? 'Overridden (baseline: ' + p.max_monthly_demand_fp.toLocaleString() + ')' : 'Baseline')
                        }
                      >
                        {effective(p, mo).toLocaleString()}
                      </td>
                    );
                  })}
                  <td className="border-l px-3 py-1.5 text-right font-semibold tabular-nums">
                    {Math.round(rowTotal(p)).toLocaleString()}
                  </td>
                </tr>
              ))}
              <tr className="border-t-2 bg-muted/40 font-semibold">
                <td colSpan={2} className={cn('sticky left-0 z-10 min-w-[28rem] bg-muted/40 px-3 py-1.5 transition-shadow group-data-[scrolled=true]/scrollx:shadow-[6px_0_8px_-6px_rgba(0,0,0,0.18)]')}>{totalLabel}</td>
                {totals.map((t, i) => (
                  <td key={visibleMonths[i]} className={cn('px-2 py-1.5 text-right tabular-nums', yearStart(visibleMonths[i]) && 'border-l border-border/60')}>{t.toLocaleString()}</td>
                ))}
                <td className="border-l px-3 py-1.5 text-right tabular-nums">{Math.round(grandTotal).toLocaleString()}</td>
              </tr>
            </tbody>
          </table>
        </ScrollX>
        </>
      )}

      {hasFulfil ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          Cells are shaded by fulfilment from the last recalculation —
          <span className="rounded px-1" style={{ background: '#bbf7d0', color: '#1e293b' }}>fully met</span>,
          <span className="rounded px-1" style={{ background: '#fecaca', color: '#1e293b' }}>short</span>,
          or a green/red split for partial. Hover a cell for the fulfilled vs short split.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Recalculate to shade cells by fulfilment (green = met, red = short). Pipeline fulfilment shows only when the plan&apos;s scope includes pipeline.
        </p>
      )}

      {editing && canEdit && (
        <DemandEditor
          planId={planId}
          planStartDate={planStartDate}
          horizon={horizon}
          program={editing}
          rows={demandRows.filter((r) => r.program_id === editing.id)}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); router.refresh(); }}
        />
      )}

      {importing && canEdit && (
        <WideGridImport
          title="Import Monthly Demand"
          keyColumn="item_code"
          keys={programs.map((p) => ({ key: p.item_code, note: p.item_description }))}
          noteColumn="item_description"
          planStartDate={planStartDate}
          horizon={horizon}
          templateName="demand-plan-template.csv"
          onImport={(rows) => importDemand(planId, rows)}
          onClose={() => setImporting(false)}
          onDone={() => { setImporting(false); router.refresh(); }}
        />
      )}
    </div>
  );
}

const filterCls = 'rounded-md border px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary';

type StatusView = 'active' | 'pipeline' | 'all';
const STATUS_TABS: { key: StatusView; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'pipeline', label: 'Pipeline' },
  { key: 'all', label: 'All programs' },
];
// Short labels for the export button + filename (one word each).
const EXPORT_LABEL: Record<StatusView, string> = { active: 'Active', pipeline: 'Pipeline', all: 'All' };

// Colour cues used in the All view: active = green, pipeline = yellow,
// inactive = muted grey. Left accent bar + matching badge on each row.
const STATUS_ACCENT: Record<string, string> = {
  active: 'border-l-success',
  pipeline: 'border-l-warning',
  inactive: 'border-l-border',
};
const STATUS_BADGE: Record<string, string> = {
  active: 'bg-success/10 text-success',
  pipeline: 'bg-warning/10 text-warning',
  inactive: 'bg-muted text-muted-foreground',
};
