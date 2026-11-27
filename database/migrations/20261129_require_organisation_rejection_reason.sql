-- Require a saved explanation for new rejected organisation requests.
-- NOT VALID preserves existing rejected rows that predate this requirement;
-- PostgreSQL enforces the check for new inserts and updates.
begin;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'organisation_requests_rejection_reason_check'
      and conrelid = 'public.organisation_requests'::regclass
  ) then
    alter table public.organisation_requests
      add constraint organisation_requests_rejection_reason_check
      check (
        status <> 'rejected'
        or nullif(btrim(review_notes), '') is not null
      ) not valid;
  end if;
end
$$;

commit;
