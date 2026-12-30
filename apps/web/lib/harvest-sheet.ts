import type { Worksheet } from 'exceljs';

/**
 * Reads actual harvests out of the processing team's "GSF-Stock Report"
 * workbook, tab "Size Ranges".
 *
 * The tab is laid out for people, not machines: one hand-drawn block per
 * packing list, stacked down the page with one group of columns per month.
 *
 *   PL NO        | 611
 *   Plant        | GSF
 *   Cage NO      | CB10
 *   Harvest Date | 04/12/2026
 *                | 900g Down | 900-1800g | 1800g Up | Total
 *   KG           | 1881.1    | 9124      | 99.3     | 11104.4
 *   PCS          | …
 *
 * Nothing sits at a fixed address, so blocks are found by their labels, and
 * each is checked against its own Total: a figure that slipped a row in Excel
 * is reported rather than imported. Pure apart from `worksheetToGrid`, so any
 * other way of fetching the workbook can reuse it.
 */

export const HARVEST_SHEET_NAME = 'Size Ranges';

/** First month (YYYY-MM) taken from the sheet. Earlier actuals are left as recorded. */
export const HARVEST_IMPORT_FROM = '2026-12';

/** Plain cell values, [row][column], both 0-based. Dates are 'YYYY-MM-DD' text. */
export type SheetGrid = (string | number | null)[][];

export type SheetHarvest = {
  /** Where the block starts, e.g. "BC130" — so it can be found in Excel. */
  cell: string;
  pl: string;
  cage: string;
  /** 'YYYY-MM-DD', or null when it could not be read. */
  date: string | null;
  sizes: { size: string; kg: number }[];
  kg: number;
  /** Cannot be imported until fixed in Excel. */
  errors: string[];
  /** Can be imported, but someone should look first. */
  warnings: string[];
};

export type SheetReadResult = {
  harvests: SheetHarvest[];
  /** Harvests dated before HARVEST_IMPORT_FROM, which are not offered. */
  skippedEarlier: number;
};

const PL_LABEL = /^pl\s*n[o0]\.?$/i;
const DATE_LABEL = /^harvest\s*date$/i;
const CAGE_LABEL = /^cage\s*n[o0]\.?$/i;
const KG_LABEL = /^(kg|wr)$/i;
const TOTAL_LABEL = /^total$/i;
/** "900g down", "900-1400g", "1600g up" — as normalised below. */
const SIZE = /^\d+(\.\d+)?(k?g)?(-\d+(\.\d+)?(k?g)?| (up|down))$/;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const text = (v: string | number | null | undefined) => (v == null ? '' : String(v).trim());

/** One spelling per size: "900gup", "900g Up" and "900G  UP" are all "900g up". */
export function normaliseSize(name: string): string {
  return name.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '').replace(/(up|down)$/, ' $1').trim();
}

/** Order sizes smallest first, with "down" ahead of a range starting at the same weight. */
export function compareSizes(a: string, b: string): number {
  const rank = (s: string): [number, number] => {
    const nums = (s.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    const first = nums[0] ?? Infinity;
    if (/down$/.test(s)) return [0, first];
    return [first, /up$/.test(s) ? Infinity : nums[1] ?? first];
  };
  const [al, ah] = rank(a);
  const [bl, bh] = rank(b);
  return al !== bl ? (al < bl ? -1 : 1) : ah === bh ? a.localeCompare(b) : ah < bh ? -1 : 1;
}

/** A weight. In a CSV every cell is text, so "1,881.1" counts as a number. */
function readNumber(v: string | number | null | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = text(v);
  return /^-?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(t) ? Number(t.replace(/,/g, '')) : null;
}

/**
 * A date from the sheet's CSV download. Excel writes real dates month-first
 * there ("12/4/2026" is 4 December) while dates typed as text stay day-first,
 * and nothing in the file says which is which. When both readings are possible
 * the month heading above the block decides, then month-first.
 */
function readCsvDate(v: string | number | null | undefined, heading: number | null): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text(v));
  const dayFirst = readDate(v);
  if (!m) return dayFirst;
  const monthFirst = readDate(`${m[3]}-${m[1]}-${m[2]}`);
  if (heading !== null && dayFirst && Number(dayFirst.slice(5, 7)) - 1 === heading) return dayFirst;
  return monthFirst ?? dayFirst;
}

/** A real date, or day-first text ("15/04/2026"), as 'YYYY-MM-DD'. */
function readDate(v: string | number | null | undefined): string | null {
  const t = text(v);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const dmy = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(t);
  const [y, m, d] = iso
    ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
    : dmy ? [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])] : [0, 0, 0];
  if (!y) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  // Reject 31/02 and the like instead of letting it roll into the next month.
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

function cellName(row: number, col: number): string {
  let name = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return `${name}${row + 1}`;
}

/**
 * The month written above a block's columns (0 = January), or null. The heading
 * sits over the label column or just right of it; looking further would pick up
 * the next month's.
 */
function headingMonth(grid: SheetGrid, col: number): number | null {
  for (let c = col; c <= col + 2; c++) {
    const i = MONTHS.indexOf(text(grid[0]?.[c]).slice(0, 3).toLowerCase());
    if (i !== -1) return i;
  }
  return null;
}

function readBlock(grid: SheetGrid, row: number, col: number, today: string, csv: boolean): SheetHarvest {
  const heading = headingMonth(grid, col);
  const at = (r: number, c: number) => grid[r]?.[c] ?? null;
  const out: SheetHarvest = {
    cell: cellName(row, col), pl: text(at(row, col + 1)), cage: '', date: null, sizes: [], kg: 0, errors: [], warnings: [],
  };

  let kgRow = -1;
  let rawDate = '';
  for (let r = row + 1; r <= row + 10; r++) {
    const label = text(at(r, col));
    if (PL_LABEL.test(label)) break;
    if (CAGE_LABEL.test(label)) out.cage = text(at(r, col + 1));
    else if (DATE_LABEL.test(label)) {
      rawDate = text(at(r, col + 1));
      out.date = csv ? readCsvDate(at(r, col + 1), heading) : readDate(at(r, col + 1));
    } else if (KG_LABEL.test(label)) { kgRow = r; break; }
  }

  if (!out.date) out.errors.push(rawDate ? `Harvest date "${rawDate}" can’t be read.` : 'No harvest date.');
  if (kgRow === -1) {
    out.errors.push('No KG row found.');
    return out;
  }

  // Sizes run right from the label column up to Total. A blank heading ends the
  // block, so the neighbour's figures are never read as this one's.
  const head = kgRow - 1;
  let total: number | null = null;
  for (let c = col + 1; ; c++) {
    const name = text(at(head, c));
    const value = at(kgRow, c);
    if (TOTAL_LABEL.test(name)) {
      total = readNumber(value);
      break;
    }
    if (!name) {
      if (readNumber(value) !== null) out.errors.push(`${cellName(kgRow, c)} has a figure but no size heading above it.`);
      break;
    }
    if (KG_LABEL.test(name) || PL_LABEL.test(name)) break;

    const size = normaliseSize(name);
    if (!SIZE.test(size)) {
      out.errors.push(`Size heading ${cellName(head, c)} reads "${name}". The cells in that column may have shifted.`);
      continue;
    }
    // A blank weight is a size nothing was landed in.
    const kg = text(value) === '' ? 0 : readNumber(value);
    if (kg === null || kg < 0) {
      out.errors.push(`${size} has "${text(value)}" where a weight should be.`);
      continue;
    }
    out.sizes.push({ size, kg });
    out.kg += kg;
  }

  if (!out.sizes.length) out.errors.push('No sizes found.');
  if (total === null) out.warnings.push('No Total to check the sizes against.');
  else if (!out.errors.length && Math.abs(total - out.kg) > 1) {
    out.errors.push(`Sizes add up to ${out.kg.toFixed(1)} kg but Total says ${total.toFixed(1)} kg.`);
  }

  if (out.date) {
    const month = Number(out.date.slice(5, 7)) - 1;
    if (heading !== null && heading !== month) {
      const msg = `Dated ${MONTH_NAMES[month]} but listed under ${MONTH_NAMES[heading]}.`;
      // Importing it would put it in a month this import never writes.
      if (out.date.slice(0, 7) < HARVEST_IMPORT_FROM) out.errors.push(msg);
      else out.warnings.push(msg);
    }
    if (out.date > today) out.warnings.push('Harvest date is in the future.');
  }
  return out;
}

/**
 * Every harvest on the sheet from HARVEST_IMPORT_FROM on. `today` is
 * 'YYYY-MM-DD'. Pass `csv` when the grid came from the tab's CSV download,
 * whose dates are written differently.
 */
export function readHarvestSheet(grid: SheetGrid, today: string, { csv = false } = {}): SheetReadResult {
  const harvests: SheetHarvest[] = [];
  let skippedEarlier = 0;
  grid.forEach((cells, r) => {
    // Rows can be sparse; a plain index loop treats a hole as a blank.
    for (let c = 0; c < cells.length; c++) {
      if (!PL_LABEL.test(text(cells[c]))) continue;
      const h = readBlock(grid, r, c, today, csv);
      // An empty form drawn ready for the next harvest is not a mistake.
      if (!h.pl && !h.date && h.kg === 0) continue;
      const heading = headingMonth(grid, c);
      const early = h.date !== null && h.date.slice(0, 7) < HARVEST_IMPORT_FROM;
      if (early && (heading === null || heading === Number(h.date!.slice(5, 7)) - 1)) { skippedEarlier++; continue; }
      harvests.push(h);
    }
  });

  const count = new Map<string, number>();
  for (const h of harvests) if (h.pl) count.set(h.pl, (count.get(h.pl) ?? 0) + 1);
  for (const h of harvests) {
    if ((count.get(h.pl) ?? 0) > 1) h.warnings.push(`PL ${h.pl} appears more than once.`);
  }

  harvests.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.pl.localeCompare(b.pl));
  return { harvests, skippedEarlier };
}

/** An exceljs worksheet as plain values: formulas by their saved result, dates as text. */
export function worksheetToGrid(ws: Worksheet): SheetGrid {
  const grid: SheetGrid = [];
  ws.eachRow((row, r) => {
    const cells: (string | number | null)[] = [];
    row.eachCell((cell, c) => {
      // exceljs repeats a merged cell's value in every cell it covers.
      if (cell.isMerged && cell.master !== cell) return;
      let v: unknown = cell.value;
      if (v && typeof v === 'object' && !(v instanceof Date)) {
        if ('richText' in v) v = (v as { richText: { text: string }[] }).richText.map((t) => t.text).join('');
        else if ('formula' in v || 'sharedFormula' in v) v = (v as { result?: unknown }).result ?? null;
        else if ('text' in v) v = (v as { text: unknown }).text;
      }
      if (v instanceof Date) v = Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
      else if (v && typeof v === 'object') v = 'error' in v ? String((v as { error: unknown }).error) : null;
      cells[c - 1] = typeof v === 'number' || typeof v === 'string' ? v : null;
    });
    grid[r - 1] = cells;
  });
  return grid;
}
