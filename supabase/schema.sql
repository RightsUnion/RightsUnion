create table if not exists public.ru_records (
 id text primary key, kind text not null, topic text not null, state text,
 data jsonb not null, added timestamptz not null default now()
);
create index if not exists ru_lookup on public.ru_records(kind,topic,state,added desc);
alter table public.ru_records enable row level security;
revoke all on public.ru_records from public, anon, authenticated;
grant select,insert,update,delete on public.ru_records to service_role;
create table if not exists public.ru_limits (
 slot text primary key, hits integer not null, created timestamptz not null default now()
);
alter table public.ru_limits enable row level security;
revoke all on public.ru_limits from public,anon,authenticated;
grant select,insert,update,delete on public.ru_limits to service_role;
create or replace function public.ru_limit(bucket text, quota integer) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare total int;
begin
 delete from public.ru_limits where created < now() - interval '5 minutes';
 insert into public.ru_limits(slot,hits) values (bucket,1)
 on conflict(slot) do update set hits=public.ru_limits.hits+1 returning hits into total;
 return total <= quota;
end $$;
revoke execute on function public.ru_limit(text,integer) from public,anon,authenticated;
grant execute on function public.ru_limit(text,integer) to service_role;
