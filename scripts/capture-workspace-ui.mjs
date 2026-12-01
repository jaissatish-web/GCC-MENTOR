/**
 * Screenshots of the NEW Career Profile workspace, desktop and mobile.
 *
 *   set GCC_QA_PASSWORD=...
 *   node scripts/capture-workspace-ui.mjs
 *
 * Drives the REAL production app with the QA account. Because the account already
 * has a saved Career Profile (id 37d4972b…), opening /profile exercises the
 * RETURNING-USER path: the at-a-glance workspace with real data. No model call is
 * needed, so this works even while the daily extraction allowance is spent.
 *
 * Writes .audit-shots/workspace/*.png
 */
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer'

const APP = process.env.GCC_APP_ORIGIN || 'http://127.0.0.1:3111'
const EMAIL = 'pafop60287@gotypes.com'
const PASSWORD = process.env.GCC_QA_PASSWORD
const OUT = path.resolve('.audit-shots/workspace')
if (!PASSWORD) { console.error('Set GCC_QA_PASSWORD'); process.exit(2) }
fs.mkdirSync(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

const findings = []
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1200 })

  console.log('signing in...')
  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 25000 })
  await page.type('input[type="email"], input[name="email"]', EMAIL, { delay: 8 })
  await page.type('input[type="password"], input[name="password"]', PASSWORD, { delay: 8 })
  await page.click('button[type="submit"]')
  await page.waitForFunction(() => !/\/login/.test(location.pathname), { timeout: 90000 })
  console.log('  ->', page.url())

  // The summary view IS the new workspace. It settles fast: no model call.
  console.log('opening /profile ...')
  await page.goto(`${APP}/profile`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForFunction(
    () => /sections have information|details need checking|detail needs checking|Nothing is waiting/i.test(document.body.innerText),
    { timeout: 60000, polling: 400 },
  )
  await new Promise((r) => setTimeout(r, 2500))

  const shoot = async (name, full = false) => {
    await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full })
    console.log(`  shot -> ${name}.png${full ? ' (full page)' : ''}`)
  }

  // ---- DESKTOP ------------------------------------------------------------
  await shoot('01-desktop-workspace')
  await shoot('02-desktop-workspace-full', true)

  findings.push({
    desktopText: await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 900)),
  })
  findings.push({
    cardCount: await page.evaluate(() => {
      // Each section card is a button inside a list of cards.
      const cards = [...document.querySelectorAll('ul > li > button')]
      return cards.filter((b) => /item|Nothing recorded|position|skill|certificate|qualification|field|detail|summary|entry|licence/i.test(b.textContent || '')).length
    }),
  })
  findings.push({
    reviewBanner: await page.evaluate(() => {
      const m = document.body.innerText.match(/(\d+)\s+(details?|detail)\s+need/i)
      return m ? m[0] : (/(Nothing is waiting)/i.exec(document.body.innerText)?.[0] ?? 'neither found')
    }),
  })
  findings.push({
    filtersPresent: await page.evaluate(() => /All sections/i.test(document.body.innerText) && /Needs review/i.test(document.body.innerText)),
  })
  findings.push({
    addSectionPresent: await page.evaluate(() => /Add section/i.test(document.body.innerText)),
  })

  // The Needs Review filter must actually change what is shown.
  const beforeFilter = await page.evaluate(() => document.querySelectorAll('ul > li > button').length)
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /^Needs review/i.test((x.textContent || '').trim()))
    if (b) b.click()
  })
  await new Promise((r) => setTimeout(r, 1200))
  const afterFilter = await page.evaluate(() => document.querySelectorAll('ul > li > button').length)
  findings.push({ filterEffect: `cards before ${beforeFilter} -> after ${afterFilter}` })
  await shoot('03-desktop-needs-review')
  // back to all
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /^All sections/i.test((x.textContent || '').trim()))
    if (b) b.click()
  })
  await new Promise((r) => setTimeout(r, 800))

  // ---- MOBILE -------------------------------------------------------------
  console.log('mobile viewport...')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await new Promise((r) => setTimeout(r, 2500))
  await page.evaluate(() => window.scrollTo(0, 0))
  await new Promise((r) => setTimeout(r, 600))
  await shoot('04-mobile-workspace')
  await page.evaluate(() => window.scrollTo(0, 620))
  await new Promise((r) => setTimeout(r, 600))
  await shoot('05-mobile-cards')
  findings.push({
    mobileOverflow: await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2),
  })
  findings.push({
    touchTargets: await page.evaluate(() => {
      const small = [...document.querySelectorAll('button')].filter((b) => {
        const r = b.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && r.height < 36
      })
      return `${small.length} buttons under 36px tall`
    }),
  })

  // ---- the editor it points at -------------------------------------------
  await page.setViewport({ width: 1440, height: 1200 })
  await new Promise((r) => setTimeout(r, 800))
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /Edit Career Profile/i.test(x.textContent || ''))
    if (b) b.click()
  })
  await new Promise((r) => setTimeout(r, 4000))
  await shoot('06-desktop-editor')
  findings.push({ editorUrl: page.url() })
} catch (e) {
  findings.push({ stopped: e.message })
  console.log('STOPPED: ' + e.message)
} finally { await browser.close() }

console.log('\n================ FINDINGS ================')
for (const f of findings) {
  for (const [k, v] of Object.entries(f)) console.log(`${k}: ${String(v).slice(0, 600)}`)
}
fs.writeFileSync(path.join(OUT, 'findings.json'), JSON.stringify(findings, null, 2))
