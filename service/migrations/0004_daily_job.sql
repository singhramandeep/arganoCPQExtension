-- Supabase has pg_cron. At 02:17 UTC, when few people work.
create extension if not exists pg_cron;
select cron.schedule('access-clean-up', '17 2 * * *', 'select access.clean_up()');
