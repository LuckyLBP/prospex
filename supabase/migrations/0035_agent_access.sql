-- MCP för medlemmar: en admin öppnar det per bolag.
alter table organizations add column if not exists agent_access boolean not null default false;

-- En ansluten AI-app får en riktig Supabase-token (med client_id). Den ska bara gå att använda mot vårt MCP, aldrig
-- direkt mot databasens API, där reglerna annars hade gett appen allt användaren själv får göra.
do $$
declare t text;
begin
  for t in select distinct tablename from pg_policies where schemaname = 'public' loop
    execute format('drop policy if exists no_app_tokens on public.%I', t);
    execute format(
      'create policy no_app_tokens on public.%I as restrictive for all to authenticated using ((auth.jwt() ->> ''client_id'') is null) with check ((auth.jwt() ->> ''client_id'') is null)', t);
  end loop;
end $$;
