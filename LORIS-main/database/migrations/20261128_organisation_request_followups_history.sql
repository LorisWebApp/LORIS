-- Keep each additional-information question and reply as a separate history row.
-- Existing rows (the latest saved exchange per request) remain intact.
begin;

alter table public.organisation_request_followups
  add column if not exists id uuid;

update public.organisation_request_followups
set id = gen_random_uuid()
where id is null;

alter table public.organisation_request_followups
  alter column id set default gen_random_uuid(),
  alter column id set not null;

alter table public.organisation_request_followups
  drop constraint if exists organisation_request_followups_pkey;

alter table public.organisation_request_followups
  add constraint organisation_request_followups_pkey primary key (id);

create index if not exists organisation_request_followups_request_asked_idx
  on public.organisation_request_followups (request_id, asked_at);

create unique index if not exists organisation_request_followups_response_token_idx
  on public.organisation_request_followups (response_token_hash)
  where response_token_hash is not null;

commit;
