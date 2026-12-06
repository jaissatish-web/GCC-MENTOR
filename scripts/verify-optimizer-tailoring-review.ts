import './resolve-paths'
import assert from 'node:assert/strict'
import { makeTemplateFixture } from './fixtures/templateFixture'
import { planTailoringReview, tailoringSuggestionsFor } from '../lib/optimizer/tailoringReview'
import { buildV3, checkReport } from '../lib/optimizer/v3/service'
import type { AnalysisV3 } from '../lib/optimizer/v3/engine'

const {profile} = makeTemplateFixture()
const role = profile.work_experience[0]
const other = {...role,id:'other-firm',company:'Other Fabrication',sort_order:2,highlights:['Prepared dockets for deliveries.']}
profile.work_experience = [{...role,company:'Meridian Process',role:'Instrument Engineer',highlights:[
  'i checked loop diagrams', 'Commissioned DCS process control.',
  'Attended routine shift meetings.',
]},other]
profile.professional_summary = 'instrument controls specialist'
profile.skills=[]
const analysis: AnalysisV3 = {jobField:'Instrument engineering',candidateField:'Instrument engineering',fieldMatch:'same',
  ms:0,inputTokens:0,outputTokens:0,requirements:[
    {term:'loop diagrams',kind:'skill',importance:'must',group:'A',location:role.id,quote:'i checked loop diagrams'},
    {term:'DCS',kind:'tool',importance:'must',group:'A',location:role.id,quote:'Commissioned DCS process control.'},
    {term:'pressure transmitter calibration',kind:'responsibility',importance:'must',group:'B',location:role.id,quote:'i checked loop diagrams'},
    {term:'SurveyPro',kind:'tool',importance:'must',group:'C',location:null,quote:null},
    {term:'PMP certification',kind:'skill',importance:'must',group:'C',location:null,quote:null},
  ]}
const targetTitle='Instrumentation Engineer'
const jd = 'Read loop diagrams. Commission DCS. Pressure transmitter calibration. SurveyPro. PMP certification.'
const binding={jobDescription:jd,targetTitle}
const catalog = tailoringSuggestionsFor(profile,analysis,false,binding)
const easy = catalog.find(o=>o.level==='easy'&&o.roleId===role.id)!
const moderate = catalog.find(o=>o.level==='moderate'&&o.section==='experience'&&o.action==='add')!
const skill = catalog.find(o=>o.level==='moderate'&&o.section==='skills')!
assert.ok(easy&&moderate&&skill)
assert.equal(moderate.destination,'Instrument Engineer · Meridian Process')
assert.equal(moderate.source,'i checked loop diagrams')
assert.ok(!catalog.some(o=>o.requirement==='PMP certification'&&o.action==='add'))
assert.ok(!catalog.some(o=>o.level==='easy'&&o.action==='add'))
assert.ok(tailoringSuggestionsFor(profile,analysis,true,binding).every(o=>!o.requiresConfirmation))
const changed = {...binding,jobDescription:jd+' Flexible shift.'}
assert.ok('error' in planTailoringReview(profile,analysis,'easy',[{id:easy.id}],changed))
assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[{id:moderate.id}],binding))
assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[{id:moderate.id,confirmedNewFact:true}],{...binding,experienceIds:[other.id]}))
assert.ok('error' in planTailoringReview(profile,analysis,'easy',[{id:easy.id,editedText:'Managed loop-diagram verification across 8 facilities.'}],binding))
assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[{id:moderate.id,confirmedNewFact:true,editedText:'Certified as PMP.'}],binding))
assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[{id:skill.id,confirmedNewFact:true}],{...binding,skills:false}))
assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[{id:moderate.id,confirmedNewFact:true}],{...binding,applicationNotes:'Add "Tested field instruments" to my role at Meridian Process'}))
assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[],{...binding,applicationNotes:'Add "Earned PMP certification" to my role at Other Fabrication'}))

assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[],{...binding,experienceIds:[role.id],applicationNotes:'Add "Checked shipping dockets" to my role at Other Fabrication'}))
assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[],{...binding,skills:false,applicationNotes:'Remove skill SurveyPro'}))
assert.ok('error' in planTailoringReview(profile,analysis,'moderate',[],{...binding,applicationNotes:'Keep "Prepared dockets for deliveries." from my role at Other Fabrication'}))

// A fully punctuated profile can still improve relevance without inventing
// new content or requiring an advert.
const polished = {...profile,professional_summary:'Instrumentation engineer.',skills:[
  {id:'generic',profile_id:profile.id,name:'Document control',sort_order:0,created_at:profile.created_at},
  {id:'relevant',profile_id:profile.id,name:'DCS',sort_order:1,created_at:profile.created_at},
],work_experience:[{...profile.work_experience[0],highlights:['Filed daily notes.','Performed DCS field checks.','Updated calibration logs.']}]}
const typicalIdentity={targetTitle,jobDescription:null}
const noAdvert = tailoringSuggestionsFor(polished,analysis,true,typicalIdentity)
const moveSkill = noAdvert.find(o=>o.level==='easy'&&o.action==='prioritize'&&o.section==='skills')!
const moveDuty = noAdvert.find(o=>o.level==='moderate'&&o.action==='prioritize'&&o.section==='experience')!
assert.ok(moveSkill&&moveDuty)
const stillGrounded = planTailoringReview(polished,analysis,'moderate',[{id:moveDuty.id,editedText:'Carried out DCS field checks.'}],{...typicalIdentity,typical:true})
assert.ok('plan' in stillGrounded)
assert.deepEqual(stillGrounded.plan.experience.get(role.id),['Carried out DCS field checks.','Filed daily notes.','Updated calibration logs.'])
const ordered = planTailoringReview(polished,analysis,'easy',[{id:moveSkill.id}],{...typicalIdentity,typical:true})
assert.ok('plan' in ordered)
assert.deepEqual(ordered.plan.prioritizedSkills,['relevant'])
assert.ok('error' in planTailoringReview(polished,analysis,'moderate',[{id:moveDuty.id,editedText:'Supervised DCS field checks.'}],{...typicalIdentity,typical:true}))

// Actual live grammar regressions: verb inflection must preserve the duty
// and support level verbatim; role requirements are not naked Skills labels.
const phrasing = {...analysis,requirements:[
  {term:'Perform DCS troubleshooting',kind:'responsibility',importance:'must',group:'B',location:role.id,quote:'i checked loop diagrams'},
  {term:'Support factory and site acceptance tests (FAT and SAT)',kind:'responsibility',importance:'must',group:'B',location:role.id,quote:'i checked loop diagrams'},
  {term:'Support factory and site acceptance tests (FAT and SAT)',kind:'skill',importance:'must',group:'C',location:null,quote:null},
  {term:'Use SurveyPro',kind:'tool',importance:'must',group:'C',location:null,quote:null},
  {term:'Approve DCS modifications',kind:'skill',importance:'must',group:'C',location:null,quote:null},
  {term:'Perform inspections and approve deviations',kind:'responsibility',importance:'must',group:'B',location:role.id,quote:'i checked loop diagrams'},
] satisfies AnalysisV3['requirements']}
const natural = tailoringSuggestionsFor(profile,phrasing,false,binding).filter(x=>x.level==='moderate')
assert.ok(natural.some(x=>x.action==='add'&&x.section==='experience'&&x.text==='Performed DCS troubleshooting.'))
assert.ok(natural.some(x=>x.action==='add'&&x.section==='experience'&&x.text==='Supported factory and site acceptance tests (FAT and SAT).'))
assert.ok(natural.some(x=>x.action==='add'&&x.section==='skills'&&x.text==='SurveyPro'))
assert.ok(!natural.some(x=>x.action==='add'&&x.section==='skills'&&/support|perform|approve|^use/i.test(x.text)))
assert.ok(!natural.some(x=>x.action==='add'&&/approved|approve deviations|experience with (perform|support)/i.test(x.text)))

const provider = require('../lib/ai/provider') as typeof import('../lib/ai/provider')
const quality = require('../lib/optimizer/qualityReview') as typeof import('../lib/optimizer/qualityReview')
const original = provider.generate, initialQuality=quality.reviewScoreQuality
async function test() {
  provider.generate = async () => { throw new Error('reviewed build must not ask an AI writer to change more text') }
  quality.reviewScoreQuality = async (_docs,target)=>target
  const before = JSON.stringify(profile)
  const safeSkill = natural.find(x=>x.section==='skills' && x.text==='SurveyPro')!
  const safeDuty = natural.find(x=>x.section==='experience' && x.text==='Performed DCS troubleshooting.')!
  const normalized = await buildV3({profile,target:{target_job_title:targetTitle,target_country:null,target_industry:null},analysis:phrasing,analysisId:null,
    level:'moderate', selectedBlocks:{summary:true,experienceIds:[role.id],skills:true,tailoringReview:
      [safeSkill,safeDuty].map(x=>({id:x.id,confirmedNewFact:true}))},jobDescription:jd,autoApply:false,route:'test-review',giveUpAt:Date.now()})
  assert.ok(normalized.ok)
  assert.ok(normalized.report.after?.keywords.some(x=>x.term==='Use SurveyPro'&&x.credit>0),'approved clean skill label counts in the final résumé')
  assert.ok(normalized.report.after?.keywords.some(x=>x.term==='Perform DCS troubleshooting'&&x.credit>0),'approved past-tense duty counts in the final résumé')
  const scope = {summary:true,experienceIds:[role.id,other.id],skills:true}
  const check = checkReport(profile,analysis,targetTitle,jd)
  assert.deepEqual(check.tailoringSuggestions.map(o=>o.id),catalog.map(o=>o.id))
  const moderatePolish = catalog.find(o=>o.action==='replace'&&o.level==='moderate'&&o.requirement==='loop diagrams')!
  const outcome = await buildV3({profile,target:{target_job_title:targetTitle,target_country:null,target_industry:null},analysis,analysisId:null,
    selectedBlocks:{...scope,tailoringReview:[{id:moderatePolish.id,editedText:'I checked loop diagrams.'},{id:moderate.id,confirmedNewFact:true},{id:skill.id,confirmedNewFact:true}],
      applicationNotes:'Add "Checked shipping dockets" to my role at Other Fabrication'},level:'moderate',jobDescription:jd,route:'verified-review',autoApply:false})
  assert.ok(outcome.ok)
  const snapshot = outcome.documentSnapshot.experience.find(row=>row.entry.id===role.id)!
  const otherSnapshot = outcome.documentSnapshot.experience.find(row=>row.entry.id===other.id)!
  assert.deepEqual(snapshot.bullets,['I checked loop diagrams.','Commissioned DCS process control.','Attended routine shift meetings.',moderate.text])
  assert.ok(otherSnapshot.bullets.includes('Checked shipping dockets'))
  assert.ok(outcome.documentSnapshot.skills.some(item=>item.name===skill.text))
  assert.equal(outcome.documentSnapshot.summary,profile.professional_summary)
  assert.equal(JSON.stringify(profile),before)
  const unchanged = await buildV3({profile,target:{target_job_title:targetTitle,target_country:null,target_industry:null},analysis,analysisId:null,
    selectedBlocks:{...scope,tailoringReview:[]},level:'easy',jobDescription:jd,route:'verified-review',autoApply:false})
  assert.ok(unchanged.ok)
  assert.equal(unchanged.optimizedContent.experience_blocks.find(row=>row.profile_experience_id===role.id)?.generated_bullets,null)
  assert.ok(!unchanged.report.suggestions?.length)
}
test().then(()=>console.log('PASS: reviewed draft options bind exact source, target and section; explicit choices and compatible notes only; no writer or profile change'))
  .catch(error=>{console.error(error);process.exitCode=1})
  .finally(()=>{provider.generate=original;quality.reviewScoreQuality=initialQuality})
