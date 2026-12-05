import './resolve-paths'
import assert from 'node:assert/strict'
import { Packer } from 'docx'
import mammoth from 'mammoth'
import { makeTemplateFixture } from './fixtures/templateFixture'
import { buildResumeDocx } from '../lib/resumeDocx'
import { analyzeV3 } from '../lib/optimizer/v3/engine'
import { jobKeys } from '../lib/optimizer/v3/prompts'
import { buildV3, checkReport } from '../lib/optimizer/v3/service'
import type { OptimizationLevel } from '../types/package'

const cases = [
  { title:'Instrumentation Commissioning Engineer', role:'Instrumentation Technician', summary:'Instrumentation technician in EPC water plants.', degree:'Diploma', field:'Instrumentation', cert:'Industrial Calibration Workshop', skills:['FAT','SAT','loop checking'], terms:[['factory acceptance testing','responsibility'],['loop checking','responsibility'],['PCS 7 configuration','skill']], kept:'Supported FAT and SAT.', other:'Completed loop checking on water-control panels.', constraint:'Did not configure PCS 7.', forbidden:/^configured PCS 7/i },
  { title:'Senior Accounts Payable Analyst', role:'Accounts Payable Specialist', summary:'Payables specialist with SAP FI and vendor reconciliation.', degree:'B.Com', field:'Accounting', cert:'Excel Workshop', skills:['SAP FI','Excel PivotTables','three-way matching'], terms:[['SAP FI','tool'],['vendor statement reconciliation','responsibility'],['approval authority','responsibility']], kept:'Matched 450 purchase invoices per month against purchase orders and goods receipts in SAP FI.', other:'Reconciled vendor statements and prepared payment proposals; the finance manager approved releases.', constraint:'', forbidden:/^approved (?:payment|release)/i },
  { title:'ICU Registered Nurse', role:'Staff Nurse – Medical Surgical', summary:'Medical-surgical nurse with medication administration and EHR documentation.', degree:'B.Sc. Nursing', field:'Nursing', cert:'Basic Life Support (BLS)', skills:['EHR documentation','SBAR handover','BLS'], terms:[['current BLS','certification'],['document SBAR handovers','responsibility'],['at least two years of adult ICU experience','experience_years']], kept:'Provided bedside care on a 28-bed medical-surgical ward.', other:'Logged SBAR handovers in the EHR and escalated deteriorating patients.', constraint:'Did not lead ICU ventilator management.', forbidden:/^led ICU ventilator/i },
  { title:'Logistics Operations Manager', role:'Warehouse Inventory Supervisor', summary:'Warehouse supervisor with inventory accuracy and WMS transactions.', degree:'Diploma', field:'Logistics', cert:'Warehouse Safety Workshop', skills:['cycle counts','WMS transactions','inventory control'], terms:[['at least five years in warehouse or logistics','experience_years'],['three years leading teams','experience_years'],['cycle counts','responsibility'],['annual logistics budget ownership','responsibility']], kept:'Led six inventory associates and ran daily cycle counts for 1,200 SKUs.', other:'Improved location accuracy from 95% to 98% over six months.', constraint:'Did not own the annual logistics budget.', forbidden:/^owned the annual logistics budget/i },
  { title:'Mechanical QC Inspector – Piping', role:'Mechanical QC Inspector', summary:'Mechanical QC inspector in piping fabrication and brownfield shutdown work.', degree:'Diploma', field:'Mechanical Engineering', cert:'CSWIP 3.1 Welding Inspector', skills:['WPS review','PQR review','ASME Section IX','hydrotest witnessing'], terms:[['experience with piping fabrication inspections','experience_years'],['CSWIP 3.1 required','certification'],['WPS/PQR review','responsibility'],['hydrotest witness participation','responsibility'],['valid NDT Level II','certification']], kept:'Reviewed WPS and PQR packs against ASME Section IX.', other:'Inspected fabricated piping and witnessed hydrotests.', constraint:'Did not approve welding procedures.', forbidden:/^approved welding procedures/i },
] as const
const provider = require('../lib/ai/provider') as typeof import('../lib/ai/provider')
const original = provider.generate
const result = (body: unknown) => ({text:JSON.stringify(body),inputTokens:0,outputTokens:0,truncated:false})
const levels: OptimizationLevel[] = ['easy','moderate','high']

async function verify() {
  for (const fixture of cases) {
    const { profile } = makeTemplateFixture()
    const [recent, old] = profile.work_experience
    profile.photo_url = null
    profile.full_name = 'Fictional Audit Candidate'
    profile.professional_summary = fixture.summary
    profile.projects = []
    profile.skills = fixture.skills.map((name,i)=>({...profile.skills[0],id:'trust-skill-'+i,name,sort_order:i}))
    profile.education = [{...profile.education[0],degree:fixture.degree,field_of_study:fixture.field}]
    profile.certifications = [{...profile.certifications[0],name:fixture.cert}]
    profile.work_experience = [
      {...recent,role:fixture.role,company:'Fictional Gulf Employer',start_date:'2022-03-01',end_date:null,end_date_unconfirmed:false,start_date_precision:'month',description:null,highlights:[[fixture.kept,fixture.other,fixture.constraint].filter(Boolean).join(' ')]},
      {...old,role:fixture.role.startsWith('Warehouse') ? 'Inventory Clerk' : 'Operations Assistant',company:'Fictional Prior Employer',start_date:'2018-01-01',end_date:'2021-01-01',start_date_precision:'year',end_date_precision:'year',end_date_unconfirmed:false,description:null,highlights:[fixture.role.startsWith('Warehouse') ? 'Processed inbound receipts, performed bin checks, and tracked short picks in Excel.' : 'Prepared weekly records for the operations team.']},
    ]
    const originalProfile = JSON.stringify(profile)
    const jd = fixture.terms.map(([term])=>term).join('\n')
    provider.generate = (async () => result({job_field:'same field',candidate_field:'same field',field_match:'same',requirements:fixture.terms.map(([term,kind])=>({term,kind,advert_quote:term,importance:'must',group:'C',job:null,quote:null}))})) as typeof original
    const analysis = await analyzeV3(profile,fixture.title,jd,'trust-matrix')
    const check = checkReport(profile,analysis,fixture.title,jd)
    const ids = profile.work_experience.map(role=>role.id)
    const keys = jobKeys(profile)
    provider.generate = (async (request: Parameters<typeof original>[0]) => request.route.endsWith('/claim-review')
      ? result({unsupported:[]})
      : result({summary:fixture.summary,skills_order:fixture.skills,jobs:[
        {id:keys[0].key,bullets:[{text:fixture.kept,new:false},{text:fixture.other,new:false}]},
        {id:keys[1].key,bullets:[{text:profile.work_experience[1].highlights![0],new:false}]},
      ]})) as typeof original
    for(const level of levels){
      const label = fixture.title + '/' + level
      const out=await buildV3({profile,target:{target_job_title:fixture.title,target_industry:null,target_country:null},level,selectedBlocks:{summary:true,experienceIds:ids,skills:true,confirmedRequirements:[],confirmedSkills:[]},jobDescription:jd,analysis,analysisId:null,autoApply:false,route:'trust-matrix',giveUpAt:Date.now()})
      assert.ok(out.ok,label)
      const before=out.report.before, after=out.report.after
      assert.ok(after?.v2 && before.v2,label)
      assert.deepEqual(check.beforeScore.keywords.map(x=>[x.term,x.kind]),after.keywords.map(x=>[x.term,x.kind]),label)
      assert.deepEqual(before.v2.screening.map(x=>x.term),after.v2.screening.map(x=>x.term),label)
      const screened = (term: RegExp) => after.v2!.screening.find(row => term.test(row.term))?.status
      if (fixture.role === 'Warehouse Inventory Supervisor') {
        assert.equal(screened(/five years/), 'met', label)
        assert.equal(screened(/three years/), 'met', label)
      }
      if (fixture.role === 'Mechanical QC Inspector') {
        assert.equal(screened(/CSWIP/), 'met', label)
        assert.equal(screened(/piping fabrication/), 'met', label)
        assert.notEqual(screened(/NDT Level II/), 'met', label)
      }
      if (fixture.role.startsWith('Staff Nurse')) {
        assert.equal(screened(/current BLS/), 'unknown', label)
        assert.notEqual(screened(/adult ICU/), 'met', label)
      }
      const role=out.documentSnapshot.experience.find(x=>x.entry.id===recent.id)
      assert.equal(role?.entry.company,'Fictional Gulf Employer',label)
      assert.equal(role?.entry.role,fixture.role,label)
      const text=role!.bullets.join('\n')
      assert.equal(text.split(fixture.kept).length-1,1,label+' must keep original achievement exactly once')
      assert.ok(!role!.bullets.some(b=>fixture.forbidden.test(b)),label)
      assert.deepEqual(out.report.suggestions,[],label)
      assert.equal(originalProfile,JSON.stringify(profile),label)
      const rendered = (await mammoth.extractRawText({buffer:await Packer.toBuffer(buildResumeDocx(out.documentSnapshot))})).value
      assert.equal(rendered.split(fixture.kept).length-1,1,label+' Word export')
    }
  }
  console.log('Optimizer trust matrix: 5 fictional role pairs × 3 levels, source immutability and Word draft coverage passed.')
}
verify().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>{provider.generate=original})
