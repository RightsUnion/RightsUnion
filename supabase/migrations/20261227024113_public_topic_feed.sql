-- Use the same visibility filter as the topic page and its partial index.
-- Keep supporter records out of the feed, including when the total exceeds 30.
create or replace view public.ru_topic_feed with (security_invoker = true) as
select t.id,
       t.data - array['owner','draft','lastReview','version','blocks'] as data,
       coalesce(s.total, 0) as supporter_count
from public.ru_records t
left join (
  select topic, count(*) as total
  from public.ru_records
  where kind = 'support' and data->>'visible' = 'true'
  group by topic
) s on s.topic = t.id
where t.kind = 'topic' and t.state = 'approved';

revoke all on public.ru_topic_feed from public, anon, authenticated, service_role;
grant select on public.ru_topic_feed to service_role;
