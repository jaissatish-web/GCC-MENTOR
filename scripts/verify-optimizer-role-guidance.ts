import './resolve-paths'
import assert from 'node:assert/strict'

const bins = new Map<string, { advert: string; title?: string; industry?: string }>()
const service = require('../lib/supabase/serviceAdmin')
service.createServiceRoleClient = () => ({
  from(table: string) {
    assert.equal(table, 'typical_job_adverts')
    let key = ''
    return {
      select() { return this },
      eq(col: string, value: string) { assert.equal(col, 'key'); key = value; return this },
      async maybeSingle() { return { data: bins.get(key) ?? null, error: null } },
      async upsert(row: { key: string; advert: string; title: string; industry: string }) {
        if (!bins.has(row.key)) bins.set(row.key, row)
        return { error: null }
      },
    }
  },
})
const provider = require('../lib/ai/provider') as typeof import('../lib/ai/provider')
const { getTypicalAdvert, readRoleGuidance, readTypicalAdvert, typicalKey, publicRoleSources } = require('../lib/optimizer/v3/typicalAdvert') as typeof import('../lib/optimizer/v3/typicalAdvert')
const fakeAdvert = 'Public Role Guidance\nResponsibilities\n' + Array.from({ length: 12 }, (_, i) =>
  '- ' + (i+1) + ' Write up the case and record the actions taken by the service team.').join('\n') + '\nRequirements\n- Maintain accurate records.'
const sources = [
  { title: 'Employer listing A', url: 'https://careers.company-a.test/jobs/example-a' },
  { title: 'Employer listing B', url: 'https://jobs.company-b.test/apply/example-b' },
]
const calls: Array<Parameters<typeof provider.generate>[0]> = []
let providerSources = sources
provider.generate = async req => {
  calls.push(req)
  return { text: fakeAdvert, inputTokens: 1, outputTokens: 1, truncated: false, webSources: providerSources }
}
async function run() {
  assert.deepEqual(provider.providerRoleCitations([
    { type: 'url_citation', url_citation: sources[0] }, { type: 'url_citation', ...sources[1] },
    { type: 'text', url: 'https://invented.example/jobs' }, null,
  ]), sources, 'structured citations work even when no billing counters are available')
  assert.deepEqual(provider.providerRoleCitations('https://invented.example/jobs'), [], 'plain output is never link evidence')
  assert.deepEqual(publicRoleSources([...sources, sources[0], { title: 'bad', url: 'javascript:alert(1)' },
    { title: 'not public', url: 'https://127.0.0.1/jobs/one' },
    { title: 'not a listing', url: 'https://jobs.company-b.test/' },
    { title: 'credential', url: 'https://root:pass@jobs.company-b.test/job' }]), sources)
  const a = await getTypicalAdvert('QA Customer Service Associate', 'Retail', 'test')
  assert.deepEqual(a.sources, sources)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].openRouter?.publicRoleSearch, true)
  assert.equal(calls[0].user, 'Job title: qa customer service associate\nIndustry: retail')
  assert.deepEqual(await readRoleGuidance('QA Customer Service Associate', 'Retail'), { advert: fakeAdvert, sources })
  assert.equal(await readTypicalAdvert('QA Customer Service Associate', 'Retail'), fakeAdvert)
  assert.equal((await getTypicalAdvert('QA Customer Service Associate', 'Retail', 'test')).cached, true)
  assert.equal(calls.length, 1, 'one reference for the title reused across review and build')
  providerSources = [sources[0]]
  bins.set(typicalKey('QA Desk Manager', null), { advert: fakeAdvert })
  const b = await getTypicalAdvert('QA Desk Manager', null, 'test')
  assert.deepEqual(b.sources, [], 'one source never becomes web-backed guidance')
  assert.equal(calls.length, 2, 'use clearly labelled fallback without unnecessary generation')
  await assert.rejects(getTypicalAdvert('QA Specialist contact1@candidate.example', null, 'test'), /only a job title/)
  assert.equal(calls.length, 2, 'contact text never sent to web search or stored in shared cache')
  console.log('PASS title-only role guidance uses public citations, keeps fallback explicit, and reuses the exact cached outline.')
}
run().catch(error => { console.error(error); process.exitCode = 1 })
