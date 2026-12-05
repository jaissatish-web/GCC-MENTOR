/** V4 real canonical profile page against fictional local APIs. No live account, database or AI calls. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { join, extname } from 'node:path'
import { tmpdir } from 'node:os'
import puppeteer from 'puppeteer'

const root=process.cwd(), require=createRequire(import.meta.url), dir=mkdtempSync(join(tmpdir(),'gcc-v4-profile-'))
const fixture=JSON.parse(readFileSync(root+'/scripts/fixtures/studioFixture.json','utf8')).profile
Object.assign(fixture,{full_name:'Nina Sample',email:'nina.sample@example.com',phone:'+971501234567',whatsapp:null,linkedin_url:null,current_employer:'Example Care Services',current_project:null,target_job_title:'Operations Coordinator',professional_summary:'Operations coordinator supporting healthcare and hospitality teams with accurate records and service coordination.',date_of_birth:null,passport_validity_date:null,driving_license_validity_date:null,has_driving_license:null,current_location:'Dubai, UAE'})
fixture.work_experience=[{...fixture.work_experience[0],company:'Example Care Services',role:'Operations Coordinator',start_date:'2021',start_date_precision:'year',end_date:'2023-06',end_date_precision:'month',end_date_unconfirmed:false,description:'Coordinated appointment schedules and maintained service records.',highlights:['Documented weekly handovers.'],location:'Dubai, UAE'},{...fixture.work_experience[1],company:'Example Hospitality',role:'Reception Coordinator',start_date:'2018-02-12',start_date_precision:'day',end_date:'2020-12-07',end_date_precision:'day',end_date_unconfirmed:false,description:'Maintained visitor and reception records.',highlights:['Prepared service handovers.'],location:'Abu Dhabi, UAE'}]
fixture.skills=fixture.skills.slice(0,3).map((skill,index)=>({...skill,name:['Service coordination','Records management','Scheduling'][index]}))
fixture.certifications=[{...fixture.certifications[0],name:'Service Coordination Training',issuer:'Example Learning',issue_date:'2019',issue_date_precision:'year',expiry_date:'2025-06-17',expiry_date_precision:'day'}]
fixture.education=fixture.education.map(entry=>({...entry,degree:'Bachelor of Business Administration',institution:'Example University',field_of_study:'Business Administration'}));fixture.additional_information=[]
const output=root+'/artifacts/v4-profile-integration'
mkdirSync(output,{recursive:true})
let pageForDebug,browser,server,profile=structuredClone(fixture),scenario='saved',profileWritten=false,writes=[],failPhoto=false,pending=null,failProfileOnce=false,resumeImportReply=null,holdProfileLookup=false,profileLookupReply=null,pendingDeleteReply=null,failDeleteOnce=false
const errors=[],external=[],checks=[],dialogs=[]
const reviewBefore=fixture.professional_summary.replace('experience','experiance')
const makeReview=()=>({version:1,id:'fixture-review-'+scenario,createdAt:'2026-10-27T10:00:00Z',sourceText:'Nina Sample\nOperations Coordinator at Example Care Services\n2021 to June 2023\nService coordination and records management.',changes:[...(scenario==='verify-import'?[{id:'fixture-name-check',field:'full_name',label:'Source spelling',kind:'check',before:'Imported Maya Thomas',after:'Imported Maya Thomas',reason:'Verify source spelling against the original resume.'}]:[]),{id:'fixture-summary-change',field:'professional_summary',label:'Professional summary',kind:'spelling',before:reviewBefore,after:fixture.professional_summary,reason:'Corrected a spelling error without adding candidate facts.',suggested:true,restorable:true}],imported:{roles:fixture.work_experience.length,skills:fixture.skills.length,qualifications:fixture.education.length,certificates:fixture.certifications.length},wordingStatus:'checked'})
const freshDraft=()=>({...structuredClone(fixture),id:undefined,user_id:undefined,full_name:'Nina Sample',professional_summary:reviewBefore,additional_information:[{label:'English',value:'Working language',level:'Professional',category_name:'Languages'}],work_experience:fixture.work_experience.map(w=>({...w,id:undefined})),skills:fixture.skills.map(s=>({...s,id:undefined})),education:fixture.education.map(e=>({...e,id:undefined})),certifications:fixture.certifications.map(c=>({...c,id:undefined}))})

async function bundle(){
 writeFileSync(dir+'/entry.jsx',`import React from'react';import{createRoot}from'react-dom/client';import{AppShell}from${JSON.stringify(root+'/components/layout/AppShell.tsx')};import Profile from${JSON.stringify(root+'/app/profile/page.tsx')};import Dashboard from${JSON.stringify(root+'/app/dashboard/page.tsx')};import{usePathname}from'next/navigation';function App(){const path=usePathname();return <AppShell>{path==='/dashboard'?<Dashboard/>:<Profile/>}</AppShell>}createRoot(document.getElementById('root')).render(<App/>);`)
 writeFileSync(dir+'/navigation.js',`import{useSyncExternalStore,useMemo}from'react';const sub=fn=>{addEventListener('popstate',fn);addEventListener('fixture-location',fn);return()=>{removeEventListener('popstate',fn);removeEventListener('fixture-location',fn)}};for(const key of ['pushState','replaceState']){const fn=history[key].bind(history);history[key]=(...a)=>{fn(...a);dispatchEvent(new Event('fixture-location'))}}export function usePathname(){return useSyncExternalStore(sub,()=>location.pathname)}export function useSearchParams(){const search=useSyncExternalStore(sub,()=>location.search);return useMemo(()=>new URLSearchParams(search),[search])}const router={push:u=>{history.pushState(null,'',u)},replace:u=>{history.replaceState(null,'',u)},refresh:()=>location.reload()};export function useRouter(){return router}`)
 writeFileSync(dir+'/link.js',`import React from'react';export default function Link({prefetch,replace,scroll,...props}){return React.createElement('a',props)}`)
 writeFileSync(dir+'/footer.js',`export function AppFooter(){return null}`)
 writeFileSync(dir+'/auth.js',`export async function signOut(){throw new Error('Sign out disabled in fixture')}`)
 writeFileSync(dir+'/css.cjs',`module.exports=function(source){const names=[...new Set([...source.matchAll(/\\.([a-zA-Z_][\\w-]*)/g)].map(match=>match[1]))];const mapping=Object.fromEntries(names.map(name=>[name,'fixture_v4_'+name]));const css=source.replace(/\\.([a-zA-Z_][\\w-]*)/g,(_,name)=>'.'+mapping[name]);return 'const css='+JSON.stringify(css)+';if(typeof document!==\"undefined\"){const style=document.createElement(\"style\");style.textContent=css;document.head.appendChild(style)};module.exports='+JSON.stringify(mapping)};`)
 writeFileSync(dir+'/loader.cjs',`module.exports=s=>require(${JSON.stringify(require.resolve('sucrase'))}).transform(s,{transforms:['typescript','jsx'],jsxRuntime:'automatic',production:true}).code`)
 const webpack=require('next/dist/compiled/webpack/webpack');webpack.init()
 await new Promise((yes,no)=>webpack.webpack({mode:'development',devtool:false,entry:dir+'/entry.jsx',output:{path:dir,filename:'fixture.js'},resolve:{extensions:['.tsx','.ts','.js','.jsx'],alias:{'@/components/layout/AppFooter':dir+'/footer.js','@/app/auth/actions':dir+'/auth.js','@':root,'next/navigation':dir+'/navigation.js','next/link':dir+'/link.js'},modules:[root+'/node_modules','node_modules']},module:{rules:[{test:/\.[jt]sx?$/,exclude:/node_modules/,use:dir+'/loader.cjs'},{test:/\.css$/,use:dir+'/css.cjs'}]}},(e,s)=>e||s.hasErrors()?no(e||Error(s.toString({errors:true}))):yes()))
}
function serve(){
 const landing=readFileSync(root+'/.next/server/app/index.html','utf8'),fontClass=/<body class="([^"]+)"/.exec(landing)?.[1]||''
 const css=[...new Set([...landing.matchAll(/href="(\/_next\/static\/css\/[^\"]+\.css)"/g)].map(m=>m[1]))].map(href=>`<link rel="stylesheet" href="${href}">`).join('')
 return createServer(async(req,res)=>{
  const url=new URL(req.url,'http://fixture'),p=url.pathname
  const send=(body,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(body))}
  if(p==='/__scenario'){
   scenario=url.searchParams.get('state')||'saved';profileWritten=false;holdProfileLookup=false;profileLookupReply=null;profile=['new-import','dates-import','guided-review','retry-import','incomplete-import','invalid-import','manual','processing-new','verify-import','linkedin-import','save-conflict','refetch-failure','cleanup-failure'].includes(scenario)?null:structuredClone(fixture);writes=[];failPhoto=scenario==='photo-error';failProfileOnce=scenario==='retry-import';pending=['new-import','dates-import','guided-review','retry-import','existing-import','incomplete-import','invalid-import','verify-import','linkedin-import','save-conflict','refetch-failure','cleanup-failure'].includes(scenario)?{draft:freshDraft(),report:{review:makeReview()}}:null
   if(scenario==='dates-import') pending.draft.projects=[{name:'Example Canal',start_date:'Dec 2018',end_date:'Nov 2020',sort_order:0}]
   if(scenario==='guided-review')pending.draft.education[0].institution=''
   if(scenario==='incomplete-import')Object.assign(pending.draft,{full_name:'',email:'',phone:'',whatsapp:'',work_experience:[{company:'Fictional employer',role:'Engineer',start_date:null,end_date:null,description:'Maintained equipment.',highlights:[]}],education:[],skills:[],certifications:[]})
   if(scenario==='existing-import'){pending.draft.full_name='Nina From New Resume';pending.draft.work_experience[1].description='Newly supplied reception responsibilities.'}
   if(scenario==='invalid-import')pending.draft.email='not-an-email'
   if(scenario==='linkedin-import')pending.draft.linkedin_url='javascript:alert(1)'
   if(scenario==='linkedin-warning')profile.linkedin_url='not a LinkedIn address'
   if(scenario==='missing')profile.email=''
   if(scenario==='with-photo')profile.photo_url='/fixture-photo.png'
   if(scenario==='saved-projects-skills') {
    profile.projects=[{id:'project-a',name:'Desert Bay Water Treatment Expansion',client:'Desert Bay Water Authority',main_contractor:'Example Engineering',project_role:'Commissioning lead',location:'Dubai, UAE',industry:'Water',project_type:'Industrial project',start_date:'2024',start_date_precision:'year',end_date:null,scope:'New process lines and field instruments.',responsibilities:'Checked instrument loops.',technologies:['SCADA'],equipment:['Pressure transmitters'],achievements:[],sort_order:0}]
    profile.additional_information=[{id:'system-a',category_name:'Software & Systems',label:'Historian',value:'Example Process Historian',sort_order:0},{id:'private-a',category_name:'Preparation details (private)',label:'Private test sentinel',value:'Not visible in profile',sort_order:1}]
   }
   if(scenario==='saved-tail-design') {
     Object.assign(profile,{target_country:'saudi_arabia',target_job_title:'Commissioning Engineer',target_industry:'Water infrastructure',target_company:null,phone:'+971501234567',whatsapp:'+971501234567',linkedin_url:'linkedin.com/in/nina-example',professional_licence:null,driving_license_country:null,driving_license_category:null})
     profile.additional_information=[
       {id:'lang-one',category_name:'Languages',label:'Languages',value:'English',level:'Fluent',sort_order:0},
       {id:'lang-two',category_name:'languages',label:'Languages',value:'Hindi',level:'Native',sort_order:1},
       {id:'other-one',category_name:'Additional Information',label:'Available for relocation',value:'From October',sort_order:2},
       {id:'other-two',category_name:'Additional Information',label:'Notice period',value:'One month',sort_order:3},
       {id:'metrics-one',category_name:'Career highlights',label:'Project handover',value:'Coordinated fictional project documentation and site handover. '.repeat(5)+'Archived the final test register.',sort_order:4},
       {id:'private-one',category_name:'Preparation details (private)',label:'Private fixture',value:'Private sentinel must not appear',sort_order:5},
     ]
   }
   if(scenario==='long-timeline') profile.work_experience=Array.from({length:9},(_,i)=>({...fixture.work_experience[0],id:'long-role-'+i,role:'Commissioning Engineer '+i,start_date:String(2008+i*2),end_date:String(2009+i*2),start_date_precision:'year',end_date_precision:'year',description:'Fictional commissioning responsibilities. '.repeat(24)}))
   if(scenario==='unsorted-saved')profile.work_experience.reverse()
   if(scenario==='long-identity')Object.assign(profile,{full_name:'Maya Alexandra Thomas Engineering and Commissioning Professional',target_job_title:'Senior Instrumentation and Control Commissioning Engineer',current_location:'Ras Al Khair Industrial City, Eastern Province, Saudi Arabia'})
   if(['held-discard','failed-discard'].includes(scenario))pending={draft:freshDraft(),report:{review:makeReview()}}
   pendingDeleteReply=null;failDeleteOnce=scenario==='failed-discard'
   return send({scenario})
  }
  if(p==='/__discard-state')return send({waiting:!!pendingDeleteReply})
  if(p==='/__resolve-discard'){
   assert.ok(pendingDeleteReply,'A pending-reading deletion must be waiting')
   pending=null;const respond=pendingDeleteReply;pendingDeleteReply=null;respond({ok:true});return send({resolved:true})
  }
  if(p==='/__resolve-import'){
   assert.ok(resumeImportReply,'A synthetic import request must be pending before resolution')
   const respond=resumeImportReply;resumeImportReply=null
   if(url.searchParams.get('outcome')==='success'){holdProfileLookup=url.searchParams.get('holdProfile')==='1';const imported={draft:freshDraft(),report:{review:makeReview(),warnings:[]}};pending=imported;respond(imported)}
   else respond({error:'Fictional parser refusal. Your selected text is retained.'},422)
   return send({resolved:true})
  }
  if(p==='/__handoff-state')return send({pending:!!profileLookupReply})
  if(p==='/__resolve-handoff'){
   assert.ok(profileLookupReply,'A synthetic saved-profile lookup must be waiting')
   const respond=profileLookupReply;profileLookupReply=null;holdProfileLookup=false;respond(profile)
   return send({resolved:true})
  }
  if(p==='/__writes')return send(writes)
  if(p==='/__profile')return send(profile)
  if(p.startsWith('/api/')){
   if(req.method!=='GET'){
    const chunks=[];for await(const chunk of req)chunks.push(chunk)
    const raw=Buffer.concat(chunks).toString();let body={};try{body=JSON.parse(raw)}catch{}
    writes.push({path:p,method:req.method,body,...(p==='/api/profile/photo'?{croppedJpeg:raw.includes('Content-Type: image/jpeg')}: {})})
    if(['/api/parse/text','/api/parse/upload'].includes(p)&&['processing-import','processing-new'].includes(scenario)){resumeImportReply=send;return}
    if(p==='/api/profile'&&req.method==='PUT'&&failProfileOnce){failProfileOnce=false;return send({error:'Temporary save failure. Please try again.'},503)}
    if(p==='/api/profile'&&req.method==='PUT'&&scenario==='save-conflict')return send({error:'Fictional stale profile conflict. Reload before saving.'},409)
    if(p==='/api/profile'&&req.method==='PUT'){profileWritten=true;profile={...fixture,...profile,...body,id:fixture.id,updated_at:'2026-10-25T20:00:00Z'};return send({updated_at:profile.updated_at})}
    if(p==='/api/profile/photo'){
     if(failPhoto)return send({error:'Fictional photo upload failed'},500)
     profile.photo_url=req.method==='DELETE'?null:'/fixture-photo.png';return send({photoUrl:profile.photo_url})
    }
    if(p==='/api/profile/pending-draft'&&req.method==='DELETE'){
     if(scenario==='cleanup-failure')return send({error:'Fictional pending-reading cleanup failure'},503)
     if(scenario==='held-discard'){pendingDeleteReply=send;return}
     if(failDeleteOnce){failDeleteOnce=false;return send({error:'Fictional cleanup failure'},503)}
     pending=null;return send({ok:true})
    }
    if(p==='/api/profile/import-review'&&req.method==='DELETE')return send({ok:true})
    return send({error:'External writes disabled'},409)
   }
   if(p==='/api/profile'){if(scenario==='refetch-failure'&&profileWritten)return send({error:'Fictional post-save refetch failure'},503);if(holdProfileLookup){profileLookupReply=send;return}return profile?send(profile):send({error:'No profile'},404)}
   if(p==='/api/packages')return send({packages:[],nextCursor:null})
   if(p==='/api/dashboard/overview')return send({stages:{},resume_count:0})
   if(p==='/api/profile/pending-draft')return send({pending})
   if(p==='/api/profile/import-review')return send({review:pending?.report?.review??null})
   if(p==='/api/parse/recreate-status')return send({allowed:true,remaining:3,limit:3,used:0})
   if(p==='/api/packages/career-profile')return send({package:null,summary:null})
   return send({error:'No fixture data'},404)
  }
  if(p==='/fixture-photo.png'){res.writeHead(200,{'Content-Type':'image/png'});return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGfEAAAAASUVORK5CYII=','base64'))}
  const file=p==='/fixture.js'?dir+'/fixture.js':p.startsWith('/_next/static/')?root+'/.next/'+p.slice(7):null
  if(file&&existsSync(file)){res.writeHead(200,{'Content-Type':{'.js':'application/javascript','.css':'text/css','.woff2':'font/woff2'}[extname(file)]||'application/octet-stream'});return res.end(readFileSync(file))}
  const blockedStorage=url.searchParams.has('blockReviewStorage')?`for(const method of ['getItem','setItem','removeItem']){const native=Storage.prototype[method];Storage.prototype[method]=function(key,...args){if(String(key).startsWith('career_profile_review_recovery_v1'))throw new DOMException('Fictional blocked review storage','SecurityError');return native.call(this,key,...args)}}`:''
  res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${css}</head><body class="${fontClass}"><div id="root"></div><script>window.process={env:{NODE_ENV:"test"}};${blockedStorage}</script><script src="/fixture.js"></script></body></html>`)
 })
}try{
 await bundle();server=serve();await new Promise(yes=>server.listen(0,'127.0.0.1',yes));const origin='http://127.0.0.1:'+server.address().port
 const chromium=(await import('@sparticuz/chromium')).default;const executablePath=process.env.CHROME_PATH||await chromium.executablePath()
 browser=await puppeteer.launch({executablePath,headless:true,pipe:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']})
 const page=pageForDebug=await browser.newPage();page.setDefaultTimeout(45000);/* 45s, not 12s: this one default governs all 49 waits below. On a loaded CI runner a correct step can exceed 12s, which made the guard fail roughly two runs in three while passing every time on an idle machine. A genuinely broken step still fails - just later. */page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>{dialogs.push({type:dialog.type(),message:dialog.message()});void dialog.accept()})
 await page.setRequestInterception(true);page.on('request',request=>{const url=new URL(request.url());if(['data:','blob:'].includes(url.protocol)||url.origin===origin)void request.continue();else{external.push(request.url());void request.abort()}})
 const state=async name=>{await page.evaluate(()=>sessionStorage.clear()).catch(()=>{});await fetch(origin+'/__scenario?state='+name)}
 const go=async(path='/profile/review')=>{console.log('CHECK '+scenario+' '+path);await page.goto(origin+path,{waitUntil:'domcontentloaded'});await page.waitForSelector('[data-profile-review-v4]')}
 const visibleButton=async text=>{await page.waitForFunction(text=>[...document.querySelectorAll('button')].some(button=>button.textContent.trim()===text&&button.getClientRects().length),{},text);return page.evaluateHandle(text=>[...document.querySelectorAll('button')].find(button=>button.textContent.trim()===text&&button.getClientRects().length),text)}
 // A click lands wherever the point is when the mouse event is dispatched, and
 // html{scroll-behavior:smooth} (app/globals.css) makes even Puppeteer's own
 // scrollIntoViewIfNeeded an animation. That is what broke this guard: Puppeteer
 // resolved the acknowledgement checkbox's centre, the page was still scrolling,
 // and the click landed on whatever had moved under that point - a changesSummary
 // button, or the Save button itself. The checkbox stayed unchecked, so the
 // following waitForFunction(checked) could never recover: all six failing main
 // runs on 2026-11-20 (#116, #117, #120, #121, #123, #124) stopped here, at both
 // the old 12s and the current 45s default timeout.
 // Settle the target with one instant scroll, wait for an animation frame in which
 // its box has stopped moving and still owns the point, then move the real mouse.
 const settle=async handle=>{await handle.evaluate(element=>element.scrollIntoView({block:'center',behavior:'instant'}));await handle.evaluate(element=>new Promise((yes,no)=>{const started=performance.now();let previous=null,nudges=0,last=null;const snapshot=()=>{const scroller=document.scrollingElement||document.documentElement;return {ih:innerHeight,sy:Math.round(window.scrollY),st:Math.round(scroller.scrollTop),sh:Math.round(scroller.scrollHeight),ch:Math.round(scroller.clientHeight),bodyOverflow:getComputedStyle(document.body).overflow,htmlOverflow:getComputedStyle(document.documentElement).overflow,rects:element.getClientRects().length}};const check=()=>{const box=element.getBoundingClientRect(),x=box.left+box.width/2,y=box.top+box.height/2,hit=document.elementFromPoint(x,y),label=element.closest('label');const owned=hit===element||element.contains(hit)||Boolean(label&&hit&&(label===hit||label.contains(hit)));const framed=box.top>=-1&&box.bottom<=innerHeight+1;const still=Boolean(previous&&Math.abs(previous.x-box.left)<=1&&Math.abs(previous.y-box.top)<=1);last={frames:last?last.frames+1:1,box:[Math.round(box.left),Math.round(box.top),Math.round(box.width),Math.round(box.height)],hit:hit?(hit.id||hit.tagName)+'.'+String(hit.className||'').slice(0,48):null,owned,framed,still,nudges,view:snapshot()};if(owned&&framed&&still)return yes();previous={x:box.left,y:box.top};/* A sticky save bar or bottom nav can own the point even when the control is on screen; move it to the upper 40% of the viewport, which also lifts it out from under the bar. The fraction is the CLEAR_FRACTION target. */if((!owned||!framed)&&nudges<5){nudges++;const target=innerHeight*0.4;window.scrollBy({top:Math.max(-400,Math.min(400,Math.round(box.top+box.height/2-target))),behavior:'instant'});previous=null;return requestAnimationFrame(check)}if(performance.now()-started>45000)return no(Error('The click target never settled '+JSON.stringify(last)));requestAnimationFrame(check)};check()}))}
 const clickHandle=async handle=>{await settle(handle);const point=await handle.evaluate(element=>{const box=element.getBoundingClientRect();return {x:box.left+box.width/2,y:box.top+box.height/2}});await page.mouse.click(point.x,point.y)}
 const clickSelector=async selector=>{const handle=await page.$(selector);assert.ok(handle,'Missing click target '+selector);await clickHandle(handle);await handle.dispose()}
 const click=async text=>{const button=await visibleButton(text);await clickHandle(button.asElement());await button.dispose()}
 const allWrites=async()=>await(await fetch(origin+'/__writes')).json()
 const section=async text=>{await page.evaluate(text=>{const button=[...document.querySelectorAll('nav[aria-label="Review sections"] button')].find(button=>button.textContent.toLowerCase().includes(text.toLowerCase()));if(!button)throw Error('Missing section '+text);button.click()},text)}
 const set=async(selector,value)=>{await page.waitForSelector(selector);await page.$eval(selector,(element,value)=>{let details=element.closest('details');while(details){details.open=true;details=details.parentElement?.closest('details')}const prototype=element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,value);element.dispatchEvent(new Event('input',{bubbles:true}))},value)}
 const expandWork=async()=>{await section('Work');await page.waitForSelector('#sec_work_experience');await page.evaluate(()=>{const button=document.querySelector('#sec_work_experience h3 button');if(button?.getAttribute('aria-expanded')==='false')button.click()});await page.waitForSelector('input[id^="f_work_start_"]',{visible:true})}
 const firstStart='input[id^="f_work_start_"]'
 // The app can restore a same-tab checkpoint while a review is open and, by design, reset the
 // acknowledgement because the visible facts changed ("Your unsaved review was restored in this tab.
 // Check the details and confirm again before saving." - app/profile/page.tsx:1144). Re-confirm as
 // that notice instructs, bounded, then fall through to the hard wait below.
 const confirmAcknowledgement=async()=>{for(let attempt=1;attempt<=3;attempt++){if(await page.$eval('#v4-profile-confirm',input=>input.checked))return;await clickSelector('#v4-profile-confirm');try{await page.waitForFunction(()=>document.querySelector('#v4-profile-confirm')?.checked,{timeout:6000});return}catch{}}}
 const save=async()=>{await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await confirmAcknowledgement();await page.waitForFunction(()=>document.querySelector('#v4-profile-confirm')?.checked);await click('Save Career Profile')}
 const snap=async name=>{const path=output+'/'+name+'.png';await page.screenshot({path,fullPage:false});checks.push({check:'screenshot',name,width:await page.evaluate(()=>innerWidth),path})}
 await page.setViewport({width:390,height:900,deviceScaleFactor:1})
 await state('saved-projects-skills')
 await page.goto(origin+'/profile',{waitUntil:'domcontentloaded'})
 await page.waitForSelector('.profile-project-card')
 assert.ok(await page.$eval('.profile-project-meta',el=>el.innerText.includes('Client')&&el.innerText.includes('Desert Bay Water Authority')),'project facts keep client and role identifiable')
 assert.equal(await page.$('.profile-project-details[open]'),null,'long project text starts folded')
 await page.$eval('.profile-project-card',el=>window.scrollBy({top:el.getBoundingClientRect().top-140,behavior:'instant'}))
 await snap('project-card-390')
 await clickSelector('.profile-project-details summary')
 assert.match(await page.$eval('.profile-project-details[open]',el=>el.innerText),/Checked instrument loops/,'project details retain original facts')
 assert.match(await page.$eval('[data-profile-keywords]',el=>el.innerText),/Software & Systems[\s\S]*Example Process Historian/,'technical keywords retain saved headings')
 assert.equal(await page.$$eval('[data-saved-profile-content] li',els=>els.filter(el=>el.textContent.trim()==='Historian: Example Process Historian').length),1,'technical keywords are not repeated in Additional information')
 assert.ok(await page.evaluate(()=>!document.body.textContent.includes('Private test sentinel')))
 await page.$eval('[data-profile-keywords]',el=>window.scrollBy({top:el.getBoundingClientRect().top-140,behavior:'instant'}))
 await snap('skills-categories-390')
 assert.equal(await page.$('main a[href="/settings/referrals"]'),null,'the saved Career Profile no longer offers a referral shortcut')
 const updateCard='[data-profile-resume-update]'
 await page.waitForSelector(updateCard+' a',{visible:true})
 assert.equal(await page.$eval(updateCard+' a',el=>el.textContent.trim()),'Update Career Profile')
 assert.match(await page.$eval(updateCard,el=>el.innerText),/paste or type[\s\S]*different[\s\S]*Nothing changes until you save/)
 assert.equal(await page.$eval(updateCard,el=>el.closest('details')),null,'resume update is not hidden in a disclosure')
 await clickSelector(updateCard+' a')
 await page.waitForSelector('[data-resume-import]')
 await click('Paste or type resume')
 await page.waitForSelector('#resume-import-text',{visible:true})
 assert.match(await page.$eval('#resume-import-text',el=>el.placeholder),/Paste or type/)
 assert.equal((await allWrites()).length,0,'opening the update and entering intake never writes')
 await page.goto(origin+'/profile?view=details',{waitUntil:'domcontentloaded'})
 await page.waitForSelector('#f_full_name',{visible:true})
 assert.ok(await page.$('[data-profile-editor-tools]:not([open])'),'editing opens on fields, with secondary tools closed')
 await page.waitForSelector('[data-profile-resume-update] button',{visible:true})
 assert.equal(await page.$eval('[data-profile-resume-update] button',el=>el.textContent.trim()),'Update Career Profile')
 await snap('clean-editor-390')
 await clickSelector('[data-profile-editor-tools] > summary')
 assert.equal(await page.$eval('[data-profile-editor-tools] > summary',el=>el.textContent.trim()),'Photo and resume visibility')
 await page.goto(origin+'/profile?view=settings',{waitUntil:'domcontentloaded'})
 await page.waitForSelector('[data-profile-editor-tools][open] #profile-visibility[open]')
 checks.push({check:'saved projects and skills are organized; editor tools are out of the way but still available'})
 {
  await state('saved-tail-design')
  await page.goto(origin+'/profile',{waitUntil:'domcontentloaded'})
  const savedExtra='[data-saved-additional-details]'
  await page.waitForSelector(savedExtra)
  const headings=await page.$$eval(savedExtra+' h4', nodes=>nodes.map(n=>n.textContent.trim()))
  assert.deepEqual(headings,['Languages','Other details','Career highlights'])
  const extra=await page.$eval(savedExtra,el=>el.innerText)
  assert.match(extra,/English[\s\S]*Fluent[\s\S]*Hindi[\s\S]*Native/)
  assert.doesNotMatch(extra,/Private sentinel|Archived the final test register/)
  assert.equal((extra.match(/Languages/gi)||[]).length,1)
  await page.$eval('#saved-sec_additional',el=>el.scrollIntoView({block:'start',behavior:'instant'}))
  await snap('saved-profile-facts-mobile')
  await page.$eval('#saved-sec_identity',el=>el.scrollIntoView({block:'start',behavior:'instant'}))
  await snap('saved-profile-contact-mobile')
  await page.setViewport({width:1280,height:960,deviceScaleFactor:1})
  await page.$eval('#saved-sec_additional',el=>el.scrollIntoView({block:'start',behavior:'instant'}))
  await snap('saved-profile-facts-desktop')
  await clickSelector(savedExtra+' details summary')
  assert.match(await page.$eval(savedExtra,el=>el.innerText),/Archived the final test register/)
  const contact=await page.$$eval('[data-saved-contact-details] dt',nodes=>nodes.map(n=>n.textContent.trim()))
  assert.deepEqual(contact,['Email','Phone & WhatsApp','LinkedIn'],'identical WhatsApp number is not repeated')
  assert.match(await page.$eval('[data-saved-profile-section="sec_license"]',el=>el.innerText),/Add relevant registrations/)
  assert.match(await page.$eval('[data-saved-profile-section="sec_status"]',el=>el.innerText),/Target country[\s\S]*Saudi Arabia/)
  await page.setViewport({width:320,height:900,deviceScaleFactor:1})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'compact detail cards do not overflow on small phones')
  assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,0)
  await clickSelector('button[aria-label="Edit Contact details"]')
  await page.waitForSelector('#f_email',{visible:true})
  await page.setViewport({width:390,height:900,deviceScaleFactor:1})
  checks.push({check:'saved profile details group labels, preserve long text, stay private, and retain direct edit access'})
 }
 {
  await state('saved')
  await page.goto(origin+'/profile',{waitUntil:'domcontentloaded'})
  const about='[data-saved-profile-section="sec_summary"]'
  const inline=about+' [data-profile-inline-editor]'
  const trigger=about+' button[aria-label="Edit About"]'
  const beforeUrl=page.url()
  await page.waitForSelector(trigger,{visible:true})
  const original=await page.$eval(about,el=>el.innerText)
  await clickSelector(trigger)
  await page.waitForSelector(inline+' textarea',{visible:true})
  assert.equal(page.url(),beforeUrl)
  assert.equal(await page.$('#profile-editor'),null)
  assert.ok(await page.$('[data-saved-profile-section="sec_projects"]'),'other sections stay on screen')
  await set(inline+' textarea','An unsaved summary that should be discarded.')
  await click('Cancel')
  await page.waitForSelector(inline,{hidden:true})
  await page.waitForFunction(selector=>document.activeElement?.matches(selector),{},trigger)
  assert.equal(await page.$eval(about,el=>el.innerText),original)
  assert.equal((await allWrites()).length,0)
  await clickSelector(trigger)
  await page.waitForSelector(inline+' textarea',{visible:true})
  await set(inline+' textarea','Verified summary saved directly on the Career Profile.')
  await snap('inline-career-profile-mobile')
  await click('Save changes')
  await page.waitForSelector(inline,{hidden:true})
  assert.equal(page.url(),beforeUrl)
  assert.match(await page.$eval(about,el=>el.innerText),/Verified summary saved directly/)
  const writes=(await allWrites()).filter(write=>write.path==='/api/profile')
  assert.equal(writes.length,1)
  assert.ok(writes[0].body.expected_updated_at,'inline save retains version protection')
  assert.equal(writes[0].body.professional_summary,'Verified summary saved directly on the Career Profile.')
  assert.equal(writes[0].body.work_experience[0].company,fixture.work_experience[0].company,'unrelated saved facts are unchanged')
  checks.push({check:'saved career section edits inline, keeps URL, restores focus on cancel and persists explicitly'})
 }
 await state('unsorted-saved')
 await page.goto(origin+'/profile',{waitUntil:'domcontentloaded'})
 await page.waitForSelector('[data-saved-profile-section="sec_work_experience"]')
 assert.deepEqual(await page.$$eval('[data-saved-profile-section="sec_work_experience"] [data-role-title]', entries=>entries.map(e=>e.textContent)),['Operations Coordinator','Reception Coordinator'],'saved profile shows newest role first even when returned out of order')
 const roleDetails='[data-saved-profile-section="sec_work_experience"] details'
 assert.equal(await page.$$eval(roleDetails,rows=>rows.length),2,'every role with text has a detail control')
 assert.ok(await page.$$eval(roleDetails,rows=>rows.every(row=>!row.open)),'long responsibilities are collapsed by default')
 await clickSelector(roleDetails+' summary')
 assert.match(await page.$eval(roleDetails+'[open]',row=>row.innerText),/Coordinated appointment schedules/,'opening details shows the original description')
 assert.deepEqual((await(await fetch(origin+'/__profile')).json()).work_experience.map(row=>row.role),['Reception Coordinator','Operations Coordinator'],'ordering the profile display must not mutate saved data')
 checks.push({check:'saved profile orders roles newest first without changing data'})
 await state('long-timeline');await page.goto(origin+'/profile',{waitUntil:'domcontentloaded'});await page.waitForSelector('[data-role-title]')
 assert.equal(await page.$$eval('[data-role-title]',rows=>rows.length),9)
 assert.equal(await page.$eval('[data-role-title]',row=>row.textContent),'Commissioning Engineer 8')
 assert.equal(await page.$$eval(roleDetails+'[open]',rows=>rows.length),0,'long profile keeps all roles visible without expanding descriptions')
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'nine-role mobile timeline has no sideways clipping')
 assert.ok(await page.$$eval('.saved-profile-identity-copy :is(h2,p)', nodes=>nodes.every(node=>{
   const channels=getComputedStyle(node).color.match(/\d+/g).slice(0,3).map(Number)
   return Math.min(...channels)>=205
 })), 'profile name and metadata remain light against the dark hero')
 await snap('approved-saved-timeline-390')
 await state('manual')
 await page.goto(origin+'/dashboard',{waitUntil:'domcontentloaded'})
 await page.waitForSelector('a[href="/profile/import"]')
 assert.equal(await page.$$eval('main[aria-label="Career dashboard"] a[href="/profile/import"]',links=>links.filter(link=>link.textContent.trim()==='Build my Career Profile').length),1,'Home shows one clear first-profile CTA')
 assert.equal(await page.$('[role="dialog"]'),null,'Home does not interrupt first-time users')
 {
 await state('dates-import');await go();await section('Projects')
 const projectStart='input[id^="f_projects_"][id$="_start_date"]',projectEnd='input[id^="f_projects_"][id$="_end_date"]'
 const projectToggle='#sec_projects article h3 button'
 await page.waitForSelector(projectToggle,{visible:true})
 if ((await page.$eval(projectToggle,el=>el.getAttribute('aria-expanded')))==='false') await clickSelector(projectToggle)
 await page.waitForSelector(projectStart,{visible:true})
 assert.equal(await page.$eval(projectStart,input=>input.value),'2018-12')
 assert.equal(await page.$eval(projectEnd,input=>input.value),'2020-11')
 assert.equal(await page.$eval(projectStart,input=>input.getAttribute('aria-invalid')),null)
 assert.equal(await page.$eval(projectEnd,input=>input.getAttribute('aria-invalid')),null)
 const pickStart='button[aria-label="Choose project start date"]', picker='#'+(await page.$eval(pickStart,btn=>btn.getAttribute('aria-controls')))
 await clickSelector(pickStart)
 await page.waitForSelector(picker,{visible:true})
 assert.deepEqual(await page.$$eval(picker+' select',nodes=>nodes.map(n=>n.value)),['month','12','2018'],'calendar starts with the actual supplied month and year')
 await page.$$eval(picker+' select',nodes=>{nodes[1].value='10';nodes[1].dispatchEvent(new Event('change',{bubbles:true}))})
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'calendar fits the mobile viewport')
 await clickSelector(picker+' button:first-of-type')
 assert.equal(await page.$eval(projectStart,input=>input.value),'2018-10')
 await save();await page.waitForFunction(()=>location.pathname==='/dashboard')
 const savedProject=(await allWrites()).find(write=>write.path==='/api/profile').body.projects[0]
 assert.deepEqual([savedProject.start_date,savedProject.start_date_precision,savedProject.end_date,savedProject.end_date_precision],['2018-10','month','2020-11','month'])
 checks.push({check:'mobile project dates normalize old drafts and calendar month edits save without inventing a day'})
 }
 await state('guided-review')
 await go()
 const attention='[aria-labelledby="v4-attention-title"]'
 await page.waitForSelector(attention,{visible:true,timeout:5000})
 assert.equal(await page.$('[data-profile-review-v4] [aria-label="Career Profile stages"]'),null,'review does not show a redundant multi-step wizard')
 assert.ok(await page.$('[data-optional-review]:not([open])'),'optional checks start collapsed')
 await snap('approved-review-390')
 await clickSelector('[data-optional-review] > summary')
 assert.match(await page.$eval(attention,element=>element.textContent),/awarding institution|school, college or institution/i)
 await clickSelector(attention+' button[data-review-edit="education.0.institution"]')
 await page.waitForFunction(()=>/^f_education_.+_institution$/.test(document.activeElement?.id||''))
 assert.equal(await page.evaluate(()=>document.activeElement.value),'')
 const styles=await page.evaluate(()=>{
  const field=document.activeElement
  field.blur()
  const row=field.closest('article')
  const filled=row.querySelector('input[id$="_degree"]')
  const heading=row.querySelector('h3')
  return [getComputedStyle(field).backgroundColor,getComputedStyle(filled).backgroundColor,getComputedStyle(field).boxShadow,heading.getBoundingClientRect().width/row.getBoundingClientRect().width,
    getComputedStyle(field.closest('[data-profile-editor-section]')?.querySelector('[data-profile-section-toggle]')).backgroundColor,
    getComputedStyle(row).borderLeftWidth, field.getBoundingClientRect().left]
 })
 assert.notEqual(styles[0],styles[1],'empty and prefilled editable boxes have different fills')
 assert.notEqual(styles[2],'none','editable boxes have a subtle recessed edge')
 assert.ok(styles[3]>0.9,'mobile record titles keep their width beside multiple actions')
 assert.notEqual(styles[0],styles[4],'editable fields and section headings have different surfaces')
 assert.equal(styles[5],'0px','nested records use a divider rather than a second card border')
 assert.ok(styles[6]<=30,'nested fields do not inherit a second phone gutter')
 await page.evaluate(()=>document.querySelector('input[id$="_institution"]:placeholder-shown')?.scrollIntoView({block:'center',behavior:'instant'}))
 await snap('specific-field-390')
 await click('Leave unconfirmed for now')
 await page.waitForFunction(()=>document.activeElement?.id==='v4-profile-confirm')
 assert.equal((await allWrites()).length,0,'deferring review must not write or confirm any fact')
 await save()
 await page.waitForFunction(()=>location.pathname==='/dashboard')
 await page.waitForFunction(()=>[...document.querySelectorAll('[role=status]')].some(node=>node.textContent==='Career Profile saved.'))
 const viewProfile=await page.$('main[aria-label="Career dashboard"] a[href="/profile"]')
 assert.ok(viewProfile,'Home offers a link to the saved profile')
 await viewProfile.click()
 await page.waitForSelector('.studio-profile-identity')
 assert.ok((await page.$eval('[data-saved-profile-section="sec_work_experience"]',node=>node.innerText)).includes('Example Care Services'),'the saved profile shows employer facts without opening the editor')
 for (const width of [320,390,1440]) {
  await page.setViewport({width,height:900,deviceScaleFactor:1})
  const summary=await page.$eval('.studio-profile-identity',header=>{
   const identity=header.firstElementChild
   const title=identity.querySelector('h2')
   const action=[...header.querySelectorAll('button')].find(button=>button.textContent.trim()==='Edit Career Profile')
   const section=document.querySelector('[data-saved-profile-section="sec_license"] h3')
   return {title: getComputedStyle(title).whiteSpace, actionHeight: action.getBoundingClientRect().height,
    stacks: action.getBoundingClientRect().top >= identity.getBoundingClientRect().bottom - 1,
    labelTruncates: getComputedStyle(section).textOverflow==='ellipsis',
    overflow:document.documentElement.scrollWidth>innerWidth+1}
  })
  assert.equal(summary.overflow,false,'Career Profile summary fits '+width)
  assert.notEqual(summary.title,'nowrap','profile name can wrap rather than truncate')
  assert.ok(summary.actionHeight>=44,'Edit remains a comfortable touch target')
  assert.equal(summary.labelTruncates,false,'long section headings remain readable')
  if(width<=390)assert.ok(summary.stacks,'identity gets a full row rather than sharing a row with Edit')
  await snap('profile-summary-clean-'+width)
 }
 await page.setViewport({width:390,height:900,deviceScaleFactor:1})
 await click('Edit Career Profile')
 await page.waitForSelector('[data-profile-inline-editor] #f_full_name',{visible:true})
 assert.equal(new URL(page.url()).search,'','the header opens the inline contact section without navigating')
 checks.push({check:'mobile attention identifies a specific field, opens and focuses it, supports explicit defer and returns to editable saved profile'})
 await state('new-import')
 await go()
 await section('Projects')
 await click('+ Add a project')
 await set('#sec_projects input[maxlength="200"]','Utilities handover')
 await click('+ Add a project')
 const projectRows='#sec_projects article'
 await set(projectRows+':nth-of-type(2) input[maxlength="200"]','Gas plant commissioning')
 await set(projectRows+':nth-of-type(2) input[id$="_start_date"]','2026-02-30')
 const projectIssue='[data-review-edit="projects.1.start_date"]'
 assert.ok(await page.$eval(projectIssue,button=>button.getClientRects().length),'invalid values stay visible outside optional checks')
 await page.waitForSelector(projectIssue,{visible:true,timeout:5000})
 assert.match(await page.$eval(projectIssue,el=>el.closest('li').textContent),/Gas plant commissioning.*Start date/i)
 await clickSelector(projectIssue)
 await page.waitForFunction(()=>document.activeElement?.id.startsWith('f_projects_')&&document.activeElement?.value==='2026-02-30')
 assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,0,'invalid typed date never reaches a save')
 const projectDate=await page.evaluate(()=>document.activeElement.id)
 await set('#'+projectDate,'2025-08')
 await save()
 await page.waitForFunction(()=>location.pathname==='/dashboard')
 const projectPayload=(await allWrites()).find(write=>write.path==='/api/profile').body.projects
 assert.equal(projectPayload[0].start_date,null,'unknown project date stays blank')
 assert.equal(projectPayload[1].start_date,'2025-08','typed date keeps month precision')
 assert.equal(projectPayload[1].start_date_precision,'month')
 checks.push({check:'project-date list opens the exact second record, unknown dates save and corrections retain precision'})
 await page.setViewport({width:1280,height:900,deviceScaleFactor:1})
 await state('new-import')
 await go()
 const projectToggle='#sec_projects h2 button'
 await page.waitForSelector(projectToggle,{visible:true})
 const contrast=async()=>page.$eval(projectToggle,button=>{
  const title=button.querySelector('.type-card')
  const lightness=style=>style.match(/[0-9.]+/g).slice(0,3).map(Number).map(value=>{const c=value/255;return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4}).reduce((sum,value,i)=>sum+value*[0.2126,0.7152,0.0722][i],0)
  const text=lightness(getComputedStyle(title).color),surface=lightness(getComputedStyle(button).backgroundColor)
  return (Math.max(text,surface)+0.05)/(Math.min(text,surface)+0.05)
 })
 assert.ok(await contrast()>=4.5,'closed profile section title contrast')
 const h=await page.$(projectToggle)
 await settle(h)
 await h.hover()
 await page.waitForFunction(selector=>document.querySelector(selector)?.matches(':hover'),{},projectToggle)
 assert.ok(await contrast()>=4.5,'hovered profile section title contrast')
 await clickHandle(h)
 await page.waitForFunction(selector=>document.querySelector(selector)?.getAttribute('aria-expanded')==='true',{},projectToggle)
 await page.mouse.move(0,0)
 assert.ok(await contrast()>=4.5,'expanded profile section title contrast')
 await h.dispose()
 checks.push({check:'section text contrast stays readable closed, hovered, and expanded'})
 await state('processing-import')
 await page.goto(origin+'/profile/import',{waitUntil:'domcontentloaded'})
 await page.waitForSelector('[data-resume-import]')
 await click('Upload resume')
 const input=await page.waitForSelector('[data-resume-import] input[type=file]')
 const fakePdf=dir+'/fixture-unreadable.pdf'
 writeFileSync(fakePdf,'%PDF-1.4\nFictional transport fixture; upload is intercepted.')
 await input.uploadFile(fakePdf)
 await page.waitForFunction(()=>document.querySelector('[data-resume-import][aria-busy="true"]'))
 for(let i=0;i<30 && !(await allWrites()).some(write=>write.path==='/api/parse/upload');i++)await new Promise(resolve=>setTimeout(resolve,50))
 const refusal=await fetch(origin+'/__resolve-import?outcome=refusal')
 assert.equal(refusal.ok,true)
 await page.waitForFunction(()=>document.querySelector('[data-resume-import] [role=alert]')?.textContent.includes('Fictional parser refusal'))
 assert.ok(await page.evaluate(()=>document.querySelector('[data-resume-import] [role=alert]')?.textContent.includes('Enter details manually')))
 await click('Paste text instead')
 await page.waitForSelector('#resume-import-text',{visible:true})
 assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,0,'refused upload or switching input cannot update a profile')
 checks.push({check:'refused upload offers direct paste and manual alternatives without saving'})

 await state('processing-new');await page.goto(origin+'/profile/import',{waitUntil:'domcontentloaded'});await page.waitForSelector('[data-resume-import]');await click('Paste text');await page.type('#resume-import-text','Fictional Gulf CV: Nina Sample, Operations Coordinator at Example Care Services. Coordinated appointment schedules.');await click('Read this text');await page.waitForSelector('[data-processing-inline]');assert.equal(new URL(page.url()).pathname,'/profile/import','processing stays on the intake page');for(let i=0;i<30 && !(await allWrites()).some(write=>write.path==='/api/parse/text');i++)await new Promise(resolve=>setTimeout(resolve,50));assert.equal((await fetch(origin+'/__resolve-import?outcome=success')).ok,true);await page.waitForSelector('[data-profile-review-v4]');assert.equal(new URL(page.url()).pathname,'/profile/review','successful reading opens review without an intermediate step');assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,0);await save();await page.waitForFunction(()=>location.pathname==='/dashboard');checks.push({check:'first paste stays on one processing page, then opens review and returns to Home'})
 for(const width of [320,360,390,768,1024,1440]){
  await page.setViewport({width,height:900,deviceScaleFactor:1});await state('new-import');await go();await page.waitForSelector('#f_full_name')
  assert.equal(await page.$eval('#f_full_name',input=>input.value),'Nina Sample','extraction opens editable canonical facts without an extra review route')
  assert.equal(await page.$$eval('input#v4-profile-confirm',inputs=>inputs.length),1,'exactly one final acknowledgement')
  assert.equal(await page.$$eval('button',buttons=>buttons.filter(button=>button.textContent.trim()==='Save Career Profile'&&button.getClientRects().length).length),1,'exactly one final save action')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow at '+width)
  await snap('review-'+width)
  await section('Projects')
  await click('+ Add a project')
  await set('#sec_projects input[maxlength="200"]','Synthetic commissioning project')
  await snap('project-'+width)
  await clickSelector('#sec_projects button[aria-label="Remove Synthetic commissioning project"]')
  assert.equal(await page.$$eval('#sec_projects article', rows => rows.length),0)

  await expandWork();assert.equal(await page.$eval(firstStart,input=>input.value),'2021','year-only extraction is not January')
  await snap('employment-'+width)
  await click('Compare with source');try{await page.waitForSelector('#v4-source-panel',{timeout:5000})}catch{if(!(await page.$('#v4-source-panel'))){await click('Compare with source');await page.waitForSelector('#v4-source-panel')}}assert.ok(await page.$eval('#v4-source-panel',panel=>panel.textContent.includes('Originally extracted details')),'extracted baseline is not mislabeled original PDF')
  await page.waitForFunction(expected=>document.querySelector('#v4-source-panel')?.getAttribute('role')===expected,{},width<1100?'dialog':'complementary');assert.equal(await page.$eval('#v4-source-panel',panel=>panel.getAttribute('role')),width<1100?'dialog':'complementary')
  if(width===390){await page.waitForFunction(()=>document.activeElement?.id==='v4-source-panel',{timeout:30000});await page.keyboard.down('Shift');await page.keyboard.press('Tab');await page.keyboard.up('Shift');assert.equal(await page.evaluate(()=>document.activeElement?.textContent.trim()),'Reattach original file to compare','mobile source focus wraps backwards');await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Close source comparison');writeFileSync(dir+'/reference.txt','Different synthetic reference source. It must not replace extracted facts.');const chooser=page.waitForFileChooser();await click('Reattach original file to compare');await(await chooser).accept([dir+'/reference.txt']);await page.waitForFunction(()=>document.querySelector('#v4-source-title')?.textContent==='Reference file');assert.equal(await page.$eval('#f_full_name',input=>input.value),'Nina Sample','reattached reference never changes facts');await snap('reference-source-390')}
  await snap('source-'+width);await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#v4-source-panel'))
  assert.equal(await page.evaluate(()=>document.activeElement?.textContent.trim()),'Compare with source','source Escape returns focus')
  assert.equal((await allWrites()).length,0,'section/source navigation never writes')
  await page.$eval('#v4-profile-confirm',input=>input.scrollIntoView({block:'center'}));await snap('confirmation-'+width)
  checks.push({check:'exact-width canonical review/source/save reflow',width})
 }
 await page.setViewport({width:390,height:844,deviceScaleFactor:1});await state('new-import');await go();await expandWork()
 const actions = async (name,label)=>{await clickSelector(`button[aria-label="Actions for ${name}"]`);await clickSelector(`button[aria-label="${label}"]`)}
 assert.equal(await page.$eval('button[aria-label="Move Operations Coordinator down"]',button=>button.getClientRects().length),0,'repeated action buttons are hidden until opened')
 await set('input[id^="f_work_role_"]','Operations Coordinator revised');await actions('Operations Coordinator revised','Undo changes to Operations Coordinator revised');await page.waitForFunction(()=>document.querySelector('input[id^="f_work_role_"]')?.value==='Operations Coordinator')
 await actions('Operations Coordinator','Move Operations Coordinator down');await page.waitForFunction(()=>document.querySelector('#sec_work_experience h3 button')?.textContent.includes('Reception Coordinator'));await actions('Operations Coordinator','Move Operations Coordinator up');await page.waitForFunction(()=>document.querySelector('#sec_work_experience h3 button')?.textContent.includes('Operations Coordinator'))
 await actions('Operations Coordinator','Remove Operations Coordinator');await page.waitForFunction(()=>document.querySelectorAll('#sec_work_experience h3 button').length===1);await click('Undo last removal');await page.waitForFunction(()=>document.querySelectorAll('#sec_work_experience h3 button').length===2)
 assert.equal((await allWrites()).length,0,'row undo/move/remove/restore never write before Save');checks.push({check:'repeatable row edit undo, keyboard-targetable move, remove/restore, stable local record state'})
 await expandWork()
 await click('Save Career Profile');assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,0,'unacknowledged save cannot write');assert.equal(await page.evaluate(()=>document.activeElement?.id),'v4-profile-confirm')
 await clickSelector('#v4-profile-confirm');await set(firstStart,'2021-07-17');await page.waitForFunction(()=>!document.querySelector('#v4-profile-confirm').checked)
 assert.equal(await page.$eval(firstStart,input=>input.value),'2021-07-17','full day remains editable')
 await save();await page.waitForFunction(()=>location.pathname==='/dashboard');await page.goto(origin+'/profile',{waitUntil:'domcontentloaded'});await page.waitForSelector('[data-saved-profile-content]');await snap('saved-390')
 const body=(await allWrites()).find(write=>write.path==='/api/profile').body
 assert.equal(body.work_experience[0].start_date,'2021-07-17');assert.equal(body.work_experience[0].start_date_precision,'day');assert.equal(body.work_experience[0].end_date,'2023-06');assert.equal(body.work_experience[0].end_date_precision,'month');assert.equal(body.certifications[0].issue_date,'2019');assert.equal(body.certifications[0].issue_date_precision,'year');assert.equal(body.certifications[0].expiry_date,'2025-06-17');assert.equal(body.certifications[0].expiry_date_precision,'day')
 assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,1,'one atomic profile request')
 await clickSelector('button[aria-label="Edit Experience"]');await page.waitForSelector('[data-profile-inline-editor]');await page.evaluate(()=>document.querySelector('#sec_work_experience h3 button[aria-expanded="false"]')?.click());await page.waitForSelector(firstStart,{visible:true});assert.equal(await page.$eval(firstStart,input=>input.value),'2021-07-17','saved/refetched precision reloads unchanged')
 checks.push({check:'canonical edit acknowledgement reset, explicit save/refetch, year/month/day roundtrip'})
 await state('new-import');await go();await set('#f_full_name','Nina Locally Corrected');await clickSelector('#v4-profile-confirm');await page.reload({waitUntil:'domcontentloaded'});await page.waitForSelector('[data-profile-review-v4]');await page.waitForFunction(()=>document.querySelector('#f_full_name')?.value==='Nina Locally Corrected')
 assert.equal(await page.$eval('#v4-profile-confirm',input=>input.checked),false,'restoration resets acknowledgement');assert.equal((await allWrites()).length,0,'same-tab recovery never reruns extraction or writes')
 checks.push({check:'same-tab corrected draft recovery and acknowledgement reset'})
 await state('new-import');await go();await page.waitForSelector('#f_full_name',{visible:true});await click('Confirm section');await page.waitForFunction(()=>document.querySelector('#sec_identity [data-profile-section-toggle]')?.textContent.includes('Confirmed'));await set('#f_full_name','Nina Edited');await page.waitForFunction(()=>!document.querySelector('#sec_identity [data-profile-section-toggle]')?.textContent.includes('Confirmed'));assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,0,'a section check never writes the profile');checks.push({check:'inline confirmation is scoped to unchanged section data'})
 await state('invalid-import');await go();await page.waitForSelector('#f_email');await page.waitForFunction(()=>[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Save Career Profile')?.disabled)
 const correction=await page.evaluateHandle(()=>[...document.querySelectorAll('a,button')].find(element=>/Correct.*invalid/i.test(element.textContent)));assert.ok(correction.asElement(),'invalid disabled save has a focusable correction action');await correction.asElement().click();await page.waitForFunction(()=>document.activeElement?.id==='f_email');assert.equal((await allWrites()).length,0)
 await set('#f_email','nina.corrected@example.com');await page.waitForFunction(()=>![...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='Save Career Profile')?.disabled);await save();await page.waitForFunction(()=>location.pathname==='/dashboard');checks.push({check:'invalid supplied value disabled save, focusable correction, local repair and save'})
 for(const name of ['retry-import','save-conflict','refetch-failure']){
  await state(name);await go();await set('#f_full_name','Nina Failure Draft');await save()
  const expected=name==='retry-import'?'Temporary save failure':name==='save-conflict'?'Fictional stale profile conflict':'saved'
  await page.waitForFunction(text=>document.body.innerText.toLowerCase().includes(text.toLowerCase()),{},expected)
  assert.equal(new URL(page.url()).pathname,'/profile/review',name+' never claims ordinary success')
  if(name!=='refetch-failure')assert.equal(await page.$eval('#f_full_name',input=>input.value),'Nina Failure Draft',name+' retains corrections')
  if(name==='retry-import'){await click('Save Career Profile');await page.waitForFunction(()=>location.pathname==='/dashboard');assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,2,'failed save retries same explicit request')}
  checks.push({check:'truthful '+name})
 }
 await state('cleanup-failure');await go();await save();await page.waitForFunction(()=>/saved/i.test(document.body.innerText)&&/reading|cleanup/i.test(document.body.innerText));assert.equal((await(await fetch(origin+'/__profile')).json()).full_name,'Nina Sample','cleanup failure does not erase successful profile save');assert.ok(await page.evaluate(()=>/could not|failed|again|remain/i.test(document.body.innerText)),'cleanup failure remains visible and actionable');checks.push({check:'post-save pending-reading cleanup failure is honest and factual save retained'})
 await state('new-import');await go('/profile/review?blockReviewStorage=1');await page.waitForFunction(()=>/keep this tab open/i.test(document.body.textContent));await set('#f_full_name','Nina Storage Unavailable');assert.equal((await allWrites()).length,0,'blocked checkpoint storage never causes auto-save');await save();await page.waitForFunction(()=>location.pathname==='/dashboard');checks.push({check:'blocked session recovery warns honestly and explicit save still works'})
 await state('existing-import');await page.goto(origin+'/profile/review',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>[...document.querySelectorAll('button span')].some(span=>span.textContent.trim()==='Compare with my profile'));await page.evaluate(()=>[...document.querySelectorAll('button span')].find(span=>span.textContent.trim()==='Compare with my profile').closest('button').click());await page.waitForSelector('[data-profile-review-v4]');await page.waitForSelector('#f_full_name')
 assert.equal(await page.$eval('#f_full_name',input=>input.value),'Nina Sample','Add keeps saved scalar facts')
 assert.match(await page.$eval('#v4-proposed-updates details[open]',el=>el.innerText), /Saved: Nina Sample[\s\S]*From resume: Nina From New Resume/,'comparison shows saved and incoming values immediately')
 assert.equal(await page.$$eval('#v4-proposed-updates input[type=checkbox]:checked', els=>els.length),0,'no replacement is selected by default')
 await page.evaluate(()=>document.querySelectorAll('input[name="v4-import-mode"]')[0].click())
 const chooseName=async()=>{const handle=await page.waitForFunction(()=>[...document.querySelectorAll('#v4-proposed-updates label')].find(label=>label.textContent.includes('Use resume value for Full name'))?.querySelector('input:enabled'));assert.ok(handle.asElement());await clickHandle(handle.asElement());await handle.dispose()}
 assert.ok(await page.evaluate(()=>[...document.querySelectorAll('#v4-proposed-updates input[type=checkbox]')].every(input=>input.disabled)),'Add cannot overwrite saved fields')
 await page.evaluate(()=>document.querySelectorAll('input[name="v4-import-mode"]')[1].click());await chooseName();await page.waitForFunction(()=>document.querySelector('#f_full_name')?.value==='Nina From New Resume')
 await page.evaluate(()=>document.querySelectorAll('input[name="v4-import-mode"]')[0].click());await page.waitForFunction(()=>document.querySelector('#f_full_name')?.value==='Nina Sample')
 await page.evaluate(()=>document.querySelectorAll('input[name="v4-import-mode"]')[1].click());await chooseName();await click('Keep saved role');await section('Work');await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
 assert.equal((await allWrites()).length,0,'explicit mode/update/ambiguity choices remain unsaved')
 await page.reload({waitUntil:'domcontentloaded'});await click('Continue unsaved review');await page.waitForSelector('[data-profile-review-v4]');await section('Personal');await page.waitForFunction(()=>document.querySelector('#f_full_name')?.value==='Nina From New Resume')
 assert.equal(await page.$eval('#v4-profile-confirm',input=>input.checked),false);assert.equal(await page.evaluate(()=>document.querySelectorAll('input[name="v4-import-mode"]')[1].checked),true,'restored explicit update mode')
 assert.ok(await page.evaluate(()=>document.body.textContent.includes('Saved role kept; incoming entry not added.')),'restored ambiguity choice')
 await set('#f_current_location','Manually corrected location');await page.evaluate(()=>document.querySelectorAll('input[name="v4-import-mode"]')[0].click());await page.waitForFunction(()=>document.querySelector('#f_full_name')?.value==='Nina Sample');assert.equal(await page.$eval('#f_current_location',input=>input.value),'Manually corrected location','switching Add only clears staged overwrite facts, preserving unrelated manual correction')
 checks.push({check:'existing profile Add/update isolation, explicit repeated-role choice, reload mode/choices and manual-edit preservation'})
 await state('incomplete-import');await go();await save();await page.waitForFunction(()=>location.pathname==='/dashboard');const incomplete=(await allWrites()).find(write=>write.path==='/api/profile').body;assert.equal(incomplete.full_name,'');assert.equal(incomplete.email,'');assert.ok(!incomplete.work_experience[0].start_date);assert.equal(incomplete.work_experience[0].end_date_unconfirmed,true,'saving an incomplete timeline cannot invent current employment');checks.push({check:'incomplete permitted facts save explicitly without inventing dates/current status'})
 await state('linkedin-import');await go();await save();await page.waitForFunction(()=>location.pathname==='/dashboard');assert.equal((await allWrites()).find(write=>write.path==='/api/profile').body.linkedin_url,'javascript:alert(1)');assert.equal(await page.$$eval('a[href^="javascript:"],a[href^="data:"]',links=>links.length),0,'optional advisory never becomes executable markup');checks.push({check:'optional LinkedIn advisory remains supplied text and does not block save'})
 await state('manual');await page.goto(origin+'/profile/import',{waitUntil:'domcontentloaded'});await page.waitForSelector('[data-resume-import]');await click('Type it myself');await page.waitForSelector('[data-profile-review-v4]');assert.equal(new URL(page.url()).pathname,'/profile/review');await page.waitForSelector('#f_full_name',{visible:true});await set('#f_full_name','Nina Manual Entry');assert.equal((await allWrites()).filter(write=>write.path==='/api/profile').length,0,'manual entry never writes before final save');await save();await page.waitForFunction(()=>location.pathname==='/dashboard');checks.push({check:'manual starts in the same inline editor and saves straight to Home'})
 assert.deepEqual(errors,[],'no application runtime errors');assert.deepEqual(external,[],'no external requests')
 writeFileSync(output+'/results.json',JSON.stringify({checks,errors,external,limitations:['Synthetic APIs verify browser orchestration; real Postgres atomic behavior is covered separately.','No real assistive-technology audit, physical virtual-keyboard test or production-authenticated operation.']},null,2))
 console.log('PASS V4 real profile page: '+checks.length+' responsive/functional checks; canonical inline editing, source/focus/no-write, single acknowledgement, precision payload/refetch/recovery/errors with synthetic APIs only')
}catch(error){console.error('Runtime errors:',errors);if(pageForDebug){console.error('Page text:',await pageForDebug.evaluate(()=>document.body.innerText).catch(()=>''));await pageForDebug.screenshot({path:output+'/failure.png',fullPage:false}).catch(()=>{})}throw error}finally{if(browser)await browser.close();if(server){server.closeAllConnections();await new Promise(yes=>server.close(yes))}rmSync(dir,{recursive:true,force:true})}
