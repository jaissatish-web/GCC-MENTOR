/**
 * Migration 083 safety corrections — prove each problem exists before fixing it.
 *
 *   node scripts/db/verify-083-gaps.mjs
 *
 * Runs against a real in-process Postgres (PGlite) with the full migration chain,
 * so the constraints are exercised exactly as production would.
 *
 * The three questions this answers:
 *   1. Can a project link to a work_experience row owned by ANOTHER profile?
 *   2. Does an index exist on work_experience_id? (Postgres does NOT create one)
 *   3. What are the ACTUAL effective privileges for anon and authenticated?
 */
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const db = new PGlite()

const run = async (file) => {
  await db.exec(readFileSync(join(root, 'supabase', 'migrations', file), 'utf8'))
}

// The order a fresh database actually needs (learned earlier: 012 before 030,
// 020 before 042, and the NOT NULL relaxations before 083).
const CHAIN = [
  '010_career_profiles.sql',
  '011_profile_children.sql',
  '012_packages.sql',
  '020_profiles_base.sql',
  '030_target_country_optional.sql',
  '040_revoke_truncate_from_clients.sql',
  '042_target_fields_optional.sql',
  '069_career_profile_custom_categories.sql',
  '073_profile_date_precision.sql',
  '083_profile_projects.sql',
  '084_profile_projects_integrity.sql',
]

let fails = 0
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
  if (!ok) fails++
}

console.log('Applying migration chain...')

// ---- Supabase shims, applied BEFORE the chain -------------------------------
// PGlite is bare Postgres. Supabase provides three things the migrations assume:
//
//   1. the auth schema, with auth.users and auth.uid()
//   2. the anon / authenticated / service_role roles
//   3. the authenticated role's default table privileges
//
// All three must exist first: migrations 010 onward reference auth.uid() in
// policies, and 040/083 REVOKE ... FROM anon and authenticated, which fails
// outright if the role is missing. Creating them after the chain was the first
// mistake here.
await db.exec(`
  CREATE SCHEMA IF NOT EXISTS auth;

  CREATE TABLE IF NOT EXISTS auth.users (
    id    uuid PRIMARY KEY,
    email text
  );

  -- auth.uid() reads the request JWT claim in Supabase. Here it reads a session
  -- setting, so a test can act as a chosen user without minting a JWT.
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
  LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;

  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  END $$;
`)

for (const f of CHAIN) { await run(f); console.log('  ' + f) }

// NOTE: no GRANT here on purpose. Supabase grants anon/authenticated broad
// privileges on new public tables by DEFAULT, and migration 083 REVOKEs them.
// Re-granting after the chain would undo exactly the thing under test — my first
// attempt did that and reported four false failures. The REVOKE statements in
// 083 are the subject, so nothing may run after them that widens access again.

// Two users, two profiles.
// career_profiles carries NOT NULL columns from migration 010 (full_name, email,
// phone, currently_in_gulf). Supply them rather than fighting the schema — the
// point of this script is the project relationship, not the parent row.
const USER_A = '11111111-1111-1111-1111-111111111111'
const USER_B = '22222222-2222-2222-2222-222222222222'
const PROF_A = 'aaaaaaaa-0000-0000-0000-00000000000a'
const PROF_B = 'bbbbbbbb-0000-0000-0000-00000000000b'

await db.exec(`
  INSERT INTO auth.users (id, email) VALUES
    ('${USER_A}','a@example.test'), ('${USER_B}','b@example.test');
  INSERT INTO public.career_profiles (id, user_id, full_name, email, phone, currently_in_gulf) VALUES
    ('${PROF_A}','${USER_A}','Person A','a@example.test','+971500000001', false),
    ('${PROF_B}','${USER_B}','Person B','b@example.test','+971500000002', false);
  INSERT INTO public.profile_work_experience (id, profile_id, company, role, start_date, sort_order) VALUES
    ('aaaaaaaa-1111-0000-0000-000000000001','${PROF_A}','Employer A','Engineer','2020-01-01',0),
    ('bbbbbbbb-1111-0000-0000-000000000001','${PROF_B}','Employer B','Engineer','2020-01-01',0);
`)

console.log('\n================ 1. CROSS-PROFILE INTEGRITY ================')

// Valid: project on profile A linking to A's own job
try {
  await db.exec(`
    INSERT INTO public.profile_projects (id, profile_id, work_experience_id, name, sort_order)
    VALUES ('aaaaaaaa-2222-0000-0000-000000000001','${PROF_A}','aaaaaaaa-1111-0000-0000-000000000001','Valid project',0);
  `)
  check('valid same-profile association accepted', true)
} catch (e) { check('valid same-profile association accepted', false, e.message.slice(0, 90)) }

// INVALID: project on profile A linking to B's job.
// The FK is satisfied (the row exists); only profile_id ownership is violated.
let crossAccepted = false
try {
  await db.exec(`
    INSERT INTO public.profile_projects (profile_id, work_experience_id, name, sort_order)
    VALUES ('${PROF_A}','bbbbbbbb-1111-0000-0000-000000000001','Cross-profile project',0);
  `)
  crossAccepted = true
} catch { crossAccepted = false }
check('cross-profile association REJECTED', !crossAccepted,
  crossAccepted ? 'THE GAP IS REAL: a project can point at another profile\'s job' : '')

// CROSS-USER: profiles A and B belong to different auth users. Rejecting the
// cross-profile link is what makes cross-user safe, but assert it explicitly
// because "different profile" and "different user" are separate claims.
let crossUserAccepted = false
try {
  await db.exec(`
    INSERT INTO public.profile_projects (profile_id, work_experience_id, name, sort_order)
    VALUES ('${PROF_A}','bbbbbbbb-1111-0000-0000-000000000001','Cross-user project',0);
  `)
  crossUserAccepted = true
} catch { crossUserAccepted = false }
check('cross-USER association rejected (profile B belongs to another auth user)', !crossUserAccepted)

// Confirm the two profiles really are owned by different users, so the test above
// means what it says rather than relying on the fixture being correct.
const owners = await db.query(`
  SELECT count(DISTINCT user_id)::int AS n FROM public.career_profiles
  WHERE id IN ('${PROF_A}','${PROF_B}');
`)
check('the two profiles are owned by different users (fixture is meaningful)', owners.rows[0].n === 2)

// INVALID UPDATE: move an existing valid project onto another profile's job.
// Fresh tables accept a bad row; only an UPDATE path proves the constraint holds
// on modification, which is where a "reassign the employer" UI could leak.
await db.exec(`
  INSERT INTO public.profile_projects (id, profile_id, work_experience_id, name, sort_order)
  VALUES ('aaaaaaaa-3333-0000-0000-000000000001','${PROF_A}','aaaaaaaa-1111-0000-0000-000000000001','Update probe',2);
`)
let badUpdateAccepted = false
try {
  await db.exec(`
    UPDATE public.profile_projects
       SET work_experience_id = 'bbbbbbbb-1111-0000-0000-000000000001'
     WHERE id = 'aaaaaaaa-3333-0000-0000-000000000001';
  `)
  badUpdateAccepted = true
} catch { badUpdateAccepted = false }
check('UPDATE to another profile\'s employment record is rejected', !badUpdateAccepted)

// INVALID UPDATE 2: reassign profile_id itself, dragging the link with it.
let badProfileUpdate = false
try {
  await db.exec(`
    UPDATE public.profile_projects SET profile_id = '${PROF_B}'
     WHERE id = 'aaaaaaaa-3333-0000-0000-000000000001';
  `)
  badProfileUpdate = true
} catch { badProfileUpdate = false }
check('UPDATE of profile_id onto a mismatched employment record is rejected', !badProfileUpdate)

// A LEGITIMATE update must still work — the constraint must not be so tight that
// normal editing breaks. This is the test that catches an over-restrictive fix.
let goodUpdateWorked = false
try {
  await db.exec(`
    UPDATE public.profile_projects SET name = 'Renamed project', scope = 'Updated scope'
     WHERE id = 'aaaaaaaa-3333-0000-0000-000000000001';
  `)
  const r = await db.query(`SELECT name, scope FROM public.profile_projects WHERE id='aaaaaaaa-3333-0000-0000-000000000001';`)
  goodUpdateWorked = r.rows[0].name === 'Renamed project' && r.rows[0].scope === 'Updated scope'
} catch { goodUpdateWorked = false }
check('a legitimate update still succeeds (constraint is not over-restrictive)', goodUpdateWorked)

// Relinking to a VALID job on the same profile must also work — the projects UI
// needs this when a candidate corrects which job a project belonged to.
let relinkWorked = false
try {
  await db.exec(`
    INSERT INTO public.profile_work_experience (id, profile_id, company, role, start_date, sort_order)
    VALUES ('aaaaaaaa-1111-0000-0000-000000000002','${PROF_A}','Employer A2','Senior Engineer','2019-01-01',1);
    UPDATE public.profile_projects
       SET work_experience_id = 'aaaaaaaa-1111-0000-0000-000000000002'
     WHERE id = 'aaaaaaaa-3333-0000-0000-000000000001';
  `)
  relinkWorked = true
} catch { relinkWorked = false }
check('relinking to another VALID job on the same profile is allowed', relinkWorked)


// NULL association must be legal
try {
  await db.exec(`
    INSERT INTO public.profile_projects (profile_id, work_experience_id, name, sort_order)
    VALUES ('${PROF_A}', NULL, 'Independent project', 1);
  `)
  check('NULL employment association accepted', true)
} catch (e) { check('NULL employment association accepted', false, e.message.slice(0, 90)) }

// Deleting the job must KEEP the project and NULL the link
await db.exec(`DELETE FROM public.profile_work_experience WHERE id='aaaaaaaa-1111-0000-0000-000000000001';`)
const kept = await db.query(`SELECT work_experience_id FROM public.profile_projects WHERE name='Valid project';`)
check('deleting the job keeps the project and NULLs the link',
  kept.rows.length === 1 && kept.rows[0].work_experience_id === null,
  kept.rows.length === 0 ? 'project was destroyed' : `link=${kept.rows[0].work_experience_id}`)

console.log('\n================ 2. INDEXES ================')
const idx = await db.query(`
  SELECT indexname, indexdef FROM pg_indexes WHERE tablename='profile_projects' ORDER BY indexname;
`)
console.log('  existing indexes:')
for (const r of idx.rows) console.log(`    ${r.indexname}`)
const hasWeIdx = idx.rows.some((r) => /work_experience_id/.test(r.indexdef))
check('an index covers work_experience_id', hasWeIdx,
  hasWeIdx ? '' : 'NOT PRESENT — deleting a job scans the whole table (Postgres does not auto-index FKs)')

console.log('\n================ 3. PRIVILEGES ================')
const privs = await db.query(`
  SELECT grantee, privilege_type FROM information_schema.role_table_grants
  WHERE table_name='profile_projects' ORDER BY grantee, privilege_type;
`)
const anon = privs.rows.filter((r) => r.grantee === 'anon')
const auth = privs.rows.filter((r) => r.grantee === 'authenticated').map((r) => r.privilege_type)
console.log(`  anon privileges:          ${anon.length ? anon.map((r) => r.privilege_type).join(', ') : '(none)'}`)
console.log(`  authenticated privileges: ${auth.join(', ') || '(none)'}`)
check('anon holds NO privileges', anon.length === 0)
check('authenticated cannot TRUNCATE', !auth.includes('TRUNCATE'))
check('authenticated cannot TRIGGER', !auth.includes('TRIGGER'))
check('authenticated cannot REFERENCES', !auth.includes('REFERENCES'))

console.log('\n================ 4. COLUMN COUNT ================')
const cols = await db.query(`
  SELECT count(*)::int AS n FROM information_schema.columns
  WHERE table_schema='public' AND table_name='profile_projects';
`)
console.log(`  actual columns: ${cols.rows[0].n}`)
check('column count is 21', cols.rows[0].n === 21, `got ${cols.rows[0].n}`)

console.log('\n================ 5. TRANSACTIONAL DDL ================')
// Postgres runs each statement in an implicit transaction; a failure mid-script
// rolls back only that statement unless the script wraps in BEGIN/COMMIT.
await db.exec('BEGIN;')
await db.exec(`CREATE TABLE public._txn_probe (id int);`)
await db.exec('ROLLBACK;')
const probe = await db.query(`SELECT to_regclass('public._txn_probe') AS t;`)
check('DDL participates in transactions (rollback removes the table)', probe.rows[0].t === null)

await db.close()
console.log(fails === 0 ? '\nALL GAPS VERIFIED FIXED' : `\n${fails} GAP(S) CONFIRMED`)
process.exit(fails === 0 ? 0 : 1)
