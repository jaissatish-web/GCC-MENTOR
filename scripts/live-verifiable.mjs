/**
 * What CAN be verified without the service-role key.
 *
 *   node scripts/live-verifiable.mjs
 *
 * The QA account now authenticates. Extraction itself needs
 * SUPABASE_SERVICE_ROLE_KEY (lib/ai/providerConfig.ts reads the AI key through a
 * service-role client, and migration 019 locks ai_provider_config to service_role
 * alone — correctly, because it holds a live API key).
 *
 * So this script proves the parts of the journey that do NOT need that key, and
 * is explicit about the one part that does. It never claims more than it ran.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
for (const line of fs.readFileSync('.env.local', 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim()
}
require('sucrase/register')
require('./resolve-paths.ts')

const BASE = 'https://rkcdpefomczvqkevcccl.supabase.co'
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
const EMAIL = 'pafop60287@gotypes.com'
const PASSWORD = process.env.GCC_QA_PASSWORD
if (!PASSWORD) { console.error('Set GCC_QA_PASSWORD'); process.exit(2) }

let pass = 0, fail = 0
const check = (name, cond, detail) => {
  if (cond) { console.log(`  PASS  ${name}`); pass++ }
  else { console.error(`  FAIL  ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail) : ''}`); fail++ }
}

;(async () => {
  console.log('\n===== LIVE VERIFICATION (GCC-MENTOR-TEST) =====\n')

  // ---- auth ---------------------------------------------------------------
  const sr = await fetch(`${BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  })
  const sj = await sr.json()
  check('QA account signs in', sr.ok, sj.error_code || sj.msg)
  if (!sr.ok) process.exit(1)
  const token = sj.access_token
  check('email is confirmed', Boolean(sj.user.email_confirmed_at))
  const H = { apikey: ANON, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const rest = async (p, init = {}) => {
    const r = await fetch(`${BASE}/rest/v1/${p}`, { ...init, headers: { ...H, ...(init.headers || {}) } })
    return { status: r.status, text: await r.text() }
  }

  // ---- the AI key is correctly unreachable --------------------------------
  console.log('\nAI provider configuration (must stay unreachable):')
  {
    const a = await fetch(`${BASE}/rest/v1/ai_provider_config?select=key`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } })
    check('anon cannot read ai_provider_config', a.status === 401 || a.status === 403, a.status)
    const u = await fetch(`${BASE}/rest/v1/ai_provider_config?select=key`, { headers: H })
    check('an authenticated user cannot read ai_provider_config', u.status === 401 || u.status === 403, u.status)
  }

  // ---- reading the founder's real resume ----------------------------------
  console.log('\nResume reading (the deterministic half of extraction):')
  const { readResumeText } = require('../lib/resumeParse/pipeline.ts')
  const buf = fs.readFileSync('C:\\Users\\dell\\Desktop\\Tailored_CV\\Satish_Jaiswal_CV_EMPGoWin_ATS.pdf')
  const read = await readResumeText({ kind: 'pdf', buffer: buf })
  check('the ATS PDF is read (not refused)', read.ok, read.ok ? undefined : read.code)
  if (read.ok) {
    check('text is a plausible CV length', read.text.length > 1000, read.text.length)
    check('the name line is present', /SATISH/i.test(read.text.slice(0, 200)))
    check('an email is found by pattern', require('../lib/resumeParse/prepass.ts').prepass(read.text).emails.length > 0)
    check('at least one phone is found by pattern', require('../lib/resumeParse/prepass.ts').prepass(read.text).phones.length > 0)
  }

  // ---- the schema the journey writes to -----------------------------------
  console.log('\nSchema the journey depends on:')
  for (const [table, label] of [
    ['career_profiles', 'career_profiles'],
    ['pending_profile_drafts', 'pending_profile_drafts'],
    ['profile_work_experience', 'profile_work_experience'],
    ['profile_skills', 'profile_skills'],
    ['profile_certifications', 'profile_certifications'],
    ['profile_education', 'profile_education'],
    ['profile_additional_information', 'profile_additional_information'],
  ]) {
    const r = await rest(`${table}?select=*&limit=1`)
    check(`${label} readable by its owner`, r.status === 200, `${r.status} ${r.text.slice(0, 80)}`)
  }

  // ---- migration 083 present? ---------------------------------------------
  const proj = await rest('profile_projects?select=*&limit=1')
  const has083 = proj.status === 200
  console.log(`\n  ${has083 ? 'PRESENT' : 'ABSENT'}  profile_projects (migration 083) — ${has083 ? 'readable' : proj.text.slice(0, 100)}`)
  if (!has083) console.log('        (expected: 083 is in PR #168, not merged or applied yet)')

  // ---- ownership isolation on the real database ---------------------------
  console.log('\nOwnership isolation (real RLS, not a stub):')
  {
    const mine = await rest('career_profiles?select=id')
    const rows = JSON.parse(mine.text || '[]')
    check('this account owns exactly its own rows', Array.isArray(rows) && rows.length <= 1, rows.length)
  }

  console.log(`\n===== ${pass} passed, ${fail} failed =====`)
  console.log('\nNOT VERIFIED HERE, and why:')
  console.log('  · AI extraction — needs SUPABASE_SERVICE_ROLE_KEY, which is server-only')
  console.log('    (migration 019 locks ai_provider_config to service_role precisely so a')
  console.log('     live API key cannot be read with a user session).')
  console.log('  · Saving a Career Profile through the UI — the same key is required by')
  console.log('    the provider path, and the browser flow cannot be driven without it.')
  console.log('  · Screenshots — need a browser session with that key configured.')
  process.exit(fail ? 1 : 0)
})().catch((e) => { console.error('FAILED: ' + e.message); process.exit(1) })
