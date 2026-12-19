// Local mock-based test of the Edge Function. Run: node tests/parade-reminder.cjs (Node 24+).
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const env={PARADE_CRON_SECRET:'x'.repeat(32),SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'test-only',RESEND_API_KEY:'test-only',PARADE_MAIL_FROM:'noreply@example.test'};
let handler, cfg, members, answers, sent;
global.Deno={env:{get:k=>env[k]},serve:f=>{handler=f}};
global.fetch=async (target,opts)=>{
  const url=new URL(target);
  if(url.hostname==='api.resend.com') { sent.push(JSON.parse(opts.body));return Response.json({id:'mock'}); }
  const table=url.pathname.split('/').pop();
  if(table==='members')return Response.json(members);
  if(table==='parade_answers')return Response.json(answers);
  if(table==='parade_reminder_config'){
    if(opts.method==='PATCH'){
      const patch=JSON.parse(opts.body);
      if(patch.claim_token&&(!cfg.email||Date.parse(cfg.next_due_at)>Date.now()||cfg.claim_token))return Response.json([]);
      Object.assign(cfg,patch);return Response.json([{...cfg}]);
    }
    return Response.json([{...cfg}]);
  }
  throw Error('unexpected endpoint');
};
function reset(email='planning@example.test') {
  cfg={email,next_due_at:'2026-01-01T00:00:00Z',claim_token:null,last_sent_at:null,last_checked_at:null};
  members=[{id:'one',name:'Compleet'},{id:'two',name:'Nieuw lid'}];
  answers=['t-ven','velden','blerick','venlo','someren'].map(parade_id=>({member_id:'one',parade_id,attending:false}));
  sent=[];
}
const run=secret=>handler(new Request('https://example.invalid',{method:'POST',headers:{'x-cron-secret':secret}}));
(async()=>{
  await import(pathToFileURL(path.join(__dirname,'../supabase/functions/parade-reminder/index.ts')).href);
  reset();assert.equal((await run('wrong')).status,403);assert.equal(sent.length,0);
  let res=await run(env.PARADE_CRON_SECRET);assert.equal(res.status,200);assert.equal((await res.json()).status,'sent');
  assert.equal(sent.length,1);assert.match(sent[0].text,/Nieuw lid: ’t Ven, Velden, Blerick, Venlo, Someren/);assert.doesNotMatch(sent[0].text,/Compleet/);
  assert.ok(Date.parse(cfg.next_due_at)-Date.parse(cfg.last_checked_at)===72*60*60*1000);
  assert.equal((await (await run(env.PARADE_CRON_SECRET)).json()).status,'not_due_or_disabled');assert.equal(sent.length,1);
  reset(); members=[members[0]];res=await run(env.PARADE_CRON_SECRET);assert.equal((await res.json()).status,'everyone_complete');assert.equal(sent.length,0);
  reset(null);res=await run(env.PARADE_CRON_SECRET);assert.equal((await res.json()).status,'not_due_or_disabled');assert.equal(sent.length,0);
  console.log('PASS: authorised only, all explicit No is complete, new member appears in mail, no resend within 72h, no mail if complete or disabled');
})().catch(e=>{console.error(e);process.exitCode=1});
