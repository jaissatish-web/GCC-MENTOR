import './resolve-paths'
import { experienceRequirementMet } from "../lib/optimizer/experienceMet"
import assert from 'node:assert/strict'
import type { CareerProfileFull } from '../types/careerProfile'
import type { Requirement } from '../lib/optimizer/v3/engine'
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
