import './resolve-paths'
import { experienceRequirementMet } from "../lib/optimizer/experienceMet"
import assert from 'node:assert/strict'
import type { CareerProfileFull } from '../types/careerProfile'
import { analyzeV3, writerLists, type Requirement } from '../lib/optimizer/v3/engine'
import { checkReport } from '../lib/optimizer/v3/service'
import { makeTemplateFixture } from './fixtures/templateFixture'
import { controlledRequirementEvidence, directRequirementEvidence } from '../lib/optimizer/v3/requirementFacets'
import { exactExcerpt, jobEvidenceMap, nestedExperienceClauses, verifiedAdvertExcerpt } from '../lib/optimizer/v3/jobEvidenceMap'

const profile = {
  professional_summary: 'Instrumentation engineer',
  work_experience: [
    { id: 'a', company: 'Alpha', role: 'Technician', highlights: ['Performed loop checks on a refinery project.'] },
    { id: 'b', company: 'Beta', role: 'Supervisor', highlights: ['Electrical maintenance.'] },
  ],
  projects: [{ name: 'Refinery', work_experience_id: null, responsibilities: 'Completed system handover', scope: 'Offshore design' }],
  skills: [{ name: 'Excel' }],
} as unknown as CareerProfileFull
const req = (term: string, overrides: Partial<Requirement> = {}): Requirement => ({
  term, importance: 'must', kind: 'responsibility', group: 'C', location: null, quote: null, ...overrides,
})
const jd = 'Required: loop checks and transmitter calibration. B.Tech required. System handover and offshore design. Excel. Preferred: AutoCAD, Word, SAP, CPR.'
const rows = jobEvidenceMap(profile, [
  req('CPR', { importance: 'nice' }),
  req('Excel', { group: 'A', kind: 'skill', location: 'summary' }),
  req('loop checks', { group: 'A', location: 'a' }),
  req('transmitter calibration', { group: 'B', location: 'a', quote: 'loop checks' }),
  req('system handover'), req('offshore design'),
  req('B.Tech', { group: 'A', kind: 'education', educationAssessment: { status: 'met', reason: 'recorded_degree', evidence: 'Bachelor of Technology' } }),
  req('AutoCAD'), req('Word'), req('SAP'),
  req('civil engineering', { advertQuote: 'offshore design' }),
], jd, new Set(['transmitter calibration','AutoCAD','Word','SAP','CPR']))
const row = (term: string) => rows.find(x => x.term === term)
assert.equal(row('loop checks')?.source?.label, 'Technician · Alpha')
assert.equal(row('Excel')?.source?.label, 'Skills')
assert.equal(row('Excel')?.status, 'supported')
assert.equal(row('transmitter calibration')?.status, 'ask')
assert.equal(row('transmitter calibration')?.source?.quote, 'loop checks')
assert.equal(row('system handover')?.source?.label, 'Project: Refinery')
assert.equal(row('system handover')?.status, 'related')
assert.equal(row('offshore design')?.status, 'gap')
assert.equal(row('B.Tech')?.source?.quote, 'Bachelor of Technology')
assert.equal(row('civil engineering'), undefined)
assert.equal(rows.filter(x => x.question).length, 3)
assert.equal(row('CPR')?.question, false)
assert.equal(exactExcerpt('systems engineering', 'system'), null)
assert.equal(exactExcerpt('with a  Bachelor\nof Technology', 'Bachelor of technology'), 'Bachelor of Technology')
assert.equal(verifiedAdvertExcerpt(jd, 'Excel', 'Offshore design'), 'Excel')
assert.deepEqual(jobEvidenceMap(profile, [req('Excel')], null, new Set()), [])
console.log('PASS: auditable job excerpts, proof ownership, project boundaries, education and confirmation ranks')

const nestedAdvert = "6 years' experience in the of specialization within oil and gas industry, of which 4 years are in project management team role."
const clauses = nestedExperienceClauses(nestedAdvert)
assert.equal(clauses.length, 2)
assert.deepEqual(clauses.map(row => verifiedAdvertExcerpt(nestedAdvert, row.term, row.advert_quote)), [
  "6 years' experience in the of specialization within oil and gas industry",
  '4 years are in project management team role',
])
const now = new Date('2026-12-05T00:00:00Z')
const dated = { work_experience: [
  { id:'first', role:'Control System Engineer', company:'Oil and Gas Company', start_date:'2016-01-01', end_date:'2021-01-01' },
  { id:'second', role:'Project Management Team Engineer', company:'Oil and Gas Company', start_date:'2021-01-01', end_date:'2023-01-01' },
] } as unknown as CareerProfileFull
assert.equal(experienceRequirementMet(dated, clauses[0].term, now).status, 'met')
assert.equal(experienceRequirementMet(dated, clauses[1].term, now).status, 'unmet')
const onlyMention = { work_experience: [{ ...dated.work_experience[0], description: 'Worked on the project management team.' }] }
assert.equal(experienceRequirementMet(onlyMention, clauses[1].term, now).status, 'unknown')
assert.equal(experienceRequirementMet(dated, nestedAdvert, now).status, 'unknown')
console.log('PASS: compound advert retains both exact clauses without borrowing general experience years')

const approvedMappings = [
  ['Logged SBAR handovers in the EHR.', 'Use electronic health records', true],
  ['Logged SBAR handovers in the EHR.', 'Document SBAR handovers', true],
  ['Logged SBAR handovers in the EHR.', 'EHR documentation', false],
  ['Logged SBAR handovers in the EHR.', 'SBAR handover', false],
  ['Reviewed WPS and PQR packs against ASME Section IX.', 'WPS/PQR review', true],
  ['Witnessed hydrotests and checked fit-up.', 'Hydrotest witness participation', true],
  ['Logged NCRs and maintained the inspection register.', 'Nonconformance reports', true],
  ['Prepared turnover dossiers and supported FAT and SAT.', 'Handover documentation', true],
  ['Prepared turnover dossiers and supported FAT and SAT.', 'FAT/SAT', true],
  ['Posted supplier credit notes and used Excel PivotTables for aged payables and month-end accrual schedules.', 'Excel PivotTables reporting', true],
  ['Posted supplier credit notes and used Excel PivotTables for aged payables and month-end accrual schedules.', 'Accrual support', true],
  ['Calibrated transmitters for the refinery.', 'Transmitter calibration', true],
  ['Inspected fabricated piping before weld closure.', 'Experience with piping fabrication inspections', true],
] as const
for (const [source, term, duty] of approvedMappings) {
  assert.ok(controlledRequirementEvidence(term), term)
  assert.equal(directRequirementEvidence(source, term, duty), true, term)
}
const refusedMappings = [
  ['Observed another nurse documenting handover in the electronic health record.', 'Use electronic health records'],
  ['Has not used electronic health records.', 'Use electronic health records'],
  ['Worked with patient handovers and paper notes.', 'Document SBAR handovers'],
  ['Reviewed WPS and PQR packs. Did not approve welding procedures.', 'Approve welding procedures'],
  ['Reviewed WPS packs. PQR review was not performed.', 'WPS/PQR review'],
  ['Supported hydrotest packs and reinstatement.', 'Hydrotest witness participation'],
  ['Performed hydrotests.', 'Hydrotest witness participation'],
  ['Witnessed hydrotests.', 'Conduct hydrotests'],
  ['Supported FAT and SAT.', 'Perform FAT/SAT'],
  ['Supported FAT but never actually joined SAT.', 'FAT/SAT'],
  ['Checked material traceability and weld maps.', 'Heat-number traceability'],
  ['Coordinated NDT reports. Did not hold NDT Level II certification.', 'NDT Level II certification'],
  ['Verified instrument calibration records.', 'Calibrate transmitters'],
  ['Reviewed transmitter calibration records.', 'Transmitter calibration'],
  ['Used Excel for reconciliation.', 'Excel PivotTables reporting'],
  ['Observed another team inspecting fabricated piping.', 'Piping fabrication inspections'],
  ['Reviewed piping fabrication inspection reports.', 'Piping fabrication inspections'],
] as const
for (const [source, term] of refusedMappings) {
  assert.equal(directRequirementEvidence(source, term, true), false, `${source} should not show ${term}`)
}

const nursing = { work_experience: [{ id: 'nurse', role: 'Nurse', company: 'Community Clinic', highlights: ['Logged SBAR handovers in the EHR.'] }] } as unknown as CareerProfileFull
const nurseAdvert = 'Use electronic health records and document SBAR handovers.'
const nurseRows = jobEvidenceMap(nursing, [
  req('Use electronic health records', { group: 'A', location: 'nurse' }),
  req('document SBAR handovers', { group: 'A', location: 'nurse' }),
], nurseAdvert, new Set(['Use electronic health records', 'document SBAR handovers']))
assert.deepEqual(nurseRows.map(r => [r.status, r.question, r.source?.quote]), [
  ['supported', false, 'Logged SBAR handovers in the EHR.'],
  ['supported', false, 'Logged SBAR handovers in the EHR.'],
])
console.log('PASS: narrow language equivalents with supporting work sentences and authority boundaries')

async function verifyAnalyzerProof() {
  const provider = require('../lib/ai/provider') as typeof import('../lib/ai/provider')
  const original = provider.generate
  try {
    const {profile:p} = makeTemplateFixture()
    const first = { ...p.work_experience[0], id:'nurse', company:'Community Clinic', role:'Nurse', description:null,
      highlights:['Logged SBAR handovers in the EHR.'] }
    p.work_experience = [first]
    p.professional_summary = ''
    p.skills = []
    p.certifications = []
    const terms = [
      ['Use electronic health records','responsibility','B'],
      ['Document SBAR handovers','responsibility','B'],
      ['EHR documentation','skill','C'],
      ['SBAR handover','skill','C'],
    ]
    const jd = terms.map(([term])=>term+'.').join(' ')
    provider.generate = (async()=>({text:JSON.stringify({job_field:'nursing',candidate_field:'nursing',field_match:'same',
      requirements:terms.map(([term, kind, group])=>({term,kind,group,job:'job-1',quote:first.highlights[0],advert_quote:term}))}),
      inputTokens:1,outputTokens:1,truncated:false})) as typeof original
    const analysed = await analyzeV3(p,'Registered Nurse',jd,'synthetic-evidence-fixture')
    assert.equal(analysed.requirements.length,4)
    assert.ok(analysed.requirements.every(r=>r.group==='A' && r.location==='nurse' && r.quote===first.highlights[0]))
    const report = checkReport(p,analysed,'Registered Nurse',jd)
    assert.equal(report.dutySuggestions.length,0)
    assert.equal(report.resumeSkills.length,0)
    assert.ok(report.jobEvidence.every(r=>r.status==='supported' && !r.question && r.source?.label==='Nurse · Community Clinic'))
    assert.ok(writerLists(p,analysed,'high').a.every(r=>r.where.length===1 && r.where[0]==='job-1'))

    first.role='Piping QC Inspector'
    first.highlights=['Inspected fabricated piping and witnessed hydrotests.','Reviewed WPS and PQR packs. Did not approve welding procedures.', 'Coordinated NDT reports for subcontractors with NDT Level II certification.']
    p.certifications=[{id:'credential',profile_id:p.id,name:'CSWIP 3.1',issuer:null,issue_date:null,expiry_date:null,sort_order:0,created_at:''}]
    const qcTerms = [
      ['Experience with piping fabrication inspections','responsibility','B'],
      ['Hydrotest witness participation','responsibility','C'],
      ['WPS/PQR review','responsibility','B'],
      ['Approve welding procedures','responsibility','A'],
      ['NDT Level II certification','certification','A'],
      ['CSWIP 3.1 required','certification','C'],
    ]
    const qcAdvert = qcTerms.map(([term])=>term+';').join(' ')
    provider.generate = (async()=>({text:JSON.stringify({job_field:'piping quality',candidate_field:'piping quality',field_match:'same',
      requirements:qcTerms.map(([term, kind, group])=>({term,kind,group,job:'job-1',quote:'Did not approve welding procedures.',advert_quote:term}))}),
      inputTokens:1,outputTokens:1,truncated:false})) as typeof original
    const analysedQC = await analyzeV3(p,'Piping QC Inspector',qcAdvert,'synthetic-evidence-fixture')
    assert.deepEqual(analysedQC.requirements.map(r=>[r.term,r.group]), [
      ['NDT Level II certification','C'],
      ['CSWIP 3.1 required','A'],
      ['Experience with piping fabrication inspections','A'],
      ['Hydrotest witness participation','A'],
      ['WPS/PQR review','A'],
      ['Approve welding procedures','C'],
    ])
    assert.equal(checkReport(p,analysedQC,'Piping QC Inspector',qcAdvert).jobEvidence.find(r=>r.term==='CSWIP 3.1 required')?.source?.quote,'CSWIP 3.1')
    console.log('PASS: analyzer corrects model false gaps and false positives; already-proven work is not offered for confirmation')
  } finally { provider.generate = original }
}
verifyAnalyzerProof().catch(err=>{console.error(err);process.exitCode=1})
