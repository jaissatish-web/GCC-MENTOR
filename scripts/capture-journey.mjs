/**
 * The complete journey, with expanded sections and individual record editors.
 *
 *   set GCC_QA_PASSWORD=...
 *   node scripts/capture-journey.mjs
 *
 * Captures what the founder asked to see: not just the summary, but what happens
 * AFTER a section card is clicked — the record lists collapsed and expanded, on
 * desktop and mobile.
 */
import fs from 'node:fs'
import path from 'node:path'
import puppeteer from 'puppeteer'

const APP = process.env.GCC_APP_ORIGIN || 'http://127.0.0.1:3111'
const EMAIL = 'pafop60287@gotypes.com'
const PASSWORD = process.env.GCC_QA_PASSWORD
const OUT = path.resolve('.audit-shots/journey-ui')
if (!PASSWORD) { console.error('Set GCC_QA_PASSWORD'); process.exit(2) }
fs.mkdirSync(OUT, { recursive: true })

let n = 0
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const facts = []
try {
  const page = await browser.newPage()
  await page.setViewport({ width: 1440, height: 1100 })
  const shoot = async (name, full = false) => {
    n++
    const f = path.join(OUT, `${String(n).padStart(2, '0')}-${name}.png`)
    await page.screenshot({ path: f, fullPage: full })
    console.log(`  -> ${path.basename(f)}${full ? ' (full page)' : ''}`)
  }

  console.log('sign in...')
  await page.goto(`${APP}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForSelector('input[type="email"], input[name="email"]', { timeout: 25000 })
  await page.type('input[type="email"], input[name="email"]', EMAIL, { delay: 7 })
  await page.type('input[type="password"], input[name="password"]', PASSWORD, { delay: 7 })
  await page.click('button[type="submit"]')
  await page.waitForFunction(() => !/\/login/.test(location.pathname), { timeout: 90000 })

  console.log('1. the workspace (summary view)')
  await page.goto(`${APP}/profile`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForFunction(() => /sections have information/i.test(document.body.innerText), { timeout: 60000, polling: 400 })
  await new Promise((r) => setTimeout(r, 2000))
  await shoot('desktop-workspace')

  console.log('2. click a section card -> the editor')
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('button')].find((x) => /Work experience/i.test(x.textContent || ''))
    if (b) b.click()
  })
  await new Promise((r) => setTimeout(r, 4500))
  facts.push({ afterCardClickUrl: page.url() })
  await shoot('desktop-editor-top')

  // The editor renders each SECTION as a collapsible card. Open the work section
  // so the record list is actually on screen.
  console.log('3. open the Work experience section')
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button[aria-expanded]')]
    const work = btns.find((b) => /Work experience/i.test(b.textContent || ''))
    if (work) { work.scrollIntoView({ block: 'center' }); if (work.getAttribute('aria-expanded') === 'false') work.click() }
  })
  await new Promise((r) => setTimeout(r, 2500))
  await shoot('desktop-work-section-open')

  const sectionState = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button[aria-expanded]')]
    return {
      collapsibleSections: btns.length,
      openSections: btns.filter((b) => b.getAttribute('aria-expanded') === 'true').length,
      visibleInputs: [...document.querySelectorAll('input:not([type=hidden]), textarea, select')].filter((el) => el.getBoundingClientRect().height > 0).length,
      pageHeight: document.body.scrollHeight,
    }
  })
  facts.push({ sectionState })
  console.log(`   collapsible sections: ${sectionState.collapsibleSections}, open: ${sectionState.openSections}, visible inputs: ${sectionState.visibleInputs}, page ${sectionState.pageHeight}px`)

  // The per-record rows inside Work experience.
  const records = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('article button[aria-expanded]')]
    return { recordRows: rows.length, openRecords: rows.filter((b) => b.getAttribute('aria-expanded') === 'true').length }
  })
  facts.push({ workRecords: records })
  console.log(`   work records: ${records.recordRows}, open: ${records.openRecords}`)

  console.log('4. expand one work record')
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('article button[aria-expanded]')].find((x) => x.getAttribute('aria-expanded') === 'false')
    if (b) { b.scrollIntoView({ block: 'center' }); b.click() }
  })
  await new Promise((r) => setTimeout(r, 1800))
  await shoot('desktop-record-expanded')
  const oneOpen = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('article button[aria-expanded]')]
    return {
      openRecords: rows.filter((b) => b.getAttribute('aria-expanded') === 'true').length,
      visibleInputs: [...document.querySelectorAll('input:not([type=hidden]), textarea, select')].filter((el) => el.getBoundingClientRect().height > 0).length,
    }
  })
  facts.push({ afterExpandingOne: oneOpen })
  console.log(`   open records: ${oneOpen.openRecords}, visible inputs: ${oneOpen.visibleInputs}`)

  // 4. education + certifications, which now use the same record shape
  for (const [label, name] of [['Education', 'education'], ['Certifications', 'certifications']]) {
    console.log(`4. ${label} section`)
    await page.evaluate((l) => {
      const el = [...document.querySelectorAll('h2, h3, summary')].find((x) => new RegExp(l, 'i').test(x.textContent || ''))
      if (el) el.scrollIntoView({ block: 'start' })
    }, label)
    await new Promise((r) => setTimeout(r, 1200))
    await shoot(`desktop-${name}-section`)
  }

  console.log('5. mobile')
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await new Promise((r) => setTimeout(r, 2500))
  await page.evaluate(() => window.scrollTo(0, 0))
  await shoot('mobile-editor')
  facts.push({ mobileOverflow: await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2) })

  console.log('6. back to the workspace on mobile')
  await page.goto(`${APP}/profile`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForFunction(() => /sections have information/i.test(document.body.innerText), { timeout: 60000, polling: 400 })
  await new Promise((r) => setTimeout(r, 2000))
  await shoot('mobile-workspace')
} catch (e) {
  facts.push({ stopped: e.message })
  console.log('STOPPED: ' + e.message)
} finally { await browser.close() }

console.log('\n================ FACTS ================')
for (const f of facts) console.log(JSON.stringify(f))
fs.writeFileSync(path.join(OUT, 'facts.json'), JSON.stringify(facts, null, 2))
