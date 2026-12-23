-- Hybrid social feed algorithm: point events, staged distribution, exposure
-- tracking, negative feedback, post topics and read-side SQL helpers.
-- Additive only: existing tables keep their data and shape (posts gains one nullable column).

begin;

-- 0. Topic on posts (used by interest matching). Nullable and additive.
alter table public.posts add column if not exists topic text;
alter table public.posts drop constraint if exists posts_topic_length_check;
alter table public.posts add constraint posts_topic_length_check
  check (topic is null or char_length(topic) <= 40);

-- 1. Point events. One reward per (post, actor, event type). Rows are kept for
--    audit/analytics even after their points decay to zero.
create table if not exists public.feed_point_events (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  event_type text not null check (event_type in ('post_created', 'like', 'comment', 'repost')),
  original_points numeric not null check (original_points > 0),
  created_at timestamptz not null default now(),
  validity_minutes integer not null default 60 check (validity_minutes > 0),
  validation_status text not null default 'valid' check (validation_status in ('valid', 'invalidated')),
  source_id uuid,
  constraint feed_point_events_unique_actor_event unique (post_id, user_id, event_type)
);

create index if not exists idx_feed_point_events_post
  on public.feed_point_events (post_id, validation_status, event_type);
create index if not exists idx_feed_point_events_created_at
  on public.feed_point_events (created_at desc);

-- 2. Initial distribution targets. A recipient is never targeted twice for the same post.
create table if not exists public.feed_distributions (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.posts(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  stage smallint not null check (stage between 1 and 3),
  distributed_at timestamptz not null default now(),
  delivery_status text not null default 'delivered' check (delivery_status in ('delivered', 'failed')),
  constraint feed_distributions_unique_recipient unique (post_id, recipient_id)
);

create index if not exists idx_feed_distributions_recipient
  on public.feed_distributions (recipient_id, distributed_at desc);
create index if not exists idx_feed_distributions_post
  on public.feed_distributions (post_id, stage);
create index if not exists idx_feed_distributions_distributed_at
  on public.feed_distributions (distributed_at desc);

-- 3. Exposures: one row per viewer/post/day (daily unique impression).
create table if not exists public.feed_exposures (
  id bigint generated always as identity primary key,
  post_id uuid not null references public.posts(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('following', 'discovery', 'chronological')),
  exposed_on date not null default ((now() at time zone 'utc')::date),
  exposed_at timestamptz not null default now(),
  constraint feed_exposures_unique_viewer_day unique (post_id, viewer_id, exposed_on)
);

create index if not exists idx_feed_exposures_viewer
  on public.feed_exposures (viewer_id, exposed_on desc);
create index if not exists idx_feed_exposures_post
  on public.feed_exposures (post_id);

-- 4. Negative feedback tables.
create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index if not exists idx_user_blocks_blocked on public.user_blocks (blocked_id);

create table if not exists public.post_hides (
  user_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create table if not exists public.post_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  reason text not null default 'other' check (char_length(reason) <= 200),
  status text not null default 'open' check (status in ('open', 'dismissed', 'actioned')),
  created_at timestamptz not null default now(),
  constraint post_reports_unique_reporter unique (reporter_id, post_id)
);

create index if not exists idx_post_reports_post_status on public.post_reports (post_id, status);

-- 5. Read-side helpers ------------------------------------------------------

-- Active (decayed) points and viewer-specific signals for a batch of posts.
create or replace function public.feed_post_signals(
  p_post_ids uuid[],
  p_viewer uuid default null,
  p_now timestamptz default now()
)
returns table (
  post_id uuid,
  active_boost_points numeric,
  active_engagement_points numeric,
  recent_engagement_points numeric,
  unique_likes integer,
  unique_commenters integer,
  unique_reposters integer,
  last_engagement_at timestamptz,
  total_distributed integer,
  distributed_to_viewer boolean,
  viewer_hidden boolean,
  viewer_exposures integer,
  open_reports integer
)
language sql
stable
set search_path = ''
as $$
  with ids as (
    select distinct unnest(coalesce(p_post_ids, array[]::uuid[])) as post_id
  ),
  valid_events as (
    select
      e.post_id,
      e.event_type,
      e.created_at,
      e.original_points * least(
        1::numeric,
        greatest(0::numeric, 1 - (extract(epoch from (p_now - e.created_at)) / 60.0 / e.validity_minutes))
      ) as remaining_points
    from public.feed_point_events e
    where e.post_id in (select post_id from ids)
      and e.validation_status = 'valid'
  ),
  point_totals as (
    select
      v.post_id,
      coalesce(sum(case when v.event_type = 'post_created' then v.remaining_points else 0 end), 0) as active_boost_points,
      coalesce(sum(case when v.event_type <> 'post_created' then v.remaining_points else 0 end), 0) as active_engagement_points,
      coalesce(sum(case when v.event_type <> 'post_created' and v.created_at > p_now - interval '15 minutes' then v.remaining_points else 0 end), 0) as recent_engagement_points,
      (count(*) filter (where v.event_type = 'like'))::integer as unique_likes,
      (count(*) filter (where v.event_type = 'comment'))::integer as unique_commenters,
      (count(*) filter (where v.event_type = 'repost'))::integer as unique_reposters,
      max(v.created_at) filter (where v.event_type <> 'post_created') as last_engagement_at
    from valid_events v
    group by v.post_id
  ),
  distribution_totals as (
    select d.post_id, count(*)::integer as total_distributed
    from public.feed_distributions d
    where d.post_id in (select post_id from ids)
    group by d.post_id
  ),
  viewer_distributions as (
    select distinct d.post_id
    from public.feed_distributions d
    where p_viewer is not null
      and d.recipient_id = p_viewer
      and d.post_id in (select post_id from ids)
  ),
  viewer_hidden_posts as (
    select distinct h.post_id
    from public.post_hides h
    where p_viewer is not null
      and h.user_id = p_viewer
      and h.post_id in (select post_id from ids)
  ),
  viewer_exposure_counts as (
    select x.post_id, count(*)::integer as exposure_count
    from public.feed_exposures x
    where p_viewer is not null
      and x.viewer_id = p_viewer
      and x.post_id in (select post_id from ids)
      and x.exposed_on >= ((p_now at time zone 'utc')::date - 30)
    group by x.post_id
  ),
  report_counts as (
    select r.post_id, count(*)::integer as open_reports
    from public.post_reports r
    where r.status = 'open'
      and r.post_id in (select post_id from ids)
    group by r.post_id
  )
  select
    ids.post_id,
    round(coalesce(pt.active_boost_points, 0), 4) as active_boost_points,
    round(coalesce(pt.active_engagement_points, 0), 4) as active_engagement_points,
    round(coalesce(pt.recent_engagement_points, 0), 4) as recent_engagement_points,
    coalesce(pt.unique_likes, 0) as unique_likes,
    coalesce(pt.unique_commenters, 0) as unique_commenters,
    coalesce(pt.unique_reposters, 0) as unique_reposters,
    pt.last_engagement_at,
    coalesce(dt.total_distributed, 0) as total_distributed,
    (vd.post_id is not null) as distributed_to_viewer,
    (vh.post_id is not null) as viewer_hidden,
    coalesce(vec.exposure_count, 0) as viewer_exposures,
    coalesce(rc.open_reports, 0) as open_reports
  from ids
  left join point_totals pt on pt.post_id = ids.post_id
  left join distribution_totals dt on dt.post_id = ids.post_id
  left join viewer_distributions vd on vd.post_id = ids.post_id
  left join viewer_hidden_posts vh on vh.post_id = ids.post_id
  left join viewer_exposure_counts vec on vec.post_id = ids.post_id
  left join report_counts rc on rc.post_id = ids.post_id;
$$;

-- Weighted, recency-decayed interest signals. topic is null for author affinity rows
-- and author_id is null for topic affinity rows.
create or replace function public.feed_user_interest_signals(
  p_viewer uuid,
  p_now timestamptz default now()
)
returns table (
  author_id uuid,
  topic text,
  weight numeric
)
language sql
stable
set search_path = ''
as $$
  with events as (
    select p.author_id, p.topic, 1.0::numeric as base, l.created_at
    from public.likes l
    join public.posts p on p.id = l.post_id
    where l.profile_id = p_viewer
      and l.post_id is not null
      and l.created_at > p_now - interval '180 days'

    union all

    select p.author_id, p.topic, 2.0::numeric as base, c.created_at
    from public.comments c
    join public.posts p on p.id = c.post_id
    where c.author_id = p_viewer
      and c.is_deleted = false
      and c.created_at > p_now - interval '180 days'

    union all

    select p.author_id, p.topic, 3.0::numeric as base, r.created_at
    from public.reposts r
    join public.posts p on p.id = r.post_id
    where r.user_id = p_viewer
      and r.created_at > p_now - interval '180 days'
  ),
  decayed as (
    select
      author_id,
      topic,
      base * power(0.5, extract(epoch from (p_now - created_at)) / 2592000.0) as weight
    from events
    where author_id is not null
      and author_id <> p_viewer
  )
  select author_id, null::text as topic, round(sum(weight), 4) as weight
  from decayed
  group by author_id
  union all
  select null::uuid as author_id, topic, round(sum(weight), 4) as weight
  from decayed
  where topic is not null
  group by topic;
$$;

-- Distribution progress used by the staged initial distribution job.
create or replace function public.feed_distribution_summary(
  p_post_ids uuid[]
)
returns table (
  post_id uuid,
  total_distributed integer,
  max_stage smallint,
  last_distributed_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select
    ids.post_id,
    count(d.id)::integer as total_distributed,
    coalesce(max(d.stage), 0)::smallint as max_stage,
    max(d.distributed_at) as last_distributed_at
  from (
    select distinct unnest(coalesce(p_post_ids, array[]::uuid[])) as post_id
  ) ids
  left join public.feed_distributions d on d.post_id = ids.post_id
  group by ids.post_id;
$$;

-- Per-recipient distribution load used to spread initial distribution fairly.
create or replace function public.feed_recipient_loads(
  p_since timestamptz
)
returns table (
  recipient_id uuid,
  distribution_count integer
)
language sql
stable
set search_path = ''
as $$
  select d.recipient_id, count(*)::integer as distribution_count
  from public.feed_distributions d
  where d.distributed_at >= p_since
  group by d.recipient_id;
$$;

-- 6. Access control: these tables are server-owned. Only service_role may touch them.
alter table public.feed_point_events enable row level security;
alter table public.feed_distributions enable row level security;
alter table public.feed_exposures enable row level security;
alter table public.user_blocks enable row level security;
alter table public.post_hides enable row level security;
alter table public.post_reports enable row level security;

revoke all on public.feed_point_events, public.feed_distributions, public.feed_exposures,
  public.user_blocks, public.post_hides, public.post_reports from anon, authenticated;

grant select, insert, update, delete on public.feed_point_events, public.feed_distributions,
  public.feed_exposures, public.user_blocks, public.post_hides, public.post_reports to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke execute on function public.feed_post_signals(uuid[], uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.feed_user_interest_signals(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.feed_distribution_summary(uuid[]) from public, anon, authenticated;
revoke execute on function public.feed_recipient_loads(timestamptz) from public, anon, authenticated;
grant execute on function public.feed_post_signals(uuid[], uuid, timestamptz) to service_role;
grant execute on function public.feed_user_interest_signals(uuid, timestamptz) to service_role;
grant execute on function public.feed_distribution_summary(uuid[]) to service_role;
grant execute on function public.feed_recipient_loads(timestamptz) to service_role;

-- 7. Backfill for existing content (idempotent, additive: nothing is modified or deleted).

-- Initial 100-point boost event for every existing post. Older events are already
-- expired by the decay formula and therefore contribute zero active points.
insert into public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes, source_id)
select p.id, coalesce(p.author_id, p.user_id), 'post_created', 100, p.created_at, 60, p.id
from public.posts p
where coalesce(p.author_id, p.user_id) is not null
on conflict (post_id, user_id, event_type) do nothing;

-- Existing likes / comments / reposts become auditable point events. They are only
-- active if they happened within the last hour.
insert into public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes, source_id)
select l.post_id, l.profile_id, 'like', 1, l.created_at, 60, l.id
from public.likes l
join public.posts p on p.id = l.post_id
where l.post_id is not null
  and l.profile_id <> coalesce(p.author_id, p.user_id)
on conflict (post_id, user_id, event_type) do nothing;

insert into public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes, source_id)
select c.post_id, c.author_id, 'comment', 2, c.created_at, 60, c.id
from public.comments c
join public.posts p on p.id = c.post_id
where c.is_deleted = false
  and c.author_id <> coalesce(p.author_id, p.user_id)
order by c.created_at asc
on conflict (post_id, user_id, event_type) do nothing;

insert into public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes, source_id)
select r.post_id, r.user_id, 'repost', 3, r.created_at, 60, r.id
from public.reposts r
join public.posts p on p.id = r.post_id
where r.user_id <> coalesce(p.author_id, p.user_id)
order by r.created_at asc
on conflict (post_id, user_id, event_type) do nothing;

-- Existing posts were already visible to every eligible profile before the algorithm
-- existed; record that historical reach as stage 1-3 distribution targets.
insert into public.feed_distributions (post_id, recipient_id, stage, distributed_at)
select
  ranked.post_id,
  ranked.recipient_id,
  case when ranked.rn <= 20 then 1 when ranked.rn <= 50 then 2 else 3 end,
  ranked.created_at
from (
  select
    p.id as post_id,
    pr.id as recipient_id,
    p.created_at,
    row_number() over (partition by p.id order by md5(p.id::text || pr.id::text)) as rn
  from public.posts p
  join public.profiles ap on ap.id = coalesce(p.author_id, p.user_id)
  join public.profiles pr on pr.id <> ap.id
  where p.is_archived = false
    and (
      ap.is_public = true
      or exists (
        select 1 from public.follows f
        where f.follower_id = pr.id and f.following_id = ap.id
      )
    )
) ranked
where ranked.rn <= 100
on conflict (post_id, recipient_id) do nothing;

commit;
