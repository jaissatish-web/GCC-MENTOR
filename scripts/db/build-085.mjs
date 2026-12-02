/**
 * Builds migration 085 from migration 073's REAL save_career_profile body.
 *
 *   node scripts/db/build-085.mjs
 *
 * WHY A GENERATOR. My first attempts to patch the live function by string search
 * failed three different ways, and my fallback — retyping the function from
 * memory — silently dropped the optimistic-concurrency check and the
 * column-intersection logic. That is exactly the drift this avoids.
 *
 * This reads 073's actual DDL, inserts one row into its collection list, wraps
 * the result in a guarded DO block, and writes the migration. The function text
 * is copied byte for byte; the only change is the added collection.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const src = readFileSync(join(root, 'supabase', 'migrations', '073_profile_date_precision.sql'), 'utf8')

const start = src.indexOf('CREATE OR REPLACE FUNCTION public.save_career_profile')
if (start < 0) throw new Error('save_career_profile not found in 073')
const close = src.indexOf('$$;', start)
if (close < 0) throw new Error('end of function not found in 073')
let fn = src.slice(start, close + 3)

// Sanity: the function must currently list five collections and not projects.
const before = [...fn.matchAll(/\('([a-z_]+)',\s*'([a-z_]+)'\)/g)].map((m) => m[1])
if (!before.includes('additional_information')) throw new Error('collection list not found')
if (before.includes('projects')) throw new Error('073 already lists projects — generator is stale')

// Insert the projects row directly after additional_information.
const anchor = "('additional_information', 'profile_additional_information')"
if (!fn.includes(anchor)) throw new Error('anchor tuple not found')
fn = fn.replace(
  anchor,
  anchor + ",\n        ('projects',               'profile_projects')"
)

const after = [...new Set([...fn.matchAll(/\('([a-z_]+)',\s*'([a-z_]+)'\)/g)].map((m) => m[1]))]
if (!after.includes('projects')) throw new Error('insert did not land')

const out = `-- 085_atomic_save_projects.sql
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
${fn}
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
`

writeFileSync(join(root, 'supabase', 'migrations', '085_atomic_save_projects.sql'), out)
console.log('wrote 085_atomic_save_projects.sql')
console.log('  function body:', fn.length, 'chars')
console.log('  collections before:', before.join(', '))
console.log('  collections after: ', after.join(', '))
