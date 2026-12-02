/** Staged migrations 073 and 074 against existing rows in disposable Postgres. */
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createSupabaseLikeDb, applyMigrations, bootstrapOrder, createAuthUser, asUser, asService } from './db/supabaseStub.mjs'
const directory=fileURLToPath(new URL('../supabase/migrations',import.meta.url))
const db=await createSupabaseLikeDb()
try {
  const dateMigration = '073_profile_date_precision.sql'
  const usageMigration = '074_launch_usage_protection.sql'
  // 085 must be excluded alongside 073.
  //
  // Both migrations CREATE OR REPLACE the SAME function. This suite applies
  // everything except 073/074 first, then applies those two — so 085 would run in
  // the first batch and 073 would immediately overwrite it, leaving a function
  // with no projects collection. The assertion that then fails is about date
  // precision, which made the cause look like a precision bug rather than an
  // ordering one.
  //
  // Excluding 085 reproduces the real sequence: in a real database every
  // migration runs once in version order, so 073 always precedes 085. Verified by
  // scripts/db/diagnose-085-order.mjs, which reports the collection list after
  // each batch.
  const saveFnMigration = '085_atomic_save_projects.sql'
  await applyMigrations(db,directory,bootstrapOrder(directory).filter(name=>![dateMigration, usageMigration, saveFnMigration].includes(name)))
  const owner=await createAuthUser(db,'date-owner@example.test')
  const other=await createAuthUser(db,'date-other@example.test')
  const profile={full_name:'Synthetic Example',email:'',phone:'',currently_in_gulf:false}
  const save=(children,patch=profile,version=null)=>asUser(db,owner,async()=>{
    const r=await db.query('select public.save_career_profile($1::jsonb,$2::jsonb,$3::timestamptz) result',[JSON.stringify(patch),JSON.stringify(children),version]);return r.rows[0].result
  })
  await save({work_experience:[{company:'Legacy Employer',role:'Coordinator',start_date:'2021-11-01',end_date:'2022-02-01',sort_order:0}]})
  const legacy=(await asUser(db,owner,()=>db.query('select id,profile_id from public.profile_work_experience'))).rows[0]
  const action = 'mock_interview_answer'
  const reserve = async () => (await asService(db, () => db.query(
    'select * from public.reserve_rate_limit($1, $2, current_date, $3, 10, null, 1, 360)',
    [owner, action, [owner]],
  ))).rows[0]
  const previous = await reserve()
  assert.equal(previous.status, 'reserved')
  await asService(db, () => db.query(
    'insert into public.rate_limits (user_id, action, window_start, count, limit_override) values ($1,$2,current_date,3,7)',
    [owner, action],
  ))
  await asService(db, () => db.query(
    'select public.increment_anonymous_rate_limit($1, $2, current_date)', ['legacy-guest', 'ats_scan'],
  ))
  await applyMigrations(db,directory,[dateMigration])
  await applyMigrations(db,directory,[usageMigration])
  // 085 last, matching version order — it redefines the same function 073 owns,
  // so it must run after it or its collection list is discarded.
  await applyMigrations(db,directory,[saveFnMigration])
  assert.equal((await reserve()).status, 'busy', 'pre-migration reservations still occupy one slot')
  const completed = await asService(db, () => db.query(
    'select public.consume_rate_limit_reservation($1) as ok', [previous.reservation_id],
  ))
  assert.equal(completed.rows[0].ok, true, 'the prior application can finish its in-flight reservation')
  const counter = (await asUser(db,owner,()=>db.query('select count, limit_override from public.rate_limits where action=$1',[action]))).rows[0]
  assert.deepEqual(counter, { count: 4, limit_override: 7 })
  assert.equal((await asUser(db,other,()=>db.query('select * from public.rate_limits where action=$1',[action]))).rows.length,0)
  const guestAllowed = await asService(db, () => db.query(
    'select public.consume_anonymous_rate_limit($1, $2, current_date, 1) as ok', ['legacy-guest', 'ats_scan'],
  ))
  assert.equal(guestAllowed.rows[0].ok, false, 'previous guest usage survives migration')
  assert.equal((await reserve()).status, 'reserved', 'previous application can continue using the old reservation API')
  console.log('PASS migration 074 upgrade: existing usage, overrides, guest attempts, in-flight work, old RPC compatibility and owner isolation')
  const rows=async()=> (await asUser(db,owner,()=>db.query('select *,start_date::text start_text,end_date::text end_text from public.profile_work_experience order by sort_order'))).rows
  assert.equal((await rows())[0].start_date_precision,null,'migration must not backfill legacy precision')
  const base={id:legacy.id,company:'Legacy Employer',role:'Coordinator',sort_order:0,start_date:'2021-11-01',end_date:'2022-02-01'}
  await save({work_experience:[base]});assert.equal((await rows())[0].start_date_precision,null)
  const fresh={company:'Known Employer',role:'Engineer',sort_order:1,start_date:'2021-01-01',start_date_precision:'year',end_date:'2022-01-17',end_date_precision:'day'}
  await save({work_experience:[base,fresh]})
  let all=await rows();const known=all[1];assert.equal(known.start_date_precision,'year');assert.equal(known.end_date_precision,'day')
  // An older client can change other facts, but cannot erase date precision.
  const oldClient={id:known.id,company:'Known Employer renamed',role:'Engineer',sort_order:1,start_date:'2021-01-01',end_date:'2022-01-17'}
  await save({work_experience:[base,oldClient]});all=await rows();assert.equal(all[1].start_date_precision,'year');assert.equal(all[1].end_date_precision,'day')
  await save({work_experience:[base,{...oldClient,start_date_precision:null,end_date_precision:null}]});assert.equal((await rows())[1].start_date_precision,'year')
  // Collection union keys cannot null another row's unchanged precision/date.
  await save({work_experience:[{id:legacy.id,company:'Legacy Employer',role:'Coordinator',sort_order:0},{...oldClient,start_date_precision:'year',end_date_precision:'day'}]})
  all=await rows();assert.equal(all[0].start_text,'2021-11-01');assert.equal(all[0].start_date_precision,null)
  // Any compatibility error rolls parent and every child change back.
  for (const bad of [{...oldClient,start_date:'2020-01-01'},{company:'No precision',role:'New',sort_order:2,start_date:'2020-01-01'},{...oldClient,start_date_precision:'month',start_date:'2021-02-02'},{...oldClient,start_date_precision:'week'},{...oldClient,start_date:'01/01/2021',start_date_precision:'day'},{...oldClient,start_date:'2021-02-29',start_date_precision:'day'}]) {
    await assert.rejects(()=>save({work_experience:[base,bad]}, {...profile,full_name:'Must roll back'}))
    assert.equal((await asUser(db,owner,()=>db.query('select full_name from public.career_profiles'))).rows[0].full_name,profile.full_name)
    assert.equal((await rows())[1].company,'Known Employer renamed')
  }
  const conflict=await save({work_experience:[]},profile,'2000-01-01T00:00:00Z');assert.equal(conflict.status,'conflict');assert.equal((await rows()).length,2)
  await save({work_experience:[base,{...oldClient,start_date:null,end_date:null}]});all=await rows();assert.equal(all[1].start_text,null);assert.equal(all[1].start_date_precision,null);assert.equal(all[1].end_date_precision,null)
  // Month/year/day storage anchors remain distinct even if the SQL date collides.
  const certs=['year','month','day'].map((precision,i)=>({name:'Synthetic certificate '+i,sort_order:i,issue_date:'2021-01-01',issue_date_precision:precision,expiry_date:null,expiry_date_precision:null}))
  await save({certifications:certs});assert.deepEqual((await asUser(db,owner,()=>db.query('select issue_date_precision from public.profile_certifications order by sort_order'))).rows.map(r=>r.issue_date_precision),['year','month','day'])
  assert.equal((await asUser(db,other,()=>db.query('select * from public.profile_work_experience'))).rows.length,0,'owner isolation remains in force')
  console.log('PASS DATE-096 persistence: no legacy backfill; distinct precision; mixed old/new clients; atomic rollback; stale version; explicit clear; owner isolation')
} finally {await db.close()}
