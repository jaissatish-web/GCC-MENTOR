/**
 * Screenshot the redesigned onboarding chooser, desktop and mobile.
 *
 *   set GCC_QA_PASSWORD=...
 *   GCC_APP_ORIGIN=http://127.0.0.1:3111 node scripts/capture-onboarding.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer'

const APP = process.env.GCC_APP_ORIGIN || 'http://127.0.0.1:3111'
const EMAIL = 'pafop60287@gotypes.com'
const PASSWORD = process.env.GCC_QA_PASSWORD
const OUT = path.resolve('.audit-shots/onboarding')
if (!PASSWORD) { console.error('Set GCC_QA_PASSWORD'); process.exit(2) }
fs.mkdirSync(OUT, { recursive: true })

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const facts = {}
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1000 })
  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 25000 })
  await page.type('input[type="email"], input[name="email"]', EMAIL, { delay: 8 })
  await page.type('input[type="password"]', PASSWORD, { delay: 8 })
  await page.click('button[type="submit"]')
  await page.waitForFunction(() => !/\/login/.test(location.pathname), { timeout: 90000 })

  await page.goto(`${APP}/onboarding`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForFunction(() => /Let's build your Career Profile|Upload a file/i.test(document.body.innerText), { timeout: 40000 })
  await new Promise((r) => setTimeout(r, 2000))

  facts.chooserText = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 500))
  facts.optionCount = await page.evaluate(() => [...document.querySelectorAll('button[aria-pressed]')].length)
  facts.usesRealIcons = await page.evaluate(() => {
    // Heroicons render as <svg>; the old glyphs were bare text nodes.
    const cards = [...document.querySelectorAll('button[aria-pressed]')]
    return cards.length > 0 && cards.every((c) => c.querySelector('svg'))
  })
  facts.noGlyphText = await page.evaluate(() => !/[↑¶✎⌾]/.test(document.body.innerText))
  facts.continueDisabledBeforeChoice = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /^Continue$/i.test((x.textContent || '').trim()))
    return b ? b.disabled : null
  })

  await page.screenshot({ path: path.join(OUT, '01-desktop-chooser.png') })
  // select upload to show the selected state
  await page.evaluate(() => { const b = [...document.querySelectorAll('button[aria-pressed]')][0]; if (b) b.click() })
  await new Promise((r) => setTimeout(r, 900))
  await page.screenshot({ path: path.join(OUT, '02-desktop-selected.png') })
  facts.continueEnabledAfterChoice = await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /^Continue$/i.test((x.textContent || '').trim()))
    return b ? !b.disabled : null
  })

  // mobile
  for (const w of [320, 390]) {
    await page.setViewport({ width: w, height: 900, deviceScaleFactor: 1 })
    await new Promise((r) => setTimeout(r, 1800))
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: path.join(OUT, `03-mobile-${w}.png`), fullPage: true })
    facts[`overflow${w}`] = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)
  }
  console.log('captured')
} catch (e) {
  facts.stopped = e.message
  console.log('STOPPED: ' + e.message)
} finally { await browser.close() }

console.log('\n=== FACTS ===')
for (const [k, v] of Object.entries(facts)) console.log(`${k}: ${String(v).slice(0, 400)}`)
fs.writeFileSync(path.join(OUT, 'facts.json'), JSON.stringify(facts, null, 2))
