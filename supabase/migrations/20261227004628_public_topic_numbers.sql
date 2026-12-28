-- Allocate a stable number only on first approval. Private records keep UUIDs.
create sequence if not exists public.ru_topic_numbers as integer start with 1;
revoke all on sequence public.ru_topic_numbers from public, anon, authenticated;
grant usage on sequence public.ru_topic_numbers to service_role;

create or replace function public.ru_assign_topic_number() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.data->>'eventNo' is not null then
    new.data := jsonb_set(new.data, '{eventNo}', old.data->'eventNo');
  elsif new.state = 'approved' then
    new.data := jsonb_set(new.data, '{eventNo}', to_jsonb(nextval('public.ru_topic_numbers'::regclass)));
  else
    new.data := new.data - 'eventNo';
  end if;
  return new;
end $$;
revoke all on function public.ru_assign_topic_number() from public, anon, authenticated;
grant execute on function public.ru_assign_topic_number() to service_role;

create or replace trigger ru_assign_topic_number
before insert or update on public.ru_records
for each row when (new.kind = 'topic')
execute function public.ru_assign_topic_number();

create unique index if not exists ru_topic_number_unique
on public.ru_records ((data->>'eventNo')) where kind = 'topic';
create index if not exists ru_tip_edit_lookup
on public.ru_records (topic, (data->>'editHash')) where kind = 'tip';
create index if not exists ru_support_priority
on public.ru_records (topic, (data->'priority') desc nulls last, added desc, id)
where kind = 'support' and data->>'visible' = 'true';

-- Backfill published topics once, in first-created order, without touching drafts.
do $$
declare item record;
begin
  for item in select id from public.ru_records
    where kind='topic' and state='approved' and data->>'eventNo' is null
    order by added,id
  loop
    update public.ru_records set data=data
      where kind='topic' and id=item.id and state='approved' and data->>'eventNo' is null;
  end loop;
end $$;
