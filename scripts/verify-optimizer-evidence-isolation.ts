import './resolve-paths'
import assert from 'node:assert/strict'
import { makeTemplateFixture } from './fixtures/templateFixture'
import { analyzeV3, writeV3, type AnalysisV3, type Requirement } from '../lib/optimizer/v3/engine'
import { checkReport, trimCandidates } from '../lib/optimizer/v3/service'
import { jobKeys } from '../lib/optimizer/v3/prompts'
import { inflectedDutyEvidence } from '../lib/optimizer/v3/claimChecks'

const provider = require('../lib/ai/provider') as typeof import('../lib/ai/provider')
const originalGenerate = provider.generate
const cases = [
  { field: 'Mechanical QC', source: 'Inspected shop weld fit-up and prepared the inspection register.', other: 'Performed ultrasonic testing on pressure vessel welds.', term: 'ultrasonic testing', suggestion: 'weld traceability' },
  { field: 'Electrical', source: 'Tested continuity of field cables and recorded signed results.', other: 'Tested transformer differential protection at the substation.', term: 'differential protection', suggestion: 'relay coordination' },
  { field: 'Civil', source: 'Inspected concrete pour readiness and maintained daily site records.', other: 'Oversaw bored pile installation for bridge foundations.', term: 'bored pile installation', suggestion: 'formwork checks' },
  { field: 'Finance', source: 'Reconciled supplier invoices and reported overdue balances.', other: 'Prepared monthly intercompany eliminations for consolidation.', term: 'intercompany eliminations', suggestion: 'cash flow forecasting' },
  { field: 'Warehouse Technician', source: 'Inspected pallets and updated shelf location labels.', other: 'Processed cycle count adjustments in the warehouse system.', term: 'cycle count adjustments', suggestion: 'stock reconciliations' },
  { field: 'Guest Services Supervisor', source: 'Coordinated room assignments and escalated guest complaints.', other: 'Administered banquet reservations and set event schedules.', term: 'banquet reservations', suggestion: 'service recovery coaching' },
  { field: 'Retail Operations Manager', source: 'Reviewed store opening procedures and assigned daily responsibilities.', other: 'Negotiated lease renewals for retail premises.', term: 'lease renewals', suggestion: 'inventory shrink reviews' },
  { field: 'Registered Nurse', source: 'Recorded patient observations and coordinated shift handovers.', other: 'Delivered neonatal resuscitation drills with the clinical team.', term: 'neonatal resuscitation', suggestion: 'staff immunization' },
]

async function verify() {
  for (const c of cases) {
    const { profile } = makeTemplateFixture()
    const [first, second] = profile.work_experience
    profile.professional_summary = c.source
    profile.work_experience = [
      {...first, description: null, role: c.field, highlights: [c.source, 'Maintained general office binders for an earlier assignment.', 'Submitted routine weekly attendance records.']},
      {...second, description: null, role: c.field, highlights: [c.other]},
    ]
    const match: Requirement = { kind: 'responsibility', importance: 'must', term: c.term, group: 'A', location: second.id, quote: c.other }
    const reminder: Requirement = { kind: 'responsibility', importance: 'must', term: c.suggestion, group: 'B', location: first.id, quote: c.source }
    const analysis: AnalysisV3 = { fieldMatch: 'related', jobField: c.field, candidateField: c.field, requirements: [match,reminder], ms:0,inputTokens:0,outputTokens:0 }
    const k = jobKeys(profile)
    for (const level of ['easy','moderate','high'] as const) {
      provider.generate = (async (request: Parameters<typeof originalGenerate>[0]) => ({
        text: request.route?.endsWith('/claim-review') ? '{"unsupported":[]}' : JSON.stringify({
          summary: c.source,
          jobs: [
            { id: k.find(x=>x.id===first.id)!.key, bullets: [{text:c.other,new:false},{text:`Owned ${c.suggestion} for a leadership team`,new:true}] },
            { id: k.find(x=>x.id===second.id)!.key, bullets: [{text:c.other,new:false},{text:`Experience with ${c.suggestion}.`,new:true}] },
          ],
          skills_order: profile.skills.map(skill=>skill.name),
        }),
        inputTokens: 1, outputTokens: 1, truncated: false,
      })) as typeof originalGenerate
      const result = await writeV3(profile,c.field,`${c.term}. ${c.suggestion}.`,analysis,level,'optimizer-fixture')
      const job = result.jobs.find(r=>r.id===first.id)!
      assert.equal(job.keptOriginal,true,`${c.field}/${level}: block wrong-employer match even if claim reviewer returns clean`)
      assert.ok(job.bullets.some(b=>b.text===c.source))
      assert.ok(!result.jobs.some(r=>r.bullets.some(b=>b.text.includes(c.suggestion))),`${c.field}/${level}: no wrong-employer suggestion or embellished reminder`)
    }
    provider.generate = (async () => ({
      text: JSON.stringify({job_field:c.field,candidate_field:c.field,field_match:'same',requirements:[
        {term:c.suggestion,importance:'must',kind:'responsibility',group:'B',job:k.find(x=>x.id===first.id)!.key,quote:c.field},
        {term:'application-specific reporting',importance:'nice',kind:'responsibility',group:'B',job:k.find(x=>x.id===first.id)!.key,quote:c.source},
      ]}),inputTokens:1,outputTokens:1,truncated:false,
    })) as typeof originalGenerate
    const reminderCheck = await analyzeV3(profile,c.field,`${c.suggestion}; application-specific reporting`,'optimizer-fixture')
    assert.equal(reminderCheck.requirements[0].group,'C','role title alone cannot support a reminder')
    assert.equal(reminderCheck.requirements[1].group,'B','a specific recorded duty may trigger an optional reminder')
    const matchedFirst = {...analysis, requirements:[{...match, term:c.source.split(' ').slice(1,3).join(' '), location:first.id}]}
    const trim = trimCandidates(profile,matchedFirst,[first.id])
    assert.ok(trim.length<=1 && trim.every(t=>t.block===first.id && t.text!==c.source))
    assert.equal(profile.work_experience[0].highlights?.length,3,'trim candidates never alter the master bullets')
  }
  const { profile } = makeTemplateFixture()
  const [role, assignment] = profile.work_experience
  profile.work_experience = [
    { ...role, company: 'Fictional Oil and Gas Company', role:'Controls Engineer', start_date:'2016-01-01', end_date:'2021-01-01', end_date_unconfirmed:false },
    { ...assignment, company: 'Fictional Oil and Gas Company', role:'Project Management Team Engineer', start_date:'2021-01-01', end_date:'2023-01-01', end_date_unconfirmed:false },
  ]
  const advert = '6 years in oil and gas, of which 4 years are in project management team role.'
  provider.generate = (async () => ({
    text: JSON.stringify({job_field:'Controls',candidate_field:'Controls',field_match:'same',requirements:[
      { term:advert, kind:'experience_years', importance:'must', group:'A', advert_quote:advert }
    ]}), inputTokens:1, outputTokens:1, truncated:false,
  })) as typeof originalGenerate
  const compound = await analyzeV3(profile, 'Controls Engineer', advert, 'optimizer-fixture')
  assert.deepEqual(compound.requirements.map(x=>x.group), ['A','C'], 'The real analyzer must assess the two thresholds even if the model combines them')
  const report = checkReport(profile, compound, 'Controls Engineer', advert)
  assert.deepEqual(report.jobEvidence.map(x=>x.status), ['supported','gap'])
  assert.equal(report.jobEvidence[1].advert, '4 years are in project management team role')
  const calibration = 'verify instrument calibration records'
  const records = 'Commissioned control loops and verified instrument calibration records.'
  assert.ok(inflectedDutyEvidence(records, calibration))
  assert.ok(!inflectedDutyEvidence('Observed the team as they verified instrument calibration records.', calibration))
  assert.ok(!inflectedDutyEvidence('Maintained equipment and never verified instrument calibration records.', calibration))
  assert.ok(!inflectedDutyEvidence('Verified instrument calibration procedures.', calibration))
  assert.ok(!inflectedDutyEvidence(records, 'verify field transmitter calibration records'))
  assert.ok(!inflectedDutyEvidence('Verified instrument calibration records.', 'calibrate field transmitters'))
  profile.work_experience[0].highlights = [records]
  profile.skills = ['DCS','commissioning documentation','Oil and Gas'].map((name,i)=>({...profile.skills[0],name,id:'qa-skill-'+i}))
  const jd = 'Required: verify instrument calibration records. DCS and commissioning documentation. Oil and Gas experience. SAP PM preferred.'
  provider.generate = (async () => ({
    text: JSON.stringify({job_field:'Controls',candidate_field:'Controls',field_match:'same',requirements:[
      {term:calibration,kind:'responsibility',importance:'must',group:'B',job:jobKeys(profile).find(x=>x.id===role.id)?.key,quote:'verified instrument calibration records'},
      {term:'DCS and commissioning documentation',kind:'skill',importance:'must',group:'C'},
      {term:'Oil and Gas',kind:'skill',importance:'must',group:'C'},
      {term:'SAP PM',kind:'tool',importance:'nice',group:'C'},
    ]}),inputTokens:1,outputTokens:1,truncated:false,
  })) as typeof originalGenerate
  const corrected = await analyzeV3(profile, 'Controls Engineer', jd, 'optimizer-fixture')
  assert.deepEqual(corrected.requirements.map(r=>[r.term,r.group]), [
    [calibration,'A'], ['DCS','A'], ['commissioning documentation','A'], ['Oil and Gas','A'], ['SAP PM','C'],
  ])
  const checked = checkReport(profile, corrected, 'Controls Engineer', jd)
  assert.deepEqual(checked.resumeSkills.map(x=>x.term), ['SAP PM'])
  assert.equal(checked.dutySuggestions.length,0)
  assert.equal(checked.beforeScore.keywords.find(x=>x.term===calibration)?.credit, 1)
  assert.equal(checked.beforeScore.keywords.find(x=>x.term==='DCS')?.credit, 1)
  assert.equal(checked.jobEvidence.find(x=>x.term===calibration)?.source?.quote, records)
  assert.equal(checked.jobEvidence.find(x=>x.term==='DCS')?.advert, 'DCS and commissioning documentation')
  console.log('PASS: live-QA regression: already recorded duty and skills are kept out of confirmations without broadening evidence')
  console.log('PASS: eight distinct engineering and non-engineering profiles × three levels: role evidence, fallback, no embellished suggestions and non-destructive trimming')
}
verify().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{provider.generate=originalGenerate})
