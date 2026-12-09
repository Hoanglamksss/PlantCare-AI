import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const { chromium } = require('playwright');
const out = process.env.PLANTCARE_UI_OUTPUT ? pathToFileURL(resolve(process.env.PLANTCARE_UI_OUTPUT) + '/') : new URL('../frontend/node_modules/.cache/ui-report/', import.meta.url);
const base = new URL(process.env.PLANTCARE_UI_BASE || 'http://127.0.0.1:5174/');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw new Error('Use a local preview with synthetic fixtures only.');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'garden@example.test', role: 'user', emailVerifiedAt: '2026-12-01T00:00:00Z' };
const species = [['basil','Húng quế'],['tomato','Cà chua'],['mint','Bạc hà'],['cucumber','Dưa leo'],['chili','Ớt']];
const plants = species.map(([code,name], i) => ({id:`22222222-2222-4222-8222-${String(i+1).padStart(12,'0')}`,speciesCode:code,speciesName:name,nickname:name,location:'Ban công',plantedOn:'2026-11-01',note:null,archivedAt:null}));
const date = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
const tasks = [3,1,2,0,3,2,1].flatMap((count,day)=>Array.from({length:count},(_,i)=>{
  const taskDate=new Date(date+'T12:00:00Z');taskDate.setUTCDate(taskDate.getUTCDate()+day);
  return {id:`task-${day}-${i}`,date:taskDate.toISOString().slice(0,10),time:['07:00','14:30','18:00'][i],title:['Tưới nước','Bón phân','Quan sát'][i],activity:['watering','fertilizing','observation'][i],nickname:plants[i].nickname,note:'Chăm cây trong ngày',status:'pending'};
}));
const profile={email:user.email,displayName:'Vườn thử Linh',phone:null,avatarUrl:null};
const fakeUser={id:user.id,aud:'authenticated',role:'authenticated',email:user.email,email_confirmed_at:user.emailVerifiedAt,app_metadata:{provider:'email'},user_metadata:{},created_at:user.emailVerifiedAt};
const token=`${Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')}.${Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600,aud:'authenticated',role:'authenticated'})).toString('base64url')}.fixture-only`;
const session={access_token:token,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'fixture-only',user:fakeUser};
const results=[], errors=[];
try {
for (const member of [false,true]) {
  const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:'light',reducedMotion:'reduce'});
  await context.route('**/*', async route=>{
    const url=new URL(route.request().url());
    let body;
    if(url.pathname.startsWith('/auth/v1/')) body=url.pathname.endsWith('/user')?fakeUser:session;
    else if(url.pathname.startsWith('/rest/v1/')) body=[];
    else if(url.pathname.startsWith('/api/v1/')) {
      const p=url.pathname.slice(7);
      if(p==='/auth/me') body={user};
      else if(p==='/profile') body=profile;
      else if(p==='/profile/stats') body={plants:5,diagnoses:0,journalEntries:0};
      else if(p==='/species') body={items:species.map(([code,name])=>({code,name}))};
      else if(p==='/plants') body={items:url.searchParams.get('archived')==='true'?[]:plants,nextCursor:null};
      else if(/^\/plants\/[^/]+$/.test(p)) body=plants.find(x=>p.endsWith(x.id))??plants[0];
      else if(p==='/tasks') body={items:tasks};
      else if(p==='/notifications') body={items:[],nextCursor:null,unreadCount:0};
      else if(p==='/profile/preferences') body={emailReminders:false};
      else body={items:[],nextCursor:null};
    } else if(url.origin!==base.origin) body={};
    if(body!==undefined) await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
    else await route.continue();
  });
  await context.addInitScript(({member,session})=>{localStorage.setItem('plantcare-theme','light');if(member)localStorage.setItem('plantcare-auth',JSON.stringify(session));},{member,session});
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  for(const width of [320,390,768,1024,1280,1440,1920]) {
    await page.setViewportSize({width,height:width===1440?1000:844});
    for(const route of member?['home','garden',`garden?plant=${plants[0].id}`,'schedule','schedule?add=true','scan','chat','community','profile']:['home','login','login?mode=register']) {
      await page.goto(new URL('#'+route,base).href);
      await page.locator('h1').first().waitFor();
      if(member) await page.locator('.app-shell[data-auth="member"]').waitFor();
      await page.evaluate(()=>document.fonts.ready);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      await page.evaluate(()=>Promise.all(document.getAnimations().filter(animation=>animation.effect?.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{}))));
      const dimensions=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,title:document.querySelector('h1')?.textContent,dialogs:document.querySelectorAll('dialog[open]').length}));
      results.push({member,route,...dimensions,pass:dimensions.scrollWidth<=width});
      if(member && route==='chat' && width<=896) {
        const fit=await page.evaluate(()=>document.querySelector('.pc-chat-form').getBoundingClientRect().bottom<=document.querySelector('.app-navigation').getBoundingClientRect().top);
        results.push({interaction:'mobile-chat-composer',width,pass:fit});
      }
      if([390,1440].includes(width) && (member?['home','garden','schedule','chat'].includes(route):['home','login'].includes(route))) await page.screenshot({path:fileURLToPath(new URL(`${member?'member':'guest'}-${route}-${width}.png`,out))});
    }
  }
  if(member) {
    await page.setViewportSize({width:390,height:480});
    await page.goto(new URL('#chat',base).href);
    await page.locator('.pc-chat-form').waitFor();
    const compactFit=await page.evaluate(()=>document.querySelector('.pc-chat-form').getBoundingClientRect().bottom<=document.querySelector('.app-navigation').getBoundingClientRect().top);
    results.push({interaction:'chat-compact-viewport',width:390,height:480,pass:compactFit});
    await page.setViewportSize({width:1440,height:1000});
    await page.goto(new URL('#home',base).href);
    await page.getByRole('link',{name:'Mở lịch chăm sóc',exact:true}).click();
    await page.locator('.schedule-page').waitFor();
    results.push({interaction:'desktop-calendar-link',pass:true});
    await page.goto(new URL('#home',base).href);
    await page.getByRole('button',{name:'Hoàn thành Tưới nước',exact:true}).click();
    await page.getByRole('button',{name:'Mở lại Tưới nước',exact:true}).waitFor();
    results.push({interaction:'complete-task',pass:true});
    await page.getByRole('textbox',{name:'Tìm cây của bạn',exact:true}).fill('Húng');
    await page.getByRole('button',{name:'Tìm kiếm',exact:true}).click();
    await page.locator('.garden-plant-card').first().waitFor();
    const count=await page.locator('.garden-plant-card').count();
    results.push({interaction:'header-search',pass:count===1});
    await page.getByRole('button',{name:'Thêm cây',exact:true}).click();
    await page.locator('dialog[open]').waitFor();
    results.push({interaction:'add-plant-dialog',pass:true});
  }
  await context.close();
}
} finally {
await browser.close();
}
const report={results,errors:[...new Set(errors)]};
await writeFile(new URL('results.json',out),JSON.stringify(report,null,2));
console.log(JSON.stringify({checks:results.length,failed:results.filter(x=>!x.pass),errors:report.errors,artifacts:fileURLToPath(out)},null,2));
if(results.some(x=>!x.pass)||errors.length)process.exitCode=1;
