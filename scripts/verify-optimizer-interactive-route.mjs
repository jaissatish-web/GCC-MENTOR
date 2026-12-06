/* Exercise the actual generation service and both route phases without a database, wallet, or external AI call. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const require = createRequire(import.meta.url)
require('sucrase/register')
require('./resolve-paths')
const from = name => require('../' + name)
const engine = from('lib/optimizer/v3/engine')
const quality = from('lib/optimizer/qualityReview')
const service = from('lib/optimizer/v3/service')
const {makeTemplateFixture} = from('scripts/fixtures/templateFixture')
const {profile} = makeTemplateFixture()
const [owner, other] = profile.work_experience
owner.highlights = ['I maintained motor control systems', 'Filed vehicle inspection receipts.', 'Scheduled company vehicle cleaning.']
other.highlights = ['Performed routine safety checks.']
const title = 'Controls Engineer'
const duty = 'DCS troubleshooting'
const tool = 'SyntheticTool 31'
const advert = 'A Controls Engineer must perform DCS troubleshooting. SyntheticTool 31 is required.'
const analysis = {
  requirements:[
    {term:duty, importance:'must', kind:'responsibility', group:'B', location:owner.id, quote:owner.highlights[0], advertQuote:duty},
    {term:'motor control systems', importance:'must', kind:'responsibility', group:'A', location:owner.id, quote:owner.highlights[0], advertQuote:'motor control systems'},
    {term:tool, importance:'must', kind:'tool', group:'C', location:null, quote:null, advertQuote:tool},
  ], fieldMatch:'same',jobField:'Controls',candidateField:'Controls',ms:0,inputTokens:0,outputTokens:0,
}
const baseline = structuredClone(profile)
let paidWriterCalls = 0
const originalWriter = engine.writeV3
const originalQuality = quality.reviewScoreQuality
engine.writeV3 = async (_profile,_title,_jd,_analysis,level) => {
  paidWriterCalls++
  return {level,summary:'Grounded writer summary.',summaryKeptOriginal:true,summaryAdded:[],
    jobs:profile.work_experience.map(e=>({id:e.id,keptOriginal:false,droppedNew:[],bullets:[{text:'Manufactured writer output for a synthetic test.',isNew:false}]})),
    skillsOrder:[],ms:0,inputTokens:0,outputTokens:0,caught:[]}
}
quality.reviewScoreQuality = async (_documents,target) => target

const omittedFields = {summary:true,skills:true,experienceIds:[owner.id,other.id]}
const run = (selections, overrides = {}) => {
  const {level='moderate',scope={},typical=false,reviewAnalysis=analysis,legacy={},jobDescription=advert}=overrides
  return service.buildV3({
    profile,
    target:{target_job_title:title,target_industry:null,target_country:null},
    level, selectedBlocks:{...omittedFields,...scope,...legacy,...(selections===undefined?{}:{tailoringReview:selections})},
    analysis:reviewAnalysis,analysisId:null,autoApply:false,jobDescription,typicalAdvert:typical,route:'independent-tailoring-audit',
  })
}
const flat = r => [
  r.documentSnapshot.summary,
  ...r.documentSnapshot.experience.flatMap(e=>e.bullets),
  ...r.documentSnapshot.skills.map(s=>s.name),
].join('\n')
async function main() {
  const report = service.checkReport(profile,analysis,title,advert,profile.field_visibility,false)
  const items = report.tailoringSuggestions
  assert.ok(Array.isArray(items) && items.length, 'check route must serve server-owned editable inventory')
  const role = items.find(item=>item.level==='moderate'&&item.action==='add'&&item.roleId===owner.id&&item.requiresConfirmation)
  assert.ok(role, JSON.stringify(items))
  const basic={id:role.id}
  const confirmation={...basic,confirmedNewFact:true}
  for (const [label,sel,options] of [
    ['forged ID', [{id:'invented-id',confirmedNewFact:true}], {}],
    ['edited claim includes new fact', [{...confirmation,editedText:'Managed a maintenance team and performed DCS troubleshooting.'}], {}],
    ['blank edit', [{...confirmation,editedText:'  '}], {}],
    ['duplicates', [confirmation,confirmation], {}],
    ['changed advert same requirement analysis', [confirmation], {jobDescription:advert+' New employer details.'}],
    ['different level', [confirmation], {level:'easy'}],
    ['deselected owner role', [confirmation], {scope:{experienceIds:[other.id]}}],
    ['no explicit consent', [basic], {}],
    ['same advert concept, different evidence', [confirmation], {reviewAnalysis:{...analysis, requirements:analysis.requirements.map(r=>({...r,quote:'Different recorded source phrase'}))}}],
    ['typical title, not pasted', [confirmation], {typical:true}],
  ]) {
    const before=paidWriterCalls
    const result=await run(sel,options)
    assert.ok(!result.ok || !flat(result).includes(role.text),label)
    if (!result.ok) assert.equal(paidWriterCalls,before,label+' rejected before paid writer')
    console.log('PASS',label)
  }
  const empty=await run([])
  assert.ok(!empty.ok || !/Manufactured writer output|DCS troubleshooting|SyntheticTool 31/i.test(flat(empty)))
  const {requirementId,resumeSkillSuggestions}=from('lib/optimizer/v3/preselection')
  const mix=await run([],{legacy:{confirmedRequirements:[requirementId(analysis.requirements[0])],confirmedSkills:resumeSkillSuggestions(analysis).map(x=>x.id)}})
  assert.ok(!mix.ok || !/DCS troubleshooting|SyntheticTool 31/i.test(flat(mix)),'legacy choices cannot override explicit empty exact plan')
  const replace=items.find(item=>item.level==='moderate'&&item.action==='replace'&&item.roleId===owner.id)
  assert.ok(replace, JSON.stringify(items))
  const trim=items.find(item=>item.level==='moderate'&&item.action==='remove'&&item.roleId===owner.id)
  const skill=items.find(item=>item.level==='moderate'&&item.action==='add'&&item.section==='skills')
  assert.ok(trim && skill, JSON.stringify(items))
  const forbiddenSkill=await run([{id:skill.id,confirmedNewFact:true}],{scope:{skills:false}})
  assert.equal(forbiddenSkill.ok,false,'a hidden skills section cannot be changed')
  const explicitTrim=await run([{id:trim.id}])
  assert.ok(explicitTrim.ok)
  assert.ok(!flat(explicitTrim).includes(trim.source),'approved trim removes only the exact saved line')
  assert.ok(flat(explicitTrim).includes(owner.highlights[0]) && flat(explicitTrim).includes(owner.highlights[1]))
  const explicitSkill=await run([{id:skill.id,confirmedNewFact:true}])
  assert.ok(explicitSkill.ok)
  assert.ok(explicitSkill.documentSnapshot.skills.some(s=>s.name===skill.text))
  assert.ok(!explicitSkill.documentSnapshot.experience.some(role=>role.bullets.some(line=>line.includes(skill.text))))
  console.log('PASS exact one-line trim and scoped confirmed skill; disabled skills section rejects additions')
  const edit=replace.text.toLowerCase().replace(/\.$/,'')
  const selected=await run([confirmation,{id:replace.id,editedText:edit}])
  assert.ok(selected.ok,JSON.stringify(selected))
  assert.ok(selected.documentSnapshot.experience.find(e=>e.entry.id===owner.id)?.bullets.includes(role.text))
  assert.ok(selected.documentSnapshot.experience.find(e=>e.entry.id===owner.id)?.bullets.includes(edit))
  assert.ok(!selected.documentSnapshot.experience.find(e=>e.entry.id===other.id)?.bullets.includes(role.text))
  assert.doesNotMatch(flat(selected), /Manufactured writer output/i)
  assert.deepEqual(profile,baseline)
  console.log('PASS exact approved content only, explicit empty, scoped output, Career Profile isolation')
  const auth = from('lib/supabase/server')
  const profiles = from('lib/packages/profileLoader')
  const writes = from('lib/packages/serverWrites')
  const premium = from('lib/credits/premiumAction')
  let persisted=null, saved=null, reserveCount=0, settled=[]
  const packageId='5b5d0bb3-fdb5-4be5-8d27-d0389621bf6a'
  const lookup={select:()=>lookup,eq:()=>lookup,maybeSingle:async()=>({data:persisted,error:null})}
  auth.createClient=async()=>({auth:{getUser:async()=>({data:{user:{id:'test-owner'}},error:null})},from:()=>lookup})
  profiles.loadCareerProfileFull=async(_client,id,user)=>{assert.equal(id,profile.id);assert.equal(user,'test-owner');return profile}
  writes.insertPackageForUser=async({row,userId})=>{assert.equal(userId,'test-owner');persisted={...row,id:packageId};return {row:{id:packageId},error:null}}
  writes.updatePackageServerFields=async({fields,packageId:id,userId})=>{assert.equal(id,packageId);assert.equal(userId,'test-owner');saved=fields;return {row:{id:packageId},error:null}}
  premium.reservePremiumAction=async()=>{reserveCount++;return {ok:true,walletReservationId:'fictional-wallet',finish:async(ok)=>settled.push(ok)}}
  service.getAnalysisV3=async args=>{assert.equal(args.cacheOnly,true,'exact review requires cached analysis before paid work');return {analysis,analysisId:'fixture-analysis',cached:true}}
  const {POST}=from('app/api/optimize/route')
  const req=body=>new Request('https://fictional.example/api/optimize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const body={profileId:profile.id,targetFields:{target_job_title:title},jobDescription:advert,level:'moderate',selectedBlocks:{...omittedFields,tailoringReview:[confirmation]}}
  const forged=await POST(req({...body,selectedBlocks:{...body.selectedBlocks,tailoringReview:[{id:'unknown',confirmedNewFact:true}]}}))
  assert.equal(forged.status,422, await forged.clone().text())
  assert.equal(persisted,null)
  assert.equal(reserveCount,0)
  const badNote=await POST(req({
    ...body, confirmApplicationNotes:true, selectedBlocks:{...body.selectedBlocks, applicationNotes:'Add "Approved a fictional vessel" at Nonexistent Fictional Employer'},
  }))
  assert.equal(badNote.status,422,await badNote.clone().text())
  assert.equal(persisted,null,'invalid instructions rejected before creating a package')
  assert.equal(reserveCount,0,'invalid instructions rejected before reserving any credit')
  const create=await POST(req(body))
  assert.equal(create.status,200,await create.clone().text())
  assert.deepEqual(persisted.selected_blocks.tailoringReview,[confirmation])
  const originalPersisted=structuredClone(persisted)
  persisted.job_description+=' Stale advert.'
  const stale=await POST(req({packageId}))
  assert.equal(stale.status,422,await stale.clone().text())
  assert.equal(reserveCount,0,'Phase B stale stored contract rejected before reserving rewards')
  persisted=structuredClone(originalPersisted)
  const originalHighlights=owner.highlights
  owner.highlights=['Updated saved evidence for this role.']
  const changedSource=await POST(req({packageId}))
  owner.highlights=originalHighlights
  assert.equal(changedSource.status,422,await changedSource.clone().text())
  assert.equal(reserveCount,0,'changed source rejected before wallet reserve')
  persisted=originalPersisted
  const generation=await POST(req({packageId,jobDescription:'Client tries to rewrite target.',level:'easy',selectedBlocks:{tailoringReview:[]}}))
  assert.equal(generation.status,200,await generation.clone().text())
  assert.equal(reserveCount,1)
  assert.deepEqual(settled,[true])
  assert.ok(saved.document_snapshot.experience.find(e=>e.entry.id===owner.id)?.bullets.includes(role.text))
  assert.ok(!saved.document_snapshot.experience.find(e=>e.entry.id===other.id)?.bullets.includes(role.text))
  console.log('PASS real Phase A/B route dry run: changed advert/source and invalid instructions rejected before wallet; approved persisted selection owns output')

}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{engine.writeV3=originalWriter;quality.reviewScoreQuality=originalQuality})
