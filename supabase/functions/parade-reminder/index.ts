// Server-only worker. No keys or attendee names are returned to the caller.
// Deploy with JWT verification disabled ONLY with a strong PARADE_CRON_SECRET configured.
const PARADES = [['t-ven','’t Ven'],['velden','Velden'],['blerick','Blerick'],['venlo','Venlo'],['someren','Someren']] as const;
const LINK = 'https://stina80.github.io/bouwlijst/#optochten';
const THREE_DAYS = 72 * 60 * 60 * 1000;
type Member = {id:string;name:string};
type Answer = {member_id:string;parade_id:string;attending:boolean};
type Config = {email:string;next_due_at:string;last_checked_at:string|null;last_sent_at:string|null;claim_token:string};

function json(status:number, data:Record<string,unknown>) {
  return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
}

function secretEqual(a:string,b:string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0; for (let i=0;i<a.length;i++) diff |= a.charCodeAt(i)^b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async req => {
  if (req.method !== 'POST') return json(405,{error:'method not allowed'});
  const secret=Deno.env.get('PARADE_CRON_SECRET') || '';
  if (secret.length < 32 || !secretEqual(req.headers.get('x-cron-secret') || '',secret)) return json(403,{error:'forbidden'});
  const project=Deno.env.get('SUPABASE_URL'), serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!project || !serviceKey) return json(503,{error:'database configuration missing'});
  const base = project.replace(/\/$/,'')+'/rest/v1/';
  const headers = {'apikey':serviceKey,'authorization':'Bearer '+serviceKey,'content-type':'application/json','prefer':'return=representation'};
  async function rest<T>(table:string, params:Record<string,string>, patch?:Record<string,unknown>):Promise<T[]> {
    const res=await fetch(base+table+'?'+new URLSearchParams(params),{
      method:patch?'PATCH':'GET',headers,body:patch?JSON.stringify(patch):undefined,signal:AbortSignal.timeout(20000)
    });
    if (!res.ok) throw new Error('database request failed');
    const rows=await res.json(); if (!Array.isArray(rows)) throw new Error('unexpected database response');
    return rows as T[];
  }
  async function all<T>(table:string, select:string, order:string) {
    const items:T[]=[];
    for(let offset=0;;offset+=500) {
      const rows=await rest<T>(table,{select,order,limit:'500',offset:String(offset)});
      items.push(...rows); if(rows.length<500) return items;
    }
  }
  // Single atomic conditional write prevents overlapping invocations from both sending the same report.
  const now = new Date(), token = crypto.randomUUID();
  let job:Config|undefined;
  try {
    [job] = await rest<Config>('parade_reminder_config', {
      id:'eq.1',email:'not.is.null',next_due_at:'lte.'+now.toISOString(),
      or:'(lease_until.is.null,lease_until.lt.'+now.toISOString()+')',
      select:'email,next_due_at,last_checked_at,last_sent_at,claim_token'
    },{claim_token:token,lease_until:new Date(now.getTime()+10*60*1000).toISOString()});
    if (!job) return json(200,{status:'not_due_or_disabled'});

    const [members, answers] = await Promise.all([
      all<Member>('members','id,name','id.asc'),
      all<Answer>('parade_answers','member_id,parade_id,attending','member_id.asc,parade_id.asc')
    ]);
    // Always begin with the whole roster, not answers; members with zero responses are included.
    const answered = new Set(answers.filter(a => a.attending === true || a.attending === false).map(a => `${a.member_id}:${a.parade_id}`));
    const pending=members.map(m=>({name:m.name,missing:PARADES.filter(([id])=>!answered.has(`${m.id}:${id}`)).map(([,label])=>label)})).filter(x=>x.missing.length).sort((a,b)=>a.name.localeCompare(b.name,'nl'));

    // Recheck that the recipient has not been changed or disabled while collecting the report.
    const [latest] = await rest<Config>('parade_reminder_config',{id:'eq.1',claim_token:'eq.'+token,select:'email,next_due_at,claim_token'});
    if (!latest || latest.email !== job.email) {
      await rest('parade_reminder_config',{id:'eq.1',claim_token:'eq.'+token},{claim_token:null,lease_until:null});
      return json(200,{status:'recipient_changed'});
    }

    if (pending.length) {
      const apiKey=Deno.env.get('RESEND_API_KEY'), from=Deno.env.get('PARADE_MAIL_FROM');
      if(!apiKey||!from) throw new Error('mail service not configured');
      const text=['Deze gebruikers hebben nog niet alle vijf optochten ingevuld:','',...pending.map(x=>`- ${x.name}: ${x.missing.join(', ')}`),'',`Nog ${pending.length} ${pending.length===1?'persoon':'personen'} met open antwoorden.`,`Bouwlijst: ${LINK}`].join('\n');
      const send=await fetch('https://api.resend.com/emails',{
        method:'POST',headers:{authorization:'Bearer '+apiKey,'content-type':'application/json','Idempotency-Key':'parade-reminder-'+job.next_due_at},
        body:JSON.stringify({from,to:[job.email],subject:'Boeit Neet – ontbrekende opgaven optochten',text}),signal:AbortSignal.timeout(20000)
      });
      if(!send.ok) throw new Error('mail delivery failed');
    }
    const finished=new Date();
    const update:Record<string,unknown>={claim_token:null,lease_until:null,last_error:null,last_checked_at:finished.toISOString(),next_due_at:new Date(finished.getTime()+THREE_DAYS).toISOString()};
    if(pending.length) update.last_sent_at=finished.toISOString();
    const saved=await rest('parade_reminder_config',{id:'eq.1',claim_token:'eq.'+token},update);
    if(saved.length!==1) throw new Error('status update failed');
    return json(200,{status:pending.length?'sent':'everyone_complete',pending:pending.length});
  } catch(error) {
    // Do not expose credentials, names, the actual recipient or provider error bodies.
    const message=error instanceof Error&&error.message==='mail service not configured'?'Maildienst nog niet geconfigureerd.':'Herinneringscontrole mislukt; wordt opnieuw geprobeerd.';
    if(job) try { await rest('parade_reminder_config',{id:'eq.1',claim_token:'eq.'+token},{claim_token:null,lease_until:null,last_error:message}); } catch (_) { /* lease expires automatically */ }
    return json(502,{error:message});
  }
});
