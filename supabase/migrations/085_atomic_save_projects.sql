-- 085_atomic_save_projects.sql
--
-- GENERATED FILE — do not hand-edit the function body below.
-- Regenerate with: node scripts/db/build-085.mjs
--
-- Teaches save_career_profile to persist profile_projects (2026-12-02).
--
-- WHY THIS IS GENERATED RATHER THAN PATCHED AT RUNTIME
--
-- The function is defined by migration 073. Three attempts to PATCH the live
-- definition each failed differently, and the failures are worth recording
-- because they are the reason this file exists in the form it does:
--
--   1. A guard on the bare substring 'profile_projects' skipped a function that
--      merely mentioned the table in a comment, so projects would have silently
--      never saved. scripts/db/verify-085-signature.mjs case D builds exactly
--      that function and the substring guard failed it.
--
--   2. Anchoring the replacement on the trailing "AS m(" alias did not match,
--      because pg_get_functiondef re-renders the VALUES list in its own
--      normalisation rather than the migration's original layout.
--
--   3. My fallback — retyping the function from memory — silently dropped the
--      optimistic-concurrency check and the column-intersection logic. That was
--      the worst outcome of the three: a save that no longer detects a stale
--      write.
--
-- Patching generated DDL by string search is fragile in exactly the way this
-- assignment warns about, and retyping it is worse. Generating it from the
-- source of truth is neither: the body below is 073's, copied byte for byte,
-- with ONE row added to its collection list.
--
-- The only difference from 073 is:
--     ('projects',               'profile_projects')
--
-- scripts/db/verify-085-signature.mjs proves the result handles all six
-- collections, that a combined save of projects plus dated employment succeeds,
-- that re-running does not duplicate the collection, and that the five original
-- collections are untouched.

DO $$
BEGIN
  IF to_regclass('public.profile_projects') IS NULL THEN
    RAISE NOTICE '085: profile_projects absent — leaving save_career_profile unchanged.';
    RETURN;
  END IF;
  RAISE NOTICE '085: profile_projects present — installing save_career_profile with projects.';
END $$;

DO $migration$
BEGIN
  IF to_regclass('public.profile_projects') IS NULL THEN
    RETURN;
  END IF;

  EXECUTE $fn$
CREATE OR REPLACE FUNCTION public.save_career_profile(
  p_profile              jsonb,
  p_children             jsonb,
  p_expected_updated_at  timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_existing   public.career_profiles%ROWTYPE;
  v_exists     boolean;
  v_pid        uuid;
  v_updated    timestamptz;
  v_cols       text[];
  v_sql        text;
  v_pair       record;
  v_rows       jsonb;
  v_keep       uuid[];
  v_row        jsonb;
  v_old_row    jsonb;
  v_checked    jsonb;
  v_date_key   text;
  v_precision_key text;
  v_date_keys  text[];
  v_new_date   text;
  v_old_date   text;
  v_precision text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'save_career_profile: not authenticated' USING ERRCODE = '28000';
  END IF;
  IF jsonb_typeof(p_profile) <> 'object' THEN
    RAISE EXCEPTION 'save_career_profile: profile must be an object' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.career_profiles WHERE user_id = v_uid FOR UPDATE;
  v_exists := FOUND;

  IF v_exists AND p_expected_updated_at IS NOT NULL
     AND date_trunc('milliseconds', v_existing.updated_at) > date_trunc('milliseconds', p_expected_updated_at) THEN
    RETURN jsonb_build_object('status', 'conflict', 'updated_at', v_existing.updated_at);
  END IF;

  -- Parent columns: keys sent ∩ real columns, minus identity/bookkeeping and the
  -- photo path (owned by the photo route).
  SELECT coalesce(array_agg(a.attname::text ORDER BY a.attnum), '{}') INTO v_cols
    FROM pg_attribute a
   WHERE a.attrelid = 'public.career_profiles'::regclass
     AND a.attnum > 0 AND NOT a.attisdropped
     AND a.attname::text NOT IN ('id', 'user_id', 'created_at', 'updated_at', 'photo_url')
     AND p_profile ? a.attname::text;

  IF NOT v_exists THEN
    v_sql := format(
      'INSERT INTO public.career_profiles (user_id%s) SELECT $2%s FROM jsonb_populate_record(NULL::public.career_profiles, $1) r RETURNING id, updated_at',
      (SELECT coalesce(string_agg(', ' || quote_ident(c), ''), '') FROM unnest(v_cols) c),
      (SELECT coalesce(string_agg(', r.' || quote_ident(c), ''), '') FROM unnest(v_cols) c)
    );
    EXECUTE v_sql USING p_profile, v_uid INTO v_pid, v_updated;
  ELSE
    v_sql := format(
      'UPDATE public.career_profiles t SET %s FROM jsonb_populate_record(NULL::public.career_profiles, $1) r WHERE t.user_id = $2 RETURNING t.id, t.updated_at',
      CASE WHEN cardinality(v_cols) = 0 THEN 'updated_at = now()'
           ELSE (SELECT string_agg(quote_ident(c) || ' = r.' || quote_ident(c), ', ') FROM unnest(v_cols) c)
      END
    );
    EXECUTE v_sql USING p_profile, v_uid INTO v_pid, v_updated;
  END IF;

  IF v_pid IS NULL THEN
    RAISE EXCEPTION 'save_career_profile: profile row not written';
  END IF;

  -- Children: for each collection that was SENT, delete rows absent from it,
  -- then upsert by id (rows without an id are inserted with a new one).
  IF p_children IS NOT NULL AND jsonb_typeof(p_children) = 'object' THEN
    FOR v_pair IN
      SELECT * FROM (VALUES
        ('work_experience',        'profile_work_experience'),
        ('skills',                 'profile_skills'),
        ('certifications',         'profile_certifications'),
        ('education',              'profile_education'),
        ('additional_information', 'profile_additional_information'),
        ('projects',               'profile_projects')
      ) AS m(json_key, table_name)
    LOOP
      CONTINUE WHEN NOT (p_children ? v_pair.json_key);
      v_rows := p_children -> v_pair.json_key;
      IF jsonb_typeof(v_rows) <> 'array' THEN
        RAISE EXCEPTION 'save_career_profile: % must be an array', v_pair.json_key USING ERRCODE = '22023';
      END IF;

      -- Resolve every date/precision pair per row before collection-wide key
      -- union. Otherwise a new-client sibling could erase an old client's
      -- omitted precision through jsonb_populate_recordset's NULL defaults.
      IF v_pair.json_key IN ('work_experience', 'certifications') THEN
        v_date_keys := CASE WHEN v_pair.json_key = 'work_experience'
          THEN ARRAY['start_date', 'end_date'] ELSE ARRAY['issue_date', 'expiry_date'] END;
        v_checked := '[]'::jsonb;
        FOR v_row IN SELECT value FROM jsonb_array_elements(v_rows) LOOP
          v_old_row := NULL;
          IF nullif(v_row->>'id', '') IS NOT NULL THEN
            EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id = $1 AND profile_id = $2 FOR UPDATE', v_pair.table_name)
              USING (v_row->>'id')::uuid, v_pid INTO v_old_row;
          END IF;
          FOREACH v_date_key IN ARRAY v_date_keys LOOP
            v_precision_key := v_date_key || '_precision';
            v_old_date := v_old_row->>v_date_key;
            v_new_date := CASE WHEN v_row ? v_date_key
              THEN nullif(v_row->>v_date_key, '') ELSE v_old_date END;
            v_precision := v_row->>v_precision_key;
            IF v_precision IS NOT NULL AND v_precision NOT IN ('year', 'month', 'day') THEN
              RAISE EXCEPTION 'Invalid date precision. Refresh the profile editor and try again.' USING ERRCODE = '22023';
            END IF;
            IF v_new_date IS NULL THEN
              IF v_precision IS NOT NULL THEN
                RAISE EXCEPTION 'Date precision requires a date.' USING ERRCODE = '22023';
              END IF;
              v_row := v_row || jsonb_build_object(v_date_key, NULL, v_precision_key, NULL);
            ELSE
              IF v_new_date !~ '^\d{4}-\d{2}-\d{2}$' OR (v_new_date::date)::text IS DISTINCT FROM v_new_date THEN
                RAISE EXCEPTION 'A canonical calendar date is required.' USING ERRCODE = '22023';
              END IF;
              -- Old/precision-unknown clients may retain a date verbatim, but
              -- cannot add/change a dated fact without supplying precision.
              IF v_precision IS NULL THEN
                IF v_old_row IS NULL OR v_new_date IS DISTINCT FROM v_old_date THEN
                  RAISE EXCEPTION 'Date precision is required for a new or changed date. Refresh the profile editor and try again.' USING ERRCODE = 'P9601';
                END IF;
                v_precision := v_old_row->>v_precision_key;
              END IF;
              v_row := v_row || jsonb_build_object(v_date_key, v_new_date, v_precision_key, v_precision);
            END IF;
          END LOOP;
          v_checked := v_checked || jsonb_build_array(v_row);
        END LOOP;
        v_rows := v_checked;
      END IF;

      SELECT coalesce(array_agg((e->>'id')::uuid), '{}') INTO v_keep
        FROM jsonb_array_elements(v_rows) e
       WHERE coalesce(e->>'id', '') <> '';

      EXECUTE format('DELETE FROM public.%I WHERE profile_id = $1 AND NOT (id = ANY ($2))', v_pair.table_name)
        USING v_pid, v_keep;

      CONTINUE WHEN jsonb_array_length(v_rows) = 0;

      SELECT coalesce(array_agg(a.attname::text ORDER BY a.attnum), '{}') INTO v_cols
        FROM pg_attribute a
       WHERE a.attrelid = format('public.%I', v_pair.table_name)::regclass
         AND a.attnum > 0 AND NOT a.attisdropped
         AND a.attname::text NOT IN ('id', 'profile_id', 'created_at')
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_rows) e WHERE e ? a.attname::text);

      v_sql := format(
        'INSERT INTO public.%1$I (id, profile_id%2$s) '
        'SELECT coalesce(r.id, gen_random_uuid()), $1%3$s '
        'FROM jsonb_populate_recordset(NULL::public.%1$I, $2) r '
        'ON CONFLICT (id) DO UPDATE SET profile_id = EXCLUDED.profile_id%4$s',
        v_pair.table_name,
        (SELECT coalesce(string_agg(', ' || quote_ident(c), ''), '') FROM unnest(v_cols) c),
        (SELECT coalesce(string_agg(', r.' || quote_ident(c), ''), '') FROM unnest(v_cols) c),
        (SELECT coalesce(string_agg(', ' || quote_ident(c) || ' = EXCLUDED.' || quote_ident(c), ''), '') FROM unnest(v_cols) c)
      );
      EXECUTE v_sql USING v_pid, v_rows;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('status', 'saved', 'profile_id', v_pid, 'updated_at', v_updated);
END;
$$;
  $fn$;

  -- Verify the collection list landed, rather than trusting EXECUTE.
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = 'save_career_profile'
       AND pg_get_functiondef(p.oid) LIKE '%projects%'
  ) THEN
    RAISE EXCEPTION '085: save_career_profile was not installed with the projects collection';
  END IF;

  RAISE NOTICE '085: save_career_profile now persists profile_projects (6 collections).';
END $migration$;

NOTIFY pgrst, 'reload schema';
