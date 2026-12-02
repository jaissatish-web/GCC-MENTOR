/**
 * Do 084 and 085 run safely when 083 was NEVER applied?
 *
 *   node scripts/db/verify-migration-guards.mjs
 *
 * The founder asked for 084's guard to cover its trigger and function
 * installation, not only the initial DO block. My first version created both
 * unconditionally, so this checks the whole script degrades to a no-op on a
 * database without profile_projects — rather than half-applying and failing.
 *
 * It also proves the reverse: with 083 present, the guards do NOT prevent the
 * work from happening. A guard so eager it skips everything would pass the first
 * test and silently disable the migration.
 */
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
let fails = 0
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
  if (!ok) fails++
}

const shims = `
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text);
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  END $$;
`

const BASE = [
  '010_career_profiles.sql', '011_profile_children.sql', '012_packages.sql',
  '020_profiles_base.sql', '030_target_country_optional.sql',
  '040_revoke_truncate_from_clients.sql', '042_target_fields_optional.sql',
  '051_atomic_profile_save.sql',
  '069_career_profile_custom_categories.sql', '073_profile_date_precision.sql',
]

// ---------------------------------------------------------------- CASE A
console.log('=========== A. 084 and 085 WITHOUT 083 (must be safe no-ops) ===========')
{
  const db = new PGlite()
  await db.exec(shims)
  for (const f of BASE) await db.exec(readFileSync(join(root, 'supabase', 'migrations', f), 'utf8'))

  let err = null
  try {
    await db.exec(readFileSync(join(root, 'supabase', 'migrations', '084_profile_projects_integrity.sql'), 'utf8'))
    await db.exec(readFileSync(join(root, 'supabase', 'migrations', '085_atomic_save_projects.sql'), 'utf8'))
  } catch (e) { err = e.message }

  check('084 runs without error when profile_projects is absent', err === null, err ? String(err).slice(0, 110) : '')

  const t = await db.query(`SELECT to_regclass('public.profile_projects') AS t;`)
  check('no profile_projects table was created', t.rows[0].t === null)

  const trg = await db.query(`
    SELECT count(*)::int n FROM pg_trigger
    WHERE tgname='profile_work_experience_clear_project_link';`)
  check('the employment-link trigger was NOT created', trg.rows[0].n === 0, `got ${trg.rows[0].n}`)

  const fn = await db.query(`
    SELECT count(*)::int n FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE ns.nspname='public' AND p.proname='clear_project_employment_link';`)
  check('clear_project_employment_link was NOT created', fn.rows[0].n === 0, `got ${fn.rows[0].n}`)

  const save = await db.query(`
    SELECT count(*)::int n FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE ns.nspname='public' AND p.proname='save_career_profile';`)
  check('save_career_profile still exists and works', save.rows[0].n >= 1)

  // The existing save path must be untouched.
  await db.exec(`
    INSERT INTO auth.users (id,email) VALUES ('11111111-1111-1111-1111-111111111111','a@example.test');
    INSERT INTO public.career_profiles (id,user_id,full_name,email,phone,currently_in_gulf)
    VALUES ('aaaaaaaa-0000-0000-0000-00000000000a','11111111-1111-1111-1111-111111111111','A','a@example.test','+971500000001',false);
    SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
  `)
  let saveErr = null
  try {
    await db.query(`SELECT public.save_career_profile($1::jsonb,$2::jsonb)`,
      [JSON.stringify({ full_name: 'A', email: 'a@example.test', phone: '+971500000001', currently_in_gulf: false }),
       JSON.stringify({ skills: [{ name: 'DCS', sort_order: 0 }] })])
  } catch (e) { saveErr = e.message }
  check('saving a profile still works with no projects table', saveErr === null, saveErr ? String(saveErr).slice(0, 110) : '')

  await db.close()
}

// ---------------------------------------------------------------- CASE B
console.log('\n=========== B. with 083 present, the guards must NOT skip the work ===========')
{
  const db = new PGlite()
  await db.exec(shims)
  for (const f of [...BASE, '083_profile_projects.sql']) await db.exec(readFileSync(join(root, 'supabase', 'migrations', f), 'utf8'))

  await db.exec(readFileSync(join(root, 'supabase', 'migrations', '084_profile_projects_integrity.sql'), 'utf8'))
  await db.exec(readFileSync(join(root, 'supabase', 'migrations', '085_atomic_save_projects.sql'), 'utf8'))

  const trg = await db.query(`
    SELECT count(*)::int n FROM pg_trigger
    WHERE tgname='profile_work_experience_clear_project_link' AND NOT tgisinternal;`)
  check('employment-link trigger IS installed when the table exists', trg.rows[0].n === 1, `got ${trg.rows[0].n}`)

  const fk = await db.query(`
    SELECT count(*)::int n FROM pg_constraint
    WHERE conname='profile_projects_employment_same_profile';`)
  check('composite FK IS installed', fk.rows[0].n === 1)

  const idx = await db.query(`
    SELECT count(*)::int n FROM pg_indexes
    WHERE indexname='profile_projects_work_experience';`)
  check('work_experience_id index IS installed', idx.rows[0].n === 1)

  const fn = await db.query(`
    SELECT pg_get_functiondef(p.oid) AS def FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace
    WHERE ns.nspname='public' AND p.proname='save_career_profile' LIMIT 1;`)
  check('save_career_profile IS patched for projects', /profile_projects/.test(fn.rows[0].def))

  // Re-running must be safe (idempotency).
  let rerunErr = null
  try {
    await db.exec(readFileSync(join(root, 'supabase', 'migrations', '084_profile_projects_integrity.sql'), 'utf8'))
    await db.exec(readFileSync(join(root, 'supabase', 'migrations', '085_atomic_save_projects.sql'), 'utf8'))
  } catch (e) { rerunErr = e.message }
  check('re-running 084 and 085 is idempotent', rerunErr === null, rerunErr ? String(rerunErr).slice(0, 110) : '')

  await db.close()
}

console.log(fails === 0 ? '\nMIGRATION GUARDS VERIFIED' : `\n${fails} CHECK(S) FAILED`)
process.exit(fails === 0 ? 0 : 1)
