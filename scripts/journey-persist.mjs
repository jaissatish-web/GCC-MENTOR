/**
 * Save the Career Profile and verify it persisted in the database.
 *
 *   set GCC_QA_PASSWORD=...
 *   node scripts/journey-persist.mjs
 *
 * Uses page.evaluate for the save click so no navigation wait can mask the
 * result, then reads the profile back from the DATABASE as the owner.
 */
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer'

const APP = 'https://gcc-mentor.vercel.app'
const SB = 'https://wfdcsdecbnsyvoluuuox.supabase.co'
const SBKEY = 'sb_publishable_rqlwaC226h3FoeEowfIvuQ_x336WJ1H'
const EMAIL = 'pafop60287@gotypes.com'
const PASSWORD = process.env.GCC_QA_PASSWORD
const OUT = path.resolve('.audit-shots/journey')
if (!PASSWORD) { console.error('Set GCC_QA_PASSWORD'); process.exit(2) }

const out = {}

async function token() {
  const t = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: { apikey: SBKEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  }).then((r) => r.json())
  return t.access_token
}
async function dbState() {
  const tok = await token()
  if (!tok) return { error: 'auth failed' }
  const H = { apikey: SBKEY, Authorization: `Bearer ${tok}` }
  const prof = await fetch(`${SB}/rest/v1/career_profiles?select=id,full_name,email,phone,current_location,professional_summary,updated_at`, { headers: H }).then((r) => r.json())
  if (!Array.isArray(prof) || !prof.length) return { saved: false }
  const id = prof[0].id
  const kids = {}
  for (const [tbl, key] of [['profile_work_experience', 'work_experience'], ['profile_skills', 'skills'], ['profile_certifications', 'certifications'], ['profile_education', 'education'], ['profile_additional_information', 'additional_information']]) {
    const rows = await fetch(`${SB}/rest/v1/${tbl}?select=id&profile_id=eq.${id}`, { headers: H }).then((r) => r.json())
    kids[key] = Array.isArray(rows) ? rows.length : 0
  }
  const jobs = await fetch(`${SB}/rest/v1/profile_work_experience?select=company,role,start_date,end_date&profile_id=eq.${id}&order=sort_order`, { headers: H }).then((r) => r.json())
  return { saved: true, profile: prof[0], children: kids, jobs: Array.isArray(jobs) ? jobs.slice(0, 12) : [] }
}

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1200 })

  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 25000 })
  await page.type('input[type="email"], input[name="email"]', EMAIL, { delay: 8 })
  await page.type('input[type="password"], input[name="password"]', PASSWORD, { delay: 8 })
  await page.click('button[type="submit"]')
  await page.waitForFunction(() => !/\/login/.test(location.pathname), { timeout: 90000 })
  console.log('signed in')

  out.before = await dbState()
  console.log('before:', JSON.stringify(out.before.children ?? out.before))

  // the real flow
  await page.goto(`${APP}/onboarding`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForFunction(() => /Upload a file|Paste your resume/i.test(document.body.innerText), { timeout: 30000 })
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /paste your resume/i.test(x.textContent || '')); if (b) b.click() })
  await new Promise((r) => setTimeout(r, 700))
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^continue$/i.test((x.textContent || '').trim())); if (b) b.click() })
  await page.waitForSelector('textarea', { timeout: 20000 })
  const text = fs.readFileSync('tmp/parser-lab/founder-resume.txt', 'utf8')
  await page.$eval('textarea', (el, t) => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set
    set.call(el, t); el.dispatchEvent(new Event('input', { bubbles: true }))
  }, text)
  await new Promise((r) => setTimeout(r, 400))
  const t0 = Date.now()
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /start extraction/i.test(x.textContent || '')); if (b && !b.disabled) b.click() })
  await page.waitForFunction(() => /\/profile/.test(location.pathname), { timeout: 180000 })
  out.extractionSeconds = Math.round((Date.now() - t0) / 1000)
  console.log(`extracted in ${out.extractionSeconds}s`)

  await page.waitForFunction(() => /Review your Career Profile/i.test(document.body.innerText), { timeout: 90000 })
  await new Promise((r) => setTimeout(r, 5000))

  // tick the acknowledgement, then save — and watch the network so the result
  // is proven rather than inferred from a screenshot.
  await page.evaluate(() => { const cb = document.querySelector('#v4-profile-confirm'); if (cb && !cb.checked) cb.click() })
  await new Promise((r) => setTimeout(r, 800))

  const calls = []
  page.on('response', (r) => { if (/\/api\/profile/.test(r.url())) calls.push(`${r.request().method()} ${r.url().replace(APP, '')} -> ${r.status()}`) })

  out.saveClicked = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /save career profile/i.test(x.textContent || ''))
    if (b && !b.disabled) { b.click(); return true }
    return false
  })
  await new Promise((r) => setTimeout(r, 12000))

  out.apiCalls = calls
  out.urlAfterSave = page.url()
  out.afterSaveText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 700))
  await page.screenshot({ path: path.join(OUT, '20-after-save.png') })
  console.log('after save ->', out.urlAfterSave)
  console.log('api calls:', calls.join(' | ') || '(none seen)')

  out.after = await dbState()
  console.log('after:', JSON.stringify(out.after.children ?? out.after))
} catch (e) {
  out.stopped = e.message
  console.log('STOPPED: ' + e.message)
} finally { await browser.close() }

fs.writeFileSync(path.join(OUT, 'persist-findings.json'), JSON.stringify(out, null, 2))
console.log('\n================ RESULTS ================')
console.log(JSON.stringify(out, null, 2).slice(0, 3000))
