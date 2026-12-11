-- API för externa system (först Ringello, AI-säljaren): nycklar per bolag och kvittens av rapporterade samtal.
-- Bara servern skriver och läser (RLS utan policy).
create table if not exists public.api_keys (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  name         text not null check (name ~ '^[^@]{1,60}$'),   -- står som "vem" i samtalsloggen, därför aldrig en e-postadress
  key_hash     text not null unique,                          -- sha256; nyckeln själv sparas aldrig
  key_prefix   text not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists api_keys_org_idx on public.api_keys (org_id);
alter table public.api_keys enable row level security;

-- Ett rapporterat samtal tas bara emot en gång, även om det skickas om.
create table if not exists public.api_outcomes (
  org_id      uuid not null references public.organizations(id) on delete cascade,
  external_id text not null,
  received_at timestamptz not null default now(),
  primary key (org_id, external_id)
);
alter table public.api_outcomes enable row level security;
