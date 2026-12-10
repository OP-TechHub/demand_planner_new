'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The customer picker and "Hide zero rows" tick box shared by the output
 * grids' filter bars (60 Months, Revenue & Cost, Order Book), so the three
 * pages look and behave the same.
 */

/**
 * Multi-select over customers: tick any number of them, type to narrow the
 * list. Nothing ticked means every customer, which is also where unticking
 * the last one lands. The list stays open while ticking; Esc or an outside
 * click closes it.
 */
export function CustomerSelect({
  customers,
  value,
  onChange,
}: {
  customers: string[];
  /** The ticked customers; empty means all. */
  value: string[];
  onChange: (customers: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) { setOpen(false); setQuery(''); }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  // A ticked customer the current filters no longer offer still counts as
  // ticked, so it comes back when those filters are relaxed.
  const chosen = new Set(value);
  const all = value.length === 0;
  const q = query.trim().toLowerCase();
  const matches = q ? customers.filter((c) => c.toLowerCase().includes(q)) : customers;

  const toggle = (c: string) => onChange(chosen.has(c) ? value.filter((x) => x !== c) : [...value, c]);
  // Adds the search results to whatever is already ticked.
  const addAllMatching = () => onChange([...value, ...matches.filter((c) => !chosen.has(c))]);
  const clear = () => onChange([]);

  const summary = all ? 'All customers' : value.length === 1 ? value[0]! : `${value.length} customers`;

  return (
    <div ref={wrapRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); setQuery(''); }}
        aria-expanded={open}
        aria-label="Customers"
        className={cn(
          'inline-flex max-w-[14rem] items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-sm transition-colors hover:bg-muted',
          !all && 'border-primary/40 text-primary'
        )}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {!all && (
        <button
          type="button"
          onClick={clear}
          aria-label="Show all customers"
          className="ml-1 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-72 rounded-md border bg-card shadow-lg">
          <div className="relative border-b p-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); setQuery(''); } }}
              placeholder="Search customers…"
              aria-label="Search customers"
              className="w-full rounded-md border border-border bg-card py-1.5 pl-7 pr-2 text-sm outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
          <div className="flex items-center justify-between border-b px-3 py-1.5 text-xs">
            <span className="text-muted-foreground">
              {all ? `${customers.length} customers` : `${value.length} of ${customers.length} ticked`}
            </span>
            <span className="flex gap-3">
              {q && matches.length > 0 && (
                <button type="button" onClick={addAllMatching} className="font-medium text-primary hover:underline">
                  Add these {matches.length}
                </button>
              )}
              <button
                type="button"
                onClick={clear}
                disabled={all}
                className="font-medium text-muted-foreground hover:text-foreground disabled:opacity-40"
              >
                Show all
              </button>
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {matches.length === 0 ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">No customer matches “{query}”.</div>
            ) : (
              matches.map((c) => {
                const on = chosen.has(c);
                return (
                  <button
                    type="button"
                    key={c}
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(c)}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted"
                  >
                    <span
                      className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                        on ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                      )}
                    >
                      {on && <Check className="h-3 w-3" />}
                    </span>
                    <span className="truncate">{c}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Export subtitle text for a customer selection ('' when it is every customer). */
export function customerSubtitle(customers: string[]): string {
  if (customers.length === 0) return '';
  return customers.length <= 3 ? customers.join(', ') : `${customers.length} customers`;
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
