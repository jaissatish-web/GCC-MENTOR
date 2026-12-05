import './resolve-paths'
import assert from 'node:assert/strict'
import { makeTemplateFixture } from './fixtures/templateFixture'
import type { ProfileProject } from '../types/careerProfile'
import { applyRoleInstructions, excludesNewRolePoint, planApplicationNotes, validateNotesInput } from '../lib/optimizer/applicationNotes'
import { buildV3 } from '../lib/optimizer/v3/service'
import { jobKeys } from '../lib/optimizer/v3/prompts'

const provider = require('../lib/ai/provider') as typeof import('../lib/ai/provider')
const originalGenerate = provider.generate
const { profile } = makeTemplateFixture()
const [base, other] = profile.work_experience
const first = { ...base, company: 'Meridan Process Services', role: 'QA Technician', highlights: ['Issued handover checklists.', 'Filed attendance reports.', 'Recorded calibration checks.'], description: 'Answered general calls.\nUsed local work instructions.' }
profile.work_experience = [first, {...other, company: 'Lakebridge Controls', role: 'QA Technician', highlights: ['Filed attendance reports.'], description: null }]
profile.projects = [{ id:'notes-project', name:'Terminal Upgrade', responsibilities:'Reviewed inspection records.', sort_order:0, profile_id:profile.id, created_at:'', work_experience_id:other.id } as ProfileProject]
profile.skills = [{...profile.skills[0], id:'notes-skill', name:'Microsoft Office'}, {...profile.skills[0], id:'skill-2', name:'DCS'}]
const note = [
  'Add "Calibrated pressure transmitters" to my role at Meridan Process Services',
  'Remove "Filed attendance reports" from Meridan Process Services',
  'Remove "Answered general calls" from Meridan Process Services',
  'In my role at Meridan Process Services, prioritize "Recorded calibration checks"',
  'Add "Witnessed a loop check" to project "Terminal Upgrade"',
  'Correct employer "Meridan Process Services" to "Meridian Process Services"',
  'Remove skill "Microsoft Office"',
].join('\n')
const blank = planApplicationNotes('  ', profile, 'easy')
assert.ok('plan' in blank && blank.plan.count === 0)
assert.ok('error' in validateNotesInput({text:note}))
assert.ok('error' in validateNotesInput('a'.repeat(1501)))
assert.ok('error' in validateNotesInput('a\n'.repeat(9)))
assert.ok('error' in planApplicationNotes(note, profile, 'easy'))
assert.ok('error' in planApplicationNotes('Add "Performed inspection" at QA Technician', profile, 'high'), 'ambiguous role')
assert.ok('error' in planApplicationNotes('Add "Performed inspection" at Company Not in Profile', profile, 'high'))
assert.ok('error' in planApplicationNotes('Remove "Filed attendance" from Meridan Process Services', profile, 'high'))
assert.ok('error' in planApplicationNotes('Correct employer "Meridan Process Services" to "New Employer"', profile, 'high'))
assert.ok('error' in planApplicationNotes('Please make this better', profile, 'high'))
assert.ok('error' in planApplicationNotes('Keep "Filed attendance reports" at Meridan Process Services\nRemove "Filed attendance reports" at Meridan Process Services', profile, 'high'))
const exclusion = planApplicationNotes('Do not add "budget ownership" under Lakebridge Controls', profile, 'high')
assert.ok('plan' in exclusion && excludesNewRolePoint(exclusion.plan, other.id, 'Owned budget ownership reporting.'))
assert.ok(!excludesNewRolePoint(exclusion.plan, first.id, 'Owned budget ownership reporting.'))
assert.ok('plan' in planApplicationNotes('Keep "Recorded calibration checks" at Meridan Process Services', profile, 'easy'))
const checked = planApplicationNotes(note, profile, 'high')
assert.ok('plan' in checked)
assert.equal(checked.plan.count, 7)
assert.deepEqual(applyRoleInstructions(checked.plan, first), {
  bullets:['Recorded calibration checks.', 'Issued handover checklists.', 'Calibrated pressure transmitters'],
  description:'Used local work instructions.',
})
assert.equal(applyRoleInstructions(checked.plan, other), null)

async function main() {
  const before = JSON.stringify(profile)
  const keys = jobKeys(profile)
  provider.generate = (async (request: Parameters<typeof originalGenerate>[0]) => {
    assert.ok(!request.user.includes('Calibrated pressure transmitters') && !request.user.includes('Witnessed a loop check'), 'application-only facts and directives never go to the writer')
    return {
      text: request.route.endsWith('/claim-review') ? '{"unsupported":[]}' : JSON.stringify({
        summary:profile.professional_summary,
        jobs: [{id:keys[0].key,bullets:[{text:'Filed attendance reports.',new:false}]},{id:keys[1].key,bullets:[{text:'Filed attendance reports.',new:false}]}],
        skills_order:['Microsoft Office','DCS'],
      }),inputTokens:1,outputTokens:1,truncated:false,
    }
  }) as typeof originalGenerate
  const result = await buildV3({
    profile, target:{target_job_title:'QA Technician',target_industry:null,target_country:null}, level:'high',
    selectedBlocks:{summary:true,experienceIds:[first.id,other.id],skills:true,applicationNotes:note,confirmedRequirements:[]},
    jobDescription:'Inspection responsibilities', analysis:{jobField:'Quality',candidateField:'Quality',fieldMatch:'same',requirements:[],ms:0,inputTokens:0,outputTokens:0},
    analysisId:null,autoApply:false,route:'notes-fixture',
  })
  assert.ok(result.ok)
  const primary = result.documentSnapshot.experience.find(x => x.entry.id === first.id)
  const secondary = result.documentSnapshot.experience.find(x => x.entry.id === other.id)
  assert.equal(primary?.entry.company,'Meridian Process Services')
  assert.equal(primary?.entry.role,first.role)
  assert.equal(primary?.entry.start_date,first.start_date)
  assert.equal(primary?.entry.description,'Used local work instructions.')
  assert.deepEqual(primary?.bullets,['Recorded calibration checks.', 'Issued handover checklists.', 'Calibrated pressure transmitters'])
  assert.ok(secondary?.bullets.some(b=>b.startsWith('Filed attendance reports')))
  assert.ok(!secondary?.bullets.some(b=>b.includes('pressure transmitters')))
  assert.deepEqual(result.documentSnapshot.skills.map(x=>x.name), ['DCS'])
  assert.ok(result.documentSnapshot.additional.find(x=>x.entry.id==='notes-project')?.entry.value?.includes('Witnessed a loop check'))
  assert.equal(result.report.application_notes_applied,7)
  assert.deepEqual(result.report.application_note_bullets,[{block:first.id,text:"Calibrated pressure transmitters"}])
  assert.equal(JSON.stringify(profile),before, 'the master profile must stay byte-for-byte unchanged')
  console.log('PASS: application notes apply only exact, confirmed role and project changes; safe ambiguity and conflicts; document and report agree; writer and Career Profile unchanged')
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{provider.generate=originalGenerate})
