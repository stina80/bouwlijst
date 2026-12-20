// Local smoke test. Run: node tests/parades-ui.cjs (requires Playwright and Chromium).
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');

(async () => {
  const browser = await chromium.launch({headless:true, ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {}),args:['--no-sandbox']});
  try {
    const page=await browser.newPage({viewport:{width:375,height:820}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setContent(`<style>:root{--line:#ddd;--card:#fff;--mut:#555;--mag:#be0b6b}body{font:16px system-ui;margin:16px}*{box-sizing:border-box;min-width:0}[hidden]{display:none!important}</style><button id="parade-link" hidden></button><button id="parade-admin-link" hidden>Admin</button><section id="parades" hidden></section><h3 id="parade-tasks-title" hidden>Organisatietaken</h3><dialog id="parade-admin-dialog"><button id="parade-admin-close">Sluiten</button><div id="parade-admin-content"></div></dialog>`);
    await page.addStyleTag({path:path.join(__dirname,'../parades.css')});
    await page.addScriptTag({path:path.join(__dirname,'../parades.js')});
    await page.evaluate(()=>{
      window.roster=[{id:'a',name:'Eigenaar',role:'owner'},{id:'b',name:'Kijker',role:'viewer'}];
      window.me=roster[0]; window.data=[];
      window.cfg={id:1,email:null,last_checked_at:null,last_sent_at:null,next_due_at:new Date().toISOString(),last_error:null};
      window.notices=[]; window.failWrite=false;
      window.mock={from(table){
        let filter=null, patch=null, upsert=null;
        const q={select(){return q},eq(k,v){filter=[k,v];return q},order(){return q},
          range(start,end){const rows=data.filter(row=>!filter||row[filter[0]]===filter[1]).slice(start,end+1);return Promise.resolve({data:rows,error:null})},
          upsert(v){upsert=v;return q},update(v){patch=v;return q},
          async single(){
            if (window.failWrite&&(upsert||patch)) return {data:null,error:{message:'test error'}};
            if(table==='parade_reminder_config') { if(patch) Object.assign(cfg,patch);return {data:{...cfg},error:null}; }
            if(upsert) { const i=data.findIndex(r=>r.member_id===upsert.member_id&&r.parade_id===upsert.parade_id);if(i<0)data.push(upsert);else data[i]=upsert;return {data:{...upsert},error:null}; }
            return {data:null,error:{message:'unexpected request'}};
          }}; return q;
      }};
      BouwParades.configure({client:mock,getMe:()=>me,getMembers:()=>roster,notify:m=>notices.push(m)});
      BouwParades.sync({visible:true,available:true});
    });
    await page.getByText('0/5 ingevuld · nog 5 antwoorden').waitFor();
    assert.match(await page.locator('#parade-link').innerText(),/5 open/);
    const choose=(id,v)=>page.locator(`[data-parade="${id}"][data-answer="${v}"]`);
    await choose('t-ven','false').click();
    await page.getByText('1/5 ingevuld · nog 4 antwoorden').waitFor();
    assert.equal(await choose('t-ven','false').getAttribute('aria-pressed'),'true');
    await page.evaluate(()=>{window.failWrite=true});
    await choose('velden','true').click();
    await page.waitForFunction(()=>notices.includes('Antwoord niet opgeslagen. Probeer opnieuw.'));
    assert.equal(await choose('velden','true').getAttribute('aria-pressed'),'false');
    assert.match(await page.locator('#parade-link').innerText(),/4 open/);
    await page.evaluate(()=>{window.failWrite=false});
    for(const id of ['velden','blerick','venlo','someren']) await choose(id,'true').click();
    await page.getByText('Alle 5 optochten ingevuld',{exact:false}).waitFor();
    assert.equal(await page.locator('#parades .parade-admin').count(),0);
    await page.getByRole('button',{name:'Admin',exact:true}).click();
    await page.getByText('1 van 2',{exact:true}).waitFor();
    // Add a member without any answers: instantly visible as 0/5 (and every parade Open).
    await page.evaluate(()=>{roster.push({id:'c',name:'Nieuw lid',role:'viewer'});BouwParades.sync({visible:true,available:true})});
    const newRow=page.locator('tr').filter({has:page.getByRole('rowheader',{name:'Nieuw lid'})});
    await newRow.waitFor();
    assert.equal(await newRow.locator('.unanswered').count(),5);
    assert.match(await newRow.innerText(),/0\/5/);
    const reminder = page.getByRole('link',{name:'WhatsApp-herinnering voor Nieuw lid'});
    assert.match(decodeURIComponent(await reminder.getAttribute('href')),/Nieuw lid.*’t Ven, Velden, Blerick, Venlo, Someren/s);
    assert.equal(await page.getByRole('link',{name:'WhatsApp-herinnering voor Eigenaar'}).count(),0);
    await page.locator('#parade-email').fill('planning@example.org');
    await page.getByRole('button',{name:'E-mailadres opslaan'}).click();
    await page.waitForFunction(()=>cfg.email==='planning@example.org');
    assert.equal(await page.locator('#parade-email').inputValue(),'planning@example.org');
    await page.getByRole('button',{name:'Sluiten'}).click();
    // Existing members can change their answer without losing completion.
    await choose('t-ven','true').click();
    await page.waitForFunction(()=>data.find(r=>r.parade_id==='t-ven').attending===true);
    await page.getByText('Alle 5 optochten ingevuld',{exact:false}).waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'table must scroll internally on mobile');
    // Viewer may answer but cannot see administrator data.
    await page.evaluate(()=>{window.me=roster[1];BouwParades.sync({visible:true,available:true})});
    await page.getByText('0/5 ingevuld · nog 5 antwoorden').waitFor();
    assert.equal(await page.locator('.parade-admin').count(),0);
    assert.equal(await page.locator('#parade-admin-link').isVisible(),false);
    await choose('someren','false').click();
    await page.getByText('1/5 ingevuld · nog 4 antwoorden').waitFor();
    assert.equal(await page.evaluate(()=>data.find(r=>r.member_id==='b').attending),false);
    assert.equal(errors.length,0,errors.join('\n'));
    console.log('PASS: missing vs false, automatic new user, failed save, owner view, email config, viewer participation, mobile layout');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
