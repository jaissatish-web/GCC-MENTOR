import './resolve-paths'
import assert from 'node:assert/strict'
import { makeTemplateFixture } from './fixtures/templateFixture'
import { buildV3, checkReport } from '../lib/optimizer/v3/service'
import { dutySuggestions, resumeSkillSuggestions } from '../lib/optimizer/v3/preselection'
import type { AnalysisV3 } from '../lib/optimizer/v3/engine'

const engine = require('../lib/optimizer/v3/engine') as typeof import('../lib/optimizer/v3/engine')
const quality = require('../lib/optimizer/qualityReview') as typeof import('../lib/optimizer/qualityReview')
const originalWriter = engine.writeV3
const originalQualityReview = quality.reviewScoreQuality

async function main() {
  const { profile } = makeTemplateFixture()
  const owner = profile.work_experience[0]
  const title = 'Commissioning Engineer'
  const duty = 'Handover documentation'
  const skill = 'FictionalTool Pro'
  const certificate = 'CSWIP 3.1'
  const exactUserNote = 'Completed a continuity checklist'
  owner.company = 'Meridan Process Services'
  owner.highlights = ['Recorded loop checks and issued a shift log.']
  const originalProfile = JSON.stringify(profile)
  const advert = `${duty}\n${skill}\n${certificate} required`
  const analysis: AnalysisV3 = {
    fieldMatch: 'same', jobField: 'Instrument commissioning', candidateField: 'Instrument commissioning',
    requirements: [
      { term: duty, group: 'B', kind: 'responsibility', importance: 'must', location: owner.id, quote: owner.highlights[0] },
      { term: skill, group: 'C', kind: 'tool', importance: 'must', quote: null, location: null },
      { term: certificate, group: 'C', kind: 'certification', importance: 'must', quote: null, location: null },
      { term: 'SCFHS registration', group: 'C', kind: 'tool', importance: 'must', quote: null, location: null },
      { term: 'final client approval', group: 'B', kind: 'responsibility', importance: 'must', location: owner.id, quote: owner.highlights[0] },
    ],
    ms: 0, inputTokens: 0, outputTokens: 0,
  }
  const pastedCheck = checkReport(profile, analysis, title, advert, profile.field_visibility, false)
  assert.equal(pastedCheck.mode, 'job_description')
  assert.equal(pastedCheck.dutySuggestions.length, 1)
  assert.equal(pastedCheck.resumeSkills.length, 1)
  assert.equal(pastedCheck.askCertifications.length, 1)
  const typicalCheck = checkReport(profile, analysis, title, advert, profile.field_visibility, true)
  assert.equal(typicalCheck.mode, 'target_title_only')
  assert.equal(typicalCheck.recommendedLevel, 'easy')
  assert.deepEqual(typicalCheck.jobEvidence, [])
  assert.deepEqual(typicalCheck.dutySuggestions, [])
  assert.deepEqual(typicalCheck.resumeSkills, [])
  assert.deepEqual(typicalCheck.askSkills, [])
  assert.deepEqual(typicalCheck.askCertifications, [])
  assert.deepEqual(typicalCheck.beforeScore.v2?.screening ?? [], [])

  let seen: AnalysisV3 | null = null
  quality.reviewScoreQuality = async (_documents, target) => target
  engine.writeV3 = async (_profile, _title, _advert, writerAnalysis, level) => {
    seen = writerAnalysis
    return {
      level, summary: profile.professional_summary ?? '', summaryKeptOriginal: true, summaryAdded: [],
      jobs: [{ id: owner.id, keptOriginal: false, droppedNew: [], bullets: [
        { text: owner.highlights![0], isNew: false },
        { text: `Prepared ${duty} for operations.`, isNew: true },
      ] }],
      skillsOrder: profile.skills.map(s => s.name), ms: 0, inputTokens: 0, outputTokens: 0, caught: [],
    }
  }
  const selectedBlocks = {
    summary: false, skills: false, experienceIds: [owner.id],
    confirmedRequirements: [dutySuggestions(analysis, [owner.id])[0].id],
    confirmedSkills: [resumeSkillSuggestions(analysis)[0].id],
    applicationNotes: `Add "${exactUserNote}" to my role at Meridan Process Services`,
  }
  const build = (typicalAdvert: boolean) => buildV3({
    profile, target: { target_job_title: title, target_industry: null, target_country: null }, level: 'high',
    selectedBlocks, jobDescription: advert, typicalAdvert, analysis, analysisId: null, autoApply: false, route: 'test-gap-selection',
  })
  try {
    const typical = await build(true)
    assert.ok(typical.ok)
    assert.equal(typical.report.mode, 'target_title_only')
    assert.equal(typical.report.target.mode, 'target_title_only')
    assert.equal(typical.report.advert_source, 'typical')
    assert.deepEqual(typical.report.after?.v2?.screening ?? [], [])
    assert.deepEqual(typical.report.resume_only_skills, [])
    assert.deepEqual(typical.report.suggestions, [])
    assert.equal(typical.report.auto_applied, false)
    assert.equal(typical.report.qualifications, null)
    assert.deepEqual(typical.report.decision_outcomes, [])
    assert.ok(!(seen as AnalysisV3 | null)?.requirements.some(r => r.group === 'B'), 'no B duty reaches the title-only writer')
    assert.ok(!typical.documentSnapshot.skills.some(s => s.name === skill), 'prior pasted-ad skill ID cannot leak into title-only export snapshot')
    const typicalBullets = typical.documentSnapshot.experience.find(e => e.entry.id === owner.id)?.bullets ?? []
    assert.ok(!typicalBullets.some(s => s.toLowerCase().includes(duty.toLowerCase())), 'prior pasted-ad duty ID cannot leak into title-only export snapshot')
    assert.ok(typicalBullets.includes(exactUserNote), 'exact application-only user note still applies to its named employer')
    const pasted = await build(false)
    assert.ok(pasted.ok)
    assert.equal(pasted.report.mode, 'job_description')
    assert.ok(pasted.report.after?.v2?.screening.some(row => row.term === certificate))
    assert.ok(pasted.documentSnapshot.skills.some(s => s.name === skill))
    assert.ok(!pasted.documentSnapshot.experience.some(e => e.bullets.some(b => b.includes(skill))), 'selected skill does not imply employer use')
    assert.equal(pasted.report.suggestions?.[0]?.status, 'confirmed')
    assert.deepEqual(pasted.report.decision_outcomes?.map(x=>[x.kind,x.status]), [['duty','included'],['skill','included']])
    const withWriterOmission=engine.writeV3
    engine.writeV3=async (...args)=>{
      const doc=await withWriterOmission(...args)
      return {...doc,jobs:doc.jobs.map(job=>({...job,bullets:job.bullets.filter(b=>!b.isNew)}))}
    }
    const omitted=await build(false)
    assert.ok(omitted.ok)
    assert.deepEqual(omitted.report.decision_outcomes?.map(x=>[x.kind,x.status]), [['duty','not_added'],['skill','included']])
    assert.equal(JSON.stringify(profile), originalProfile, 'neither path updates the Career Profile')
  } finally {
    engine.writeV3 = originalWriter
    quality.reviewScoreQuality = originalQualityReview
  }
}
main().then(() => console.log('PASS optimizer gap selection preserves title-only provenance and blocks inferred claims'))
  .catch(error => { console.error(error); process.exitCode = 1 })
