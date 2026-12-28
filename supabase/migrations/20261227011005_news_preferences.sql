-- No topic is enrolled on installation. Only the owner setting an approved
-- topic to review/publish enables the site's feed checks.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema if not exists ru_private;
revoke all on schema ru_private from public, anon, authenticated;

create index if not exists ru_watch_due on public.ru_records ((data->>'nextAt'))
where kind='newsWatch' and data->>'mode' in ('review','publish');

-- A revision token authorizes just one due check and is replaced when claimed.
-- No project credentials or search terms appear in job definitions.
create or replace function ru_private.dispatch_news() returns void
language plpgsql security invoker set search_path='' as $$
declare w record;
begin
  for w in
    select r.topic,r.state from public.ru_records r
    join public.ru_records t on t.kind='topic' and t.id=r.topic and t.state='approved'
    where r.kind='newsWatch' and r.data->>'mode' in ('review','publish')
      and (r.data->>'nextAt')::timestamptz <= now()
      and coalesce((r.data->>'lockedUntil')::timestamptz,'-infinity'::timestamptz) <= now()
    order by r.data->>'nextAt',r.id limit 20
  loop
    perform net.http_post(
      url := 'https://bmywhcqqjhjqfcxcsjgs.supabase.co/functions/v1/topics',
      headers := jsonb_build_object('Content-Type','application/json','X-RU-Watch',w.state),
      body := jsonb_build_object('action','newsTick','id',w.topic),
      timeout_milliseconds := 50000);
  end loop;
end $$;
revoke all on function ru_private.dispatch_news() from public, anon, authenticated;

-- Only a change to the owner's selected mode can add or remove the shared job.
-- This private trigger runs as the schema owner to keep cron privileges off the API.
create or replace function ru_private.sync_news_preference() returns trigger
language plpgsql security definer set search_path='' as $$
declare job_name constant text := 'rightsunion-opt-in-news'; existing_job bigint;
begin
  if tg_op='UPDATE' and old.data->>'mode' is not distinct from new.data->>'mode' then return new; end if;
  if tg_op='DELETE' and old.kind<>'newsWatch' then return old; end if;
  perform pg_catalog.pg_advisory_xact_lock(87281,1092);
  select jobid into existing_job from cron.job where jobname=job_name and username=current_user;
  if exists(select 1 from public.ru_records where kind='newsWatch' and data->>'mode' in ('review','publish')) then
    if existing_job is null then
      perform cron.schedule(job_name,'*/5 * * * *','select ru_private.dispatch_news()');
    end if;
  elsif existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;
  return null;
end $$;
revoke all on function ru_private.sync_news_preference() from public, anon, authenticated;

create or replace trigger ru_news_opt_in after insert or update of data on public.ru_records
for each row when (new.kind='newsWatch') execute function ru_private.sync_news_preference();
create or replace trigger ru_news_opt_out after delete on public.ru_records
for each row when (old.kind='newsWatch') execute function ru_private.sync_news_preference();
