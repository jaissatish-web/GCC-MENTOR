/**
 * Does 085 patch the REAL production save_career_profile?
 *
 *   node scripts/db/verify-085-signature.mjs
 *
 * The founder's point: the existence of profile_projects does NOT mean all three
 * migrations are applied, and 085's guard must be precise. My first version
 * skipped when it found the substring 'profile_projects' ANYWHERE in the function
 * body. That is too loose in one direction (it could match unrelated text) and
 * too fragile in another (a function redefined later might format the list
 * differently and be silently skipped).
 *
 * This runs 085 against the ACTUAL function definitions that exist in the
 * migration history — 051's and 073's — and against the worst case: a function
 * already containing a reference to profile_projects for an unrelated reason.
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

const ATOMIC = ['010_career_profiles.sql','011_profile_children.sql','012_packages.sql','020_profiles_base.sql',
  '030_target_country_optional.sql','040_revoke_truncate_from_clients.sql','042_target_fields_optional.sql']
const read = (f) => readFileSync(join(root, 'supabase', 'migrations', f), 'utf8')

// What collection list does the function end up with?
const collectionList = async (db) => {
  const r = await db.query(`SELECT pg_get_functiondef(p.oid) AS def FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname='save_career_profile' LIMIT 1;`)
  const def = r.rows[0]?.def ?? ''
  // DISTINCT keys: 073's definition iterates the list twice (a delete pass and an
  // upsert pass), so a raw count would double. What matters is which collections
  // the function handles, not how many times it mentions them.
  const keys = [...new Set([...def.matchAll(/\('([a-z_]+)',\s*'([a-z_]+)'\)/g)].map((m) => m[1]))]
  const occurrences = [...def.matchAll(/'profile_projects'/g)].length
  return { def, keys, occurrences }
}

// ---------------------------------------------------------------- 051 path
console.log('=========== A. 051 only (function without projects) ===========')
{
  const db = new PGlite(); await db.exec(shims)
  for (const f of ATOMIC) await db.exec(read(f))
  await db.exec(read('051_atomic_profile_save.sql'))
  let before = await collectionList(db)
  check('baseline has 5 collections', before.keys.length === 5, before.keys.join(','))

  await db.exec(read('083_profile_projects.sql'))
  await db.exec(read('084_profile_projects_integrity.sql'))
  await db.exec(read('085_atomic_save_projects.sql'))

  let after = await collectionList(db)
  check('after 085 the function has 6 collections', after.keys.length === 6, after.keys.join(','))
  check('projects is present', after.keys.includes('projects'))
  check('all five original collections survive',
    ['work_experience','skills','certifications','education','additional_information'].every((k) => after.keys.includes(k)))
  await db.close()
}

// ---------------------------------------------------------------- 073 path
console.log('\n=========== B. 051 then 073 (the real production order) ===========')
{
  const db = new PGlite(); await db.exec(shims)
  for (const f of ATOMIC) await db.exec(read(f))
  await db.exec(read('051_atomic_profile_save.sql'))
  await db.exec(read('069_career_profile_custom_categories.sql'))
  await db.exec(read('073_profile_date_precision.sql'))
  let before = await collectionList(db)
  check('073 redefined the function and kept 5 collections', before.keys.length === 5, before.keys.join(','))

  await db.exec(read('083_profile_projects.sql'))
  await db.exec(read('084_profile_projects_integrity.sql'))
  await db.exec(read('085_atomic_save_projects.sql'))

  let after = await collectionList(db)
  check('085 patches the 073-redefined function', after.keys.length === 6, after.keys.join(','))
  check('projects added on top of 073', after.keys.includes('projects'))

  // The whole save must still work with date precision intact.
  await db.exec(`
    INSERT INTO auth.users (id,email) VALUES ('11111111-1111-1111-1111-111111111111','a@example.test');
    INSERT INTO public.career_profiles (id,user_id,full_name,email,phone,currently_in_gulf)
    VALUES ('aaaaaaaa-0000-0000-0000-00000000000a','11111111-1111-1111-1111-111111111111','A','a@example.test','+971500000001',false);
    SELECT set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
  `)
  let err = null
  try {
    await db.query(`SELECT public.save_career_profile($1::jsonb,$2::jsonb)`,
      [JSON.stringify({ full_name:'A', email:'a@example.test', phone:'+971500000001', currently_in_gulf:false }),
       JSON.stringify({ projects: [{ name:'P1', client:'ADNOC', sort_order:0 }],
                        work_experience: [{ company:'PEC', role:'Eng', start_date:'2020-01-01', start_date_precision:'day', sort_order:0 }] })])
  } catch (e) { err = e.message }
  check('a combined save (projects + dated employment) succeeds', err === null, err ? String(err).slice(0,110) : '')
  const p = (await db.query(`SELECT count(*)::int n FROM public.profile_projects;`)).rows[0].n
  check('the project row was written', p === 1, `got ${p}`)
  await db.close()
}

// ---------------------------------------------------------------- idempotency
console.log('\n=========== C. double-apply must not duplicate the collection ===========')
{
  const db = new PGlite(); await db.exec(shims)
  for (const f of [...ATOMIC, '051_atomic_profile_save.sql', '083_profile_projects.sql',
                   '084_profile_projects_integrity.sql']) await db.exec(read(f))
  await db.exec(read('085_atomic_save_projects.sql'))
  await db.exec(read('085_atomic_save_projects.sql'))
  await db.exec(read('085_atomic_save_projects.sql'))

  const after = await collectionList(db)
  const occurrences = (after.def.match(/'profile_projects'/g) || []).length
  check('running 085 three times yields exactly one projects row', occurrences === 1, `found ${occurrences}`)
  check('collection count is still 6', after.keys.length === 6, after.keys.join(','))
  await db.close()
}

// ---------------------------------------------------------------- precise guard
console.log('\n=========== D. the guard must key on the LIST ENTRY, not the substring ===========')
{
  const db = new PGlite(); await db.exec(shims)
  for (const f of [...ATOMIC, '051_atomic_profile_save.sql']) await db.exec(read(f))

  // Worst case: the function already mentions profile_projects for an unrelated
  // reason, WITHOUT it being a collection entry. The old substring guard would
  // have skipped and silently left projects unsaved.
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.save_career_profile(
      p_profile jsonb, p_children jsonb, p_expected_updated_at timestamptz DEFAULT NULL
    ) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $fn$
    DECLARE v_note text;
    BEGIN
      -- an unrelated mention, exactly the shape that defeats a substring guard
      v_note := 'see profile_projects for details';
      RETURN jsonb_build_object('ok', true, 'note', v_note);
    END; $fn$;
  `)

  await db.exec(read('083_profile_projects.sql'))
  await db.exec(read('084_profile_projects_integrity.sql'))
  await db.exec(read('085_atomic_save_projects.sql'))

  const after = await collectionList(db)
  const listEntry = /'projects',\s*'profile_projects'/.test(after.def)
  check('085 still patches a function that merely MENTIONS profile_projects', listEntry,
    listEntry ? '' : 'guard matched unrelated text and skipped — the bug the founder predicted')
  await db.close()
}

console.log(fails === 0 ? '\n085 SIGNATURE AND GUARD VERIFIED' : `\n${fails} CHECK(S) FAILED`)
process.exit(fails === 0 ? 0 : 1)
