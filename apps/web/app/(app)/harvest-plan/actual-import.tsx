'use client';

import { useMemo, useState, useTransition } from 'react';
import { AlertTriangle } from 'lucide-react';
import { monthIndexOfDate, monthLabel, type HarvestActualBucket, type HarvestActualCell } from '@oceanpick/shared';
import {
  HARVEST_IMPORT_FROM,
  HARVEST_SHEET_NAME,
  compareSizes,
  normaliseSize,
  readHarvestSheet,
  worksheetToGrid,
  type SheetGrid,
  type SheetHarvest,
} from '@/lib/harvest-sheet';
import { parseCsv } from '@/lib/csv';
import { cn } from '@/lib/utils';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { importHarvestActual } from './actions';

/** A harvest from the sheet, placed in this plan. `month` is null when it can't be. */
type Line = SheetHarvest & { month: number | null };
type Loaded = { lines: Line[]; skippedEarlier: number };

const fmtKg = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const fmtDate = (d: string) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const fromLabel = new Date(HARVEST_IMPORT_FROM + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Fill Actual Harvest from the processing team's GSF-Stock Report.
 *
 * The workbook is read here in the browser and only the monthly figures are
 * sent, since its other tabs are none of the planner's business. Every harvest
 * is listed before anything is written: the sheet is typed by hand, and a wrong
 * date or a cell that slipped a row would otherwise go straight into a month.
 */
export function ActualImport({
  planId,
  planStartDate,
  horizon,
  buckets,
  actual,
  onClose,
  onDone,
}: {
  planId: string;
  planStartDate: string;
  horizon: number;
  buckets: HarvestActualBucket[];
  actual: HarvestActualCell[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setError(null);
    setLoaded(null);
    if (!file) return;
    setReading(true);
    try {
      const csv = /\.csv$/i.test(file.name);
      let grid: SheetGrid;
      if (csv) {
        grid = parseCsv(await file.text());
      } else {
        // Loaded on demand: the spreadsheet library is large.
        const ExcelJS = (await import('exceljs')).default;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(await file.arrayBuffer());
        const ws = wb.worksheets.find((w) => w.name.trim().toLowerCase() === HARVEST_SHEET_NAME.toLowerCase());
        if (!ws) {
          setError(`This workbook has no “${HARVEST_SHEET_NAME}” tab. Choose the GSF-Stock Report.`);
          return;
        }
        grid = worksheetToGrid(ws);
      }
      // en-CA writes a local date as YYYY-MM-DD.
      const res = readHarvestSheet(grid, new Date().toLocaleDateString('en-CA'), { csv });
      // A CSV holds one tab and doesn't name it, so a wrong one shows up as no harvests at all.
      if (csv && !res.harvests.length && !res.skippedEarlier) {
        setError(`No harvests found. Open the “${HARVEST_SHEET_NAME}” tab before downloading the CSV.`);
        return;
      }
      const lines = res.harvests.map((h): Line => {
        const month = h.date ? monthIndexOfDate(planStartDate, h.date, horizon) : null;
        return h.date && month === null ? { ...h, month, errors: [...h.errors, 'Outside this plan’s months.'] } : { ...h, month };
      });
      setLoaded({ lines, skippedEarlier: res.skippedEarlier });
      setTicked(new Set(lines.filter((l) => !l.errors.length && !l.warnings.length).map((l) => l.cell)));
    } catch {
      setError('Could not read this file. Use the Excel workbook (.xlsx) or the tab’s CSV download.');
    } finally {
      setReading(false);
    }
  }

  const chosen = useMemo(() => (loaded?.lines ?? []).filter((l) => l.month !== null && ticked.has(l.cell)), [loaded, ticked]);

  // Added up per month and size, then rounded per cell: exactly what is saved.
  const { rows, months, newSizes } = useMemo(() => {
    const cells = new Map<string, { month_index: number; size: string; kg: number }>();
    for (const l of chosen) {
      for (const s of l.sizes) {
        const k = `${l.month}:${s.size}`;
        const c = cells.get(k) ?? { month_index: l.month!, size: s.size, kg: 0 };
        c.kg += s.kg;
        cells.set(k, c);
      }
    }
    const rows = [...cells.values()];
    const known = new Set(buckets.map((b) => normaliseSize(b.name)));
    return {
      rows,
      months: [...new Set(rows.map((r) => r.month_index))].sort((a, b) => a - b).map((mo) => ({
        mo,
        now: actual.filter((a) => a.month_index === mo).reduce((s, a) => s + Math.round(a.quantity_kg_wr), 0),
        next: rows.filter((r) => r.month_index === mo).reduce((s, r) => s + Math.round(r.kg), 0),
      })),
      newSizes: [...new Set(rows.filter((r) => Math.round(r.kg) > 0 && !known.has(r.size)).map((r) => r.size))].sort(compareSizes),
    };
  }, [chosen, buckets, actual]);

  const left = loaded ? loaded.lines.length - chosen.length : 0;

  function toggle(cell: string) {
    setTicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(cell)) next.add(cell);
      return next;
    });
  }

  function doImport() {
    setError(null);
    start(async () => {
      const res = await importHarvestActual(planId, rows);
      if (res.error) { setError(res.error); return; }
      const names = months.map((m) => monthLabel(planStartDate, m.mo)).join(', ');
      onDone(res.unchanged ? `${names} already matches the sheet` : `Actual harvest imported for ${names}`);
    });
  }

  return (
    <Dialog
      open
      onClose={pending ? () => {} : onClose}
      className="max-w-2xl"
      title="Import actual harvest"
      description={`Upload the GSF-Stock Report (.xlsx), or its “${HARVEST_SHEET_NAME}” tab downloaded as CSV. Reads harvests from ${fromLabel} onwards.`}
    >
      <div className="max-h-[70vh] space-y-4 overflow-y-auto">
        <input
          type="file"
          accept=".xlsx,.csv,text/csv"
          aria-label="GSF-Stock Report file"
          onChange={onFile}
          disabled={reading || pending}
          className="block w-full cursor-pointer rounded-md border border-input bg-card text-sm text-muted-foreground file:mr-3 file:cursor-pointer file:border-0 file:bg-muted file:px-3 file:py-2 file:text-sm file:font-medium file:text-foreground hover:file:bg-muted/70"
        />
        {reading && <p className="text-sm text-muted-foreground">Reading…</p>}

        {loaded && loaded.lines.length === 0 && (
          <p className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
            No harvests from {fromLabel} onwards on this sheet.
          </p>
        )}

        {loaded && loaded.lines.length > 0 && (
          <>
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-xs">
                <thead className="bg-muted text-left text-muted-foreground">
                  <tr>
                    <th className="w-8 px-2 py-1.5"><span className="sr-only">Import</span></th>
                    <th className="px-2 py-1.5 font-medium">PL</th>
                    <th className="px-2 py-1.5 font-medium">Harvested</th>
                    <th className="px-2 py-1.5 font-medium">Cage</th>
                    <th className="px-2 py-1.5 text-right font-medium">kg WR</th>
                  </tr>
                </thead>
                <tbody>
                  {loaded.lines.map((l) => {
                    const blocked = l.errors.length > 0;
                    const issues = [...l.errors, ...l.warnings];
                    return (
                      <tr key={l.cell} className="border-t border-border align-top">
                        <td className="px-2 py-1.5">
                          <input
                            type="checkbox"
                            checked={ticked.has(l.cell)}
                            disabled={blocked || pending}
                            onChange={() => toggle(l.cell)}
                            aria-label={`Import PL ${l.pl || l.cell}`}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <span className="font-medium">{l.pl || '—'}</span>
                          {issues.length > 0 && (
                            <p className={cn('mt-0.5', blocked ? 'text-destructive' : 'text-warning')}>
                              {issues.join(' ')} {blocked && <>Fix it in Excel (cell {l.cell}) and upload again.</>}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1.5">{l.date ? fmtDate(l.date) : '—'}</td>
                        <td className="px-2 py-1.5">{l.cage || '—'}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{blocked ? '—' : fmtKg(l.kg)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {left > 0 && (
              <p className="flex items-start gap-1.5 rounded-md bg-warning/10 px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {left === 1 ? '1 harvest is' : `${left} harvests are`} not ticked and won’t be counted. A month below is short if one of them belongs in it.
              </p>
            )}

            {months.length > 0 && (
              <div className="space-y-1 rounded-md border border-border p-3 text-sm">
                {months.map((m) => (
                  <p key={m.mo} className="flex justify-between gap-4 tabular-nums">
                    <span className="font-medium">{monthLabel(planStartDate, m.mo)}</span>
                    <span>
                      <span className="text-muted-foreground">{fmtKg(m.now)} →</span> <b>{fmtKg(m.next)}</b> kg WR
                    </span>
                  </p>
                ))}
                <p className="pt-1 text-xs text-muted-foreground">
                  Replaces everything recorded in {months.length === 1 ? 'this month' : 'these months'}, including figures typed by hand.
                </p>
                {newSizes.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Adds {newSizes.length === 1 ? 'a size' : `${newSizes.length} sizes`} to the Actual Harvest list on every plan: {newSizes.join(', ')}.
                  </p>
                )}
              </div>
            )}
          </>
        )}

        {loaded && loaded.skippedEarlier > 0 && (
          <p className="text-xs text-muted-foreground">
            {loaded.skippedEarlier} harvest{loaded.skippedEarlier === 1 ? '' : 's'} before {fromLabel} skipped.
          </p>
        )}
        {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button onClick={doImport} disabled={pending || reading || rows.length === 0}>
            {pending ? 'Importing…' : chosen.length ? `Import ${chosen.length} harvest${chosen.length === 1 ? '' : 's'}` : 'Import'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
