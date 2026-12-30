-- ============================================================================
-- Harvest Plan — Request Plan: one unique cell rule, with or without a size
--
-- WHY
--   The page saves the monthly request with an upsert on (plan_id, month_index,
--   bucket_id). The only unique indexes over those columns were partial (one for
--   sized rows, one for sizeless), and ON CONFLICT cannot infer a partial index
--   without repeating its predicate, which the API has no way to send.
--
--   A monthly figure with no size is also a normal entry now, not only history:
--   the plant plans the year as month totals and states sizes when it knows them.
--
-- WHAT CHANGES
--   One NULLS NOT DISTINCT constraint replaces both indexes, as on
--   harvest_request_daily and harvest_actual. It enforces exactly what the pair
--   did, so no existing row can violate it and none is rewritten.
-- ============================================================================

set search_path = demand_planner, public;

alter table demand_planner.harvest_request
  drop constraint if exists harvest_request_unique_cell;
alter table demand_planner.harvest_request
  add constraint harvest_request_unique_cell unique nulls not distinct (plan_id, month_index, bucket_id);

drop index if exists demand_planner.harvest_request_bucket_unique;
drop index if exists demand_planner.harvest_request_sizeless_unique;

comment on column demand_planner.harvest_request.bucket_id is
  'Size bucket this request is for. NULL is the month''s planned total with no size stated.';

-- --- verify ----------------------------------------------------------------
do $verify$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'demand_planner.harvest_request'::regclass
       and conname = 'harvest_request_unique_cell'
  ) then
    raise exception 'harvest_request is missing its unique cell constraint';
  end if;
end
$verify$;
