/**
 * Resume vs saved Career Profile — a real comparison, not an assumption.
 *
 *   set GCC_QA_PASSWORD=...
 *   node scripts/compare-resume-to-profile.mjs
 *
 * Reads the SAVED profile from the database as the owner, reads the ORIGINAL
 * resume text, and reports what survived, what changed, and what did not arrive.
 * Also answers the specific question: 6 additional_information records were
 * extracted, 5 were saved — where did the sixth go?
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
require('sucrase/register')
require('./resolve-paths.ts')

const SB = 'https://wfdcsdecbnsyvoluuuox.supabase.co'
const SBKEY = 'sb_publishable_rqlwaC226h3FoeEowfIvuQ_x336WJ1H'
const EMAIL = 'pafop60287@gotypes.com'
const PASSWORD = process.env.GCC_QA_PASSWORD
if (!PASSWORD) { console.error('Set GCC_QA_PASSWORD'); process.exit(2) }

const OUT = path.resolve('.audit-shots/journey')
const sourceText = fs.readFileSync('tmp/parser-lab/founder-resume.txt', 'utf8')
const extracted = JSON.parse(fs.readFileSync(path.join(OUT, 'extraction.json'), 'utf8'))

async function tok() {
  const t = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: SBKEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  }).then((r) => r.json())
  return t.access_token
}

const token = await tok()
if (!token) { console.error('auth failed'); process.exit(1) }
const H = { apikey: SBKEY, Authorization: `Bearer ${token}` }
const get = async (p) => fetch(`${SB}/rest/v1/${p}`, { headers: H }).then((r) => r.json())

const prof = (await get('career_profiles?select=*'))[0]
if (!prof) { console.error('no saved profile'); process.exit(1) }
const pid = prof.id

const saved = {
  work: await get(`profile_work_experience?select=*&profile_id=eq.${pid}&order=sort_order`),
  skills: await get(`profile_skills?select=*&profile_id=eq.${pid}&order=sort_order`),
  certs: await get(`profile_certifications?select=*&profile_id=eq.${pid}&order=sort_order`),
  edu: await get(`profile_education?select=*&profile_id=eq.${pid}&order=sort_order`),
  addl: await get(`profile_additional_information?select=*&profile_id=eq.${pid}&order=sort_order`),
}

const D = extracted.draft
const line = (s) => console.log(s)

line('\n================ EXTRACTED vs SAVED ================\n')
line('                    extracted   saved')
for (const [label, e, s] of [
  ['work_experience', D.work_experience?.length ?? 0, saved.work.length],
  ['skills', D.skills?.length ?? 0, saved.skills.length],
  ['certifications', D.certifications?.length ?? 0, saved.certs.length],
  ['education', D.education?.length ?? 0, saved.edu.length],
  ['additional_info', D.additional_information?.length ?? 0, saved.addl.length],
  ['projects', D.projects?.length ?? 0, 0],
]) {
  const flag = e === s ? '' : '   <-- DIFFERS'
  line(`${label.padEnd(20)}${String(e).padStart(5)}${String(s).padStart(10)}${flag}`)
}

line('\n--- THE 6 vs 5 QUESTION ---')
const exA = D.additional_information ?? []
line(`extracted ${exA.length} records:`)
exA.forEach((a, i) => line(`  ${i + 1}. [${a.category_name ?? '—'}] "${String(a.label).slice(0, 40)}" = ${String(a.value).slice(0, 60)}`))
line(`\nsaved ${saved.addl.length} records:`)
saved.addl.forEach((a, i) => line(`  ${i + 1}. [${a.category_name ?? '—'}] "${String(a.label).slice(0, 40)}" = ${String(a.value).slice(0, 60)}`))

const savedVals = new Set(saved.addl.map((a) => String(a.value).trim()))
const missing = exA.filter((a) => !savedVals.has(String(a.value).trim()))
line(`\nextracted records NOT present in the saved set: ${missing.length}`)
for (const m of missing) {
  line(`  -> [${m.category_name ?? '—'}] "${m.label}" = ${String(m.value).slice(0, 80)}`)
  // Why would it be dropped? normalizeDraft turns a headline into its own row,
  // and the review screen may render it separately from the section list.
  const isHeadlineish = /headline|title|designation/i.test(String(m.label || '')) || /headline/i.test(String(m.category_name || ''))
  line(`     headline-like label? ${isHeadlineish}`)
}
const headlineRow = saved.addl.find((a) => a.category_name === 'Resume headline')
line(`\nrow saved under category "Resume headline": ${headlineRow ? `YES — "${headlineRow.label}" = ${String(headlineRow.value).slice(0, 70)}` : 'no'}`)

line('\n--- EMPLOYMENT: source vs saved ---')
line(`source mentions ${(sourceText.match(/\b(19|20)\d{2}\b/g) || []).length} year tokens`)
saved.work.forEach((w, i) => line(`  ${i + 1}. ${String(w.role).slice(0, 38).padEnd(38)} | ${String(w.company).slice(0, 30).padEnd(30)} | ${w.start_date} → ${w.end_date ?? 'present'} | prec ${w.start_date_precision ?? '—'}`))

line('\n--- SKILLS (first 25 of ' + saved.skills.length + ') ---')
line('  ' + saved.skills.slice(0, 25).map((s) => s.name).join(' · '))

line('\n--- CERTIFICATIONS ---')
saved.certs.forEach((c) => line(`  ${c.name} | issuer: ${c.issuer ?? '—'} | ${c.issue_date ?? '—'} → ${c.expiry_date ?? '—'}`))

line('\n--- EDUCATION ---')
saved.edu.forEach((e) => line(`  ${e.degree} | ${e.institution} | ${e.start_year ?? '—'}-${e.end_year ?? '—'}`))

// What does the source contain that the profile does not?
line('\n--- COVERAGE CHECKS ---')
const checks = [
  ['NEOM mentioned in source', /NEOM/i.test(sourceText), JSON.stringify(saved.work).match(/NEOM/i) !== null || /NEOM/i.test(prof.professional_summary || '')],
  ['ADNOC mentioned in source', /ADNOC/i.test(sourceText), /ADNOC/i.test(prof.professional_summary || '') || JSON.stringify(saved.work).match(/ADNOC/i) !== null],
  ['Saudi Aramco mentioned', /Aramco/i.test(sourceText), /Aramco/i.test(prof.professional_summary || '') || JSON.stringify(saved).match(/Aramco/i) !== null],
  ['Iqama mentioned', /iqama/i.test(sourceText), /iqama/i.test(JSON.stringify(saved)) || /iqama/i.test(prof.professional_summary || '')],
  ['LinkedIn captured', /linkedin/i.test(sourceText), Boolean(prof.linkedin_url)],
  ['Passport/visa field', /visa|iqama/i.test(sourceText), Boolean(prof.visa_status)],
]
for (const [name, inSource, inProfile] of checks) {
  line(`  ${inSource ? 'present in source' : 'absent from source'}  |  ${inProfile ? 'ARRIVED' : 'NOT in profile'}   ${name}`)
}

line('\n--- DATES PRECISION (the founder rule) ---')
const precCounts = saved.work.reduce((a, w) => { a[w.start_date_precision ?? 'null'] = (a[w.start_date_precision ?? 'null'] || 0) + 1; return a }, {})
line('  start_date_precision distribution: ' + JSON.stringify(precCounts))
line('  every date is a real ISO date? ' + saved.work.every((w) => !w.start_date || /^\d{4}-\d{2}-\d{2}$/.test(w.start_date)))

fs.writeFileSync(path.join(OUT, 'comparison.json'), JSON.stringify({ extracted: D, saved, profile: prof }, null, 2))
line('\nsaved .audit-shots/journey/comparison.json')
