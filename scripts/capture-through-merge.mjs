/**
 * Reach the review workspace THROUGH the merge choice, so the new extraction
 * summary can be seen. The merge screen sits in front of /profile/review whenever
 * a profile already exists, which is why opening the URL directly never showed it.
 */
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer'

const APP = process.env.GCC_APP_ORIGIN || 'http://127.0.0.1:3111'
const EMAIL = 'pafop60287@gotypes.com'
const PASSWORD = process.env.GCC_QA_PASSWORD
const OUT = path.resolve('.audit-shots/summary')
if (!PASSWORD) { console.error('Set GCC_QA_PASSWORD'); process.exit(2) }
fs.mkdirSync(OUT, { recursive: true })
const tag = process.env.GCC_CAPTURE_TAG || 'local'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const facts = { origin: APP }
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1200 })
  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 25000 })
  await page.type('input[type="email"], input[name="email"]', EMAIL, { delay: 8 })
  await page.type('input[type="password"]', PASSWORD, { delay: 8 })
  await page.click('button[type="submit"]')
  await page.waitForFunction(() => !/\/login/.test(location.pathname), { timeout: 90000 })

  await page.goto(`${APP}/profile/review`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await new Promise((r) => setTimeout(r, 5000))

  // Choose "Review what this resume adds" — the recommended, non-destructive merge.
  const clicked = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /Review what this resume adds/i.test(x.textContent || ''))
    if (b) { b.click(); return true }
    return false
  })
  facts.mergeClicked = clicked
  console.log('merge choice clicked: ' + clicked)

  // Wait for the review workspace (or the summary) to appear.
  await page.waitForFunction(
    () => /Review your Career Profile|CV has been read|extraction-summary-heading/i.test(document.body.innerHTML),
    { timeout: 90000, polling: 500 },
  ).catch(() => {})
  await new Promise((r) => setTimeout(r, 5000))

  facts.url = page.url()
  facts.hasSummary = await page.evaluate(() => Boolean(document.getElementById('extraction-summary-heading')))
  facts.summaryText = await page.evaluate(() => {
    const h = document.getElementById('extraction-summary-heading')
    return h?.closest('section')?.innerText.replace(/\s+/g, ' ').slice(0, 450) ?? null
  })
  facts.countCards = await page.evaluate(() => {
    const h = document.getElementById('extraction-summary-heading')
    return h ? h.closest('section').querySelectorAll('li').length : 0
  })
  facts.bodyPreview = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400))

  await page.screenshot({ path: path.join(OUT, `${tag}-summary-top.png`) })
  await page.screenshot({ path: path.join(OUT, `${tag}-summary-full.png`), fullPage: true })
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 })
  await new Promise((r) => setTimeout(r, 2500))
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: path.join(OUT, `${tag}-summary-mobile.png`) })
  facts.mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)
  console.log('captured')
} catch (e) {
  facts.stopped = e.message
  console.log('STOPPED: ' + e.message)
} finally { await browser.close() }

console.log('\n=== FACTS ===')
for (const [k, v] of Object.entries(facts)) console.log(`${k}: ${String(v).slice(0, 450)}`)
fs.writeFileSync(path.join(OUT, `${tag}-summary-facts.json`), JSON.stringify(facts, null, 2))
