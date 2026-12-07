-- Dagsrapporten: ett mejl på vardagsmorgnar om vilka källor som hämtats och hur många nya företag de gav. Påslagen för alla,
-- går att stänga av i Inställningar. last_report_at är hur långt personens senaste rapport räckte.
alter table public.member_prefs
  add column if not exists daily_report boolean not null default true,
  add column if not exists last_report_at timestamptz;
