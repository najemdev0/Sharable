-- Database-level verification for the hybrid feed algorithm.
-- Runs inside a DO block that always raises at the end, so every test row is
-- rolled back and no production data is left behind. If any assertion fails,
-- the block aborts with an error naming the failed check.
--
-- Run with the Supabase SQL tool: copy the whole DO block into one query.

DO $$
DECLARE
  v_author uuid;
  v_user_a uuid;
  v_user_b uuid;
  v_user_c uuid;
  v_user_d uuid;
  v_post uuid := gen_random_uuid();
  v_sig record;
  v_interest record;
  v_stage integer := 0;
  v_dup boolean := false;
  v_summary record;
  v_passed text := '';
BEGIN
  SELECT id INTO v_author FROM public.profiles ORDER BY created_at ASC LIMIT 1;
  SELECT id INTO v_user_a FROM public.profiles WHERE id <> v_author ORDER BY created_at ASC OFFSET 0 LIMIT 1;
  SELECT id INTO v_user_b FROM public.profiles WHERE id NOT IN (v_author, v_user_a) ORDER BY created_at ASC OFFSET 0 LIMIT 1;
  SELECT id INTO v_user_c FROM public.profiles WHERE id NOT IN (v_author, v_user_a, v_user_b) ORDER BY created_at ASC OFFSET 0 LIMIT 1;
  SELECT id INTO v_user_d FROM public.profiles WHERE id NOT IN (v_author, v_user_a, v_user_b, v_user_c) ORDER BY created_at ASC OFFSET 0 LIMIT 1;

  IF v_author IS NULL OR v_user_a IS NULL THEN
    RAISE EXCEPTION 'FEED_SQL_TESTS: need at least 2 profiles to run';
  END IF;

  INSERT INTO public.posts (id, author_id, user_id, title, content, topic, slug)
  VALUES (v_post, v_author, v_author, 'feed algorithm sql test', 'test', 'Technology', 'feed-algorithm-sql-test-' || v_post::text);

  -- 1. Initial post boost = 100 points, decayed linearly
  INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
  VALUES (v_post, v_author, 'post_created', 100, now() - interval '15 minutes', 60);

  -- 4/5/6. Independent engagement events (30 minutes old)
  INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
  VALUES (v_post, v_user_a, 'like', 1, now() - interval '30 minutes', 60);

  INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
  VALUES (v_post, v_user_a, 'comment', 2, now() - interval '30 minutes', 60);

  INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
  VALUES (v_post, v_user_a, 'repost', 3, now() - interval '30 minutes', 60);

  -- 3/17. Expired engagement contributes zero
  IF v_user_d IS NOT NULL THEN
    INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
    VALUES (v_post, v_user_d, 'like', 1, now() - interval '61 minutes', 60);
  END IF;

  -- 9. New engagement after the boost window creates new active points
  INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
  VALUES (v_post, v_user_b, 'like', 1, now() - interval '5 minutes', 60);

  -- 5/6. A second commenter adds independent points (2 more active at full value)
  INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
  VALUES (v_post, v_user_c, 'comment', 2, now(), 60);

  -- 5/7/8. Duplicate engagement rewards are rejected by the unique constraint
  BEGIN
    INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
    VALUES (v_post, v_user_a, 'like', 1, now(), 60);
  EXCEPTION WHEN unique_violation THEN
    v_dup := true;
  END;
  IF NOT v_dup THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: duplicate like reward was not blocked';
  END IF;
  v_passed := v_passed || 'duplicate_like_blocked;';

  v_dup := false;
  BEGIN
    INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
    VALUES (v_post, v_user_a, 'comment', 2, now(), 60);
  EXCEPTION WHEN unique_violation THEN
    v_dup := true;
  END;
  IF NOT v_dup THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: repeated comment reward was not blocked';
  END IF;
  v_passed := v_passed || 'duplicate_comment_blocked;';

  v_dup := false;
  BEGIN
    INSERT INTO public.feed_point_events (post_id, user_id, event_type, original_points, created_at, validity_minutes)
    VALUES (v_post, v_user_a, 'repost', 3, now(), 60);
  EXCEPTION WHEN unique_violation THEN
    v_dup := true;
  END;
  IF NOT v_dup THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: duplicate repost reward was not blocked';
  END IF;
  v_passed := v_passed || 'duplicate_repost_blocked;';

  -- Evaluate active points through the same SQL helper the app uses
  SELECT * INTO v_sig FROM public.feed_post_signals(ARRAY[v_post], NULL, now());

  -- Boost: 100 * (1 - 15/60) = 75
  IF abs(v_sig.active_boost_points - 75) > 0.01 THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: active boost expected 75, got %', v_sig.active_boost_points;
  END IF;
  v_passed := v_passed || 'boost_decay_15m_75;';

  -- Engagement: like 0.5 + comment 1 + repost 1.5 (30m old) + like 0.9167 (5m old) + comment 2 (now) = 5.9167
  IF abs(v_sig.active_engagement_points - 5.9167) > 0.01 THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: active engagement expected ~5.9167, got %', v_sig.active_engagement_points;
  END IF;
  v_passed := v_passed || 'engagement_decay_independent;';

  -- Unique totals count real engagement even after its points decayed, so the
  -- expired like from user D still shows up as a like (it just adds no points).
  IF v_sig.unique_likes <> (CASE WHEN v_user_d IS NULL THEN 2 ELSE 3 END)
     OR v_sig.unique_commenters <> 2
     OR v_sig.unique_reposters <> 1 THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: unique counts wrong (likes %, commenters %, reposters %)',
      v_sig.unique_likes, v_sig.unique_commenters, v_sig.unique_reposters;
  END IF;
  v_passed := v_passed || 'unique_engagement_counts;';

  -- Expired events stay in the table for audit but are not counted in unique engagement
  IF (SELECT count(*) FROM public.feed_point_events WHERE post_id = v_post) < 7 THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: expired event rows should be retained for audit';
  END IF;
  v_passed := v_passed || 'expired_events_retained;';

  -- 12. Staged distribution target + unique recipient constraint
  INSERT INTO public.feed_distributions (post_id, recipient_id, stage) VALUES (v_post, v_user_a, 1);
  INSERT INTO public.feed_distributions (post_id, recipient_id, stage) VALUES (v_post, v_user_b, 1);

  v_dup := false;
  BEGIN
    INSERT INTO public.feed_distributions (post_id, recipient_id, stage) VALUES (v_post, v_user_a, 2);
  EXCEPTION WHEN unique_violation THEN
    v_dup := true;
  END;
  IF NOT v_dup THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: duplicate distribution to the same recipient was allowed';
  END IF;
  v_passed := v_passed || 'unique_distribution_recipient;';

  SELECT * INTO v_summary FROM public.feed_distribution_summary(ARRAY[v_post]);
  IF v_summary.total_distributed <> 2 OR v_summary.max_stage <> 1 THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: distribution summary wrong (% rows, stage %)',
      v_summary.total_distributed, v_summary.max_stage;
  END IF;
  v_passed := v_passed || 'distribution_summary;';

  -- 14. Negative feedback signals
  INSERT INTO public.post_hides (user_id, post_id) VALUES (v_user_a, v_post);
  INSERT INTO public.post_reports (reporter_id, post_id, reason) VALUES (v_user_b, v_post, 'spam');
  INSERT INTO public.post_reports (reporter_id, post_id, reason) VALUES (v_user_c, v_post, 'spam');

  SELECT * INTO v_sig FROM public.feed_post_signals(ARRAY[v_post], v_user_a, now());
  IF v_sig.viewer_hidden IS NOT TRUE OR v_sig.open_reports <> 2 OR v_sig.distributed_to_viewer IS NOT TRUE THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: negative feedback signals wrong (hidden %, reports %, distributed %)',
      v_sig.viewer_hidden, v_sig.open_reports, v_sig.distributed_to_viewer;
  END IF;
  v_passed := v_passed || 'negative_feedback_signals;';

  -- 6. Interest matching signals. Interest is derived from real engagement rows
  --    (likes/comments/reposts), so mirror user A's actions into those tables.
  INSERT INTO public.likes (profile_id, post_id, created_at) VALUES (v_user_a, v_post, now());
  INSERT INTO public.comments (post_id, author_id, content, created_at) VALUES (v_post, v_user_a, 'nice post', now());
  INSERT INTO public.reposts (id, user_id, post_id, created_at) VALUES (gen_random_uuid(), v_user_a, v_post, now());

  SELECT * INTO v_interest FROM public.feed_user_interest_signals(v_user_a, now()) WHERE author_id = v_author;
  IF v_interest IS NULL OR v_interest.weight < 5.9 THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: interest author weight wrong (%)', v_interest.weight;
  END IF;
  SELECT * INTO v_interest FROM public.feed_user_interest_signals(v_user_a, now()) WHERE topic = 'Technology';
  IF v_interest IS NULL OR v_interest.weight < 5.9 THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: interest topic weight wrong (%)', v_interest.weight;
  END IF;
  v_passed := v_passed || 'interest_signals;';

  -- Access control: anon/authenticated cannot read or execute the server-owned objects
  IF has_table_privilege('anon', 'public.feed_point_events', 'SELECT')
     OR has_table_privilege('authenticated', 'public.feed_distributions', 'SELECT')
     OR has_function_privilege('anon', 'public.feed_post_signals(uuid[],uuid,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: client roles can access feed algorithm internals';
  END IF;
  IF NOT has_table_privilege('service_role', 'public.feed_point_events', 'SELECT') THEN
    RAISE EXCEPTION 'FEED_SQL_TEST_FAILED: service_role is missing table access';
  END IF;
  v_passed := v_passed || 'access_control;';

  -- Always roll back all test rows while surfacing the summary to the caller.
  RAISE EXCEPTION 'FEED_SQL_TESTS_PASSED :: %', v_passed;
END $$;
