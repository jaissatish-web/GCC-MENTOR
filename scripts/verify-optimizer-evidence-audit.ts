import './resolve-paths'
import assert from 'node:assert/strict'
import { makeTemplateFixture } from './fixtures/templateFixture'
import { scoreDocumentFromResume, scoreResume } from '../lib/optimizer/score'
import { experienceRequirementMet } from '../lib/optimizer/experienceMet'
import { assessEducationRequirement } from '../lib/optimizer/v3/educationEvidence'
import { analyzeV3, targetFromAnalysis } from '../lib/optimizer/v3/engine'
import { buildV3, checkReport } from '../lib/optimizer/v3/service'
import { jobEvidenceMap } from '../lib/optimizer/v3/jobEvidenceMap'

const candidate = makeTemplateFixture().profile
const sample = candidate.work_experience[0]
const tenure = '10+ years of installation and commissioning experience in Oil & Gas EPC projects'
const alternateDegree = "Bachelor's degree in Instrumentation, Electrical, or a related Engineering field"
const workStatus = 'Valid Iqama or willingness to relocate'
const bundled = 'Conduct site inspections, resolve punch lists, and perform pre-commissioning activities'
const company = 'Delta Crown'
const delivery = 'Proven experience on Delta Crown projects is a strong advantage'
const now = new Date('2026-12-06')
const role = (id: string, start: string, end: string, duties: string[]) => ({
  ...sample, id, role: 'Instrumentation Engineer', company: 'Fictional Auditable EPC',
  start_date: start, end_date: end, start_date_precision: 'day' as const, end_date_precision: 'day' as const,
  description: '', highlights: duties,
})
const full = [
  'Performed instrument installation at oil and gas EPC projects.',
  'Executed instrument commissioning on the same oil and gas EPC projects.',
]
candidate.work_experience = [
  role('earlier', '2011-01-01', '2018-12-31', full),
  role('later', '2017-01-01', '2025-12-31', [
    ...full, 'Coordinated punch-list close-out and mechanical completion.', 'Executed DCS pre-commissioning across the trains.', 'Familiar with Delta Crown operator standards.',
  ]),
]
candidate.professional_summary = workStatus
candidate.visa_status = null
candidate.education = [{...candidate.education[0], degree:'B.Tech', field_of_study:'Electronics & Communication Engineering'}]
candidate.skills = []
candidate.projects = []
candidate.certifications = []

const cases: Array<[string, () => void | Promise<void>]> = [
  ['dated evidence for both actual activities meets the full threshold', () => {
    const result = experienceRequirementMet(candidate, tenure, now, 2)
    assert.equal(result.status, 'met', JSON.stringify(result))
  }],
  ['overlapping years do not add up to the threshold, but proven years do not disappear', () => {
    const short = { work_experience: [role('alpha', '2017-01-01', '2023-12-31', full), role('beta', '2018-01-01', '2024-12-31', full)] }
    const result = experienceRequirementMet(short, tenure, now, 2)
    assert.notEqual(result.status, 'met', JSON.stringify(result))
    assert.ok((result.minimumYears ?? result.years ?? 0) > 0 && (result.minimumYears ?? result.years ?? 0) < 10, JSON.stringify(result))
  }],
  ['separate long assignments each showing only one mandatory activity do not establish joint qualifying years', () => {
    const oneActivityPerRole = { work_experience: [role('alpha', '2000-01-01', '2012-12-31', [full[0]]), role('beta', '2013-01-01', '2025-12-31', [full[1]])] }
    assert.notEqual(experienceRequirementMet(oneActivityPerRole, tenure, now, 2).status, 'met')
  }],
  ['subsea qualification cannot be credited from generic (non-subsea) duties', () => {
    const result = experienceRequirementMet(candidate, tenure.replace('of installation', 'of subsea installation'), now, 2)
    assert.notEqual(result.status, 'met', JSON.stringify(result))
  }],
  ['installation in another industry cannot be credited because the same role says EPC commissioning', () => {
    const mixed = { work_experience: [role('mixed', '2004-01-01', '2025-12-31',
      ['Performed HVAC installation for a university renovation.', 'Executed instrument commissioning on oil and gas EPC projects.'])] }
    const result = experienceRequirementMet(mixed, tenure, now, 2)
    assert.notEqual(result.status, 'met', JSON.stringify(result))
  }],
  ['planning the work cannot certify years of carrying out both activities', () => {
    const planning = { work_experience: [role('planning', '2004-01-01', '2025-12-31',
      ['Performed instrument installation planning at oil and gas EPC projects.',
       'Executed commissioning planning at oil and gas EPC projects.'])] }
    const result = experienceRequirementMet(planning, tenure, now, 2)
    assert.notEqual(result.status, 'met', JSON.stringify(result))
  }],
  ['an explicitly brief duty does not establish the full span of a long job', () => {
    const brief = { work_experience: [role('brief', '2004-01-01', '2025-12-31',
      ['Performed instrument installation at oil and gas EPC projects during the final month.',
       'Executed instrument commissioning at oil and gas EPC projects during the final month.'])] }
    const result = experienceRequirementMet(brief, tenure, now, 2)
    assert.notEqual(result.status, 'met', JSON.stringify(result))
  }],
  ['affirmative operator project delivery remains distinct from familiarity', () => {
    const operators = { work_experience:[role('client-project', '2018-01-01', '2024-12-31',
      ['Executed loop checks on an oil and gas EPC project for Delta Crown.'])] }
    const result = experienceRequirementMet(operators, delivery, now, 2)
    assert.equal(result.status, 'met', JSON.stringify(result))
    assert.match(result.source?.quote ?? '', /project for Delta Crown/i)
  }],
  ['related engineering degree is employer review; named Instrumentation alone does not match E&C', () => {
    const alternate = assessEducationRequirement(candidate.education, alternateDegree, true)
    assert.equal(alternate.status, 'unknown', JSON.stringify(alternate))
    assert.equal(alternate.reason, 'employer_equivalence')
    assert.match(alternate.evidence ?? '', /^B\.Tech.+Electronics/i)
    const electrical = [{degree:'B.Tech',field_of_study:'Electrical Engineering'}]
    assert.equal(assessEducationRequirement(electrical, alternateDegree, true).status,'met')
    assert.notEqual(assessEducationRequirement(candidate.education, "Bachelor's degree in Instrumentation", true).status, 'met')
  }],
]
const provider = require('../lib/ai/provider') as typeof import('../lib/ai/provider')
const originalGenerate = provider.generate
const engine = require('../lib/optimizer/v3/engine') as typeof import('../lib/optimizer/v3/engine')
const quality = require('../lib/optimizer/qualityReview') as typeof import('../lib/optimizer/qualityReview')
const originalWriter = engine.writeV3
const originalQuality = quality.reviewScoreQuality
async function run() {
  const jd = [tenure, alternateDegree, 'Responsibilities: ' + bundled, delivery, workStatus].join('\n')
  const fields = [
    { term: tenure, kind: 'experience_years', group: 'C' },
    { term: alternateDegree, kind: 'education', group: 'A' },
    { term: bundled, kind: 'responsibility', group: 'C' },
    { term: delivery, kind: 'experience_years', group: 'A', profile_location: 'summary', quote: 'Familiar with Delta Crown operator standards.' },
    { term: workStatus, kind: 'licence', group: 'A', profile_location: 'summary', quote: workStatus },
  ].map(row => ({ importance:'must', advert_quote:row.term, ...row }))
  provider.generate = async () => ({
    text: JSON.stringify({ field_match:'same', job_field:'Instrumentation', candidate_field:'Instrumentation', requirements:fields }),
    inputTokens: 1, outputTokens: 1, truncated: false,
  })
  try {
    const analysis = await analyzeV3(candidate, 'Instrumentation Engineer', jd, 'test-evidence-audit')
    const map = jobEvidenceMap(candidate, analysis.requirements, jd, new Set())
    const directCandidate = {
      ...candidate,
      work_experience: candidate.work_experience.map(e => e.id === 'later'
        ? {...e, highlights: [...(e.highlights ?? []), 'Closed out punch lists after correcting equipment deficiencies.']} : e),
    }
    const directAnalysis = await analyzeV3(directCandidate, 'Instrumentation Engineer', jd, 'test-evidence-audit')
    const directMap = jobEvidenceMap(directCandidate, directAnalysis.requirements, jd, new Set())
    engine.writeV3 = async (_profile, _title, _advert, _analysis, level) => ({
      level, summary: '', summaryKeptOriginal: true, summaryAdded: [], jobs: [], skillsOrder: [],
      ms: 0, inputTokens: 0, outputTokens: 0, caught: [],
    })
    quality.reviewScoreQuality = async (_documents, target) => target
    const setup = checkReport(candidate, analysis, 'Instrumentation Engineer', jd, candidate.field_visibility)
    const result = await buildV3({
      profile: candidate, target: {target_job_title: 'Instrumentation Engineer', target_industry:null, target_country:null},
      level: 'easy', selectedBlocks: {summary:false, experienceIds:candidate.work_experience.map(role => role.id), confirmedRequirements:[], confirmedSkills:[]},
      jobDescription: jd, analysis, analysisId:null, autoApply:false, route:'test-evidence-audit',
    })
    const recruiterDuty = 'Coordinate visa sponsorship paperwork for new hires'
    const recruiterQuote = 'Coordinated visa sponsorship paperwork for new hires.'
    const recruiter = {...candidate, professional_summary:'Experienced HR recruiter.', work_experience: [
      {...role('recruiter', '2019-01-01', '2025-12-31', [recruiterQuote]), role:'HR Recruiter'},
    ]}
    provider.generate = async () => ({
      text:JSON.stringify({field_match:'same', job_field:'HR recruiting', candidate_field:'HR recruiting',
        requirements:[{term:recruiterDuty, advert_quote:recruiterDuty, importance:'must', kind:'responsibility', group:'A', profile_location:'j1', quote:recruiterQuote}]}),
      inputTokens:1, outputTokens:1, truncated:false,
    })
    const recruiterAnalysis = await analyzeV3(recruiter, 'HR Recruiter', recruiterDuty, 'test-evidence-audit')
    const recruiterMap = jobEvidenceMap(recruiter, recruiterAnalysis.requirements, recruiterDuty, new Set())
    cases.push(
      ['visa sponsorship paperwork is an HR duty, not applicant eligibility', () => {
        const row = recruiterMap.find(item => item.term === recruiterDuty)
        assert.ok(row && !row.workStatusReview, JSON.stringify(recruiterMap))
        assert.equal(recruiterAnalysis.requirements.find(item => item.term === recruiterDuty)?.kind, 'responsibility')
      }],

      ['show coordination as related evidence and pre-commissioning as supported without inferring site inspection', () => {
        const row = (r: RegExp) => map.find(item => !item.scopeReview && r.test(item.term))
        const punch = row(/(?:resolve )?punch[- ]lists?(?: close[- ]out)?$/i)
        assert.equal(punch?.status, 'related', JSON.stringify(map))
        assert.match(punch?.source?.quote ?? '', /coordinated punch-list close-out/i)
        assert.equal(row(/pre[- ]commissioning(?: activities)?$/i)?.status, 'supported', JSON.stringify(map))
        const siteInspection = row(/site inspections?$/i)
        assert.ok(siteInspection && siteInspection.status !== 'supported', JSON.stringify(map))
      }],
      ['closing out punch lists directly satisfies the listed duty', () => {
        const punch = directMap.find(item => !item.scopeReview && /^(?:resolve )?punch[- ]lists?(?: close[- ]out)?$/i.test(item.term))
        assert.equal(punch?.status, 'supported', JSON.stringify(directMap))
        assert.match(punch?.source?.quote ?? '', /closed out punch lists/i)
      }],
      ['operator familiarity cannot become project delivery', () => {
        const rows = map.filter(item => item.term.toLowerCase().includes(company.toLowerCase()))
        assert.ok(rows.some(row => /delta crown projects/i.test(row.term)), JSON.stringify(map))
        assert.ok(!rows.some(row => (/delta crown projects/i.test(row.term) && row.status === 'supported')), JSON.stringify(rows))
      }],
      ['historical targets do not silently receive updated education or duration scoring', () => {
        assert.ok(result.ok)
        const savedTarget = result.report.target
        const frozen = scoreDocumentFromResume(result.documentSnapshot)
        for (const historicalEducation of [1, 2] as const) {
          const old = scoreResume(frozen, {...savedTarget, education_evidence_version:historicalEducation, screening_evidence_version:1}, null)
          assert.equal(old.v2?.screening.find(row => row.term === alternateDegree)?.status, 'unmet')
          assert.equal(old.v2?.screening.find(row => row.term === tenure)?.status, 'unmet')
        }
      }],
      ['setup and final preserve identical screening and evidence when the writer keeps the original', () => {
        assert.ok(result.ok)
        const setupScreening = setup.beforeScore.v2?.screening ?? []
        const finalScreening = result.report.after?.v2?.screening ?? []
        const state = (rows: typeof setupScreening, term: string) => rows.find(row => row.term === term)?.status
        assert.equal(state(setupScreening, tenure), 'met', JSON.stringify(setupScreening))
        assert.equal(state(finalScreening, tenure), 'met', JSON.stringify(finalScreening))
        assert.equal(state(setupScreening, alternateDegree), 'unknown')
        assert.equal(state(finalScreening, alternateDegree), 'unknown')
        const educationProof = setup.jobEvidence.find(row => row.term === alternateDegree)
        assert.equal(educationProof?.employerReview, true)
        assert.match(educationProof?.source?.quote ?? '', /^B\.Tech.+Electronics/i)
        const durationProof = setup.jobEvidence.find(row => row.term === tenure)
        assert.match(durationProof?.source?.quote ?? '', /installation.+commissioning/i)
        assert.match(finalScreening.find(row => row.term === tenure)?.profile_evidence ?? '', /installation.+commissioning/i)
        assert.match(finalScreening.find(row => row.term === alternateDegree)?.profile_evidence ?? '', /^B\.Tech.+Electronics/i)
        assert.ok(!finalScreening.some(row => /iqama|relocat/i.test(row.term)))
        assert.ok(!result.report.why_fits?.some(row => /site inspections?|Delta Crown projects/i.test(row.term)))
        assert.ok(!finalScreening.some(row => /delta crown projects/i.test(row.term) && row.status === 'met'))
        const keyword = (pattern: RegExp) => result.report.after?.keywords.find(row => pattern.test(row.term))?.credit ?? 0
        const punch = result.report.after?.keywords.find(row => /^resolve punch lists$/i.test(row.term))
        assert.ok(punch && (punch.credit === 0 || Math.abs(punch.credit) < 1), JSON.stringify(punch))
        assert.ok(keyword(/pre[- ]commissioning/i) > 0)
      }],
      ['Iqama/relocation alternatives are review-only and never an occupational licence', () => {
        const actual = map.find(item => item.term.toLowerCase() === workStatus.toLowerCase())
        assert.ok(actual && actual.status === 'unknown' && !actual.question, JSON.stringify(map))
        const target = targetFromAnalysis(analysis, 'Instrumentation Engineer', 'job_description')
        assert.ok(!(target.screening_requirements ?? []).some(row => /iqama|relocat/i.test(row.term)), JSON.stringify(target.screening_requirements))
      }],
    )
  } finally {
    provider.generate = originalGenerate
    engine.writeV3 = originalWriter
    quality.reviewScoreQuality = originalQuality
  }
  let failures = 0
  for (const [name, test] of cases) {
    try { await test(); console.log('PASS', name) }
    catch (error) { failures++; console.error('FAIL', name, (error as Error).message) }
  }
  assert.equal(failures, 0, `${failures} of ${cases.length} evidence audit checks failed`)
}
void run().catch(error => { console.error(error); process.exitCode = 1 })
