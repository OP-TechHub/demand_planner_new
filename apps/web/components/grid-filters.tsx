'use client';

import { cn } from '@/lib/utils';

/**
 * The customer dropdown and "Hide zero rows" tick box shared by the output
 * grids' filter bars (60 Months, Revenue & Cost, Order Book), so the three
 * pages look and behave the same.
 */

export function CustomerSelect({
  customers,
  value,
  onChange,
}: {
  customers: string[];
  /** '' means all customers. */
  value: string;
  onChange: (customer: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Customer"
      className={cn(
        'max-w-[14rem] rounded-md border border-border bg-card px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-primary',
        value && 'border-primary/40 text-primary'
      )}
    >
      <option value="">All customers</option>
      {customers.map((c) => <option key={c} value={c}>{c}</option>)}
    </select>
  );
}

export function HideZeroToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label
      className="inline-flex cursor-pointer select-none items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      title="Hide rows that are zero in every month on screen"
    >
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5"
      />
      Hide zero rows
    </label>
  );
}
