import './resolve-paths'
import { assertKnownScore } from './fixtures/assertKnownScore'
import assert from 'node:assert/strict'
import { scoreResume, scoreDocumentFromResume, type ScoreDocument } from '../lib/optimizer/score'
import { scoreDocumentSignature, uniqueScoredRequirements } from '../lib/optimizer/scoreV2'
import { makeTemplateFixture } from './fixtures/templateFixture'
import { buildResumeDocument } from '../lib/resumeDocument'
import type { JobTargetProfile, TargetKeyword } from '../lib/optimizer/types'

const keyword = (term: string, kind: TargetKeyword['kind'], importance: 'must' | 'nice' = 'must', aliases: string[] = []): TargetKeyword => ({term,kind,importance,aliases})
const doc: ScoreDocument = {
  headline:'Target Instrument Engineer',
  summary:'Instrument Engineer working on gas plant control systems and field maintenance. Supports commissioning, loop checking, instrument calibration and safe handover, coordinating technical records with operations teams throughout project delivery.',
  experience:[{entryId:'e1',role:'Instrument Engineer',bullets:['Performed DCS commissioning and loop checking for gas plant instruments.','Prepared handover documentation and coordinated safety reviews with operations.']}],
  skills:['DCS','Loop checking'],education:['Bachelor of Technology in Electronics Engineering'],certifications:['PMP certification'],additional:[],hasEmail:true,hasPhone:true,
}
const target: JobTargetProfile = {version:1,mode:'job_description',job_title:'Instrument Engineer',title_variants:[],seniority:null,structured:null,scoring_version:'match-v2',
  keywords:[keyword('DCS','tool','must',['Distributed Control System']),keyword('loop checking','skill'),keyword('handover documentation','responsibility'),keyword('gas plant','domain'),keyword('Bachelor of Technology','education'),keyword('PMP','certification')],
  screening_requirements:[{term:'Bachelor of Technology',kind:'education',importance:'must',status:'met'},{term:'PMP',kind:'certification',importance:'must',status:'met'}],
}
const base = scoreResume(doc,target,100)
assert.equal(base.scoring_version,'match-v2-date-precision','new results identify the precision-aware score contract')
assert.equal(base.v2?.breakdown.quality.max,25)
assert.equal(base.v2?.breakdown.skills.weight,30)
assert.equal(base.v2?.breakdown.responsibilities.weight,20)
assert.equal(base.v2?.breakdown.supporting.weight,5)
assert.equal(base.v2?.breakdown.screening.weight,10)
assert.equal(base.v2?.breakdown.presentation.weight,10)
assert.equal(base.v2?.applicableMaximum,100)
assert.equal(base.keywords.length,4,'fixed screening facts do not also earn keyword credit')
assert.equal(base.v2?.breakdown.quality.points,14,'unverified grammar/export do not earn points')
assert.deepEqual(base.v2?.quality_checks.filter(c=>c.status==='pending').map(c=>c.id),['export_readability','grammar'])
const signature=scoreDocumentSignature(doc)
const checked={...target,quality_reviews:{[signature]:{grammar:'passed' as const,exportReadability:'passed' as const}}}
const full=scoreResume(doc,checked,100)
assert.equal(full.v2?.breakdown.quality.points,25)
assert.equal(full.total,100)
assert.equal(full.v2?.quality_checks.find(c=>c.id==='export_readability')?.label,'Word export readability (PDF not checked)')
const issueTarget={...target,quality_reviews:{[signature]:{grammar:'issues' as const,grammarIssues:[{excerpt:'Instrument Engineer',reason:'Review the sentence wording.'}]}}}
assert.deepEqual(scoreResume(doc,issueTarget,100).v2?.quality_checks.find(c=>c.id==='grammar')?.details,['Instrument Engineer — Review the sentence wording.'])
assert.equal(scoreResume(doc,issueTarget,100).v2?.quality_checks.find(c=>c.id==='grammar')?.points,0)
assert.equal(scoreResume(doc,checked,0).total,full.total,'v2 uses individual screening evidence, not legacy qualification average')
assert.equal(scoreResume({...doc,headline:'Copied unrelated target title'},target,100).total,base.total,'a copied target headline earns no bonus')
const edited={...doc,summary:doc.summary+' Newly edited wording.'}
assert.notEqual(scoreDocumentSignature(edited),signature)
assert.equal(scoreResume(edited,checked,100).v2?.quality_checks.find(c=>c.id==='grammar')?.status,'pending','old grammar review cannot verify edited wording')
const seeded = scoreDocumentFromResume(buildResumeDocument({profile:makeTemplateFixture().profile,optimizedContent:{summary:{generated:'',source_profile_summary:''},experience_blocks:[],skills_reordered:false}}))
function reorderObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reorderObjectKeys)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).reverse().map(([key, item])=>[key,reorderObjectKeys(item)]))
  return value
}
const reordered = reorderObjectKeys(seeded) as ScoreDocument
const frozenKey = scoreDocumentSignature(seeded)
assert.equal(scoreDocumentSignature(reordered),frozenKey,'database JSON object key order preserves verified quality on unchanged resumes')
const parityTarget={...target,quality_reviews:{[frozenKey]:{grammar:'passed' as const,exportReadability:'passed' as const}}}
assert.equal(scoreResume(reordered,parityTarget,100).total,scoreResume(seeded,parityTarget,100).total,'no score regression from JSON key ordering')
assert.equal(scoreResume(reordered,parityTarget,100).v2?.quality_checks.find(check=>check.id==='grammar')?.status,'passed')
assert.notEqual(scoreDocumentSignature({...reordered,summary:reordered.summary+' User edit.'}),frozenKey,'real text changes still invalidate the review')
const duplicate={...target,keywords:[...target.keywords,keyword('dcs','responsibility','nice'),keyword('Distributed Control System','skill')]}
assert.equal(uniqueScoredRequirements(duplicate.keywords).length,6)
assert.equal(scoreResume(doc,duplicate,100).total,base.total,'duplicate/alias requirement cannot earn points twice')
const repeated={...doc,skills:[...doc.skills,'DCS','DCS','DCS']}
assert.equal(scoreResume(repeated,target,100).v2?.breakdown.skills.points,base.v2?.breakdown.skills.points,'keyword repetition has no reward')
const aliasDoc={...doc,skills:['distributed control system','LOOP CHECKING'],experience:doc.experience.map(e=>({...e,bullets:e.bullets.map(b=>b.replace('DCS','distributed control system'))}))}
assert.equal(scoreResume(aliasDoc,target,100).v2?.breakdown.skills.points,30,'verified aliases and case match')
const missingDoc={...doc,skills:[],summary:'Instrument Engineer with project experience.',experience:[{...doc.experience[0],bullets:['Supported project work and coordinated daily technical records.']}]}
const missing=scoreResume(missingDoc,target,100)
assert.equal(missing.v2?.breakdown.skills.points,0)
assert.equal(missing.v2?.breakdown.responsibilities.points,0)
assert.ok(assertKnownScore(base.total)>assertKnownScore(missing.total))
const skillOnly={...missingDoc,skills:['DCS','Loop checking']}
assert.equal(scoreResume(skillOnly,target,100).v2?.breakdown.skills.points,30,'confirmed skills-only selections need not invent a company responsibility')
const listedDuty={...missingDoc,skills:['handover documentation']}
assert.equal(scoreResume(listedDuty,target,100).v2?.breakdown.responsibilities.points,5,'a bare duty list gets only partial responsibility credit')
const musts={...target,keywords:[keyword('DCS','tool'),keyword('SAP','tool','nice')]}
const mustCovered=scoreResume({...missingDoc,skills:['DCS']},musts,100)
const niceCovered=scoreResume({...missingDoc,skills:['SAP']},musts,100)
assert.equal(mustCovered.v2?.breakdown.skills.points,22.5)
assert.equal(niceCovered.v2?.breakdown.skills.points,7.5)
const blocker={...target,screening_requirements:[{term:'PMP',kind:'certification',importance:'must' as const,status:'unmet' as const}]}
assert.equal(scoreResume(doc,blocker,100).v2?.mandatoryGaps,1,'mandatory gap stays visible even in strong text')
const unknown={...blocker,screening_requirements:[{...blocker.screening_requirements[0],status:'unknown' as const}]}
assert.equal(scoreResume({...doc,certifications:[]},unknown,100).v2?.mandatoryUnknown,1)
assert.equal(scoreResume(doc,unknown,100).v2?.screening[0].status,'met','explicit final credential can resolve previously unknown qualification')
assert.equal(scoreResume({...doc,certifications:['No PMP certification.']},target,100).v2?.screening.find(r=>r.kind==='certification')?.status,'unknown')
assert.equal(scoreResume({...doc,certifications:[],summary:doc.summary+' Holds PMP.'},unknown,100).v2?.mandatoryUnknown,1,'summary alone cannot resolve a credential')
assert.equal(scoreResume({...doc,education:['B.Tech in Electronics Engineering']},target,100).v2?.screening.find(r=>r.kind==='education')?.status,'met','degree abbreviations normalize')
const exactCredentialTarget: JobTargetProfile = {...target,education_evidence_version:1,screening_requirements:[{term:'B.E.',kind:'education',importance:'must',status:'unknown'}]}
assert.equal(scoreResume({...doc,education:['B.Tech in Electronics Engineering']},exactCredentialTarget,null).v2?.screening[0].status,'unmet','new targets use evidence-based exact credential requirements')
assert.notEqual(scoreResume({...doc,education:['B.Tech in Electronics Engineering']},{...exactCredentialTarget,education_evidence_version:undefined},null).v2?.screening[0].status,'unmet','historical targets do not silently change scoring rules')
const hiddenDegree={...doc,education:[]}
assert.equal(scoreResume(hiddenDegree,target,100).v2?.screening.find(r=>r.kind==='education')?.status,'unknown','hidden qualification is not shown as screening met')
const noCategories={...target,keywords:[],screening_requirements:[]}
const nc=scoreResume(doc,noCategories,100)
assert.equal(nc.v2?.applicableMaximum,35)
assert.equal(nc.v2?.breakdown.skills.applicable,false)
assert.equal(nc.v2?.breakdown.skills.points,0)
assert.equal(nc.total,Math.round((assertKnownScore(nc.v2!.rawPoints)/35)*100),'absent categories redistribute transparently instead of gifting nominal points')
const negativeTarget={...target,keywords:[keyword('SAP PM','tool'),keyword('handover documentation','responsibility')],screening_requirements:[]}
const denied={...doc,summary:'No SAP PM experience. I did not perform handover documentation.',skills:['No SAP PM experience'],additional:['Never performed handover documentation.'],experience:[{entryId:'e1',role:'Not an Instrument Engineer',bullets:['Did not perform handover documentation.','No SAP PM experience.']}]}
const deniedScore=scoreResume(denied,negativeTarget,100)
assert.ok(deniedScore.keywords.every(k=>k.credit===0),'denied claims in summary, bullets, skills and additional info earn no coverage')
assert.equal(deniedScore.v2?.breakdown.presentation.points,0,'denied role and summary cannot establish role presentation')
const affirmed={...denied,skills:['SAP PM'],experience:[{entryId:'e1',role:'Instrument Engineer',bullets:['Prepared handover documentation for the operations team.']}]}
assert.ok(scoreResume(affirmed,negativeTarget,100).keywords.every(k=>k.credit===1),'real affirmative skill and responsibility receive coverage')
const noLoadTarget={...target,keywords:[keyword('no-load testing','skill')],screening_requirements:[]}
assert.equal(scoreResume({...doc,summary:'',skills:['no-load testing'],experience:[]},noLoadTarget,100).keywords[0].credit,1,'technical no-load testing is not a denied claim')
const sourceFixture=makeTemplateFixture()
sourceFixture.profile.work_experience=sourceFixture.profile.work_experience.slice(0,1).map(e=>({...e,role:'Instrument Engineer',start_date:'2010-01-01',end_date:'2020-01-01',end_date_unconfirmed:false,highlights:['Performed commissioning and instrument maintenance at gas plants.'],description:''}))
const rendered=buildResumeDocument({profile:sourceFixture.profile,optimizedContent:{summary:{generated:'',source_profile_summary:sourceFixture.profile.professional_summary??''},experience_blocks:[],skills_reordered:false},skillsOrder:sourceFixture.skillsOrder,fieldVisibility:sourceFixture.profile.field_visibility,targetJobTitle:'Instrument Engineer'})
const yearTarget={...target,screening_as_of:'2026-10-28T00:00:00.000Z',screening_requirements:[{term:'5 years experience',kind:'experience_years',importance:'must' as const,status:'met' as const}]}
assert.equal(scoreResume(scoreDocumentFromResume(rendered),yearTarget,100).v2?.screening[0].status,'met','rendered dated experience independently meets the requirement')
const shortened=structuredClone(rendered)
shortened.experience[0].entry.start_date='2019-01-01'
assert.equal(scoreResume(scoreDocumentFromResume(shortened),yearTarget,100).v2?.screening[0].status,'unmet','shortened final resume dates cannot keep stale met status')
const removed=structuredClone(rendered);removed.experience=[]
assert.equal(scoreResume(scoreDocumentFromResume(removed),yearTarget,100).v2?.screening[0].status,'unknown','removed role cannot keep stale met status')
const undated=structuredClone(rendered);undated.experience[0].entry.start_date=null
assert.equal(scoreResume(scoreDocumentFromResume(undated),yearTarget,100).v2?.screening[0].status,'unknown','missing dates do not prove a shortfall or a match')
const invalidDates=structuredClone(rendered);invalidDates.experience[0].entry.start_date='2010-13-01'
assert.equal(scoreResume(scoreDocumentFromResume(invalidDates),yearTarget,100).v2?.screening[0].status,'unknown','invalid dates cannot manufacture a duration')
const stillWorking=structuredClone(rendered);stillWorking.experience[0].entry.start_date='2020-01-01';stillWorking.experience[0].entry.end_date=null
assert.equal(scoreResume(scoreDocumentFromResume(stillWorking),{...yearTarget,screening_as_of:'2022-01-01T00:00:00.000Z'},100).v2?.screening[0].status,'unmet','ongoing-role years use the frozen assessment date, not the wall clock')
assert.equal(scoreResume(scoreDocumentFromResume(stillWorking),yearTarget,100).v2?.screening[0].status,'met')
const deferred=structuredClone(rendered);deferred.experience[0].entry.end_date=null;deferred.experience[0].entry.end_date_unconfirmed=true
assert.equal(scoreResume(scoreDocumentFromResume(deferred),yearTarget,100).v2?.screening[0].status,'unknown','unconfirmed current employment cannot prove duration')
assert.equal(scoreResume(doc,yearTarget,100).v2?.screening[0].status,'met','explicit incomplete bare fixtures retain server assessment')
const auditedWarehouse = structuredClone(rendered)
const warehouseSeed = auditedWarehouse.experience[0]
auditedWarehouse.experience = [
  {...warehouseSeed, entry: {...warehouseSeed.entry, id:'warehouse-supervisor',role:'Warehouse Inventory Supervisor',start_date:'2022-03-01',start_date_precision:'month',end_date:null,end_date_precision:null,end_date_unconfirmed:false},bullets:['Led six inventory associates, ran daily cycle counts for 1,200 SKUs, and resolved WMS variances.']},
  {...warehouseSeed, entry: {...warehouseSeed.entry, id:'warehouse-clerk',role:'Inventory Clerk',start_date:'2018-01-01',start_date_precision:'year',end_date:'2021-01-01',end_date_precision:'year'},bullets:['Processed inbound receipts, performed bin checks, and tracked short picks in Excel.']},
]
const screeningTarget: JobTargetProfile = {...yearTarget, keywords:[], screening_evidence_version:1, screening_as_of:'2026-12-05T00:00:00Z', screening_requirements:[
  {term:'at least five years in warehouse or logistics',kind:'experience_years',importance:'must',status:'unknown'},
  {term:'three years leading teams',kind:'experience_years',importance:'must',status:'unknown'},
]}
const warehouseAudit = (resume: typeof rendered) => scoreResume(scoreDocumentFromResume(resume),screeningTarget,null).v2!
assert.deepEqual(warehouseAudit(auditedWarehouse).screening.map(r=>r.status), ['met','met'],'conservative dated warehouse and team-leading evidence resolve separately')
const noWarehouseHistory = structuredClone(auditedWarehouse)
noWarehouseHistory.experience.splice(1,1)
assert.deepEqual(warehouseAudit(noWarehouseHistory).screening.map(r=>r.status), ['unmet','met'],'does not count the removed prior role or infer five years')
assert.equal(scoreResume(scoreDocumentFromResume(noWarehouseHistory),{...screeningTarget,screening_requirements:[{...screeningTarget.screening_requirements![0],term:'three to five years in warehouse or logistics'}]},null).v2?.screening[0].status,'met','common years ranges use the stated lower threshold, not their upper bound')
const incidentalLeadership = structuredClone(auditedWarehouse)
incidentalLeadership.experience[0].entry.role='Warehouse Coordinator'
const incidental = warehouseAudit(incidentalLeadership).screening[1]
assert.equal(incidental.status,'unknown','one leadership duty alone does not date the whole role')
assert.equal(incidental.evidence_reason,'experience_scope_unconfirmed')
assert.notEqual(incidental.uncertainty_reason,'insufficient_date_precision','scope uncertainty is not missing calendar dates')
const noLeadership = structuredClone(auditedWarehouse)
noLeadership.experience[0].bullets=['Observed the team supervisor and performed cycle counts.']
assert.equal(warehouseAudit(noLeadership).screening[1].status,'unknown','team authority is not inferred from observed activity')
const qcTarget: JobTargetProfile = {...screeningTarget, screening_requirements:[
  {term:'CSWIP 3.1 required',kind:'certification',importance:'must',status:'unknown'},
  {term:'Valid CSWIP 3.1 required',kind:'certification',importance:'must',status:'unknown'},
  {term:'CSWIP 3.2 required',kind:'certification',importance:'must',status:'unknown'},
]}
const qcDoc = {...doc,certifications:['CSWIP 3.1 Welding Inspector']}
const qcAudit = scoreResume(qcDoc,qcTarget,null).v2!
assert.deepEqual(qcAudit.screening.map(r=>r.status),['met','unknown','unknown'],'exact recorded credential meets named requirement, not currency or a different level')
assert.equal(qcAudit.screening[1].evidence_reason,'credential_validity_unconfirmed')
assert.equal(scoreResume({...qcDoc,certifications:['CSWIP 3.1 Welding Inspector (expired)']},qcTarget,null).v2?.screening[0].status,'unknown','an expired credential is not treated as an active credential')
assert.equal(scoreResume({...qcDoc,certifications:[],summary:'CSWIP 3.1'},qcTarget,null).v2?.screening[0].status,'unknown','summary does not establish a credential')
assert.equal(scoreResume(qcDoc,{...qcTarget,screening_evidence_version:undefined},null).v2?.screening[0].status,'unknown','existing reports keep the historical screening calculation')
const qcExperienceTarget: JobTargetProfile = {...screeningTarget, screening_requirements:[
  {term:'experience with piping fabrication inspections',kind:'experience_years',importance:'must',status:'unknown'},
]}
const qcResume = structuredClone(rendered)
qcResume.summary = 'Mechanical QC inspector in piping fabrication and brownfield shutdown work.'
qcResume.experience[0].entry.role = 'Mechanical QC Inspector'
qcResume.experience[0].entry.description = 'Inspected fabricated piping and logged fit-up deviations.'
qcResume.experience[0].bullets = ['Reviewed WPS and PQR packs against ASME Section IX.']
assert.equal(scoreResume(scoreDocumentFromResume(qcResume),qcExperienceTarget,null).v2?.screening[0].status,'met','recorded descriptions can prove the same fabrication inspection in different words')
qcResume.experience[0].entry.description = 'Observed inspectors checking fabricated piping.'
assert.equal(scoreResume(scoreDocumentFromResume(qcResume),qcExperienceTarget,null).v2?.screening[0].status,'unmet','observer-only exposure plus a promising summary is not performed inspection experience')
const legacy={...target,scoring_version:undefined}
const legacyResult=scoreResume(doc,legacy,100)
assert.equal(legacyResult.scoring_version,'match-v1')
assert.equal(legacyResult.v2,undefined)
assert.deepEqual(legacyResult,scoreResume(doc,{...legacy,scoring_version:'match-v1'},100))
assert.deepEqual(scoreResume(doc,target,100),base,'pure repeatable nonmutating output')
console.log('PASS match-v2 scoring: weighted buckets, evidence-bound quality, screening blockers, deduplication, aliases, skills-only confirmations, no keyword/title inflation, absent-category arithmetic and historical compatibility')
