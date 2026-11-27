-- Store the latest platform-manager question and applicant reply for a pending
-- organisation registration. Access is mediated by the hybrid-session API.
begin;

create table if not exists public.organisation_request_followups (
  request_id uuid primary key
    references public.organisation_requests(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 3000),
  response text check (response is null or char_length(response) between 1 and 3000),
  response_token_hash text,
  token_expires_at timestamptz,
  asked_at timestamptz not null default now(),
  responded_at timestamptz
);

alter table public.organisation_request_followups enable row level security;
revoke all on public.organisation_request_followups from anon, authenticated;

create or replace function public.loris_submit_organisation_request_response(
  p_token_hash text,
  p_response text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request_id uuid;
  v_status text;
begin
  select f.request_id into v_request_id
  from public.organisation_request_followups f
  where f.response_token_hash = p_token_hash
    and f.token_expires_at > now()
  for update;

  if v_request_id is null then
    return false;
  end if;

  select r.status into v_status
  from public.organisation_requests r
  where r.id = v_request_id
  for update;

  if v_status is distinct from 'pending' then
    return false;
  end if;

  update public.organisation_request_followups
  set response = p_response,
      responded_at = now(),
      response_token_hash = null,
      token_expires_at = null
  where request_id = v_request_id
    and response_token_hash = p_token_hash;

  return found;
end;
$$;

revoke all on function public.loris_submit_organisation_request_response(text, text) from public, anon, authenticated;
grant execute on function public.loris_submit_organisation_request_response(text, text) to service_role;

commit;
