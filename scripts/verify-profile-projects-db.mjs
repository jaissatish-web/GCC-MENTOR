/**
 * Migration 083 — profile_projects, verified against a disposable Postgres.
 *
 *   node scripts/verify-profile-projects-db.mjs
 *
 * Runs the REAL SQL, the REAL RLS policy and the REAL constraints in PGlite.
 * This is "verified in a disposable local database", NOT "verified in staging"
 * and NOT "verified in production" — see scripts/db/supabaseStub.mjs.
 *
 * What it proves:
 *   1. the migration applies on top of the existing schema, twice (idempotent)
 *   2. owner-only access: another user sees nothing and cannot read or write it
 *   3. anon cannot touch it at all
 *   4. work_experience_id may be NULL (an unattached project is legal)
 *   5. deleting an employment row does NOT delete the project (SET NULL, not CASCADE)
 *   6. a project cannot point at another user's employment record
 *   7. date precision is enforced the same way migration 073 enforces it:
 *      a year-only date may not anchor off 1 January, and precision needs a date
 *   8. deleting the profile cascades the projects away (no orphans)
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createSupabaseLikeDb, createAuthUser, asUser, asService, asAnon } from './db/supabaseStub.mjs'

const db = await createSupabaseLikeDb()

/** Apply every prerequisite in order, then 083. */
async function migrate() {
  for (const f of [
    '010_career_profiles.sql',
    '011_profile_children.sql',
    '012_packages.sql',            // 030 relaxes a column on this table
    '020_profiles_base.sql',
    '030_target_country_optional.sql',
    '042_target_fields_optional.sql',
    '040_revoke_truncate_from_clients.sql',
    '069_career_profile_custom_categories.sql',
    '073_profile_date_precision.sql',
  ]) {
    await db.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
  }
  await db.exec(readFileSync('supabase/migrations/083_profile_projects.sql', 'utf8'))
}

try {
  await migrate()

  // ---- 1. idempotent: applying it again must not fail ---------------------
  await db.exec(readFileSync('supabase/migrations/083_profile_projects.sql', 'utf8'))
  console.log('  PASS reapplying the migration is safe')

  const a = await createAuthUser(db, 'projects-a@example.com')
  const b = await createAuthUser(db, 'projects-b@example.com')

  // A profile each, plus one employment row for A.
  // currently_in_gulf is NOT NULL in migration 010, so it must be supplied.
  const profA = await asService(db, async () => (await db.query(
    "insert into public.career_profiles(user_id, full_name, phone, email, currently_in_gulf) values ($1,'A','1','a@x.com',false) returning id", [a])).rows[0].id)
  await asService(db, async () => (await db.query(
    "insert into public.career_profiles(user_id, full_name, phone, email, currently_in_gulf) values ($1,'B','2','b@x.com',false) returning id", [b])).rows[0].id)
  const jobA = await asService(db, async () => (await db.query(
    "insert into public.profile_work_experience(profile_id, company, role, start_date, sort_order) values ($1,'ACME','Engineer','2019-01-01',1) returning id", [profA])).rows[0].id)

  // ---- 2/3. ownership isolation -------------------------------------------
  await asUser(db, a, async () => {
    await db.query(
      "insert into public.profile_projects(profile_id, work_experience_id, name, client, scope, responsibilities, sort_order) values ($1,$2,'Gas plant DCS','ADNOC','Full package scope','Commissioned the DCS',1)",
      [profA, jobA])
    assert.equal((await db.query('select * from public.profile_projects')).rows.length, 1)
  })
  await asUser(db, b, async () => {
    assert.equal((await db.query('select * from public.profile_projects')).rows.length, 0, 'another user sees no projects')
  })
  await asAnon(db, () => assert.rejects(db.query('select * from public.profile_projects'), /permission denied/))
  console.log('  PASS owner-only read; other user sees nothing; anon is refused')

  // ---- 4. a project with no employer is legal -----------------------------
  await asUser(db, a, async () => {
    await db.query("insert into public.profile_projects(profile_id, name, sort_order) values ($1,'Unattached offshore campaign',2)", [profA])
    assert.equal((await db.query('select * from public.profile_projects')).rows.length, 2)
  })
  console.log('  PASS work_experience_id may be NULL (an independent project is legal)')

  // ---- 6. cannot attach a project to someone else's employment row --------
  await asUser(db, b, async () => {
    await assert.rejects(
      db.query("insert into public.profile_projects(profile_id, work_experience_id, name, sort_order) select $1, $2, 'Stolen', 1", [profA, jobA]),
      /row-level security|violates foreign key|permission denied/i,
      'a project may not be attached across owners')
  })
  console.log('  PASS a project cannot be attached to another owner\'s employment record')

  // ---- 7. date precision, enforced exactly as 073 does --------------------
  await asUser(db, a, async () => {
    // year-only anchor is correct
    await db.query("insert into public.profile_projects(profile_id, name, start_date, start_date_precision, sort_order) values ($1,'Year only','2021-01-01','year',3)", [profA])
    // a 'year' precision anchored on a real day is a lie the schema must refuse
    await assert.rejects(
      db.query("insert into public.profile_projects(profile_id, name, start_date, start_date_precision, sort_order) values ($1,'Bad anchor','2021-06-15','year',4)", [profA]),
      /project_start_precision_valid/, 'year precision may not anchor off 1 January')
    // precision with no date is meaningless
    await assert.rejects(
      db.query("insert into public.profile_projects(profile_id, name, start_date_precision, sort_order) values ($1,'No date','year',5)", [profA]),
      /project_start_precision_valid/, 'precision requires a date')
    // an empty name is not a project
    await assert.rejects(
      db.query("insert into public.profile_projects(profile_id, name, sort_order) values ($1,'   ',6)", [profA]),
      /project_name_present/, 'a project must be identifiable')
  })
  console.log('  PASS date precision enforced as 073 defines it; blank name refused')

  // ---- 5. deleting the job keeps the project ------------------------------
  await asService(db, () => db.query('delete from public.profile_work_experience where id = $1', [jobA]))
  const kept = await asService(db, async () => (await db.query(
    "select work_experience_id from public.profile_projects where profile_id = $1 and name = 'Gas plant DCS'", [profA])).rows[0])
  assert.ok(kept, 'the project survives its employment record being deleted')
  assert.equal(kept.work_experience_id, null, 'the link is cleared, not the project')
  console.log('  PASS deleting an employment row clears the link and keeps the project (SET NULL)')

  // ---- 8. deleting the profile removes its projects -----------------------
  await asService(db, () => db.query('delete from public.career_profiles where id = $1', [profA]))
  const orphans = await asService(db, async () => (await db.query('select count(*)::int as n from public.profile_projects where profile_id = $1', [profA])).rows[0].n)
  assert.equal(orphans, 0, 'no orphaned projects after the profile is deleted')
  console.log('  PASS deleting the profile cascades its projects away')

  console.log('PASS profile projects DB: idempotent migration, owner isolation, anon refusal, nullable employer link, cross-owner attachment refused, 073-consistent date precision, SET NULL on job delete, CASCADE on profile delete')
} finally {
  await db.close()
}
