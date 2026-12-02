/**
 * Does Career Profile extraction work right now?
 *
 *   set GCC_QA_PASSWORD=...
 *   node scripts/live-extraction-check.mjs
 *
 * Calls the DEPLOYED /api/parse/text from inside a signed-in browser session and
 * reports the true status. Distinguishes the three failure modes the founder
 * asked about:
 *   402  GCC Mentor's own credit gate (optimize/cover-letter only, NOT this path)
 *   429  the daily extraction allowance (reserveAiAction)
 *   5xx  the AI provider, i.e. a genuine OpenRouter problem
 */
import fs from 'node:fs'
import puppeteer from 'puppeteer'

const APP = process.env.GCC_APP_ORIGIN || 'https://gcc-mentor.vercel.app'
const EMAIL = 'pafop60287@gotypes.com'
const PASSWORD = process.env.GCC_QA_PASSWORD
if (!PASSWORD) { console.error('Set GCC_QA_PASSWORD'); process.exit(2) }

const text = fs.existsSync('tmp/parser-lab/founder-resume.txt')
  ? fs.readFileSync('tmp/parser-lab/founder-resume.txt', 'utf8')
  : null
if (!text) { console.error('resume text missing — run the journey capture first'); process.exit(2) }

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage()
  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 25000 })
  await page.type('input[type="email"], input[name="email"]', EMAIL, { delay: 8 })
  await page.type('input[type="password"], input[name="password"]', PASSWORD, { delay: 8 })
  await page.click('button[type="submit"]')
  await page.waitForFunction(() => !/\/login/.test(location.pathname), { timeout: 90000 })
  console.log('signed in\n')

  const t0 = Date.now()
  const r = await page.evaluate(async (t) => {
    const res = await fetch('/api/parse/text', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: t }),
    })
    let body
    try { body = await res.json() } catch { body = { raw: await res.text().catch(() => '') } }
    return { status: res.status, body }
  }, text)
  const secs = ((Date.now() - t0) / 1000).toFixed(1)

  console.log(`STATUS ${r.status}  (${secs}s)`)
  const b = r.body || {}
  if (r.status === 200 && b.draft) {
    const d = b.draft
    console.log('\nEXTRACTION WORKS')
    console.log(`  jobs ${d.work_experience?.length ?? 0} · skills ${d.skills?.length ?? 0} · certs ${d.certifications?.length ?? 0} · education ${d.education?.length ?? 0} · additional ${d.additional_information?.length ?? 0}`)
    console.log(`  projects ${d.projects?.length ?? 0}`)
    console.log(`  host ${b.report?.host ?? '—'} · attempts ${b.report?.attempts ?? '—'} · warnings ${b.report?.warnings?.length ?? 0}`)
  } else {
    console.log('\nNOT A DRAFT')
    console.log('  error: ' + (b.error ?? '(none)'))
    console.log('  code:  ' + (b.code ?? '(none)'))
    console.log('\nINTERPRETATION')
    if (r.status === 429) console.log('  429 = the daily extraction allowance is spent (reserveAiAction), not an OpenRouter fault.')
    else if (r.status === 402) console.log('  402 = GCC Mentor credit gate. Should NOT occur on this route.')
    else if (r.status >= 500) console.log('  5xx = the AI provider path. This is the one that could be OpenRouter.')
    else console.log('  ' + r.status + ' — see the body above.')
  }
} finally { await browser.close() }
