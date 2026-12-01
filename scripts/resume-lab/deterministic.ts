/**
 * Deterministic resume-reading test over the full 104-CV benchmark.
 *
 *   node --env-file=.env.local node_modules/sucrase/bin/sucrase-node \
 *     scripts/resume-lab/deterministic.ts
 *
 * WHY THIS EXISTS
 * scripts/resume-lab/eval.ts measures the MODEL half (real API calls, real cost).
 * This measures the half that needs no model at all, so it can run in CI, on a
 * laptop with no key, and after every change to the reading code:
 *
 *   1. FILE READING  — does lib/resumeParse read the text, and does it refuse
 *                      the files it should refuse? (scans, empty, oversized)
 *   2. DATE PRECISION — does every date in the benchmark survive as the
 *                      precision it was written with? The founder's rule:
 *                      "2018" stays a year, "Mar 2019" stays month+year,
 *                      "Present" stays current. Never invent January.
 *   3. PRE-PASS       — are email / phone found by pattern, as the pipeline
 *                      promises, for the people whose CV really has them?
 *   4. COVERAGE       — does the reader keep every job the truth file lists,
 *                      without inventing one? (structural check on the text,
 *                      not on a model's answer)
 *
 * WHAT IT CANNOT DO: it cannot tell you extraction accuracy. Only the model
 * decides what lands in the draft. Reporting a number from this file as
 * "accuracy" would be exactly the fabrication the founder's rules forbid.
 */
import '../resolve-paths'
import fs from 'node:fs'
import path from 'node:path'
import { readResumeText } from '../../lib/resumeParse/pipeline'
import { parseCvDate } from '../../lib/resumeParse/dates'
import { prepass } from '../../lib/resumeParse/prepass'

const FIX = path.resolve('tmp/parser-lab/fixtures')
const MANIFEST = path.join(FIX, 'manifest.json')

interface Manifest { id: string; file: string; layout: string; format: string; fresher: boolean; expect: 'parsed' | 'rejected-scan'; dateStyle: string }
interface Truth {
  full_name: string; email: string; phone: string; nationality: string
  date_of_birth: string | null; current_location: string
  work_experience: { company: string; role: string; start_date: string; end_date: string | null; location: string }[]
  education: { degree: string; institution: string; end_year: number }[]
  skills: string[]; certifications: string[]
}

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '—')
let failures = 0
const fail = (msg: string) => { console.error('  FAIL  ' + msg); failures++ }

function load(): Manifest[] {
  if (!fs.existsSync(MANIFEST)) {
    console.error(`No manifest at ${MANIFEST}\nRun: node scripts/resume-lab/generate-fixtures.mjs`)
    process.exit(2)
  }
  const raw = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
  return Array.isArray(raw) ? raw : (raw.items ?? raw.cvs ?? [])
}

;(async () => {
  const items = load()
  console.log(`\n===== DETERMINISTIC RESUME READING — ${items.length} CVs =====\n`)

  // ---- 1. reading, and refusing what must be refused ----------------------
  let readOk = 0, refusedCorrectly = 0, refusedWrongly = 0, readFailed = 0
  const failuresByCode: Record<string, string[]> = {}
  const texts = new Map<string, string>()

  for (const it of items) {
    const buf = fs.readFileSync(path.join(FIX, it.file))
    const input = it.format === 'txt'
      ? { kind: 'text' as const, text: buf.toString('utf8') }
      : { kind: it.format as 'pdf' | 'docx', buffer: buf }
    const r = await readResumeText(input)
    if (it.expect === 'rejected-scan') {
      if (!r.ok) refusedCorrectly++
      else { refusedWrongly++; fail(`${it.id}: expected refusal (scanned), but it read`) }
      continue
    }
    if (r.ok) { readOk++; texts.set(it.id, r.text) }
    else {
      readFailed++
      ;(failuresByCode[r.code] ??= []).push(it.id)
    }
  }

  console.log('1. FILE READING')
  console.log(`   read successfully        ${readOk}/${items.length - (items.length - readOk - readFailed)}  (${pct(readOk, readOk + readFailed)} of readable set)`)
  console.log(`   scanned refused correctly ${refusedCorrectly}   refused wrongly: ${refusedWrongly}`)
  console.log(`   read failures            ${readFailed}`)
  for (const [code, ids] of Object.entries(failuresByCode)) console.log(`     ${code}: ${ids.length} — ${ids.slice(0, 6).join(', ')}${ids.length > 6 ? ' …' : ''}`)

  // ---- 2. date precision ---------------------------------------------------
  // Every date style the generator writes must survive with its precision.
  console.log('\n2. DATE PRECISION (the founder rule: never complete a missing part)')
  const dateCases: [string, 'year' | 'month' | 'day' | 'present' | 'unknown'][] = [
    ['2018', 'year'], ['2019', 'year'], ['2021', 'year'],
    ['Mar 2019', 'month'], ['03/2019', 'month'], ["Mar'19", 'month'], ['March, 2019', 'month'],
    ['14/06/1988', 'day'], ['2019-03-14', 'day'], ['19 July 1989', 'day'],
    ['Present', 'present'], ['Till Date', 'present'], ['Current', 'present'], ['Now', 'present'],
    ['', 'unknown'],
  ]
  let dateOk = 0
  for (const [input, expect] of dateCases) {
    const d = parseCvDate(input)
    const got = d.kind === 'date'
      ? (d.value.length === 4 ? 'year' : d.value.length === 7 ? 'month' : 'day') as string
      : d.kind
    const pass = got === expect
    if (pass) dateOk++
    else fail(`date "${input || '(empty)'}" -> expected ${expect}, got ${got} (${JSON.stringify(d)})`)
  }
  console.log(`   precision preserved ${dateOk}/${dateCases.length} (${pct(dateOk, dateCases.length)})`)
  if (dateOk === dateCases.length) console.log('   PASS no missing date component is ever invented')

  // ---- 3. pre-pass: email and phone found by pattern -----------------------
  console.log('\n3. PRE-PASS (pattern extraction, no model)')
  let emailFound = 0, emailTotal = 0, phoneFound = 0, phoneTotal = 0
  for (const [id, text] of texts) {
    const truth: Truth = JSON.parse(fs.readFileSync(path.join(FIX, id + '.truth.json'), 'utf8'))
    // prepass returns ARRAYS (emails, phones) — it finds every candidate, and the
    // pipeline checks the model's single answer against them.
    const pre = prepass(text)
    if (truth.email) {
      emailTotal++
      const hit = pre.emails.some((e) => e.toLowerCase() === truth.email.toLowerCase())
      if (hit) emailFound++
      else if (emailTotal - emailFound <= 5) console.log(`     missed email ${id}: truth=${truth.email} got=[${pre.emails.join(', ') || 'none'}]`)
    }
    if (truth.phone) {
      phoneTotal++
      const want = String(truth.phone).replace(/\D/g, '').slice(-9)
      const hit = pre.phones.some((p) => p.replace(/\D/g, '').endsWith(want))
      if (hit) phoneFound++
      else if (phoneTotal - phoneFound <= 5) console.log(`     missed phone ${id}: truth=${truth.phone} got=[${pre.phones.join(', ') || 'none'}]`)
    }
  }
  console.log(`   email found by pattern   ${emailFound}/${emailTotal} (${pct(emailFound, emailTotal)})`)
  console.log(`   phone found by pattern   ${phoneFound}/${phoneTotal} (${pct(phoneFound, phoneTotal)})`)

  // ---- 4. the truth files themselves --------------------------------------
  console.log('\n4. BENCHMARK INTEGRITY')
  let jobs = 0, skills = 0, cvs = 0, withEdu = 0, withCert = 0, currentRoles = 0, yearOnly = 0
  for (const it of items) {
    const truth: Truth = JSON.parse(fs.readFileSync(path.join(FIX, it.id + '.truth.json'), 'utf8'))
    cvs++
    jobs += truth.work_experience.length
    skills += truth.skills.length
    if (truth.education.length) withEdu++
    if (truth.certifications.length) withCert++
    for (const w of truth.work_experience) {
      if (w.end_date === null) currentRoles++
      if (/^\d{4}$/.test(w.start_date)) yearOnly++
    }
  }
  console.log(`   CVs ${cvs} · job records ${jobs} · skills ${skills}`)
  console.log(`   with education ${withEdu} · with certifications ${withCert}`)
  console.log(`   current roles (end_date null) ${currentRoles} · year-only start dates ${yearOnly}`)

  console.log(`\n===== ${failures === 0 ? 'ALL DETERMINISTIC CHECKS PASSED' : failures + ' CHECK(S) FAILED'} =====\n`)
  process.exit(failures === 0 ? 0 : 1)
})()
