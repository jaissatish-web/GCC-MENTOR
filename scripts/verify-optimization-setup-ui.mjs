/** Actual setup component with fictional API responses; no account/provider calls. */
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import puppeteer from 'puppeteer-core'
const root=process.cwd(),require=createRequire(import.meta.url),dir=mkdtempSync(join(tmpdir(),'optimizer-setup-'))
let server,browser,submitted,releaseCheck,holdCheck=false,failCheck=false,profileFailure=0,releaseProfile,holdProfile=false,failNotes=false,titleOnly=false,interactive=false,sourced=false,stale=false,deleteRequested=false
const errors=[]
const pkg=JSON.parse(readFileSync(root+'/scripts/fixtures/studioFixture.json','utf8')).pkg
const owner=pkg.document_snapshot.experience[0].entry.id
const roleDestination='Engineer · Fictional Energy'
const tailoringSuggestions=[
 {id:'easy-1',level:'easy',action:'replace',section:'experience',roleId:'role-1',destination:roleDestination,source:'Maintained controls',requirement:'controls maintenance',text:'Maintained controls.',requiresConfirmation:false},
 {id:'moderate-1',level:'moderate',action:'replace',section:'experience',roleId:'role-1',destination:roleDestination,source:'Maintained controls',requirement:'controls maintenance',text:'Maintained and checked controls.',requiresConfirmation:false},
 {id:'moderate-2',level:'moderate',action:'add',section:'experience',roleId:'role-1',destination:roleDestination,source:'Maintained controls',requirement:'handover documentation',text:'Prepared handover documentation.',requiresConfirmation:true},
 {id:'moderate-priority',level:'moderate',action:'prioritize',section:'skills',destination:'Skills',source:'Controls maintenance',requirement:'controls maintenance',text:'Controls maintenance',requiresConfirmation:false},
 {id:'moderate-3',level:'moderate',action:'remove',section:'summary',destination:'Summary',source:'Other saved item',requirement:null,text:'Other saved item',requiresConfirmation:false},
 {id:'high-1',level:'high',action:'replace',section:'experience',roleId:'role-1',destination:roleDestination,source:'Maintained controls',requirement:'controls maintenance',text:'Maintained controls for site operations.',requiresConfirmation:false},
 {id:'high-2',level:'high',action:'add',section:'experience',roleId:'role-1',destination:roleDestination,source:'Maintained controls',requirement:'handover documentation',text:'Prepared handover documentation.',requiresConfirmation:true},
 {id:'high-3',level:'high',action:'add',section:'skills',destination:'Skills',source:null,requirement:'SAP PM',text:'SAP PM',requiresConfirmation:true},
]
const personalizedEvidence=[
 {term:'Read P&IDs and loop diagrams',importance:'must',status:'unknown',advert:'Read P&IDs and loop diagrams',source:null,question:false,scopeReview:true},
 {term:'P&IDs',importance:'must',status:'gap',advert:'Read P&IDs and loop diagrams',source:null,question:false},
 {term:'loop diagrams',importance:'must',status:'supported',advert:'Read P&IDs and loop diagrams',source:{label:roleDestination,quote:'Reviewed loop diagrams during commissioning.'},question:false},
 {term:'instrument calibration',importance:'must',status:'supported',advert:'Perform instrument calibration',source:{label:roleDestination,quote:'Calibrated pressure transmitters.'},question:false},
 {term:'Work authorization',importance:'must',status:'unknown',advert:'Work authorization to be checked',source:{label:'Work status recorded in your profile',quote:'Sample private work-status note'},question:false,workStatusReview:true},
]
const confirmedText='Prepared handover documentation for operations.'
pkg.document_snapshot.experience[0].bullets.push(confirmedText)
pkg.match_report={report_version:1,before:{total:55},after:{total:80},auto_applied:true,target:{scoring_version:'match-v2',job_title:'Project Engineer',title_variants:[],keywords:[{term:'SAP PM',kind:'tool',importance:'must',aliases:[]},{term:'handover documentation',kind:'responsibility',importance:'must',aliases:[]}],screening_requirements:[{term:'PMP',kind:'certification',importance:'must',status:'unknown'}]},suggestions:[{id:'confirmed-1',block:owner,requirement:'handover documentation',text:confirmedText,status:'confirmed'},{id:'pending-1',block:owner,requirement:'planning',text:'Coordinated planning with operations.',status:'pending'}]}
pkg.document_snapshot.skills.push({id:'resume-skill-1',profile_id:pkg.profile_id,name:'SAP PM',sort_order:99,created_at:''})
pkg.match_report.application_notes_applied=1
pkg.match_report.application_note_roles=[owner]
const noteLine="Logged calibration checks in the test register."
pkg.document_snapshot.experience[0].bullets.push(noteLine)
pkg.match_report.application_note_bullets=[{block:owner,text:noteLine}]
pkg.match_report.resume_only_skills=[{id:'resume-skill-1',term:'SAP PM'}]
pkg.match_report.decision_outcomes=[{term:'SAP PM',kind:'skill',status:'included'},{term:'training delivery',kind:'duty',status:'not_added',role:'Engineer · Fictional Energy'}]
let savedPreview=null
try {
 writeFileSync(dir+'/entry.jsx',`import React from'react';import{createRoot}from'react-dom/client';import Setup from${JSON.stringify(root+'/app/optimize/setup/page.tsx')};import Target from${JSON.stringify(root+'/app/optimize/target/page.tsx')};import Preview from${JSON.stringify(root+'/app/optimize/preview/[packageId]/page.tsx')};const params=Promise.resolve({packageId:'preview-fixture'});createRoot(document.getElementById('root')).render(location.pathname.includes('/preview/')?<React.Suspense><Preview params={params}/></React.Suspense>:location.pathname.endsWith('/target')?<Target/>:<Setup/>);`)
 writeFileSync(dir+'/navigation.js',`export function useSearchParams(){return new URLSearchParams(location.search)};const router={push:u=>history.pushState(null,'',u),replace:u=>history.replaceState(null,'',u)};export function useRouter(){return router}`)
 writeFileSync(dir+'/link.js',`import React from'react';export default function Link({prefetch,...props}){return React.createElement('a',props)}`)
 writeFileSync(dir+'/loader.cjs',`module.exports=s=>require(${JSON.stringify(require.resolve('sucrase'))}).transform(s,{transforms:['typescript','jsx'],jsxRuntime:'automatic',production:true}).code`)
 const webpack=require('next/dist/compiled/webpack/webpack');webpack.init()
 await new Promise((yes,no)=>webpack.webpack({mode:'development',devtool:false,entry:dir+'/entry.jsx',output:{path:dir,filename:'fixture.js'},resolve:{extensions:['.tsx','.ts','.js','.jsx'],alias:{'@':root,'next/navigation':dir+'/navigation.js','next/link':dir+'/link.js'},modules:[root+'/node_modules','node_modules']},module:{rules:[{test:/\.[jt]sx?$/,exclude:/node_modules/,use:dir+'/loader.cjs'}]}},(e,s)=>e||s.hasErrors()?no(e||Error(s.toString({errors:true}))):yes()))
 const landing=readFileSync('.next/server/app/index.html','utf8'),fontClass=/<body class="([^"]+)"/.exec(landing)?.[1]||''
 const css=[...new Set([...landing.matchAll(/href="(\/_next\/static\/css\/[^\"]+\.css)"/g)].map(m=>m[1]))].map(h=>`<link rel="stylesheet" href="${h}">`).join('')
 server=createServer(async(req,res)=>{
 const p=new URL(req.url,'http://fixture').pathname
 const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
 if(p==='/api/packages/preview-fixture'){if(req.method==='PATCH'){let raw='';for await(const c of req)raw+=c;savedPreview=JSON.parse(raw);return send({success:true})}return send({package:pkg})}
 if(p==='/api/profile' && holdProfile)await new Promise(resolve=>{releaseProfile=resolve});
 if(p==='/api/profile')return profileFailure?send({error:'Unavailable'},profileFailure):send({id:'profile-1',work_experience:[{id:'role-1',company:'Fictional Energy',role:'Engineer',highlights:['Maintained controls']}]})
 if(p==='/api/optimize/check'){if(holdCheck)await new Promise(resolve=>{releaseCheck=resolve});return failCheck?send({error:'Failed'},503):send({check:{mode:titleOnly?'target_title_only':'job_description',typical:titleOnly,...(interactive?{tailoringSuggestions}:{}),...(titleOnly?{titleGuidance:{sources:sourced?[{title:'Example role advert',url:'https://example.com/job'}]:[],evidence:sourced?[{term:'controls maintenance',status:'supported',importance:'must',advert:'Controls maintenance',source:{quote:'Maintained controls',label:roleDestination},question:false}]:undefined}}:{}),typicalAdvert:titleOnly?'Fictional typical role outline':undefined,beforeScore:{v2:{breakdown:Object.fromEntries(['quality','presentation','screening','skills','responsibilities','supporting'].map(key=>[key,{applicable:false}])),quality_checks:[],rawPoints:null,screening:[{term:'PMP',importance:'must',kind:'certification',status:'unknown',evidence_reason:'credential_not_shown'}]}},fieldMatch:'same',candidateField:'Instrumentation',jobField:'Instrumentation',before:55,expected:{easy:65,moderate:80,high:90},recommendedLevel:'moderate',askCertifications:[],askSkills:[],jobEvidence:[...(interactive?personalizedEvidence:[]),{term:'handover documentation',importance:'must',status:'ask',advert:interactive?'Prepare handover documentation':'Control maintenance and handover documentation',source:{quote:'Maintained controls',label:'Engineer · Fictional Energy'},question:true},{term:'SAP PM',importance:'must',status:'ask',advert:'SAP PM experience required',source:null,question:false},{term:'PMP',importance:'must',status:'gap',advert:'PMP required',source:null,question:false}],resumeSkills:[{id:'skill-1',term:'SAP PM',kind:'tool',importance:'must'},{id:'skill-2',term:'AutoCAD',kind:'tool',importance:'nice'}],dutySuggestions:[{id:'duty-1',term:'handover documentation',block:'role-1',quote:'Maintained controls',importance:'must',levels:['moderate','high']},{id:'duty-2',term:'team coordination',block:'role-1',quote:'Maintained controls',importance:'nice',levels:['high']}]},consented:true})}
 if(p==='/api/packages/previous-resume'){if(req.method==='DELETE')deleteRequested=true;return send({success:true})}
 if(p==='/api/optimize'){let raw='';for await(const c of req)raw+=c;submitted=JSON.parse(raw);return stale ? send({error:'Your job or Career Profile changed.',code:'TAILORING_REVIEW'},409) : failNotes ? send({error:'Instruction 1: Use the exact saved role name.',code:'APPLICATION_NOTES'},422) : send({success:true,packageId:'fixture-package'})}
 if(p==='/fixture.js'){res.setHeader('Content-Type','text/javascript');return res.end(readFileSync(dir+'/fixture.js'))}
 if(p.startsWith('/_next/')){try{res.setHeader('Content-Type',p.endsWith('.css')?'text/css':'font/woff2');return res.end(readFileSync(root+'/.next/'+p.slice(7)))}catch{res.statusCode=404;return res.end()}}
 res.setHeader('Content-Type','text/html');res.end(`<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${css}</head><body class="${fontClass}"><div class="app-shell"${p==='/optimize/setup'?' data-workspace-theme':''}><div id="root"></div></div><script>sessionStorage.setItem('optimization_target_draft',JSON.stringify({target_job_title:'Instrument Engineer',job_description:${JSON.stringify(titleOnly?'':'Control maintenance and handover documentation')},target_industry:'Energy'}))</script><script src="/fixture.js"></script></body></html>`)
 })
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 const chrome=process.env.CHROME_PATH||await (await import('@sparticuz/chromium')).default.executablePath()
 browser=await puppeteer.launch({executablePath:chrome,headless:true,pipe:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']})
 const page=await browser.newPage();page.on('pageerror',e=>{errors.push(e.message);console.error('Fixture page error:',e.message)})
 profileFailure=503
 await page.setViewport({width:390,height:950})
 await page.goto(`http://127.0.0.1:${server.address().port}/optimize/target`)
 await page.waitForFunction(()=>document.body.innerText.includes('Could not load your profile defaults.'))
 assert.equal(await page.$eval('#f_target_job_title',e=>e.value),'Instrument Engineer','Returning to the target step must recover the draft when profile defaults are unavailable')
 assert.equal(await page.$eval('#f_job_description',e=>e.value),'Control maintenance and handover documentation')
 assert.equal(await page.$eval('#f_job_description',e=>e.labels.length),1)
 assert.match(await page.$eval('#f_job_description',e=>document.getElementById(e.getAttribute('aria-describedby'))?.textContent ?? ''),/general guidance/)
 for (const status of [401,403]) {
   profileFailure=status
   await page.reload()
   await page.waitForFunction(()=>document.body.innerText.includes('Could not load your profile defaults.'))
   assert.equal(await page.$eval('#f_target_job_title',e=>e.value),'')
   assert.equal(await page.$eval('#f_job_description',e=>e.value),'')
 }
 profileFailure=0
 const load=async()=>{await page.goto(`http://127.0.0.1:${server.address().port}/optimize/setup`);await page.waitForFunction(()=>document.querySelector('input[name="optimization-level"]:not(:disabled)'))}
 holdCheck=true
 holdProfile=true
 await page.goto(`http://127.0.0.1:${server.address().port}/optimize/setup`)
 await page.waitForSelector('[data-job-fit-processing]')
 const progress='[data-job-fit-processing] [role="progressbar"]'
 assert.equal(await page.$eval(progress, el=>el.getAttribute('aria-valuenow')),'0')
 assert.match(await page.$eval('[data-job-fit-processing]', el=>el.innerText),/Waiting/)
 holdProfile=false
 releaseProfile()
 await page.waitForFunction(()=>document.querySelector('[role=progressbar][aria-valuenow="1"]'))
 assert.match(await page.$eval('[data-job-fit-processing]', el=>el.innerText),/Completed[\s\S]*In progress/)
 assert.doesNotMatch(await page.$eval('[data-job-fit-processing]', el=>el.innerText),/[0-9]+%/)
 assert.equal(await page.$('input[name="optimization-level"]:not(:disabled)'),null)
 await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}])
 assert.equal(await page.$eval('[data-job-fit-processing] .animate-comet-1', e=>getComputedStyle(e).animationName),'none')
 if(process.env.OPTIMIZER_PREVIEW_DIR)await (await page.$('[data-job-fit-processing]')).screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Job-Fit-Processing.png')})
 holdCheck=false
 releaseCheck()
 await page.waitForSelector('[data-job-evidence-counts]')
 assert.equal(await page.$('[data-job-fit-processing]'),null)
 assert.match(await page.$eval('[data-job-fit-complete]',el=>el.innerText),/2 of 2 steps complete/)
 await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}])
 const clickText=async(selector,text)=>page.evaluate((selector,text)=>{const e=[...document.querySelectorAll(selector)].find(e=>e.textContent.includes(text));if(!e)throw Error('Missing '+text);e.click()},selector,text)
 for(const width of [320,390,768,1440]){
 await page.setViewport({width,height:950});await load()
 const choices='input[name="optimization-level"]'
 assert.ok(await page.$('[data-gap-decision-plan]'))
 if(process.env.OPTIMIZER_PREVIEW_DIR&&width===390) await (await page.$('[data-gap-decision-plan]')).screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Gap-Review-Mobile.png')})
 assert.equal(await page.$$eval('[data-gap-decision-plan] [data-gap-decision]', es=>es.filter(e=>e.getBoundingClientRect().height>0).length),3,'Only three priority decisions are visible')
 assert.equal(await page.$$eval('[data-gap-choice="read-only"] input',es=>es.length),0)
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('We’ll leave it out')))
 assert.ok(await page.$eval('#optimization-level-moderate',e=>e.checked))
 assert.equal(await page.$$eval('[data-evidence-card] input',es=>es.filter(e=>e.checked).length),0,'Default approach never approves additions')
 await clickText('summary','Choose which parts to rewrite')
 const checkCardContrast=async()=>{
   const pairs=await page.$$eval('label[for^="optimization-level-"]',cards=>cards.flatMap(card=>{
     const ink=(e)=>getComputedStyle(e).color
     const bg=(e)=>getComputedStyle(e).backgroundColor
     const header=card.firstElementChild,body=card.children[1]
     const title=header.querySelector('[id$="-title"]'), fit=body.querySelector('.text-ink')
     const recommendation=card.querySelector('#'+card.htmlFor+'-recommended')
     const visibleRecommendation=recommendation?.getBoundingClientRect().width?recommendation:body.querySelector('[aria-hidden="true"]')
     return [
       [title.innerText,ink(title),bg(header)],
       ['Choose if',ink(fit.firstElementChild),bg(card)],
       ['Description',ink(fit),bg(card)],
       ...[...body.querySelectorAll('.text-slate-700 > span > span')].map(e=>['Change detail',ink(e),bg(card)]),
       ...(visibleRecommendation?.innerText==='Recommended'?[['Recommended',ink(visibleRecommendation),bg(visibleRecommendation)]]:[]),
     ]
   }))
   const lum=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0)
   for(const [label,fg,bg] of pairs){
     const [high,low]=[lum(fg),lum(bg)].sort((a,b)=>b-a)
     assert.ok((high+.05)/(low+.05)>=4.5,`${label} needs 4.5:1 contrast at ${width}px (got ${fg} on ${bg})`)
   }
 }
 await checkCardContrast()
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 const cards=await page.$$eval('label[for^="optimization-level-"]', es=>es.map(e=>{const r=e.getBoundingClientRect();return {top:r.top,height:r.height,text:e.innerText}}))
 assert.equal(cards.length,3)
 assert.ok(cards.every(c=>c.height>=44&&c.height<(width>=1024?350:295)),`Cards must be compact and easy to tap: ${width}px ${JSON.stringify(cards)}`)
 assert.equal(cards[0].top===cards[2].top,width>=1024,'Stack cards on phones and align them on wider screens')
 assert.match(cards[1].text,/Recommended/)
 assert.ok(cards.every(c=>c.text.includes('Choose if:')))
 assert.match(cards[0].text,/summary and work bullets/)
 assert.match(cards[1].text,/Review suggested duties and skills/)
 assert.match(cards[2].text,/skills carry over/)
 assert.ok(cards.every(c=>!c.text.includes('Estimated match:')), 'No projected score on level buttons')
 assert.ok(cards.every(c=>!c.text.includes('Aim:')))
 const surfaces=await page.$$eval('label[for^="optimization-level-"]',es=>es.map(e=>getComputedStyle(e.firstElementChild).backgroundColor))
 assert.equal(new Set(surfaces).size,3,'Each level has its own surface colour')
 await page.focus('#optimization-level-easy')
 await page.keyboard.press('ArrowRight')
 await page.waitForFunction(()=>document.querySelector('#optimization-level-moderate').checked)
 await page.waitForFunction(()=>document.querySelector('#optimization-level-moderate').matches(':focus-visible'))
 await checkCardContrast()
 if(process.env.OPTIMIZATION_CARD_SCREENSHOT_DIR&&[390,1440].includes(width)){
   await page.mouse.click(0,0)
   await (await page.$('[role="radiogroup"]')).screenshot({path:join(process.env.OPTIMIZATION_CARD_SCREENSHOT_DIR,`GCC-Mentor-Optimization-${width===390?'Mobile':'Desktop'}.png`)})
 }
 await clickText('label[for^="optimization-level-"]','Moderate')
 assert.equal(await page.$$eval('input[type="checkbox"]',es=>es.filter(e=>e.checked).length),0)
 assert.ok(await page.$('details[open]'))
 const handoverRow = await page.$$eval('[data-evidence-card] label',rows=>rows.find(row=>row.innerText.includes('handover documentation'))?.innerText)
 for (const expected of ['Required','Related:','Maintained controls','I did this at Engineer']) assert.ok(handoverRow.includes(expected),expected)
 assert.ok(!handoverRow.includes('Control maintenance and handover documentation'),'advert wording is behind a separate disclosure')
 const duplicate = await page.$$eval('[data-evidence-card]',cards=>cards.find(card=>card.querySelector('label')?.textContent.includes('AutoCAD'))?.querySelector('[data-evidence-advert]'))
 assert.equal(duplicate,null,'do not repeat identical evidence in a separate block')
 assert.ok(await page.$('[data-gap-decision-plan]'))
 if(process.env.OPTIMIZER_PREVIEW_DIR&&width===390){
   await (await page.$$eval('[data-evidence-card]',cards=>cards.findIndex(card=>card.querySelector('label')?.innerText.includes('handover documentation'))).then(async index=>(await page.$$('[data-evidence-card]'))[index])).screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Compact-Confirmation.png')})
 }
 const advertToggle=await page.evaluate(()=>Array.from(document.querySelectorAll('[data-evidence-card] summary')).find(el=>el.closest('[data-evidence-card]').querySelector('label').innerText.includes('handover documentation'))?.textContent)
 assert.equal(advertToggle,'View advert wording')
 const checkEvidenceColors = async () => {
   const pairs=await page.$$eval('[data-evidence-advert], [data-evidence-related], [data-evidence-importance], [data-evidence-priority], [data-evidence-selected]', es=>es.map(e=>[e.textContent.trim(), getComputedStyle(e).color,getComputedStyle(e).backgroundColor]))
   const lum=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0)
   for(const [label,fg,bg] of pairs){
     assert.ok(bg.match(/[\d.]+/g).length===3,`Evidence color must be opaque for ${label}: ${bg}`)
     const [high,low]=[lum(fg),lum(bg)].sort((a,b)=>b-a)
     assert.ok((high+.05)/(low+.05)>=4.5,`${label} needs 4.5:1 contrast at ${width}px`)
   }
   const separate=await page.evaluate(()=>getComputedStyle(document.querySelector('[data-evidence-advert]')).backgroundColor!==getComputedStyle(document.querySelector('[data-evidence-related]')).backgroundColor)
   assert.ok(separate,'Advert and profile evidence must have visibly distinct colors')
 }
 await checkEvidenceColors()
 assert.ok(!await page.evaluate(()=>document.body.innerText.includes('Select all duties')||document.body.innerText.includes('Select all skills')))
 assert.equal(await page.$$eval('[data-evidence-card] label',rows=>rows.filter(x=>x.textContent.includes('handover documentation')).length),1,'No duplicate decision cards')
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 const skillRow=await page.$$eval('label',rows=>rows.find(row=>row.innerText.includes('SAP PM')&&row.innerText.includes('I have this skill'))?.innerText)
 assert.ok(!skillRow.includes('SAP PM experience required')&&!skillRow.includes('I did this at'))
 await clickText('[data-evidence-card] label','SAP PM')
 assert.deepEqual(await page.$$eval('[data-evidence-card]:has(input:checked) label',es=>es.map(e=>e.textContent.includes('SAP PM'))),[true],'A skill tick must never select a duty or another skill')
 await clickText('[data-evidence-card] label','handover documentation')
 assert.ok(await page.$eval('[data-evidence-card="selected"] [data-evidence-selected]',e=>e.innerText==='Selected'))
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('2 additions selected')))
 await checkEvidenceColors()
 if(process.env.OPTIMIZATION_EVIDENCE_SCREENSHOT && width===390){
   await clickText('label[for^="optimization-level-"]','Hard')
   const guidance=await page.$('[data-gap-decision-plan]')
   await guidance.screenshot({path:process.env.OPTIMIZATION_EVIDENCE_SCREENSHOT})
   await clickText('label[for^="optimization-level-"]','Moderate')
 }
 await clickText('[role="checkbox"]','Engineer')
 assert.ok(!await page.evaluate(()=>[...document.querySelectorAll('[data-evidence-card] label')].some(e=>e.innerText.includes('handover documentation'))),'Deselected role hides its duties')
 assert.ok(!await page.evaluate(()=>document.body.innerText.includes('Select all duties')),'No bulk action for an empty duty list')
 await clickText('[role="checkbox"]','Engineer')
 await page.waitForSelector('input[type="checkbox"]')
 assert.equal(await page.$$eval('[data-evidence-card] label', es=>es.find(e=>e.textContent.includes('handover documentation')).querySelector('input').checked),false,'A hidden role choice does not return checked')
 await clickText('label[for^="optimization-level-"]','Hard')
 assert.equal(await page.$$eval('input[type="checkbox"]',es=>es.length),4)
 await clickText('label[for^="optimization-level-"]','Easy')
 assert.equal(await page.$('input[type="checkbox"]'),null,'Easy has no additions')
 assert.ok(!await page.evaluate(()=>document.body.innerText.includes('Select all skills')||document.body.innerText.includes('Select all duties')))
 await clickText('label[for^="optimization-level-"]','Moderate')
 assert.equal(await page.$$eval('[data-evidence-card] input',es=>es.some(e=>e.checked)),false,'Changing approach clears stale choices')
 await clickText('[data-evidence-card] label','handover documentation')
 await clickText('[data-evidence-card] label','SAP PM')
 await clickText('[role="checkbox"]','Skills')
 assert.equal(await page.$eval('#application-notes',e=>e.labels.length),1)
 const note = 'Add "Verified calibration records" to Fictional Energy'
 if(width===390){
   await page.type('#application-notes',note)
   assert.ok(await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Optimize Resume for This Job')).disabled))
   await clickText('label','I confirm that any added or corrected information is true')
   failNotes=true
   await clickText('button','Optimize Resume for This Job')
   await page.waitForFunction(()=>document.activeElement.id==='application-notes'&&document.querySelector('#application-notes-error'))
   assert.equal(await page.$eval('#application-notes',e=>e.value),note)
   assert.equal(submitted.confirmApplicationNotes,true)
   failNotes=false
 }
 await clickText('button','Optimize Resume for This Job')
 await page.waitForFunction(()=>location.pathname.includes('/generate/'))
 assert.deepEqual(submitted.selectedBlocks,{summary:true,experienceIds:['role-1'],skills:false,confirmedRequirements:['duty-1'],confirmedSkills:['skill-1'],...(width===390?{applicationNotes:note}:{})})
 }
 failCheck=true;await page.goto(`http://127.0.0.1:${server.address().port}/optimize/setup`)
 await page.waitForFunction(()=>document.body.innerText.includes('Retry ATS check'))
 assert.equal(await page.$('[data-job-fit-complete]'),null, 'Failed checks are never called complete')
 assert.equal(await page.$eval('input[name="optimization-level"]',e=>e.matches(':disabled')),true)
 failCheck=false;await clickText('button','Retry ATS check');await page.waitForFunction(()=>Boolean(document.querySelector('input[name="optimization-level"]:not(:disabled)')))
 titleOnly=true
 await load()
 assert.ok(await page.$eval('#optimization-level-easy',e=>e.checked))
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('General guidance from the title only')))
 assert.equal(await page.$('[data-gap-decision-plan]'),null)
 assert.equal(await page.$('[data-evidence-card]'),null)
 await clickText('label[for^="optimization-level-"]','Hard')
 assert.equal(await page.$('[data-evidence-card]'),null)
 await clickText('button','Optimize Resume for This Job')
 await page.waitForFunction(()=>location.pathname.includes('/generate/'))
 assert.deepEqual(submitted.selectedBlocks.confirmedRequirements,[])
 assert.deepEqual(submitted.selectedBlocks.confirmedSkills,[])
 assert.equal(submitted.jobDescription,null)
 titleOnly=false

 // Interactive path: actual planned lines, deliberate choices, stable fit counts.
 interactive=true
 for(const width of [320,390,768,1440]){
   await page.setViewport({width,height:950})
   await load()
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
   assert.equal(await page.$$eval('label[for^="optimization-level-"]',cards=>cards.filter(card=>card.getBoundingClientRect().height>=44).length),3)
   assert.ok(await page.$('[data-tailoring-suggestion="moderate-1"]'))
   const panels=await page.$$eval('[data-tailoring-level]',es=>es.map(e=>[getComputedStyle(e).backgroundColor,e.offsetTop]))
   assert.deepEqual(panels.map(p=>p[0]),['rgb(255, 253, 248)','rgb(24, 39, 68)','rgb(255, 253, 248)'])
   assert.equal(new Set(panels.map(p=>p[1])).size,1)

   if(process.env.OPTIMIZER_PREVIEW_DIR&&[390,1440].includes(width)){
     await (await page.$('[data-tailoring-group="polish"]')).screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,`GCC-Mentor-Tailoring-Review-${width===390?'Mobile':'Desktop'}.png`)})
   }
 }
 await page.setViewport({width:390,height:950})
 await load()
 const preview='[data-tailoring-impact]'
 assert.equal(await page.$eval(preview, el=>el.closest('details').open),false,'Numbers are not the main review')
 assert.doesNotMatch(await page.$eval('[role="radiogroup"]', el=>el.innerText),/\d+%/)
 assert.match(await page.$eval('[data-before-after]',el=>el.innerText),/Before[\s\S]*Maintained controls[\s\S]*After[\s\S]*Maintained and checked controls/)
 assert.match(await page.$eval('[data-confirmation-review]',el=>el.innerText),/No suggested changes selected/)
 await clickText('summary','View match details')
 assert.match(await page.$eval(preview,el=>el.innerText),/Moderate[\s\S]*20%[\s\S]*40%/)
 await clickText('label[for^="optimization-level-"]','Easy')
 assert.match(await page.$eval(preview,el=>el.innerText),/Easy[\s\S]*20%[\s\S]*20%/)
 await clickText('label[for^="optimization-level-"]','Hard')
 assert.match(await page.$eval(preview,el=>el.innerText),/Hard[\s\S]*20%[\s\S]*60%/)
 assert.equal(await page.$$eval('[data-tailoring-suggestion] input:checked',els=>els.length),0,'Conditional estimates do not confirm additions')
 if(process.env.OPTIMIZER_PREVIEW_DIR){
   await (await page.$(preview)).screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Coverage-Preview.png')})
   await (await page.$('[role="radiogroup"]')).screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Tailoring-Levels.png')})
 }
 await clickText('label[for^="optimization-level-"]','Moderate')
 const fitCount=await page.$eval('[data-job-evidence-counts]', el=>el.innerText)
 assert.match(fitCount,/1\s*Not shown/,'a credential absent from the profile is a gap, not a validity check')
 assert.match(fitCount,/1 of 5 supported/,'compound advert and its two facets count once; work status is excluded')
 assert.doesNotMatch(fitCount,/\d+%|65|80|90/,'main fit chart does not use model projections or display a hiring probability')
 const strength=await page.$$eval('[data-profile-strength]',rows=>rows.map(row=>row.innerText).join(' '))
 assert.match(strength,/Fictional Energy/)
 assert.match(strength,/Reviewed loop diagrams during commissioning/)
 assert.match(strength,/Perform instrument calibration/)
 const colors=await page.$$eval('[data-profile-strength]',els=>els.map(el=>({
   bg:getComputedStyle(el).backgroundColor, ink:getComputedStyle(el.querySelector('p')).color,
   outer:getComputedStyle(el.closest('.ui-surface')).backgroundColor
 })))
 const luminance=color=>color.match(/[\d.]+/g).slice(0,3).map(v=>Number(v)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)
 assert.ok(colors.every(({bg,ink,outer})=>{
   const [lo,hi]=[luminance(bg),luminance(ink)].sort((a,b)=>a-b)
   return ((hi+.05)/(lo+.05)>=4.5) && luminance(outer)>.8
 }),'Readable proof cards and a light surface: '+JSON.stringify(colors)+'')
 assert.ok(!await page.$eval('[data-personal-job-fit]', row=>row.innerText.includes('Sample private work-status note')))
 await clickText('[data-fit-requirements] > summary','See all requirements')
 await clickText('[data-fit-requirements] details > summary','Read P&IDs and loop diagrams')
 const requirementText=await page.$eval('[data-fit-requirements] details[open]',el=>el.innerText)
 assert.match(requirementText,/P&IDs Not shown in profile/)
 assert.match(requirementText,/loop diagrams Supported/)
 assert.match(requirementText,/Needs a check/)
 await clickText('[data-fit-requirements] > summary','See all requirements')
 if(process.env.OPTIMIZER_PREVIEW_DIR){
   await clickText('summary','View match details')
   await page.setViewport({width:390,height:1300})
   await (await page.$('[data-personal-job-fit]')).screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Personal-Job-Fit.png')})
   await page.evaluate(()=>window.scrollTo(0,0))
   await page.screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Ivory-Job-Review.png')})
   await page.setViewport({width:390,height:950})
   await clickText('summary','View match details')
 }

 const optimize=()=>page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Confirm and build résumé')).disabled)
 const checked=id=>page.$eval(`[data-tailoring-suggestion="${id}"] input`,el=>el.checked)
 assert.equal(await optimize(),true,'Nothing checked: no silent build')
 assert.equal(await page.$$eval('[data-tailoring-suggestion] input:checked',els=>els.length),0)
 assert.ok(await page.$eval('[data-tailoring-suggestion="moderate-2"]',e=>e.innerText.includes('Prepared handover documentation.')&&e.innerText.includes('Fictional Energy')&&e.innerText.includes('Maintained controls')))
 await clickText('[data-tailoring-group="polish"] button','Select all polishes')
 assert.equal(await checked('moderate-1'),true)
 assert.equal(await checked('moderate-2'),false,'New claims are not bulk selected')
 assert.equal(await checked('moderate-3'),false,'Polish bulk cannot alter the trims')
 assert.equal(await checked('moderate-priority'),false,'Polish bulk cannot alter prioritization')
 assert.equal(await page.$('[data-tailoring-suggestion="moderate-priority"] textarea'),null,'A saved skill is reordered without rewording it')
 await clickText('[data-tailoring-group="prioritize"] button','Select all moves')
 assert.equal(await checked('moderate-priority'),true)
 assert.equal(await checked('moderate-2'),false)
 await clickText('[data-tailoring-group="prioritize"] button','Clear all moves')
 await clickText('[data-tailoring-group="trim"] button','Select all trims')
 assert.equal(await checked('moderate-3'),true)
 await clickText('[data-tailoring-group="trim"] button','Clear all trims')
 assert.equal(await checked('moderate-1'),true)
 assert.equal(await checked('moderate-3'),false)
 await clickText('[data-tailoring-suggestion="moderate-2"] label','I confirm this is true')
 await clickText('[data-tailoring-suggestion="moderate-1"] summary','Edit suggested line')
 const edit='Maintained and checked controls'
 await page.$eval('[data-tailoring-suggestion="moderate-1"] textarea',(el,value)=>{
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value)
   el.dispatchEvent(new Event('input',{bubbles:true}))
 },edit)
 await clickText('label[for^="optimization-level-"]','Hard')
 assert.equal(await checked('high-1'),false,'No approval carries into another level')
 assert.equal(await optimize(),true)
 assert.equal(await page.$eval('[data-job-evidence-counts]', el=>el.innerText),fitCount)
 await clickText('label[for^="optimization-level-"]','Moderate')
 assert.equal(await checked('moderate-1'),true)
 assert.equal(await checked('moderate-2'),true)
 await clickText('[data-tailoring-suggestion="moderate-2"] summary','Edit suggested line')
 await page.type('[data-tailoring-suggestion="moderate-2"] textarea',' ')
 assert.equal(await checked('moderate-2'),false,'Editing a factual addition cancels the old attestation')
 await clickText('[data-tailoring-suggestion="moderate-2"] button','Reset wording')
 await clickText('[data-tailoring-suggestion="moderate-2"] label','I confirm this is true')
 assert.match(await page.$eval('[data-tailoring-suggestion="moderate-1"] [data-suggested-line]',el=>el.innerText),/^Maintained and checked controls$/)
 assert.match(await page.$eval('[data-confirmation-review] summary',el=>el.innerText),/2 changes selected/)
 const recap=await page.$eval('[data-confirmation-review]',el=>el.innerText)
 assert.match(recap,/Prepared handover documentation/)
 assert.match(recap,/Maintained and checked controls/)
 assert.doesNotMatch(recap,/Other saved item|SAP PM/)
 if(process.env.OPTIMIZER_PREVIEW_DIR) {
   const footer=await page.$('[data-confirmation-review]')
   await footer.screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Confirm-Changes.png')})
 }

 await clickText('summary','Choose which parts to rewrite')
 await clickText('[role="checkbox"]','Engineer')
 assert.equal(await page.$('[data-tailoring-suggestion="moderate-1"]'),null)
 assert.match(await page.$eval(preview,el=>el.innerText),/Moderate[\s\S]*20%[\s\S]*20%/, 'Deselecting a destination removes the available improvement')
 assert.match(await page.$eval('[data-confirmation-review]',el=>el.innerText),/No suggested changes selected/,'A deselected destination cannot appear in the confirmation')
 assert.equal(await optimize(),true)
 await clickText('[role="checkbox"]','Engineer')
 assert.equal(await checked('moderate-1'),true)
 assert.equal(await page.$eval('[data-job-evidence-counts]', el=>el.innerText),fitCount)
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 stale=true
 await clickText('button','Confirm and build résumé')
 await page.waitForFunction(()=>document.body.innerText.includes('Review job fit again'))
 assert.equal(await optimize(),true,'A stale review cannot re-submit')
 stale=false
 await clickText('button','Review job fit again')
 await page.waitForFunction(()=>document.querySelector('[data-tailoring-suggestion="moderate-1"] input') && !document.querySelector('[data-tailoring-suggestion="moderate-1"] input').checked)
 assert.equal(await optimize(),true,'A refreshed analysis requires new selections')
 await clickText('[data-tailoring-suggestion="moderate-1"] summary','Edit suggested line')
 await page.$eval('[data-tailoring-suggestion="moderate-1"] textarea',(el,value)=>{
   Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value)
   el.dispatchEvent(new Event('input',{bubbles:true}))
 },edit)
 await clickText('[data-tailoring-suggestion="moderate-1"] label','Use this line')
 await clickText('[data-tailoring-suggestion="moderate-2"] label','I confirm this is true')
 await page.evaluate(()=>sessionStorage.setItem('optimization_replace_package','previous-resume'))
 await clickText('button','Confirm and build résumé')
 await page.waitForFunction(()=>location.pathname.includes('/generate/'))
 assert.equal(deleteRequested,false,'Do not delete the previous résumé on a new reviewed build')
 assert.deepEqual(submitted.selectedBlocks.tailoringReview,[
  {id:'moderate-1',editedText:edit},{id:'moderate-2',confirmedNewFact:true},
 ])
 assert.deepEqual(submitted.selectedBlocks.confirmedRequirements,[])
 assert.deepEqual(submitted.selectedBlocks.confirmedSkills,[])
 titleOnly=true;sourced=true
 await load()
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('Based on public examples')))
 await clickText('summary','See public sources')
 assert.equal(await page.$eval('a[href="https://example.com/job"]',el=>el.innerText),'Example role advert')
 await clickText('label[for^="optimization-level-"]','Moderate')
 assert.equal(await page.$('[data-tailoring-suggestion="moderate-2"]'),null,'Title guidance cannot confirm new experience')
 assert.match(await page.$eval('[data-job-evidence-counts]',e=>e.innerText),/Typical role fit[\s\S]*1 of 1 supported/)
 assert.doesNotMatch(await page.$eval('[data-job-evidence-counts]',e=>e.innerText),/Job requirement evidence|PMP/)
 sourced=false
 await load()
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('General guidance from the title only')))
 assert.equal(await page.$('a[href="https://example.com/job"]'),null)
 assert.equal(await page.$('[data-job-evidence-counts]'),null)
 titleOnly=false;interactive=false

 for(const width of [390,1440]){
 await page.setViewport({width,height:950})
 await page.goto(`http://127.0.0.1:${server.address().port}/optimize/preview/preview-fixture`)
 await page.waitForFunction(()=>document.body.innerText.includes('New duty — confirmed by you'),{timeout:5000}).catch(async e=>{console.error('Preview body:',await page.evaluate(()=>document.body.innerText));throw e})
 assert.ok(await page.$('[data-job-fit-summary]'))
 if(process.env.OPTIMIZER_PREVIEW_DIR&&width===390) await (await page.$('[data-job-fit-summary]')).screenshot({path:join(process.env.OPTIMIZER_PREVIEW_DIR,'GCC-Mentor-Result-Summary.png')})
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('Check before applying')&&document.body.innerText.includes('What changed')))
 assert.ok(await page.evaluate(()=>!document.body.innerText.includes('Estimated match potential')))
 await clickText('summary','What happened to your selections')
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('Included in the generated draft')&&document.body.innerText.includes('No new line added')))
 await clickText('summary','View score breakdown')
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('Screening still needs attention')&&document.body.innerText.includes('PMP · Not established by the résumé')&&document.body.innerText.includes('confirmed for this resume')))
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('1 instruction applied to this résumé')&&document.body.innerText.includes('Your résumé instruction was applied here.')&&document.body.innerText.includes('Added from your instruction')))
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('New suggestion — not included')&&document.body.innerText.includes('Rewritten from your profile')))
 await clickText('summary','View original summary')
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('Instrumentation and control engineer with fourteen years')))
 await clickText('summary','View original responsibilities')
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
 await page.click('[role="button"]')
 await page.waitForSelector('textarea')
 await page.focus('textarea');await page.keyboard.down('Control');await page.keyboard.press('A');await page.keyboard.up('Control');await page.keyboard.type('Candidate edited summary using their own words.')
 await clickText('button','Done')
 assert.ok(await page.evaluate(()=>document.body.innerText.includes('Edited by you')))
 await clickText('button','Remove')
 assert.ok(!await page.evaluate(text=>document.body.innerText.includes(text),confirmedText))
 await clickText('button','Save')
 await page.waitForFunction(()=>location.pathname.includes('/package/'))
 assert.ok(savedPreview.suggestion_actions.some(a=>a.id==='confirmed-1'&&a.action==='dismiss'))
 assert.ok(!savedPreview.document.experience[0].bullets.includes(confirmedText))
 assert.equal(savedPreview.document.summary,'Candidate edited summary using their own words.')
 assert.ok(savedPreview.document.skills.some(s=>s.id==='resume-skill-1'&&s.name==='SAP PM'),'resume-only skills survive edit/save')
 }
 assert.deepEqual(errors,[])
 console.log('Optimizer setup UI passed: 320–1440 px contrast and layout, level-specific selections and edits, scoped exact-line payload, stable evidence counts, sourced and generic title guidance, truthful confirmation, stale-review retry, prior-resume retention, and preview save.')
} finally {await browser?.close();await new Promise(r=>server?server.close(r):r());rmSync(dir,{recursive:true,force:true})}
