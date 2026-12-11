-- Företag som lämnats ut till en ansluten AI-app räknas för sig ('agent'), så att de inte tar av gränsen i webbappen.
alter table access_log drop constraint access_log_kind_check;
alter table access_log add constraint access_log_kind_check check (kind in ('view', 'search', 'list', 'agent'));
