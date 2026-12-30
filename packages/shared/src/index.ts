/**
 * Shared types across the workspace.
 *
 * NOTE: `database.types.ts` is generated from the live schema, not hand-written.
 * After linking your Supabase project, run:
 *
 *   npm run db:types
 *
 * ...and then re-export it from here. Until then, these hand-written types
 * cover what Session 1 needs. They are the *contract*, so if they drift from
 * the database, the database wins — regenerate.
 */

/**
 * The app's Postgres schema. Not `public`.
 *
 * Two consequences you must not forget:
 *  1. Both Supabase clients pass `db: { schema: DB_SCHEMA }`, or every query
 *     404s.
 *  2. `demand_planner` must be listed under Project Settings -> API ->
 *     Exposed schemas, or PostgREST refuses to serve it at all.
 */
export const DB_SCHEMA = 'demand_planner' as const;

export type UserRole = 'admin' | 'planner' | 'contributor' | 'viewer';
export type PlanType = 'master' | 'scenario';
export type ProgramStatus = 'active' | 'pipeline' | 'inactive';
export type MarginMetric = 'margin_fp' | 'margin_wr' | 'total_contribution';
export type AllocationMode = 'fill_what_you_can' | 'all_or_nothing';
export type PlanScope = 'active' | 'active_pipeline';
/**
 * A program's sourcing paths in cascade order, each a (size bucket, yield).
 * Primary is required; up to four more are optional. Five is the cap — each path
 * has its own programs columns, alloc_path enum value and borrow columns.
 */
export const ALLOC_PATHS = ['primary', 'secondary', 'tertiary', 'quaternary', 'quinary'] as const;
export type AllocPath = (typeof ALLOC_PATHS)[number];
/** Short UI label per path. */
export const ALLOC_PATH_LABEL: Record<AllocPath, string> = {
  primary: 'Primary',
  secondary: 'Secondary',
  tertiary: 'Tertiary',
  quaternary: '4th',
  quinary: '5th',
};
/** The programs columns that hold each path. */
export const PATH_COLUMNS: Record<AllocPath, { bucket: `${AllocPath}_bucket_id`; yield: `${AllocPath}_yield` }> = {
  primary: { bucket: 'primary_bucket_id', yield: 'primary_yield' },
  secondary: { bucket: 'secondary_bucket_id', yield: 'secondary_yield' },
  tertiary: { bucket: 'tertiary_bucket_id', yield: 'tertiary_yield' },
  quaternary: { bucket: 'quaternary_bucket_id', yield: 'quaternary_yield' },
  quinary: { bucket: 'quinary_bucket_id', yield: 'quinary_yield' },
};
/** Every path column, comma-joined — for a Supabase select. */
export const PATH_SELECT = ALLOC_PATHS.map((p) => `${PATH_COLUMNS[p].bucket}, ${PATH_COLUMNS[p].yield}`).join(', ');

type PathCols = { [K in AllocPath as `${K}_bucket_id`]?: string | null } & { [K in AllocPath as `${K}_yield`]?: number | string | null };

/**
 * The (bucket, yield) a program row stores for one path — unvalidated, so it
 * can be null. Accepts any row carrying the path columns.
 */
export function programPath(p: PathCols, path: AllocPath): { bucket_id: string | null; yield: number | null } {
  const c = PATH_COLUMNS[path];
  const y = p[c.yield];
  return { bucket_id: p[c.bucket] ?? null, yield: y == null ? null : Number(y) };
}

/** The paths a program actually has (bucket set, yield > 0), in cascade order. */
export function programPaths(p: PathCols): { path: AllocPath; bucket_id: string; yield: number }[] {
  const out: { path: AllocPath; bucket_id: string; yield: number }[] = [];
  for (const path of ALLOC_PATHS) {
    const { bucket_id, yield: y } = programPath(p, path);
    if (bucket_id && y != null && y > 0) out.push({ path, bucket_id, yield: y });
  }
  return out;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  allowed_email_domain: string;
}

export interface AppUser {
  id: string;
  org_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  last_login_at: string | null;
  edit_sections: string[];
}

export interface Plan {
  id: string;
  org_id: string;
  type: PlanType;
  parent_plan_id: string | null;
  name: string;
  description: string;
  owner_user_id: string | null;
  is_locked: boolean;
  /** true = a user's private sandbox; false = master or an official plan. */
  is_sandbox: boolean;
  /** true = the org's default working ("live") plan. At most one per org. */
  is_live: boolean;
  plan_start_date: string;
  horizon_months: number;
  settings_margin_metric: MarginMetric;
  settings_allocation_mode: AllocationMode;
  settings_scope: PlanScope;
  settings_lookback_months: number;
  settings_plan_years_ahead: number;
  last_computed_at: string | null;
  forked_at: string | null;
}

export interface Bucket {
  id: string;
  org_id: string;
  name: string;
  sort_order: number;
  is_archived: boolean;
}

/**
 * A program: one customer × product line within a plan. Mirrors
 * `demand_planner.programs` (data-model.md §4). Numeric columns arrive from
 * PostgREST as JS numbers.
 */
export interface Program {
  id: string;
  plan_id: string;
  status: ProgramStatus;
  item_code: string;
  /** ERP export item number (EXPORT006…). Reference only — item_code stays the key. */
  export_code: string | null;
  item_description: string;
  customer: string;
  max_monthly_demand_fp: number;
  primary_bucket_id: string;
  secondary_bucket_id: string | null;
  tertiary_bucket_id: string | null;
  quaternary_bucket_id: string | null;
  quinary_bucket_id: string | null;
  primary_yield: number;
  secondary_yield: number | null;
  tertiary_yield: number | null;
  quaternary_yield: number | null;
  quinary_yield: number | null;
  price_per_fp: number;
  barra_cost_wr: number;
  packing_cost_fp: number;
  processing_cost_fp: number;
  storage_cost_fp: number;
  freight_cost_fp: number;
  other_costs_fp: number;
  locked: boolean;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
}

/** One editable cell of the sparse per-program demand grid (data-model.md §4). */
export interface DemandCell {
  id: string;
  plan_id: string;
  program_id: string;
  month_index: number;
  demand_fp: number;
}

/** One editable cell of the sparse per-bucket harvest grid (data-model.md §4). */
export interface HarvestCell {
  id: string;
  plan_id: string;
  bucket_id: string;
  month_index: number;
  capacity_kg_wr: number;
}

/**
 * One cell of the processing plant's request: how much whole round it wants
 * landed in a month, at a size.
 *
 * `bucket_id` is null on rows entered before the request carried a size at
 * all. Those are a month's total with no size stated, not a zero — see the
 * migration that added the column.
 */
export interface HarvestRequestCell {
  plan_id: string;
  bucket_id: string | null;
  month_index: number;
  quantity_kg_wr: number;
}

/**
 * The plant's request for one harvest day — what it tells the farm before each
 * harvest. `bucket_id` null is the day's total with no size stated, which is
 * how a plan in 'by_date' mode records it.
 */
export interface HarvestRequestDailyCell {
  plan_id: string;
  harvest_date: string; // 'YYYY-MM-DD'
  bucket_id: string | null;
  quantity_kg_wr: number;
}

/** 'by_date': one total per harvest day. 'by_date_size': one figure per bucket per day. */
export type HarvestRequestMode = 'by_date' | 'by_date_size';

/** How a plan's daily request is stated, and which weekdays the farm harvests on. */
export interface HarvestRequestSettings {
  mode: HarvestRequestMode;
  /** ISO weekdays, 1 = Monday … 7 = Sunday. */
  harvest_weekdays: number[];
}

export const DEFAULT_HARVEST_REQUEST_SETTINGS: HarvestRequestSettings = {
  mode: 'by_date_size',
  harvest_weekdays: [2, 5],
};

/**
 * What was actually landed, per month and size bucket (kg WR). The bucket is
 * an actual-harvest bucket (`HarvestActualBucket`), not a planning one; null is
 * a month's landed total with no size stated. Reference only: the engine never
 * reads it.
 */
export interface HarvestActualCell {
  plan_id: string;
  bucket_id: string | null;
  month_index: number;
  quantity_kg_wr: number;
}

/**
 * A size the farm records actual harvest against. Same shape as `Bucket`, but
 * its own list: adding or renaming one never touches the planning buckets.
 */
export type HarvestActualBucket = Bucket;

/** The fixed planning horizon (months). data-model.md fixes this at 60 for v1. */
export const HORIZON_MONTHS = 60 as const;

/** Program status → chip color intent, shared by list + panel. */
export const PROGRAM_STATUS_META: Record<ProgramStatus, { label: string; tone: 'active' | 'pipeline' | 'inactive' }> = {
  active: { label: 'Active', tone: 'active' },
  pipeline: { label: 'Pipeline', tone: 'pipeline' },
  inactive: { label: 'Inactive', tone: 'inactive' },
};

/** Role capability checks. Single source of truth for the UI. */
export const can = {
  manageUsers: (r: UserRole) => r === 'admin',
  editBuckets: (r: UserRole) => r === 'admin',
  editMaster: (r: UserRole) => r === 'admin' || r === 'planner',
  /** A private sandbox scenario — any non-viewer may create their own. */
  createScenario: (r: UserRole) => r !== 'viewer',
  /** An official plan (master or admin copy) — admins only. */
  createPlan: (r: UserRole) => r === 'admin',
} as const;

/**
 * Sections whose edit access can be granted per user. Admins always have all;
 * everyone else edits only the sections they've been granted (empty = view-only).
 */
export const EDITABLE_SECTIONS = [
  'programs',
  'demand_plan',
  'harvest_plan',
  'buckets',
  'inquiry',
  'harvest_request',
  'harvest_actual',
  'base_cost_view',
  'base_cost_edit',
  'assumptions_edit',
  'secondary_products',
  'export_data',
  'demand_approve',
] as const;
export type EditableSection = (typeof EDITABLE_SECTIONS)[number];

/**
 * The tabs whose edit access is granted PER PLAN (see plan_editor_grants).
 * 'buckets' is excluded — buckets are org-wide (no plan_id), so their grant
 * stays global via canEditSection / users.edit_sections. 'inquiry' isn't a
 * table — it's the right to save inquiries into the plan's pipeline.
 *
 * 'harvest_request' is held by the processing plant and is intentionally
 * separate from 'harvest_plan': stating a monthly requirement and editing the
 * harvest capacity are different jobs, usually different people. 'harvest_actual'
 * is separate again — recording what was landed is the farm's job, and it is a
 * record of fact rather than a plan anyone edits.
 */
export const PLAN_EDITABLE_SECTIONS = ['programs', 'demand_plan', 'harvest_plan', 'inquiry', 'harvest_request', 'harvest_actual'] as const;
export type PlanEditableSection = (typeof PLAN_EDITABLE_SECTIONS)[number];

export const SECTION_LABEL: Record<EditableSection, string> = {
  programs: 'Programs',
  demand_plan: 'Demand Plan',
  harvest_plan: 'Harvest Plan',
  buckets: 'Buckets',
  inquiry: 'New Inquiry',
  harvest_request: 'Harvest Request Plan',
  harvest_actual: 'Actual Harvest',
  base_cost_view: 'Base cost — view',
  base_cost_edit: 'Base cost — edit',
  assumptions_edit: 'Assumptions — edit',
  secondary_products: 'Secondary Products',
  export_data: 'Export input data',
  demand_approve: 'Approve demand changes',
};

/**
 * Input tabs whose change digests a user can be emailed about. An admin ticks
 * these per user (users.notify_sections); nobody else receives the digest.
 * Engine inputs are reported when the plan is recalculated; Harvest Request
 * and Actual Harvest never make a plan stale, so they are reported on save.
 */
export const NOTIFY_SECTIONS = [
  'programs',
  'demand_plan',
  'harvest_plan',
  'po_updates',
  'harvest_request',
  'harvest_actual',
] as const;
export type NotifySection = (typeof NOTIFY_SECTIONS)[number];

export const NOTIFY_SECTION_LABEL: Record<NotifySection, string> = {
  programs: 'Programs',
  demand_plan: 'Demand Plan',
  harvest_plan: 'Harvest Plan',
  po_updates: 'PO Update',
  harvest_request: 'Harvest Request Plan',
  harvest_actual: 'Actual Harvest',
};

/** What a new account is subscribed to — matches the column default. */
export const NOTIFY_DEFAULT: readonly NotifySection[] = ['harvest_plan'];

/**
 * What the fish costs to grow — the feed price, clearing, import tax, FCR, FX
 * and the other-direct-cost components. Commercially sensitive (they are
 * supplier prices and a tax position), so unlike the rest of the assumptions
 * they are hidden from everyone by default and released per user by an admin.
 *
 * Two grants rather than one, because the people who need to SEE the number to
 * sanity-check a quote are usually not the people allowed to CHANGE it.
 */
export const BASE_COST_VIEW = 'base_cost_view';
export const BASE_COST_EDIT = 'base_cost_edit';

/** May this user see the base fish cost and the ODC components? */
export function canViewBaseCost(role: UserRole, editSections: string[] | null | undefined): boolean {
  if (role === 'admin') return true;
  const granted = editSections ?? [];
  // Edit implies view: granting the right to change a number you cannot read
  // would be nonsense, and it spares an admin from having to tick both.
  return granted.includes(BASE_COST_VIEW) || granted.includes(BASE_COST_EDIT);
}

/** May this user change them — i.e. publish a version that alters them? */
export function canEditBaseCost(role: UserRole, editSections: string[] | null | undefined): boolean {
  if (role === 'admin') return true;
  return (editSections ?? []).includes(BASE_COST_EDIT);
}

/**
 * The REST of the Assumptions screen — everything the base-cost grants don't
 * already cover: the adders (transport, cold holding, freight to port, cold
 * chain), the margins, container fill and air lot weights, the destination
 * freight rates, and the size-grade medians and FCRs.
 *
 * Deliberately one grant rather than several. These are not secret the way the
 * fish cost is — everyone can already read them — so this is about who
 * maintains them, and in practice that is one person per company, not one per
 * section.
 */
export const ASSUMPTIONS_EDIT = 'assumptions_edit';

/** May this user change the non-base-cost assumptions? */
export function canEditAssumptions(role: UserRole, editSections: string[] | null | undefined): boolean {
  if (role === 'admin') return true;
  return (editSections ?? []).includes(ASSUMPTIONS_EDIT);
}

/**
 * May this user publish a new assumptions version at all — i.e. is any part of
 * the screen theirs to change? Publishing always mints a whole version; which
 * FIELDS of it they may actually move is the two checks above.
 */
export function canPublishAssumptions(role: UserRole, editSections: string[] | null | undefined): boolean {
  return canEditAssumptions(role, editSections) || canEditBaseCost(role, editSections);
}

/**
 * The Secondary Products screen: the by-product definitions AND the
 * other-products block beneath them.
 *
 * One grant for both halves, because they are one screen and in practice one
 * person's job. Org-wide rather than per plan, like buckets: these definitions
 * carry no plan_id, so there is no plan for a grant to hang off.
 */
export const SECONDARY_PRODUCTS = 'secondary_products';

/** May this user change by-product definitions and other products? */
export function canEditSecondaryProducts(
  role: UserRole,
  editSections: string[] | null | undefined
): boolean {
  if (role === 'admin') return true;
  return (editSections ?? []).includes(SECONDARY_PRODUCTS);
}

/**
 * Downloading the Inputs tabs as CSV: Programs, Demand Plan, Harvest Plan and
 * PO Update.
 *
 * A grant rather than an open button, because a spreadsheet of the whole order
 * book is the easiest thing in the app to walk out of the building with.
 *
 * Read it as "who may take this away", NOT as a containment boundary. The rows
 * are already in the browser — they have to be, for the page to render — so
 * this hides the convenient path, not every path. Anyone who must not see the
 * numbers at all should not be able to open the tab in the first place, which
 * is a read-access question, not this one.
 */
export const EXPORT_DATA = 'export_data';

/** May this user download the input tabs as CSV? */
/**
 * Approving another user's Demand Plan change. Non-admin edits to an official
 * plan wait as a request until an admin or a holder of this grant accepts them.
 */
export const DEMAND_APPROVE = 'demand_approve';

export function canApproveDemand(role: UserRole, editSections: string[] | null | undefined): boolean {
  if (role === 'admin') return true;
  return (editSections ?? []).includes(DEMAND_APPROVE);
}

/**
 * Does this Demand Plan edit need approval before it touches demand_plan? Only
 * on an official plan (a sandbox belongs to its owner), and never for an admin.
 */
export function demandNeedsApproval(plan: { is_sandbox: boolean }, role: UserRole): boolean {
  return !plan.is_sandbox && role !== 'admin';
}

export function canExportData(
  role: UserRole,
  editSections: string[] | null | undefined
): boolean {
  if (role === 'admin') return true;
  return (editSections ?? []).includes(EXPORT_DATA);
}

/** Can this user edit a given section? Admin ⇒ everything; others ⇒ granted only. */
export function canEditSection(
  role: UserRole,
  editSections: string[] | null | undefined,
  section: EditableSection
): boolean {
  if (role === 'admin') return true;
  return (editSections ?? []).includes(section);
}

/**
 * Can this user edit a plan-scoped tab OF THIS PLAN?
 *
 * Mirrors the DB's can_write_section() exactly, so the UI never offers an edit
 * the database will reject:
 *   • a locked plan is never editable (not even by an admin — unlock first)
 *   • an admin edits any unlocked plan
 *   • a sandbox scenario is fully editable by its owner (all tabs)
 *   • an official plan needs an explicit per-plan grant for that tab
 *
 * `hasGrant` is whether a plan_editor_grants row exists for (plan, user, tab);
 * the caller loads it (e.g. via getMyPlanGrants). It's ignored for sandboxes.
 */
export function canEditPlanSection(
  plan: { is_locked: boolean; is_sandbox: boolean; owner_user_id: string | null },
  user: { id: string; role: UserRole },
  hasGrant: boolean
): boolean {
  if (plan.is_locked) return false;
  if (user.role === 'admin') return true;
  if (plan.is_sandbox) return plan.owner_user_id === user.id;
  return hasGrant;
}

/**
 * Month index (1-60) -> calendar label, derived from the plan's start date.
 * M1 = plan_start_date. Matches the workbook: 2026-04-01 -> "Apr 26".
 */
export function monthLabel(planStartDate: string, monthIndex: number): string {
  const start = new Date(planStartDate + 'T00:00:00Z');
  const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + (monthIndex - 1), 1));
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const year = String(d.getUTCFullYear()).slice(2);
  return `${month} ${year}`;
}

/**
 * Which month index a calendar date falls in, relative to the plan start.
 * A date anywhere in M1's month returns 1. Returns null when the date lands
 * outside the plan's window (before M1, or past the horizon). The day of month
 * is ignored — planning is monthly, so a delivery on the 7th and the 28th of
 * the same month are the same slot.
 */
export function monthIndexOfDate(
  planStartDate: string,
  date: string,
  horizon: number
): number | null {
  const start = new Date(planStartDate + 'T00:00:00Z');
  const d = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return null;
  const index =
    (d.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (d.getUTCMonth() - start.getUTCMonth()) + 1;
  return index >= 1 && index <= horizon ? index : null;
}

/** ISO weekday (1 = Monday … 7 = Sunday) of a 'YYYY-MM-DD' date. */
export function isoWeekday(date: string): number {
  const d = new Date(date + 'T00:00:00Z').getUTCDay();
  return d === 0 ? 7 : d;
}

/**
 * Every date in a plan month that falls on one of the harvest weekdays, in
 * order — the columns of the daily request for that month.
 */
export function harvestDatesInMonth(planStartDate: string, monthIndex: number, weekdays: number[]): string[] {
  const start = new Date(planStartDate + 'T00:00:00Z');
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth() + (monthIndex - 1);
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const wanted = new Set(weekdays);
  const out: string[] = [];
  for (let day = 1; day <= days; day++) {
    const iso = new Date(Date.UTC(y, m, day)).toISOString().slice(0, 10);
    if (wanted.has(isoWeekday(iso))) out.push(iso);
  }
  return out;
}

/** "Tue 14" — a harvest day's column heading. */
export function harvestDayLabel(date: string): string {
  const d = new Date(date + 'T00:00:00Z');
  return `${d.toLocaleString('en-US', { weekday: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}`;
}

/**
 * The plant's request per bucket and month as it should be read: a month with
 * any daily figures is their sum (its monthly figure is only the plan), and
 * any other month is its monthly figure. Keyed `${bucketId ?? ''}:${month}`.
 * The page and the assistant both read the request through this, so they agree.
 */
export function effectiveMonthlyRequest(
  monthly: { bucket_id: string | null; month_index: number; quantity_kg_wr: number }[],
  daily: { bucket_id: string | null; harvest_date: string; quantity_kg_wr: number }[],
  planStartDate: string,
  horizon: number
): { values: Map<string, number>; dailyMonths: Set<number> } {
  const values = new Map<string, number>();
  const dailyMonths = new Set<number>();
  for (const d of daily) {
    const mo = monthIndexOfDate(planStartDate, d.harvest_date, horizon);
    if (mo === null || !(Number(d.quantity_kg_wr) > 0)) continue;
    dailyMonths.add(mo);
    const k = `${d.bucket_id ?? ''}:${mo}`;
    values.set(k, (values.get(k) ?? 0) + Number(d.quantity_kg_wr));
  }
  for (const r of monthly) {
    if (dailyMonths.has(r.month_index)) continue;
    values.set(`${r.bucket_id ?? ''}:${r.month_index}`, Number(r.quantity_kg_wr));
  }
  return { values, dailyMonths };
}

/**
 * Planned harvest not landed yet, carried into each month: what was available
 * the month before (its plan plus whatever it was carried) less what was
 * actually landed. It keeps rolling, and goes negative after an over-harvest.
 *
 * Only a month with actuals recorded passes anything on; the rest would carry
 * their whole plan. Null means nothing to carry: the first month, or the month
 * before has no actuals. Both arrays are indexed month−1.
 */
export function harvestCarriedForward(plan: number[], actual: (number | null)[]): (number | null)[] {
  const carried: (number | null)[] = [];
  for (let i = 0; i < plan.length; i++) {
    const landed = i > 0 ? actual[i - 1] ?? null : null;
    carried.push(landed === null ? null : plan[i - 1] + (carried[i - 1] ?? 0) - landed);
  }
  return carried;
}

const MONTH_ABBR = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Read a CSV month column heading back into a month index (inverse of
 * monthLabel). Returns null when the heading names no month, or names one
 * outside the plan's window.
 *
 * Deliberately liberal, because a heading rarely survives a round-trip intact:
 * Excel reads "Apr 26" as a date and writes it back as "26-Apr", so the year
 * and the day-of-month swap places. Both are accepted — a bare 1-2 digit number
 * beside a month name is read as a 2-digit year either way, which lands on the
 * right month because our labels only ever carry a year. "M1" is still accepted
 * so CSVs exported before the headings changed continue to import.
 */
export function parseMonthHeader(
  planStartDate: string,
  header: string,
  horizon: number
): number | null {
  const h = header.trim().toLowerCase();
  if (!h) return null;

  const legacy = /^m(\d+)$/.exec(h);
  if (legacy) {
    const i = Number(legacy[1]);
    return i >= 1 && i <= horizon ? i : null;
  }

  // Split on anything that isn't alphanumeric: "Apr 26", "26-Apr", "Apr/2026".
  const tokens = h.split(/[^a-z0-9]+/).filter(Boolean);

  let month0 = -1;
  let year = -1;
  for (const t of tokens) {
    const named = MONTH_ABBR.findIndex((a) => t.startsWith(a));
    if (named !== -1 && month0 === -1) { month0 = named; continue; }
    if (/^\d{1,4}$/.test(t) && year === -1) year = Number(t);
  }

  // Numeric-only form: "2026-04" (a bare month number needs the year first, or
  // there's no telling which of the two numbers is which).
  if (month0 === -1) {
    if (tokens.length !== 2) return null;
    const a = Number(tokens[0]);
    const b = Number(tokens[1]);
    if (!(a >= 1000 && b >= 1 && b <= 12)) return null;
    year = a;
    month0 = b - 1;
  }

  if (month0 === -1 || year === -1) return null;
  if (year < 100) year += 2000;

  const start = new Date(planStartDate + 'T00:00:00Z');
  const index =
    (year - start.getUTCFullYear()) * 12 + (month0 - start.getUTCMonth()) + 1;
  return index >= 1 && index <= horizon ? index : null;
}

/**
 * Financial year (Apr-Mar) for a month index.
 * M1-M12 -> fy1, M13-M24 -> fy2, etc. Assumes plan starts in April.
 */
export function fiscalYearOf(monthIndex: number): 1 | 2 | 3 | 4 | 5 {
  return (Math.floor((monthIndex - 1) / 12) + 1) as 1 | 2 | 3 | 4 | 5;
}

// ============================================================================
// COSTING MODULE
//
// Mirrors the `cost_*` tables (supabase/migrations/20260824000001_costing_module.sql).
// Deliberately standalone: nothing here references a plan, program or bucket
// from the demand planner (costing_module/Costing_Module_Decisions.md §1).
// Numeric columns arrive from PostgREST as JS numbers.
// ============================================================================

export type CostMarket = 'domestic' | 'export';
export type CostCurrency = 'LKR' | 'USD';
export type CostOdcBasis = 'per_kg' | 'per_fish';
export type CostSkuStatus = 'active' | 'inactive';
export type CostDestMode = 'single' | 'multi';
/** Who can open a saved costing: everyone who can read costings, or its owner (and admins). */
export type CostVisibility = 'public' | 'private';
export type CostRawMaterialBasis = 'full_fish' | 'absorbed' | 'ingredient' | 'composite';
export type CostProductState = 'unglazed' | 'glazed' | 'frozen_plain' | 'frozen_glazed' | 'fresh';

/** Frozen, fresh, or costed either way. Fresh cannot carry glaze — glaze is ice. */
export type CostProductForm = 'frozen' | 'fresh' | 'both';
/** Which market's grid a SKU appears in. Its recipe is shared regardless. */
export type CostMarketScope = 'domestic' | 'export' | 'both';
/** margin = cost-plus; target = the price is named and the margin derived. */
export type CostPricingMode = 'margin' | 'target';

/** The category vocabulary in use. Free text in the DB; this is the offered set. */
export const COST_CATEGORIES = ['Whole', 'Fillet', 'By-product', 'Value-added', 'Meal pack'] as const;

/** The category a composite SKU is filed under by default. */
export const COST_COMPOSITE_CATEGORY = 'Meal pack';

/**
 * What one unit of a finished product can be. 'kg' is every SKU's default and
 * needs no weight; any other unit needs its net weight, which is what converts
 * between the per-unit figures people read and the per-kg figures the engine
 * runs on.
 */
export const COST_UNIT_LABELS = ['kg', 'pack', 'piece', 'portion', 'tray', 'box'] as const;

/** Costing's own copy of the size grades — NOT demand_planner.buckets. */
export interface CostSizeBucket {
  id: string;
  org_id: string;
  label: string;
  min_g: number;
  max_g: number;
  median_g: number;
  fcr: number;
  sort_order: number;
}

export interface CostAssumptionVersion {
  id: string;
  org_id: string;
  version_no: number;
  label: string;
  notes: string;
  is_current: boolean;
  effective_from: string;
  feed_cost_per_kg: number;
  clearing_cost_per_kg: number;
  fcr_reference: number;
  fx_rate: number;
  import_tax_pct_domestic: number;
  import_tax_pct_export: number;
  domestic_transport_lkr: number;
  domestic_cold_hold_lkr: number;
  export_freight_to_port_usd: number;
  export_cold_chain_usd: number;
  rack_margin_pct: number;
  fob_margin_pct: number;
  importer_clearing_pct: number;
  importer_markup_pct: number;
  distributor_markup_pct: number;
  container_fill_kg: number;
  air_lot_kg: number;
}

export interface CostOdcComponentRow {
  id: string;
  version_id: string;
  name: string;
  value: number;
  currency: CostCurrency;
  basis: CostOdcBasis;
  sort_order: number;
}

export interface CostDestinationRow {
  id: string;
  org_id: string;
  name: string;
  is_active: boolean;
  sort_order: number;
}

export interface CostDestinationRate {
  version_id: string;
  destination_id: string;
  sea_rate_per_20ft: number;
  air_rate_per_lot: number;
  /**
   * Import duty and levies as a fraction of FOB. Null means not entered, so no
   * DDP price is shown. Optional because a database that has not run the duty
   * migration returns rows without it.
   */
  duty_levy_pct?: number | null;
}

/**
 * The assumptions version a SKU is costed on (cost_sku_costed_versions). The
 * Cost Grid prices each SKU on its own row here rather than on whichever
 * version is current, so publishing new assumptions moves nothing until a
 * product is re-costed onto them.
 */
export interface CostSkuCostedVersion {
  sku_id: string;
  version_id: string;
  costed_at: string;
  costed_by: string | null;
}

export interface CostSkuRow {
  id: string;
  org_id: string;
  name: string;
  status: CostSkuStatus;
  category: string;
  sort_order: number;
  glaze_pct: number;
  base_yield: number;
  pct_fish: number;
  pct_marinade: number;
  marinade_usd_per_kg: number;
  process_usd_per_kg: number;
  packing_usd_per_kg: number;
  pack_size: string | null;
  raw_material_basis: CostRawMaterialBasis;
  /**
   * The non-fish input this SKU is built from, and what a kg of it costs in
   * each market. Read only when raw_material_basis is 'ingredient', where they
   * replace the whole-fish cost in the raw material line. Per kg of INPUT, so
   * base_yield divides them exactly as it divides the fish.
   */
  primary_input_name: string | null;
  primary_input_cost_lkr: number | null;
  primary_input_cost_usd: number | null;
  /**
   * What one unit of the finished product is, and what it weighs. Read for a
   * 'composite' SKU, whose sub-product list is per ONE unit; 'kg' (and no
   * weight) for everything else. Optional because a database that has not run
   * the composite migration returns rows without these columns at all.
   */
  unit_label?: string;
  unit_weight_g?: number | null;
  /** LKR per unit of finished product — the total of the sub-product list. */
  composite_cost_lkr?: number | null;
  /**
   * How many finished units one batch makes. A composite SKU's sub-products
   * and overheads are entered per batch and divided by this; 1 means they are
   * entered per unit. Optional for the same reason as the unit columns.
   */
  batch_units?: number;
  product_form: CostProductForm;
  market_scope: CostMarketScope;
  /**
   * The port this SKU is normally quoted to. Nothing up to FOB depends on it —
   * it sets the freight that turns FOB into CIF, and the trade ladder past
   * that. Null falls back to the first active destination.
   */
  default_destination_id: string | null;
  /**
   * The size grade this SKU is normally costed at. Unlike the port, this moves
   * the cost — it selects the FCR and the per-grade yield. Null is the flat
   * reference model.
   */
  default_bucket_id: string | null;
  /** Free text until a customer master exists. */
  customer: string;
  /**
   * How the selling price is arrived at. In 'target' mode the market_price_*
   * columns below ARE the target — one number, not two that can drift.
   */
  pricing_mode: CostPricingMode;
  market_price_lkr: number | null;
  market_price_usd: number | null;
  /**
   * Grams of marinade that the ingredient recipe's total cost is divided by.
   * Null means marinade_usd_per_kg was typed directly rather than built from
   * ingredients — which is the case for every SKU that has no marinade at all.
   */
  marinade_total_dose_g: number | null;
  override_rack_margin_pct: number | null;
  override_fob_margin_pct: number | null;
  override_transport_lkr: number | null;
  override_cold_hold_lkr: number | null;
  override_freight_to_port_usd: number | null;
  override_cold_chain_usd: number | null;
  /** Past FOB: null inherits the assumption version's value. */
  override_importer_clearing_pct: number | null;
  override_importer_markup_pct: number | null;
  override_distributor_markup_pct: number | null;
  /**
   * Null inherits the duty & levy % of the port costed to. Optional because a
   * database that has not run the override migration returns rows without it.
   */
  override_duty_levy_pct?: number | null;
  /** Null for the seeded workbook recipes — those are admin-maintained. */
  created_by: string | null;
  deleted_at: string | null;
}

export interface CostSkuBucketYield {
  sku_id: string;
  bucket_id: string;
  yield_pct: number;
}

/**
 * One ingredient in a SKU's marinade, priced in LKR.
 *
 * Fish never appears here: the engine already carries it as whole-fish cost ÷
 * yield, so pricing it again in the marinade would count it twice.
 */
export interface CostSkuMarinadeLine {
  id: string;
  sku_id: string;
  sort_order: number;
  ingredient: string;
  qty_g: number;
  price_lkr_per_kg: number;
}

/** An ingredient row as the SKU form posts it — no id yet, no SKU to belong to. */
export interface CostMarinadeLineInput {
  ingredient: string;
  qty_g: number;
  price_lkr_per_kg: number;
}

/**
 * The marinade chain, from ingredients to the USD figure the engine consumes.
 *
 * Total dose is a parameter rather than the sum of the doses: a batch loses
 * weight to cooking, so the marinade retained in the finished product weighs
 * less than what went in, and dividing by the input weight under-recovers.
 */
export function marinadeCostFromLines(
  lines: CostMarinadeLineInput[],
  totalDoseG: number,
  fxRate: number
): { totalLkr: number; lkrPerKg: number; usdPerKg: number } | null {
  const totalLkr = lines.reduce((sum, l) => sum + (l.qty_g * l.price_lkr_per_kg) / 1000, 0);
  if (!(totalDoseG > 0) || !(fxRate > 0)) return null;
  const lkrPerKg = (totalLkr / totalDoseG) * 1000;
  return { totalLkr, lkrPerKg, usdPerKg: lkrPerKg / fxRate };
}

/**
 * One sub-product of a composite SKU — the rice, the curry, the fish portion.
 *
 * `qty` is how much goes into ONE unit of the finished product, counted in
 * the sub-product's own `unit`; `price_lkr_per_unit` is what one of those
 * costs — the main thing: the rice itself. When `recipe_output_qty` is set
 * the sub-product also carries a list of other ingredients used for it (the
 * garlic and vegetables that go into the rice), whose cost is ADDED to it.
 */
export interface CostSkuComponent {
  id: string;
  sku_id: string;
  sort_order: number;
  name: string;
  qty: number;
  unit: string;
  price_lkr_per_unit: number;
  recipe_output_qty: number | null;
  /**
   * 'overhead' rows are flat LKR amounts per batch — labour, gas — stored as
   * qty 1 x price. Absent on a database that predates the column, where every
   * row is a component.
   */
  kind?: 'component' | 'overhead';
}

/** One ingredient behind a sub-product, priced in LKR like a marinade's. */
export interface CostSkuComponentIngredient {
  id: string;
  component_id: string;
  sort_order: number;
  ingredient: string;
  qty_g: number;
  price_lkr_per_kg: number;
}

/** A sub-product as the SKU form posts it — no ids yet. */
export interface CostComponentInput {
  name: string;
  qty: number;
  unit: string;
  price_lkr_per_unit: number;
  /**
   * The other ingredients used for this sub-product, on top of its own price,
   * and how many units of the FINISHED product that list covers (1 = the
   * quantities are per pack; 12 = one cooked batch does twelve packs). Null
   * when the sub-product is just its price.
   */
  recipe: { output_qty: number; lines: CostMarinadeLineInput[] } | null;
}

/**
 * What a sub-product's other ingredients add to ONE unit of the finished
 * product: their total, divided by how many finished units the list covers.
 *
 * The divisor is a count of finished units, not a weight: the natural way to
 * write the list down is either "what goes into one pack" (1) or "what one
 * cooked batch uses", which then does a dozen packs (12). Null when it is
 * missing or zero — a list that covers no packs cannot be shared out.
 */
export function componentIngredientsLkr(lines: CostMarinadeLineInput[], forUnits: number): number | null {
  if (!(forUnits > 0)) return null;
  const totalLkr = lines.reduce((sum, l) => sum + (l.qty_g * l.price_lkr_per_kg) / 1000, 0);
  return totalLkr / forUnits;
}

/** A flat cost per batch that belongs to no ingredient — labour, gas, transport. */
export interface CostOverheadInput {
  name: string;
  amount_lkr: number;
}

/**
 * What one sub-product costs in a BATCH: its own quantity at its own price,
 * PLUS the other ingredients used for it.
 *
 * The price is never replaced by the ingredient list. Rice is priced as rice;
 * the garlic and vegetables cooked into it are extra, on top.
 *
 * The sub-product's own `qty` is per batch. Its ingredient list says how many
 * finished units it covers, which need not be this batch: a gravy made 48 cups
 * at a time is charged to a batch of 12 packs as 12/48 of what it cost.
 */
export function componentBatchCostLkr(c: CostComponentInput, batchUnits = 1): number {
  const own = c.qty * c.price_lkr_per_unit;
  const extrasPerUnit = c.recipe ? (componentIngredientsLkr(c.recipe.lines, c.recipe.output_qty) ?? 0) : 0;
  return own + extrasPerUnit * batchUnits;
}

/** The same, per ONE finished unit. `batchUnits` must be positive. */
export function componentCostLkr(c: CostComponentInput, batchUnits = 1): number {
  return componentBatchCostLkr(c, batchUnits) / batchUnits;
}

/** One line of a composite's cost, for the batch and for one finished unit. */
export interface CompositeBreakdownLine {
  name: string;
  batchLkr: number;
  perUnitLkr: number;
}

/**
 * Where a composite's cost comes from: each sub-product and each overhead, for
 * the batch and per finished unit, with the totals they add up to.
 */
export interface CompositeBreakdown {
  batchUnits: number;
  components: CompositeBreakdownLine[];
  overheads: CompositeBreakdownLine[];
  componentsBatchLkr: number;
  overheadsBatchLkr: number;
  batchLkr: number;
  perUnitLkr: number;
}

/**
 * Cost a composite from its sub-products and overheads.
 *
 *   batch cost    = sum(sub-products) + sum(overheads)
 *   cost per unit = batch cost / batch_units
 *
 * Each line is kept as well as the totals, so a screen can show which part of
 * a pack's cost is the fish and which is the labour, and so the per-unit lines
 * provably add up to the per-unit total — no ingredient is counted twice.
 *
 * Null when the batch size is not a positive number: there is no honest
 * per-unit figure for a batch that makes nothing.
 */
export function compositeBreakdownLkr(
  components: CostComponentInput[],
  batchUnits = 1,
  overheads: CostOverheadInput[] = []
): CompositeBreakdown | null {
  if (!(batchUnits > 0) || !Number.isFinite(batchUnits)) return null;
  const line = (name: string, batchLkr: number): CompositeBreakdownLine => ({
    name,
    batchLkr,
    perUnitLkr: batchLkr / batchUnits,
  });
  const c = components.map((x) => line(x.name, componentBatchCostLkr(x, batchUnits)));
  const o = overheads.map((x) => line(x.name, x.amount_lkr));
  const componentsBatchLkr = c.reduce((s, x) => s + x.batchLkr, 0);
  const overheadsBatchLkr = o.reduce((s, x) => s + x.batchLkr, 0);
  const batchLkr = componentsBatchLkr + overheadsBatchLkr;
  return {
    batchUnits,
    components: c,
    overheads: o,
    componentsBatchLkr,
    overheadsBatchLkr,
    batchLkr,
    perUnitLkr: batchLkr / batchUnits,
  };
}

/**
 * LKR per ONE unit of finished product: every sub-product, its ingredients,
 * and the batch's overheads. Null when the batch size is unusable.
 */
export function compositeCostLkr(
  components: CostComponentInput[],
  batchUnits = 1,
  overheads: CostOverheadInput[] = []
): number | null {
  return compositeBreakdownLkr(components, batchUnits, overheads)?.perUnitLkr ?? null;
}

/**
 * Kilograms in one unit of the finished product, or null when it can't be
 * known: a unit other than kg with no weight recorded. 1 for kg — including
 * for every row from a database that predates the unit columns.
 */
export function costUnitKg(unitLabel: string | null | undefined, unitWeightG: number | null | undefined): number | null {
  if (!unitLabel || unitLabel === 'kg') return 1;
  return unitWeightG != null && unitWeightG > 0 ? unitWeightG / 1000 : null;
}

/**
 * The sub-product total re-expressed per KG of finished product, which is what
 * the engine costs on. Null when there is no total or no usable unit weight.
 */
export function compositeLkrPerKg(
  costPerUnitLkr: number | null | undefined,
  unitLabel: string | null | undefined,
  unitWeightG: number | null | undefined
): number | null {
  if (costPerUnitLkr == null) return null;
  const kg = costUnitKg(unitLabel, unitWeightG);
  return kg == null ? null : costPerUnitLkr / kg;
}

export interface CostCosting {
  id: string;
  org_id: string;
  name: string;
  notes: string;
  market: CostMarket;
  version_id: string;
  /** Fields this costing deviates from the official set on. */
  assumption_overrides: Record<string, number>;
  bucket_id: string | null;
  destination_mode: CostDestMode;
  visibility: CostVisibility;
  created_at: string;
  created_by: string;
  deleted_at: string | null;
}

export interface CostCostingDestination {
  costing_id: string;
  destination_id: string;
  destination_name: string;
  is_primary: boolean;
  sort_order: number;
}

export interface CostCostingLine {
  id: string;
  costing_id: string;
  sku_id: string | null;
  sku_name: string;
  destination_id: string | null;
  destination_name: string | null;
  state: CostProductState;
  currency: CostCurrency;
  final_cost: number;
  selling_price: number | null;
  contribution_per_kg: number | null;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  sort_order: number;
}

/** Human labels for the shipping/pack states. */
export const COST_STATE_LABEL: Record<CostProductState, string> = {
  unglazed: 'No glaze',
  glazed: 'With glaze',
  frozen_plain: 'Frozen · no glaze',
  frozen_glazed: 'Frozen · glazed',
  fresh: 'Fresh (air)',
};
