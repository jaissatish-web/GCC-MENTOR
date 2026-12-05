import './resolve-paths'
import assert from 'node:assert/strict'
import { makeTemplateFixture } from './fixtures/templateFixture'
import { analyzeV3, targetFromAnalysis, writerLists } from '../lib/optimizer/v3/engine'
import { buildV3, checkReport } from '../lib/optimizer/v3/service'
import { jobKeys } from '../lib/optimizer/v3/prompts'
import { scoreResume, type ScoreDocument } from '../lib/optimizer/score'
import { recoverAdvertSkills, requirementFacets } from '../lib/optimizer/v3/requirementFacets'

const provider = require('../lib/ai/provider') as typeof import('../lib/ai/provider')
const original = provider.generate
const bundles = {
  drawing: 'Develop and review Piping and Instrumentation Diagram (P&IDs, I/O) lists, instrument index, hook-up drawings, loop diagrams, installation details, and material requisitions',
  vendor: 'Conduct vendor technical bid evaluations, FAT/SAT inspections, and interface with OEMs',
  systems: 'Configure, troubleshoot, and maintain DCS, PLC, ESD, and F&G systems using major platforms (such as Yokogawa CENTUM/ProSafe-RS), Compressor Control System such as CCC, Vibration Monitoring System',
  degree: 'Bachelor’s degree in Instrumentation Engineering, Control Engineering, or equivalent',
  duration: 'Minimum 15 years’ experience in oil & gas, refinery and petrochemicals',
}
const models = [
  [bundles.drawing, 'responsibility'], [bundles.vendor, 'responsibility'],
  [bundles.systems, 'tool'], [bundles.degree, 'education'], [bundles.duration, 'experience_years'],
] as const
function stub(rows: ReadonlyArray<readonly [string,string]>) {
  provider.generate = (async () => ({text:JSON.stringify({job_field:'instrumentation',candidate_field:'instrumentation',field_match:'same',requirements:rows.map(([term,kind])=>({term,kind,advert_quote:term,importance:'must',group:'B',job:'job-1',quote:'Prepared loop diagrams, data sheets, instrument index and I/O lists.'}))}),inputTokens:1,outputTokens:1,truncated:false})) as typeof original
}
async function verify() {
  const {profile}=makeTemplateFixture()
  const first=profile.work_experience[0]
  profile.work_experience=[{...first,role:'Instrument Engineer',company:'Fictional EPC',description:null,highlights:['Prepared loop diagrams, data sheets, instrument index and I/O lists.','Coordinated FAT/SAT with OEMs.','Performed DCS and PLC commissioning.','Did not design hook-up drawings or conduct vendor technical bid evaluations.']}]
  profile.skills=['DCS','PLC','ESD','F&G systems'].map((name,i)=>({...profile.skills[0],id:'skill-'+i,name}))
  profile.education=[{...profile.education[0],degree:'B.Tech',field_of_study:'Electronics and Communication Engineering'}]
  stub(models)
  const jd=Object.values(bundles).map(x=>x+'.').join('\n')
  const a=await analyzeV3(profile,'Instrument Engineer',jd,'requirements-fixture')
  const check=checkReport(profile,a,'Instrument Engineer',jd)
  const score=check.beforeScore
  assert.ok(score.keywords.some(x=>x.term==='loop diagrams'&&x.credit===1),'the live Aramco false zero must be corrected')
  assert.ok(score.keywords.some(x=>x.term==='instrument index'&&x.credit===1))
  assert.ok(score.keywords.some(x=>x.term==='DCS'&&x.credit===1))
  assert.ok(score.keywords.some(x=>x.term==='FAT/SAT'&&x.credit===1))
  assert.ok(score.keywords.some(x=>x.term==='hook-up drawings'&&x.credit===0))
  assert.ok(score.keywords.some(x=>/vendor technical bid evaluations/.test(x.term)&&x.credit===0))
  assert.ok(!score.keywords.some(x=>x.term===bundles.drawing || x.term===bundles.vendor || x.term===bundles.systems))
  assert.ok(check.jobEvidence.some(x=>x.advert===bundles.drawing&&x.status==='unknown'),'original scope is not erased or assumed')
  assert.ok(!check.dutySuggestions.some(x=>x.term===bundles.drawing||x.term===bundles.vendor),'cannot confirm a bundle')
  assert.ok(!check.resumeSkills.some(x=>x.term===bundles.systems),'cannot confirm unproven platform list as one skill')
  assert.ok(!score.keywords.some(x=>/ProSafe-RS/.test(x.term)),'an example platform is not a mandatory keyword')
  assert.ok(!check.resumeSkills.some(x=>/Vibration Monitoring/.test(x.term)),'a recovered facet must not bulk-confirm a skill')
  assert.ok(score.v2?.screening.some(x=>x.kind==='education'&&x.status==='unknown'&&x.evidence_reason==='employer_equivalence'))
  assert.ok(score.v2?.screening.some(x=>x.kind==='experience_years'&&x.term===bundles.duration))
  assert.ok(!writerLists(profile,a,'high').b.some(r=>r.term===bundles.vendor || r.term===bundles.drawing))
  // The model only produces one skills row and truncates the bundled duty to
  // one verb phrase; recover independent, exact nouns directly from the ad.
  stub([['Develop and review Piping and Instrumentation Diagram','responsibility'],['DCS','tool'],[bundles.degree,'education']])
  const collapsed = await analyzeV3(profile,'Instrument Engineer',jd,'requirements-fixture')
  const collapsedReport = checkReport(profile,collapsed,'Instrument Engineer',jd)
  for (const term of ['DCS','PLC','ESD','F&G systems']) {
    assert.equal(collapsedReport.beforeScore.keywords.filter(row=>row.term===term).length,1,term)
    assert.equal(collapsedReport.beforeScore.keywords.find(row=>row.term===term)?.credit,1,term)
    assert.ok(collapsedReport.jobEvidence.some(row=>row.term===term&&row.advert.includes(bundles.systems)&&row.status==='supported'),term)
  }
  assert.ok(collapsedReport.jobEvidence.some(row=>row.term==='Vibration Monitoring System'&&row.status==='gap'&&!row.question))
  assert.ok(!collapsedReport.beforeScore.keywords.some(row=>/CENTUM|ProSafe-RS|\bCCC\b/.test(row.term)))

  const multi = [
    'Minimum qualifications:',
    'Bachelor’s degree in finance or economics.',
    'Both SAP and QuickBooks certification required.',
    'At least 3 years working with SAP or Salesforce.',
    'Key responsibilities:',
    'Use Excel PivotTables, Power BI and Tableau for reporting.',
    'Tools: Workday, Coupa and ServiceNow.',
    'Preferred skills:',
    'Experience with SQL and Python.',
    'Use a CRM such as Salesforce.',
    'Familiarity with Epic EHR or Epic EMR.',
    'Approve DCS modifications.',
  ].join('\n')
  assert.deepEqual(recoverAdvertSkills(multi).map(({term,importance})=>[term,importance]),[
    ['Excel PivotTables','must'],['Power BI','must'],['Tableau','must'],['Workday','must'],['Coupa','must'],['ServiceNow','must'],['SQL','nice'],['Python','nice']
  ])
  stub([])
  const finance = {...profile,skills:[],work_experience:[{...first,role:'Tableau Trainer',description:null,
    highlights:['Processed invoices. Used Excel PivotTables to track invoices.','Never used Power BI.','Vendor used Coupa.']}]}
  const named = await analyzeV3(finance,'Finance Analyst',multi,'requirements-fixture')
  const namedReport = checkReport(finance,named,'Finance Analyst',multi)
  assert.ok(namedReport.jobEvidence.some(row=>row.term==='Excel PivotTables'&&row.status==='supported'&&row.source?.quote==='Used Excel PivotTables to track invoices.'))
  assert.ok(namedReport.jobEvidence.some(row=>row.term==='Coupa'&&row.status==='gap'))
  assert.ok(namedReport.jobEvidence.some(row=>row.term==='Tableau'&&row.status==='gap'))
  assert.ok(namedReport.jobEvidence.some(row=>row.term==='Power BI'&&row.status==='gap'))
  const providerRequestId=jobKeys(profile)[0].key
  provider.generate=(async (request:Parameters<typeof original>[0])=>({
    text: request.route.endsWith('/claim-review') ? '{"unsupported":[]}' : JSON.stringify({
      summary:profile.professional_summary,
      jobs:[{id:providerRequestId,bullets:[
        {text:'Prepared loop diagrams, data sheets, instrument index and I/O lists.',new:false},
        {text:'Coordinated FAT/SAT with OEMs.',new:false},
        {text:'Performed DCS and PLC commissioning.',new:false},
      ]}],
      skills_order:profile.skills.map(s=>s.name),
    }),inputTokens:1,outputTokens:1,truncated:false,
  })) as typeof original
  const beforeProfile=JSON.stringify(profile)
  const output=await buildV3({profile,target:{target_job_title:'Instrument Engineer',target_industry:null,target_country:null},level:'moderate',
    selectedBlocks:{summary:true,experienceIds:[first.id],skills:true,confirmedRequirements:[],confirmedSkills:[]},
    jobDescription:jd,analysis:a,analysisId:null,autoApply:false,route:'requirements-fixture'})
  assert.ok(output.ok)
  assert.ok(output.report.after?.keywords.some(x=>x.term==='loop diagrams'&&x.credit===1))
  assert.ok(output.report.after?.keywords.some(x=>x.term==='DCS'&&x.credit===1))
  assert.ok(!output.documentSnapshot.experience.flatMap(x=>x.bullets).some(b=>/^Conducted vendor technical bid evaluations/.test(b)))
  assert.equal(beforeProfile,JSON.stringify(profile))
  assert.ok(output.report.requirement_scope_review?.includes(bundles.vendor))

  // Frozen new targets must match the actual on-screen résumé, not quote data
  // from the master profile after a specific work bullet was removed.
  const doc:ScoreDocument={headline:'',summary:'',experience:[{entryId:first.id,role:'Instrument Engineer',bullets:['Observed loop diagrams.','Training in instrument index.', 'Did not perform FAT/SAT.']}],education:[],skills:['loop diagrams'],certifications:[],additional:[],hasEmail:false,hasPhone:false}
  const shown=scoreResume(doc,targetFromAnalysis(a,'Instrument Engineer','job_description'),null)
  assert.equal(shown.keywords.find(x=>x.term==='loop diagrams')?.credit,0)
  assert.equal(shown.keywords.find(x=>x.term==='FAT/SAT')?.credit,0)

  for(const sentence of [
    'Accounting, Finance, or an equivalent degree',
    'Both greenfield and brownfield project execution',
    'At least 3 years in accounts, tax and audit',
    'ISO 9001, ISO 14001 and ISO 45001 certification',
    'Lead calibration and safety sign-off unless supervised',
  ]) assert.deepEqual(requirementFacets(sentence,'responsibility'),[],sentence)
  for (const [role, list, present, missing] of [
    ['Finance Analyst','Prepare cash flow forecasts, variance analysis, and management reporting','variance analysis','cash flow forecasts'],
    ['Warehouse Supervisor','Track stock adjustments, cycle counts, and dispatch discrepancies','cycle counts','dispatch discrepancies'],
    ['Registered Nurse','Document medication administration, wound dressing, and shift handovers','wound dressing','medication administration'],
  ]) {
    const p={...profile,professional_summary:'',skills:[],work_experience:[{...first,role,description:null,highlights:[`Performed ${present} and documented findings.`]}]}
    stub([[list,'responsibility']])
    const b=await analyzeV3(p,role,list,'requirements-fixture')
    const x=checkReport(p,b,role,list)
    assert.equal(x.beforeScore.keywords.find(r=>r.term.includes(present))?.credit,1,list)
    assert.equal(x.beforeScore.keywords.find(r=>r.term.includes(missing))?.credit,0,list)
  }
  console.log('PASS: Aramco regression fixture from live QA, source-scoped facet coverage, preserved screening, and cross-profession negatives')
}
verify().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{provider.generate=original})
