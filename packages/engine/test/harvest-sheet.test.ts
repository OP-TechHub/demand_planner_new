/**
 * The GSF-Stock Report reader. The grids are hand-made copies of the layouts —
 * and the mistakes — found in the real workbook.
 */
import { describe, expect, it } from 'vitest';
import { compareSizes, normaliseSize, readHarvestSheet, type SheetGrid } from '../../../apps/web/lib/harvest-sheet';

const TODAY = '2026-12-30';
type Cell = string | number | null;

function block(pl: Cell, date: Cell, sizes: [Cell, Cell][], total: Cell, labels = { pl: 'PL NO', kg: 'KG' }): Cell[][] {
  return [
    [labels.pl, pl],
    ['Plant', 'GSF'],
    ['Cage NO', 'CB10'],
    ['Harvest Date', date],
    [' '],
    [' ', ...sizes.map((s) => s[0]), 'Total'],
    [labels.kg, ...sizes.map((s) => s[1]), total],
    ['PCS', ...sizes.map(() => 10), 10],
  ];
}

/** Put blocks on a sheet with a month heading over the second column, as the real one has. */
function sheet(heading: string | null, ...placed: { at: [number, number]; cells: Cell[][] }[]): SheetGrid {
  const grid: SheetGrid = [[null, heading]];
  for (const { at: [r0, c0], cells } of placed) {
    cells.forEach((row, r) => row.forEach((v, c) => { (grid[r0 + r] ??= [])[c0 + c] = v; }));
  }
  for (let r = 0; r < grid.length; r++) grid[r] ??= [];
  return grid;
}
const read = (g: SheetGrid) => readHarvestSheet(g, TODAY);

describe('readHarvestSheet', () => {
  it('reads a block', () => {
    const { harvests } = read(sheet('December', { at: [1, 0], cells: block(611, '2026-12-04', [['900g Down', 1881.1], ['900-1800g', 9124], ['1800g Up', 99.3]], 11104.4) }));
    expect(harvests).toHaveLength(1);
    expect(harvests[0]!).toMatchObject({ cell: 'A2', pl: '611', cage: 'CB10', date: '2026-12-04', errors: [], warnings: [] });
    expect(harvests[0]!.sizes).toEqual([{ size: '900g down', kg: 1881.1 }, { size: '900-1800g', kg: 9124 }, { size: '1800g up', kg: 99.3 }]);
    expect(harvests[0]!.kg).toBeCloseTo(11104.4);
  });

  it('accepts PL N0, WR and day-first text dates', () => {
    const { harvests } = read(sheet('December', { at: [1, 0], cells: block(700, '05/12/2026', [['900gup', 50]], 50, { pl: 'PL N0', kg: 'WR' }) }));
    expect(harvests[0]!).toMatchObject({ date: '2026-12-05', kg: 50, errors: [], warnings: [] });
  });

  it('does not run into the block beside it', () => {
    const five: [Cell, Cell][] = [['350g Down', 1], ['350-600g', 2], ['600-900g', 3], ['900-1500g', 4], ['1500g up', 5]];
    const left = block(1, '2026-12-01', five, 15).map((row) => row.slice(0, 6)); // no Total column
    const { harvests } = read(sheet(null, { at: [1, 0], cells: left }, { at: [1, 7], cells: block(2, '2026-12-02', [['900g up', 100]], 100) }));
    expect(harvests.map((h) => [h.pl, h.kg])).toEqual([['1', 15], ['2', 100]]);
    expect(harvests[0]!.warnings).toEqual(['No Total to check the sizes against.']);
  });

  it('rejects a column that slipped up a row (PL 636)', () => {
    const { harvests } = read(sheet('December', { at: [1, 0], cells: block(636, '2026-12-29', [['350g Down', 288], ['350-600g', 1333.1], [4273, 6235], ['900gup', 3016.5]], 8910.6) }));
    expect(harvests[0]!.errors).toHaveLength(1);
    expect(harvests[0]!.errors[0]).toContain('"4273"');
  });

  it('rejects sizes that miss the total, and figures with no heading', () => {
    expect(read(sheet(null, { at: [1, 0], cells: block(1, '2026-12-01', [['900g up', 100]], 150) })).harvests[0]!.errors[0]).toContain('Total says 150.0');
    expect(read(sheet(null, { at: [1, 0], cells: block(1, '2026-12-01', [['900g up', 100], [null, 50]], 150) })).harvests[0]!.errors[0]).toContain('no size heading');
  });

  it('warns when the date and the month heading disagree (PL 610)', () => {
    const { harvests } = read(sheet('November', { at: [1, 0], cells: block(610, '2026-12-30', [['900g up', 100]], 100) }));
    expect(harvests[0]!.errors).toEqual([]);
    expect(harvests[0]!.warnings).toEqual(['Dated December but listed under November.']);
  });

  it('counts earlier harvests, but still reports one mis-dated out of December', () => {
    const cells = (d: string) => block(1, d, [['900g up', 100]], 100);
    expect(read(sheet('November', { at: [1, 0], cells: cells('2026-11-05') }))).toEqual({ harvests: [], skippedEarlier: 1 });
    // 7 December saved by Excel as 12 July.
    const swapped = read(sheet('December', { at: [1, 0], cells: cells('2026-07-12') }));
    expect(swapped.skippedEarlier).toBe(0);
    expect(swapped.harvests[0]!.errors).toEqual(['Dated July but listed under December.']);
  });

  it('flags unreadable and future dates and repeated PLs, and ignores an empty form', () => {
    const cells = (pl: Cell, d: Cell) => block(pl, d, [['900g up', 100]], 100);
    expect(read(sheet(null, { at: [1, 0], cells: cells(1, '31/02/2027') })).harvests[0]!.errors[0]).toContain('31/02/2027');
    expect(read(sheet(null, { at: [1, 0], cells: cells(1, '2027-01-02') })).harvests[0]!.warnings).toEqual(['Harvest date is in the future.']);
    const twice = read(sheet(null, { at: [1, 0], cells: cells(5, '2026-12-01') }, { at: [12, 0], cells: cells(5, '2026-12-02') }));
    expect(twice.harvests.every((h) => h.warnings[0] === 'PL 5 appears more than once.')).toBe(true);
    expect(read(sheet(null, { at: [1, 0], cells: block(null, null, [['900g up', null]], 0) })).harvests).toEqual([]);
  });
});

describe('CSV download', () => {
  const one = (heading: string | null, date: string) =>
    readHarvestSheet(sheet(heading, { at: [1, 0], cells: block('611', date, [['900g Down', '1,881.1'], ['900gup', '99.3']], '1980.4') }), TODAY, { csv: true });

  it('reads text figures and month-first dates', () => {
    expect(one('December', '12/4/2026').harvests[0]).toMatchObject({ date: '2026-12-04', errors: [], warnings: [] });
    expect(one('December', '12/4/2026').harvests[0]!.kg).toBeCloseTo(1980.4);
    expect(one(null, '12/4/2026').harvests[0]!.date).toBe('2026-12-04');
  });
  it('reads a date typed day-first by its heading, or when only that fits', () => {
    expect(one('December', '4/12/2026').harvests[0]!.date).toBe('2026-12-04');
    expect(one('December', '29/12/2026').harvests[0]!.date).toBe('2026-12-29');
  });
  it('still warns about PL 610', () => {
    expect(one('November', '12/30/2026').harvests[0]!.warnings).toEqual(['Dated December but listed under November.']);
  });
  it('rejects a percentage in place of a weight', () => {
    const g = sheet('December', { at: [1, 0], cells: block('1', '12/4/2026', [['900g up', '48%']], '100') });
    expect(readHarvestSheet(g, TODAY, { csv: true }).harvests[0]!.errors[0]).toContain('"48%"');
  });
});

describe('sizes', () => {
  it('gives one spelling per size', () => {
    expect(['900gup', '900g Up', ' 900G  UP '].map(normaliseSize)).toEqual(['900g up', '900g up', '900g up']);
    expect(normaliseSize('900 - 1400g')).toBe('900-1400g');
  });
  it('orders smallest first', () => {
    expect(['1600g up', '900-1400g', '900g up', '900g down', '350-600g', '350g down'].sort(compareSizes))
      .toEqual(['350g down', '900g down', '350-600g', '900-1400g', '900g up', '1600g up']);
  });
  it('orders the Actual Harvest list as it is really named', () => {
    const names = ['800-2000g', '800g up', '0-600g', '600-800g', '1100-1500g', '2000g Up', '800g down', '870-1800g', '1800-2200g', '1800g up', '900g Down', '900 - 1800g', '900-1400g'];
    expect(names.sort((a, b) => compareSizes(normaliseSize(a), normaliseSize(b)))).toEqual([
      '0-600g', '800g down', '900g Down', '600-800g', '800-2000g', '800g up', '870-1800g', '900-1400g', '900 - 1800g',
      '1100-1500g', '1800-2200g', '1800g up', '2000g Up',
    ]);
  });
});
