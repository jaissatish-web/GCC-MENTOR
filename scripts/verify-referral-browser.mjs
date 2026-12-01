// Build with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3618 so Next inlines
// the same loopback address that this isolated fixture listens on.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import puppeteer from 'puppeteer-core'

const accountId = '78740a19-a125-4c71-a1bd-754bcab9b47a'
const code = 'F1ED03B3BC1C4D4BB05B1FEF'
const claim = '58a78270-6dd0-45ec-b059-e86aacecc0d3'
const user = { id: accountId, aud: 'authenticated', role: 'authenticated', email: 'referral-e2e@example.test', email_confirmed_at: '2026-11-25T00:00:00Z', app_metadata: {}, user_metadata: {}, created_at: '2026-11-25T00:00:00Z' }
const json = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const validFor = 7200
const accessToken = [json({ alg: 'HS256', typ: 'JWT' }), json({ sub: accountId, aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + validFor }), 'synthetic-signature'].join('.')
const session = 'base64-' + json({ access_token: accessToken, refresh_token: 'fixture-refresh', expires_at: Math.floor(Date.now() / 1000) + validFor, expires_in: validFor, token_type: 'bearer', user })
let generated = false
let linkRequests = 0
let qualificationRequests = 0
let program = 'active'
let hasProfile = true
let walletUnavailable = false
let incoming = 'incomplete_profile'
const recordedAt = '2026-11-25T12:00:00Z'
const profile = { id: accountId, full_name: 'Synthetic Candidate', updated_at: recordedAt,
  phone: '', email: user.email, target_job_title: 'Engineer', currently_in_gulf: false }
const activity = Array.from({ length: 16 }, (_, i) => ({
  id: `row${String(i).padStart(5, '0')}`, status: i === 0 ? 'qualified' : 'under_review',
  created_at: recordedAt, qualified_at: i === 0 ? recordedAt : null,
}))
const ledger = Array.from({ length: 16 }, (_, i) => ({
  id: 16 - i, kind: ['grant', 'settle', 'reserve', 'release', 'refund', 'expire', 'reverse'][i % 7],
  units: 3, recorded_at: recordedAt, credit_lots: { source: 'referral' },
}))
const databasePaths = []
const supabase = createServer(async (req, res) => {
  const { pathname: path, searchParams } = new URL(req.url, 'http://localhost')
  databasePaths.push(path)
  const single = req.headers.accept?.includes('vnd.pgrst.object')
  const reply = (value, status = 200, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers })
    res.end(JSON.stringify(value))
  }
  if (path === '/auth/v1/user') {
    return req.headers.authorization?.endsWith(accessToken) ? reply(user) : reply({ message: 'Unauthorized' }, 401)
  }
  if (path.includes('referral_') || path.includes('credit_') || path.includes('wallet_') || path.endsWith('/user_service_credits')) {
    if (req.headers.authorization !== 'Bearer fixture-service-key') return reply({ message: 'Unauthorized' }, 401)
  }
  if (path.endsWith('/get_or_create_referral_link')) {
    let body = ''
    for await (const chunk of req) body += chunk
    if (JSON.parse(body).p_user_id !== accountId) return reply({ message: 'Wrong account' }, 403)
    generated = true
    linkRequests++
    return reply({ code, suspended_at: null })
  }
  if (path.endsWith('/record_referral_visit')) return reply([{ claim_id: claim, claim_expires_at: new Date(Date.now() + 86400_000).toISOString() }])
  if (path.endsWith('/qualify_referral')) {
    let body = ''
    for await (const chunk of req) body += chunk
    assert.deepEqual(JSON.parse(body), { p_referred: accountId, p_assessed_profile_version: recordedAt })
    qualificationRequests++
    incoming = 'qualified'
    return reply('qualified')
  }
  if (path.endsWith('/referral_summary')) return reply({ visits: 20, unique_browsers_90d: 17, registrations: 16, qualified: 1, under_review: 15 })
  if (path.endsWith('/wallet_source_summary')) return walletUnavailable ? reply({ message: 'Fixture unavailable' }, 500) : reply([
    { source: 'referral', available: 9, reserved: 2, earned: 15, used: 4 },
    { source: 'admin_grant', available: 3, reserved: 0, earned: 3, used: 0 },
  ])
  if (path.endsWith('/referral_program_settings')) return reply({ enabled: program !== 'paused', reward_units: program === 'paused' ? 1 : 3, attribution_days: 30 })
  if (path.endsWith('/referral_links')) return reply(generated ? { code, suspended_at: program === 'suspended' ? recordedAt : null } : null)
  if (path.endsWith('/referral_attributions')) {
    if (searchParams.has('referred_id')) return reply({ status: incoming })
    const offset = Number(searchParams.get('offset'))
    return reply(activity.slice(offset, offset + Number(searchParams.get('limit'))))
  }
  if (path.endsWith('/credit_ledger')) {
    const offset = Number(searchParams.get('offset'))
    return reply(ledger.slice(offset, offset + Number(searchParams.get('limit'))))
  }
  if (path.endsWith('/packages') && searchParams.has('is_paid')) return reply([
    { id: accountId, target_job_title: 'Fixture Engineer', created_at: recordedAt },
  ], 200, { 'content-range': '0-0/1' })
  if (path.endsWith('/site_content')) return reply(single ? null : [])
  if (path.endsWith('/career_profiles')) return reply(single ? hasProfile ? profile : null : hasProfile ? [profile] : [])
  return reply([])
})
const chrome = process.env.CHROME_PATH
assert.ok(chrome, 'Set CHROME_PATH')
const appPort = Number(process.env.REFERRAL_TEST_PORT ?? '3617')
const origin = 'http://localhost:' + appPort
supabase.listen(3618, '127.0.0.1')
await once(supabase, 'listening')
const dbOrigin = 'http://127.0.0.1:' + supabase.address().port
const next = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(appPort)], {
  env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: dbOrigin, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'ci-placeholder-anon-key', SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-key' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let logs = ''
next.stdout.on('data', chunk => { logs += chunk.toString() })
next.stderr.on('data', chunk => { logs += chunk.toString() })

let browser
const warmLog = []
try {
  /* READINESS — and why /signup alone was not enough (2026-12-01).
   *
   * This test used to break as soon as /signup answered. /signup is served from
   * a nearly static route, so it can answer while the DYNAMIC routes this test
   * depends on are still uncompiled. In one CI run the qualification server
   * action then compiled on first use and took ~33s, while waitForFunction's
   * default budget is 30s -- the test failed on a route that was merely cold,
   * not broken. Observed timeline: all viewport checks PASS at 18:25:01, Next
   * logged "Ready in 266ms" at 18:25:34, timeout at 18:25:34.
   *
   * Two changes, neither of which weakens an assertion:
   *  1. readiness now waits for a genuinely DYNAMIC route to answer 200
   *  2. the dynamic routes this test will time are WARMED first, so no
   *     assertion is ever timed against a first-hit compile
   */
  const startDeadline = Date.now() + 60000
  for (;;) {
    if (next.exitCode !== null) throw new Error('Next exited: ' + logs)
    if (Date.now() > startDeadline) throw new Error('Next never started: ' + logs)
    // /settings is dynamic (it reads the session and the wallet), unlike /signup.
    const probe = await fetch(origin + '/settings', { redirect: 'manual' }).catch(() => null)
    // 200 (signed out is a redirect to /login, which is also proof it rendered)
    if (probe && (probe.status === 200 || probe.status === 307 || probe.status === 302)) break
    await setTimeout(250)
  }

  /* WARM-UP. Compile every heavy route BEFORE the first timed assertion, so a
   * cold first hit can never be mistaken for a defect. Each route is requested
   * once and its body fully drained.
   *
   * A route that refuses the request is NOT an error here. /payments redirects,
   * /settings redirects when signed out, and a fetch can fail outright; none of
   * that says the app is broken. This step exists only to make the server
   * COMPILE the routes, so a non-2xx is logged and ignored rather than thrown.
   * Throwing here would replace one flake with a worse one -- which is exactly
   * what my first attempt at this fix did. */
  const warmRoutes = ['/settings', '/settings/referrals', '/payments', '/']
  for (const route of warmRoutes) {
    try {
      const r = await fetch(origin + route, { redirect: 'manual' })
      await r.arrayBuffer().catch(() => {})
      warmLog.push(`${route} -> ${r.status}`)
    } catch (error) {
      warmLog.push(`${route} -> ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  browser = await puppeteer.launch({ executablePath: chrome, headless: true, pipe: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const page = await browser.newPage()
  const browserErrors = []
  const redirects = []
  page.on('response', reply => {
    if (reply.url().startsWith(origin) && reply.status() >= 300 && reply.status() < 400) {
      redirects.push({ path: new URL(reply.url()).pathname, location: reply.headers().location,
        cookieWasSet: Boolean(reply.headers()['set-cookie']), destination: reply.request().headers()['sec-fetch-dest'] })
    }
  })
  page.on('pageerror', error => browserErrors.push(error.message))
  await page.goto(origin + '/settings/referrals', { waitUntil: 'domcontentloaded' })
  assert.equal(new URL(page.url()).pathname, '/login')
  assert.equal((await fetch(origin + '/api/referrals/link', { method: 'POST' })).status, 401)

  await page.goto(origin + '/?ref=' + code, { waitUntil: 'domcontentloaded' })
  assert.equal(new URL(page.url()).pathname, '/')
  const visitorCookies = await page.cookies(origin)
  assert.equal(visitorCookies.find(cookie => cookie.name === 'gcc_referral_claim')?.value, claim, JSON.stringify({ redirects, databasePaths }))
  assert.equal(visitorCookies.find(cookie => cookie.name === 'gcc_referral_claim')?.httpOnly, true)

  await page.setCookie({ name: 'sb-127-auth-token', value: session, url: origin, httpOnly: true })
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => { window.lastCopiedInvite = text },
    } })
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: undefined })
  })
  const screenshots = process.env.REFERRAL_SCREENSHOTS_DIR
  if (screenshots) mkdirSync(screenshots, { recursive: true })
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewport({ width, height: 900, isMobile: width < 768, hasTouch: width < 768 })
    const response = await page.goto(origin + '/settings/referrals', { waitUntil: 'domcontentloaded' })
    assert.equal(response.status(), 200)
    await page.waitForSelector('#wallet-heading')
    await page.evaluate(() => document.fonts.ready)
    const walletStyle = await page.$eval('#wallet-heading', node => {
      const wallet = node.closest('section')
      return { heading: getComputedStyle(node).color, label: getComputedStyle(wallet.querySelector('dt')).color,
        surface: getComputedStyle(wallet).backgroundColor,
        amountSize: Number.parseFloat(getComputedStyle(wallet.querySelector('dd span')).fontSize) }
    })
    assert.deepEqual(walletStyle, { heading: 'rgb(255, 255, 255)', label: 'rgb(203, 213, 225)', surface: 'rgb(16, 43, 61)', amountSize: 34 })
    assert.match(await page.$eval('h1', node => node.textContent), /Referral & Credits/)
    assert.match(await page.$eval('[aria-labelledby="wallet-heading"]', node => node.textContent), /Available credits12.*Total earned18.*Total used4.*Reserved2/)
    assert.match(await page.$eval('#invite', node => node.textContent), /\+3 credits/)
    assert.equal(await page.$$('#activity li').then(items => items.length), 15)
    assert.equal(await page.$$('#ledger li').then(items => items.length), 15)
    assert.match(await page.$eval('#ledger', node => node.textContent), /Credits addedReferral\+3 credits.*Credits usedReferral−3 credits/)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'horizontal overflow at ' + width)
    if (!generated) {
      await page.locator('::-p-aria([name="Generate referral link"][role="button"])').click()
    }
    await page.waitForSelector('input[type="url"]')
    assert.match(await page.$eval('input[type="url"]', node => node.value), new RegExp(code + '$'))
    assert.equal(await page.$$('ul[aria-label="Share invite via"] a svg').then(icons => icons.length), 6)
    assert.equal(await page.$eval('#invite textarea', node => node.closest('details').open), false, 'Editor starts closed')
    await page.waitForFunction(() => {
      const copy = document.querySelector('#invite button[aria-label="Copy referral link"]')
      return copy && copy.getBoundingClientRect().height >= 44
    })
    if (screenshots && [390, 1440].includes(width)) await page.screenshot({ path: join(screenshots, `referrals-${width}.png`), fullPage: true })
    if (width === 390 || width === 1440) {
      assert.equal(await page.$('.studio-sidebar a[href="/settings/referrals"]'), null)
      await page.click('button[aria-label="All services"]')
      await page.waitForSelector('[role="dialog"]')
      assert.equal(await page.$('[role="dialog"] a[href="/settings/referrals"]'), null)
      await page.keyboard.press('Escape')
      await page.waitForSelector('[role="dialog"]', { hidden: true })
    }
    console.log(`PASS referral workspace at ${width}px`)
  }

  await page.click('button[aria-label="Copy referral link"]')
  await page.waitForFunction(expected => window.lastCopiedInvite?.endsWith(expected), {}, code)
  await page.click('#invite summary')
  await page.$eval('#invite textarea', node => { node.setSelectionRange(0, node.value.length) })
  await page.type('#invite textarea', 'Try GCC Mentor.')
  const whatsapp = await page.$eval('a[aria-label="Share via WhatsApp"]', node => node.href)
  assert.equal(new URL(whatsapp).searchParams.get('text'), 'Try GCC Mentor. ' + await page.$eval('input[type="url"]', node => node.value))
  await page.click('button::-p-text(Share Invite Link)')
  await page.waitForFunction(() => window.lastCopiedInvite?.startsWith('Try GCC Mentor. '))
  await page.evaluate(() => { navigator.share = async payload => { window.lastSharedInvite = payload } })
  await page.click('button::-p-text(Share Invite Link)')
  await page.waitForFunction(expected => window.lastSharedInvite?.text === 'Try GCC Mentor.' && window.lastSharedInvite.url.endsWith(expected), {}, code)
  await page.click('button::-p-text(Copy message)')
  await page.waitForFunction(() => document.body.textContent.includes('Sharing message copied.'))

  // Keyboard activation keeps sticky chrome from intercepting actions as the
  // browser scrolls to controls below the current viewport.
  const activate = async selector => {
    const control = await page.waitForSelector(selector, { visible: true })
    await control.focus()
    await page.keyboard.press('Enter')
  }
  await activate('nav[aria-label="Referral activity pages"] a')
  await page.waitForSelector('#activity time')
  await page.waitForFunction(() => new URLSearchParams(location.search).get('activity') === '2' && document.querySelectorAll('#activity li').length === 1)
  await activate('nav[aria-label="Credit transaction pages"] a')
  await page.waitForFunction(() => new URLSearchParams(location.search).get('ledger') === '2' && document.querySelectorAll('#ledger li').length === 1)
  assert.equal(new URL(page.url()).searchParams.get('activity'), '2')

  for (const width of [320, 360, 390, 430, 768, 1024, 1440]) {
    await page.setViewport({ width, height: 900, isMobile: width < 768, hasTouch: width < 768 })
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
    const response = await page.goto(origin + '/settings', { waitUntil: 'domcontentloaded' })
    /* Every section is open on arrival. There is no accordion state to wait
       for, so the check is that all five section headings render.
    
       Count only the headings of the five top-level panels. The panels contain
       their own nested sections with their own h2s (wallet, invite, joining,
       activity, ledger), so `section[id^="settings-"] h2` matches 11 nodes, not
       5. Match on the heading id prefix instead, which is unique to the outer
       panels. */
    const panelHeadings = () => document.querySelectorAll('h2[id^="settings-heading-"]').length
    try {
      await page.waitForFunction(() => document.querySelectorAll('h2[id^="settings-heading-"]').length === 5)
    } catch (error) {
      /* A bare timeout says nothing about why. Report what the page actually
         contains before rethrowing, so a future failure is diagnosable from
         the CI log alone. */
      const seen = await page.evaluate(() => ({
        url: location.href,
        status: document.readyState,
        mainCount: document.querySelectorAll('main').length,
        sectionIds: Array.from(document.querySelectorAll('section')).map(node => node.id).filter(Boolean),
        h2Count: document.querySelectorAll('h2').length,
        headingIds: Array.from(document.querySelectorAll('h2')).map(node => node.id).filter(Boolean),
        hasSettingsText: document.body.textContent.includes('Settings'),
        title: document.title,
      }))
      console.error('DIAGNOSTIC at ' + width + 'px:', JSON.stringify({
        httpStatus: response?.status(), ...seen,
      }, null, 2))
      throw error
    }
    assert.equal(await page.$$eval('h2[id^="settings-heading-"]', nodes => nodes.length), 5, 'all five panel headings render')
    assert.equal(await page.$$eval('h2 button[aria-expanded]', nodes => nodes.length), 0, 'no section is a collapsed toggle')
    await page.evaluate(() => document.fonts.ready)
    if (screenshots && [390, 1440].includes(width)) {
      await page.screenshot({ path: join(screenshots, `settings-${width}.png`) })
    }
    const assertFits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)
    assert.ok(await assertFits(), 'Settings overflow at ' + width)
    const summaries = await page.$$('button[aria-controls^="settings-"]:not([aria-expanded])')
    assert.equal(summaries.length, 4)
    assert.deepEqual(await Promise.all(summaries.map(button => button.$eval('strong', node => node.textContent))), [
      '25 Nov 2026', '12 credits', '15 credits', '1 package',
    ])
    await page.waitForFunction(() => {
      const controls = Array.from(document.querySelectorAll('button[aria-controls^="settings-"]'))
      return controls.length === 4 && controls.every(node => node.getBoundingClientRect().height >= 44)
    })
    /* The summary tiles are jump links: activating one moves the viewport to
       its section, and every section's content is already in the document. */
    await summaries[0].focus()
    await page.keyboard.press('Enter')
    await page.waitForSelector('#settings-account a[href="/profile?view=details"]', { visible: true })
    await summaries[1].focus()
    await page.keyboard.press('Enter')
    await page.waitForSelector('#ledger', { visible: true })
    assert.equal(await page.$eval('#invite', node => node.getClientRects().length), 0)
    await summaries[2].focus()
    await page.keyboard.press('Enter')
    await page.waitForSelector('#invite', { visible: true })
    assert.match(await page.$eval('#activity', node => node.textContent), /Pending referrals15/)
    await activate('#invite button[aria-label="Copy referral link"]')
    await page.waitForFunction(expected => window.lastCopiedInvite?.endsWith(expected), {}, code)
    assert.ok(await assertFits(), 'Expanded wallet overflow at ' + width)
    if (screenshots && [390, 1440].includes(width)) {
      await page.screenshot({ path: join(screenshots, `settings-wallet-${width}.png`), fullPage: true })
    }
    await summaries[3].focus()
    await page.keyboard.press('Enter')
    await page.waitForSelector('#settings-payments a[href^="/package/"]', { visible: true })
    await page.focus('#settings-security')
    await page.waitForSelector('#settings-security a[href="/forgot-password"]', { visible: true })
    assert.match(await page.$eval('#settings-security', node => node.textContent), /referral-e2e@example.test.*Confirmed/)
    /* The privacy panel is already open; activate its button, not the section. */
    await activate('#settings-privacy button::-p-text(Delete my data)')
    await page.waitForSelector('#settings-privacy input')
    assert.equal(await page.$eval('#settings-privacy button[disabled]', node => node.disabled), true)
    assert.ok(await assertFits(), 'Deletion confirmation overflow at ' + width)
    console.log(`PASS unified Settings at ${width}px`)
  }

  /* Every panel is open, so #settings-credits is a <section>, not a toggle
     button: there is nothing to activate. Go straight to the Credit History
     control inside it.
     
     Paging: REFERRAL_PAGE_SIZE is 15 and the fixture holds 16 ledger rows, so
     page 1 shows 15 and page 2 shows 1. The first view is page 1. */
  await activate('#settings-credits button::-p-text(Credit History)')
  await page.waitForFunction(() => document.querySelectorAll('#ledger li').length === 15)
  await activate('nav[aria-label="Credit transaction pages"] a')
  await page.waitForFunction(() => location.pathname === '/settings' && new URLSearchParams(location.search).get('ledger') === '2' &&
    document.querySelectorAll('#ledger li').length === 1 && document.querySelector('#ledger').getClientRects().length > 0)
  await page.goto(origin + '/payments', { waitUntil: 'domcontentloaded' })
  /* /payments redirects into Settings. Every section is open, so the credits
     panel is present without any expansion step. */
  await page.waitForFunction(() => document.querySelector('#settings-credits')?.getClientRects().length > 0)
  walletUnavailable = true
  await page.goto(origin + '/settings?tab=package', { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.querySelector('#settings-credits [role="alert"]')?.textContent.includes('temporarily unavailable'))
  walletUnavailable = false

  /* Settings is one page with every section open, so the wallet is reached by
     scrolling to it, not by following a separate /settings/referrals link.
     /settings/referrals still exists and must keep working for saved links. */
  for (const saved of [true, false]) {
    hasProfile = saved
    await page.goto(origin + '/settings', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#settings-credits', { visible: true })
    /* Five outer panels. Counting section[id^="settings-"] would also catch the
       nested sections inside the panels, so match the panel heading ids. */
    assert.equal(await page.$$eval('h2[id^="settings-heading-"]', nodes => nodes.length), 5, 'every panel is present on one page')
    for (const id of ['account', 'security', 'credits', 'payments', 'privacy'])
      assert.ok(await page.$('#settings-' + id), id + ' panel is present')
    /* The standalone route must keep working for saved links. */
    await page.goto(origin + '/settings/referrals', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#wallet-heading')
  }
  hasProfile = true
  /* The joining form lives in the Credits panel of /settings, so return there.
     The loop above finishes on /settings/referrals, which does not contain it. */
  await page.goto(origin + '/settings', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('#joining input[name="confirmed"]', { visible: true })
  await page.click('#joining input[name="confirmed"]')
  await page.click('#joining button[type="submit"]')
  /* The server action round-trips and then redirects with ?qualification=qualified.
   * Explicit budget rather than the 30s default: with the warm-up above this
   * normally settles in well under a second, but a shared CI runner can stall on
   * an unrelated route compile, and a fail here must mean the qualification
   * genuinely did not happen -- not that the runner was slow. The assertion that
   * follows is unchanged. */
  await page.waitForFunction(() => new URLSearchParams(location.search).get('qualification') === 'qualified', { timeout: 90000 })
  assert.equal(await page.$('#joining'), null)
  assert.equal(qualificationRequests, 1)

  for (const state of ['suspended', 'paused']) {
    program = state
    await page.goto(origin + '/settings/referrals', { waitUntil: 'domcontentloaded' })
    assert.ok(await page.$('input[aria-label="Permanent referral link"]'))
    assert.equal(await page.$('button[aria-label="Copy referral link"]'), null)
    assert.equal(await page.$('ul[aria-label="Share invite via"]'), null)
  }
  assert.equal(linkRequests, 1)
  assert.deepEqual(browserErrors, [])
  console.log('Referral browser checks passed: access and visit capture, Settings and Profile entry points, link reuse, copy and sharing, qualification, paused links, wallet history and pagination, and unified Settings at all seven viewport widths.')
} catch (error) {
  console.error('warm-up: ' + warmLog.join(' | '))
  console.error(logs.slice(-1400))
  throw error
} finally {
  await browser?.close()
  next.kill()
  await new Promise((resolve) => supabase.close(resolve))
}
