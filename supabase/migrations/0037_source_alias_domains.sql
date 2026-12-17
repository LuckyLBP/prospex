-- En byrå kan ha fler adresser (Easypartner finns på både easypartner.se och easypartneradvago.se). En sökning på en
-- av dem ska hitta samma källa i stället för att skapa en ny.
alter table public.suppliers add column if not exists alias_domains text[] not null default '{}';
