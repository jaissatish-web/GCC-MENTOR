/**
 * Does save_career_profile actually persist projects end to end?
 *
 *   node scripts/db/verify-project-save.mjs
 *
 * Runs the full migration chain into a real in-process Postgres, then calls the
 * save function the way the API does — with a children payload — and reads the
 * rows back. This is the test that proves persistence rather than assuming it,
 * which is the distinction the founder asked for.
 */
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const db = new PGlite()
const run = async (f) => db.exec(readFileSync(join(root, 'supabase', 'migrations', f), 'utf8'))

let fails = 0
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
  if (!ok) fails++
}

await db.exec(`
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY, email text);
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  END $$;
`)

const CHAIN = [
  '010_career_profiles.sql', '011_profile_children.sql', '012_packages.sql',
  '020_profiles_base.sql', '030_target_country_optional.sql',
  '040_revoke_truncate_from_clients.sql', '042_target_fields_optional.sql',
  '051_atomic_profile_save.sql',
  '069_career_profile_custom_categories.sql', '073_profile_date_precision.sql',
  '083_profile_projects.sql', '084_profile_projects_integrity.sql',
  '085_atomic_save_projects.sql',
]
console.log('Applying migration chain...')
for (const f of CHAIN) { await run(f); console.log('  ' + f) }

// Did 085 patch the function?
const fn = await db.query(`
  SELECT pg_get_functiondef(p.oid) AS def
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname='save_career_profile' LIMIT 1;
`)
console.log('\n================ 1. FUNCTION PATCHED ================')
check('save_career_profile now references profile_projects', /profile_projects/.test(fn.rows[0].def))

const USER = '11111111-1111-1111-1111-111111111111'
const PROF = 'aaaaaaaa-0000-0000-0000-00000000000a'
await db.exec(`
  INSERT INTO auth.users (id,email) VALUES ('${USER}','a@example.test');
  INSERT INTO public.career_profiles (id,user_id,full_name,email,phone,currently_in_gulf)
  VALUES ('${PROF}','${USER}','Person A','a@example.test','+971500000001',false);
  INSERT INTO public.profile_work_experience (id,profile_id,company,role,start_date,sort_order)
  VALUES ('aaaaaaaa-1111-0000-0000-000000000001','${PROF}','PEC Ltd','Engineer','2020-01-01',0);
`)

// The exact call shape the API uses.
//
// Note the signature: save_career_profile(p_profile jsonb, p_children jsonb,
// p_expected_updated_at timestamptz). There is NO profile-id argument — the
// caller is taken from auth.uid() inside the function, so there is no user id to
// forge. My first attempt passed (profile_id, profile, children) and got
// "function does not exist"; the real signature is stricter and better.
//
// auth.uid() reads request.jwt.claim.sub, so the test sets it to act as a user.
const asUser = async (userId, fn) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${userId}', false);`)
  return fn()
}
const save = (children) => db.query(
  `SELECT public.save_career_profile($1::jsonb, $2::jsonb) AS r`,
  [JSON.stringify({ full_name: 'Person A', email: 'a@example.test', phone: '+971500000001', currently_in_gulf: false }), JSON.stringify(children)],
)

console.log('\n================ 2. CREATE ================')
await asUser(USER, () => save({
  projects: [
    { name: 'NSRP Refinery', client: 'NSRP', main_contractor: 'PEC Ltd', project_role: 'I&C Engineer', scope: 'Refinery-wide I&C package', responsibilities: 'Loop checking and commissioning', technologies: ['Foxboro Evo DCS'], sort_order: 0, work_experience_id: 'aaaaaaaa-1111-0000-0000-000000000001' },
    { name: 'ADNOC Gas Processing', client: 'ADNOC', project_role: 'Commissioning Engineer', scope: 'Gas train', responsibilities: 'Commissioned control systems', sort_order: 1 },
  ],
}))
let rows = (await db.query(`SELECT name, client, main_contractor, scope, responsibilities, technologies, work_experience_id, sort_order FROM public.profile_projects ORDER BY sort_order;`)).rows
check('two projects persisted', rows.length === 2, `got ${rows.length}`)
check('client is stored separately from the employer', rows[0].client === 'NSRP' && rows[0].main_contractor === 'PEC Ltd')
check('scope kept apart from responsibilities', rows[0].scope === 'Refinery-wide I&C package' && rows[0].responsibilities === 'Loop checking and commissioning')
check('technologies array round-trips', Array.isArray(rows[0].technologies) && rows[0].technologies[0] === 'Foxboro Evo DCS')
check('employment link stored when supplied', rows[0].work_experience_id === 'aaaaaaaa-1111-0000-0000-000000000001')
check('a project with no employer is allowed (NULL)', rows[1].work_experience_id === null)

console.log('\n================ 3. UPDATE ================')
const firstId = (await db.query(`SELECT id FROM public.profile_projects WHERE name='NSRP Refinery';`)).rows[0].id
await asUser(USER, () => save({
  projects: [
    { id: firstId, name: 'NSRP Refinery (Phase 2)', client: 'NSRP', scope: 'Phase 2 scope', responsibilities: 'Updated duties', sort_order: 0, work_experience_id: 'aaaaaaaa-1111-0000-0000-000000000001' },
  ],
}))
rows = (await db.query(`SELECT id, name, scope FROM public.profile_projects ORDER BY sort_order;`)).rows
check('update in place, no duplicate created', rows.length === 1 && rows[0].name === 'NSRP Refinery (Phase 2)')
check('same row id preserved', rows[0].id === firstId)
check('updated scope persisted', rows[0].scope === 'Phase 2 scope')

console.log('\n================ 4. DELETE-BY-ABSENCE ================')
await asUser(USER, () => save({
  projects: [
    { id: firstId, name: 'NSRP Refinery (Phase 2)', sort_order: 0, work_experience_id: 'aaaaaaaa-1111-0000-0000-000000000001' },
  ],
  // second project intentionally omitted -> must be removed
}))
rows = (await db.query(`SELECT name FROM public.profile_projects;`)).rows
check('omitted project is deleted (removal works)', rows.length === 1, `got ${rows.length}`)

console.log('\n================ 5. OTHER COLLECTIONS UNAFFECTED ================')
await asUser(USER, () => save({ projects: [], skills: [{ name: 'DCS', sort_order: 0 }], work_experience: [] }))
const skills = (await db.query(`SELECT name FROM public.profile_skills;`)).rows
check('a sibling collection still saves', skills.length === 1 && skills[0].name === 'DCS')
check('empty projects array clears projects', (await db.query(`SELECT count(*)::int n FROM public.profile_projects;`)).rows[0].n === 0)

console.log('\n================ 6. CROSS-PROFILE REFUSED AT SAVE ================')

// THE BACKWARD-COMPATIBILITY TEST THAT MATTERS MOST.
//
// A payload WITHOUT a projects key must leave existing projects untouched. This
// is the path every older client, every saved-tab session and every request built
// before projects existed will take. If the save function treated "absent" as
// "empty", the first save from any such client would silently destroy the user's
// project history — the exact data loss the assignment forbids.
//
// Migration 051 guards this with CONTINUE WHEN NOT (p_children ? key). Reading
// that is not proof; these assertions are.
await asUser(USER, () => save({
  projects: [
    { name: 'Survivor 1', client: 'ADNOC', sort_order: 0 },
    { name: 'Survivor 2', sort_order: 1 },
  ],
}))
const before = (await db.query(`SELECT count(*)::int n FROM public.profile_projects;`)).rows[0].n
check('two projects seeded for the compatibility test', before === 2, `got ${before}`)

// (a) no projects key at all — the older-client shape
await asUser(USER, () => save({ skills: [{ name: 'DCS', sort_order: 0 }] }))
const afterNoKey = (await db.query(`SELECT count(*)::int n FROM public.profile_projects;`)).rows[0].n
check('a payload WITHOUT a projects key preserves existing projects', afterNoKey === 2, `got ${afterNoKey}`)

// (b) projects explicitly null.
//
// The save function THROWS on `projects: null` ("must be an array"), and that is
// correct — but only because the API can never send it. app/api/profile/route.ts
// line 474 reads `if (!Array.isArray(rows)) continue`, so a non-array collection
// is omitted from the payload entirely and never reaches this function. A null
// therefore means a malformed caller, and failing loudly is the right response.
//
// The assertion below documents the safe path instead: a caller that omits the
// key — which is what the API does — changes nothing.
await asUser(USER, () => save({ projects: undefined }))
let threwOnNull = false
try {
  await asUser(USER, () => save({ projects: null }))
} catch { threwOnNull = true }
const afterNull = (await db.query(`SELECT count(*)::int n FROM public.profile_projects;`)).rows[0].n
check('projects: undefined behaves exactly like an absent key', afterNull === 2, `got ${afterNull}`)
check('projects: null is rejected loudly (malformed caller, unreachable via the API)', threwOnNull)

// (c) unrelated children only — the shape a returning user's editor sends when
//     they never opened the projects section
await asUser(USER, () => save({
  work_experience: [{ company: 'PEC Ltd', role: 'Engineer', start_date: '2020-01-01', start_date_precision: 'day', sort_order: 0 }],
  certifications: [{ name: 'HAZOP', sort_order: 0 }],
}))
const afterOther = (await db.query(`SELECT count(*)::int n FROM public.profile_projects;`)).rows[0].n
check('saving only other collections preserves existing projects', afterOther === 2, `got ${afterOther}`)

// (d) an EMPTY array must still delete — otherwise removal breaks
await asUser(USER, () => save({ projects: [] }))
const afterEmpty = (await db.query(`SELECT count(*)::int n FROM public.profile_projects;`)).rows[0].n
check('an EMPTY projects array still deletes (removal keeps working)', afterEmpty === 0, `got ${afterEmpty}`)

const USER_B = '22222222-2222-2222-2222-222222222222'
const PROF_B = 'bbbbbbbb-0000-0000-0000-00000000000b'
await db.exec(`
  INSERT INTO auth.users (id,email) VALUES ('${USER_B}','b@example.test');
  INSERT INTO public.career_profiles (id,user_id,full_name,email,phone,currently_in_gulf)
  VALUES ('${PROF_B}','${USER_B}','Person B','b@example.test','+971500000002',false);
`)
await db.exec(`INSERT INTO public.profile_work_experience (id,profile_id,company,role,start_date,sort_order)
  VALUES ('aaaaaaaa-1111-0000-0000-000000000001','${PROF}','PEC Ltd','Engineer','2020-01-01',0) ON CONFLICT DO NOTHING;`)

let crossRefused = false
try {
  await asUser(USER, () => save({ projects: [{ name: 'Stolen', sort_order: 0, work_experience_id: 'aaaaaaaa-1111-0000-0000-000000000001' }] }))
} catch { crossRefused = false }
// The row above belongs to PROF, and we are saving PROF, so it SHOULD succeed.
const okSame = (await db.query(`SELECT count(*)::int n FROM public.profile_projects WHERE name='Stolen';`)).rows[0].n
check('saving a project linked to your OWN job succeeds', okSame === 1)

// Now a genuinely foreign link: project on PROF pointing at a job that is not PROF's.
await db.exec(`
  DELETE FROM public.profile_projects;
  INSERT INTO public.profile_work_experience (id,profile_id,company,role,start_date,sort_order)
  VALUES ('bbbbbbbb-1111-0000-0000-000000000001','${PROF_B}','Employer B','Engineer','2020-01-01',0) ON CONFLICT DO NOTHING;
`)
try {
  await asUser(USER, () => save({ projects: [{ name: 'Cross', sort_order: 0, work_experience_id: 'bbbbbbbb-1111-0000-0000-000000000001' }] }))
  crossRefused = false
} catch { crossRefused = true }
check('save REFUSES a project linked to another profile\'s job', crossRefused)

await db.close()
console.log(fails === 0 ? '\nPROJECT PERSISTENCE VERIFIED' : `\n${fails} CHECK(S) FAILED`)
process.exit(fails === 0 ? 0 : 1)
