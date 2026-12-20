/* Attendance is independent of the construction-task roles. Missing row = unanswered. */
(() => {
  'use strict';
  const PARADES = [
    ['t-ven', '’t Ven'], ['velden', 'Velden'], ['blerick', 'Blerick'], ['venlo', 'Venlo'], ['someren', 'Someren']
  ];
  const labels = Object.fromEntries(PARADES);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const root = document.querySelector('#parades');
  const shortcut = document.querySelector('#parade-link');
  const adminShortcut = document.querySelector('#parade-admin-link');
  const adminDialog = document.querySelector('#parade-admin-dialog');
  const adminRoot = document.querySelector('#parade-admin-content');
  const adminClose = document.querySelector('#parade-admin-close');
  const tasksTitle = document.querySelector('#parade-tasks-title');
  const configFields = 'email,last_checked_at,last_sent_at,next_due_at,last_error';
  let api, getMe, getMembers, getAdmin, notify, key = '', opened = false, available = false;
  let answers = new Map(), config = null, configError = false, loading = false, ready = false, failed = false;
  let saving = '', emailSaving = false, emailDraft = '', emailDirty = false, generation = 0;
  const lookup = (member, parade) => answers.get(member + ':' + parade);
  const own = () => getAdmin ? getAdmin() : getMe?.()?.role === 'owner';
  const missingParades = member => PARADES.filter(([id]) => lookup(member, id) !== true && lookup(member, id) !== false).map(([,label]) => label);
  const missing = member => missingParades(member).length;
  const status = v => v === true ? 'Ja' : v === false ? 'Nee' : 'Open';
  const stateClass = v => v === true ? 'yes' : v === false ? 'no' : 'unanswered';
  const formatTime = v => v ? new Date(v).toLocaleString('nl-NL', {dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Amsterdam'}) : 'Nog niet';

  function configure(o) {
    api = o.client; getMe = o.getMe; getMembers = o.getMembers; getAdmin = o.isAdmin; notify = o.notify;
    key = ''; opened = false; generation++; loading = false; ready = false;
    hideAdmin();
  }

  function hideAdmin() {
    adminShortcut.hidden = true;
    if (adminDialog.open) adminDialog.close();
    adminRoot.innerHTML = '';
  }

  function sync(opts) {
    if (!api || !getMe()) return;
    available = opts.available;
    const nowOpen = available && opts.visible;
    const identity = getMe().id + ':' + getMe().role + ':' + own();
    const changed = key !== identity;
    if (changed) {
      key = identity; generation++; loading = false; ready = false; failed = false;
      answers = new Map(); config = null; configError = false; emailDraft = ''; emailDirty = false;
    }
    const justOpened = nowOpen && !opened;
    opened = nowOpen;
    root.hidden = !opened; tasksTitle.hidden = !opened;
    shortcut.hidden = !available;
    if (available && own()) adminShortcut.hidden = false;
    else hideAdmin();
    draw();
    if (available && (changed || justOpened)) refresh();
  }

  async function allAnswers() {
    const rows = [];
    // Supabase's default response cap is 1000 rows. Page explicitly for larger clubs.
    for (let start = 0; ; start += 500) {
      let q = api.from('parade_answers').select('member_id,parade_id,attending');
      if (!own()) q = q.eq('member_id', getMe().id);
      const {data, error} = await q.order('member_id').order('parade_id').range(start, start + 499);
      if (error || !Array.isArray(data)) throw new Error('answers unavailable');
      rows.push(...data);
      if (data.length < 500) return rows;
    }
  }

  async function refresh() {
    if (!api || !getMe() || !available || loading || saving || emailSaving) return;
    const ticket = ++generation;
    loading = true; failed = false; draw();
    try {
      const rows = await allAnswers();
      if (ticket !== generation) return;
      answers = new Map(rows.map(r => [r.member_id + ':' + r.parade_id, r.attending]));
      ready = true;
      if (own()) {
        try {
          const result = await api.from('parade_reminder_config').select(configFields).eq('id', 1).single();
          if (ticket !== generation) return;
          if (result.error || !result.data) throw new Error('config unavailable');
          config = result.data; configError = false;
          if (!emailDirty) emailDraft = config.email || '';
        } catch (_) { if (ticket === generation) configError = true; }
      }
    } catch (_) {
      if (ticket === generation) { ready = false; failed = true; }
    } finally {
      if (ticket === generation) { loading = false; draw(); }
    }
  }

  function draw() {
    const me = getMe?.(); if (!me || !available) return;
    const count = ready ? missing(me.id) : null;
    shortcut.textContent = count === null ? 'Optochten' : count ? `Optochten · ${count} open` : 'Optochten · compleet';
    shortcut.classList.toggle('parade-incomplete', count !== null && count > 0);
    if (opened) drawPersonal(me,count);
    if (adminDialog.open && own()) drawAdmin();
  }

  function drawPersonal(me,count) {
    const active = document.activeElement;
    const focusKey = active?.dataset?.parade ? [active.dataset.parade, active.dataset.answer] : null;
    if (!ready) {
      root.innerHTML = `<h3>Mijn optochten</h3><p role="status"${failed ? ' class="parade-error"' : ''}>${failed ? 'Aanwezigheid kon niet worden opgehaald. Controleer de verbinding en probeer opnieuw.' : 'Aanwezigheid wordt opgehaald…'}</p>${failed ? '<button type="button" class="btn sec" data-refresh>Opnieuw proberen</button>' : ''}`;
      return;
    }
    const mine = PARADES.map(([id,label]) => {
      const value = lookup(me.id, id);
      return `<div class="parade-choice"><div><strong>${esc(label)}</strong><small class="${value === undefined ? 'pending' : ''}">${value === undefined ? 'Nog niet ingevuld' : value ? 'Je doet mee' : 'Je doet niet mee'}</small></div><div class="parade-buttons" role="group" aria-label="Deelname ${esc(label)}"><button class="parade-answer" type="button" data-parade="${id}" data-answer="true" aria-pressed="${value === true}" ${saving || loading ? 'disabled' : ''}>Ja</button><button class="parade-answer" type="button" data-parade="${id}" data-answer="false" aria-pressed="${value === false}" ${saving || loading ? 'disabled' : ''}>Nee</button></div></div>`;
    }).join('');
    root.innerHTML = `<h3>Mijn optochten</h3><p class="small">Geef voor alle vijf optochten aan of je meedoet. Elke keuze wordt direct opgeslagen en je kunt die later wijzigen.</p><p class="parade-summary${count === 0 ? ' complete' : ''}" role="status">${count === 0 ? '✓ Alle 5 optochten ingevuld' : `${5-count}/5 ingevuld · nog ${count} ${count === 1 ? 'antwoord' : 'antwoorden'}`}</p>${mine}`;
    if (focusKey) {
      const target = [...root.querySelectorAll('[data-parade]')].find(x => x.dataset.parade === focusKey[0] && x.dataset.answer === focusKey[1]);
      if (target && !target.disabled) target.focus({preventScroll:true});
    }
  }

  function drawAdmin() {
    if (!own() || !adminDialog.open) return;
    const active = document.activeElement;
    const inputFocused = active?.id === 'parade-email';
    const selection = inputFocused ? [active.selectionStart, active.selectionEnd] : null;
    if (!ready) {
      adminRoot.innerHTML = `<p role="status"${failed ? ' class="parade-error"' : ''}>${failed ? 'Deelname kon niet worden opgehaald. Probeer opnieuw.' : 'Deelname wordt opgehaald…'}</p>${failed ? '<button type="button" class="btn sec" data-refresh>Opnieuw proberen</button>' : ''}`;
      return;
    }
    adminRoot.innerHTML = adminHtml();
    if (inputFocused) {
      const input = adminRoot.querySelector('#parade-email');
      if (input && !input.disabled) { input.focus({preventScroll:true}); try { input.setSelectionRange(...selection); } catch (_) {} }
    }
  }

  function adminHtml() {
    const roster = [...(getMembers() || [])].sort((a,b) => a.name.localeCompare(b.name,'nl'));
    if (!roster.some(m => m.id === getMe().id)) return '<div class="parade-admin"><h3>Overzicht deelname</h3><p class="parade-error">Gebruikerslijst niet beschikbaar. Ververs de pagina.</p></div>';
    const complete = roster.filter(m => missing(m.id) === 0).length;
    const dataRows = roster.map(m => `<tr><th scope="row">${esc(m.name)}</th>${PARADES.map(([id]) => { const v = lookup(m.id,id); return `<td><span class="parade-status ${stateClass(v)}">${status(v)}</span></td>`; }).join('')}<td>${5-missing(m.id)}/5</td></tr>`).join('');
    const totals = (label, pred) => `<tr><th scope="row">${label}</th>${PARADES.map(([id]) => `<td>${roster.filter(m => pred(lookup(m.id,id))).length}</td>`).join('')}<td></td></tr>`;
    return `<div class="parade-admin"><div class="parade-admin-head"><h3>Overzicht deelname</h3><button type="button" class="btn sec" data-refresh ${loading || saving ? 'disabled' : ''}>Verversen</button></div><p><b>${complete} van ${roster.length}</b> gebruikers hebben alles ingevuld. ${roster.length-complete} moeten nog reageren.</p><div class="parade-scroll" tabindex="0" aria-label="Deelnemersoverzicht, horizontaal scrollbaar"><table class="parade-table"><thead><tr><th scope="col">Persoon</th>${PARADES.map(([,label]) => `<th scope="col">${esc(label)}</th>`).join('')}<th scope="col">Ingevuld</th></tr></thead><tbody>${dataRows}</tbody><tfoot>${totals('Ja',v=>v===true)}${totals('Nee',v=>v===false)}${totals('Open',v=>v!==true&&v!==false)}</tfoot></table></div>${remindersHtml(roster)}${configError ? '<p class="parade-error">E-mailinstellingen niet beschikbaar. Probeer te verversen.</p>' : config ? emailForm() : ''}</div>`;
  }

  function remindersHtml(roster) {
    const pending = roster.map(m => ({member:m,parades:missingParades(m.id)})).filter(r => r.parades.length);
    if (loading) return '<section class="parade-reminders"><h3>WhatsApp-herinneringen</h3><p role="status">Actuele antwoorden worden gecontroleerd…</p></section>';
    if (!pending.length) return '<section class="parade-reminders"><h3>WhatsApp-herinneringen</h3><p class="parade-summary complete">Iedereen heeft alles ingevuld.</p></section>';
    const rows = pending.map(({member,parades}) => {
      const text = `Hoi ${member.name}! Wil je nog even Ja of Nee invullen voor de volgende optochten: ${parades.join(', ')}?\n\nhttps://stina80.github.io/bouwlijst/#optochten\n\nAlvast bedankt! Boeit Neet`;
      const href = `https://wa.me/?text=${encodeURIComponent(text)}`;
      return `<li class="parade-reminder-row"><div><strong>${esc(member.name)}</strong><small>${parades.length} open: ${esc(parades.join(', '))}</small></div><a class="parade-whatsapp" href="${esc(href)}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp-herinnering voor ${esc(member.name)}">WhatsApp</a></li>`;
    }).join('');
    return `<section class="parade-reminders"><div class="parade-admin-head"><h3>WhatsApp-herinneringen</h3></div><p class="small">Alleen mensen met open antwoorden. Tik op WhatsApp, selecteer het genoemde contact en druk op verzenden. Geen automatische berichten of betaalde dienst.</p><ul class="parade-reminder-list">${rows}</ul></section>`;
  }

  function emailForm() {
    return `<form class="parade-mail" id="parade-mail"><h3>Herinneringsmail</h3><label for="parade-email">Ontvanger (leeg = uit)</label><input id="parade-email" type="email" maxlength="254" placeholder="Naam@voorbeeld.nl" value="${esc(emailDraft)}" ${emailSaving ? 'disabled' : ''}><button type="submit" class="btn" ${emailSaving || loading ? 'disabled' : ''}>${emailSaving ? 'Opslaan…' : 'E-mailadres opslaan'}</button><small>Elke 3 dagen een lijst van mensen met open antwoorden. Geen mail als iedereen alles heeft ingevuld. De maildienst moet eenmalig worden geactiveerd.</small><small>Laatst gecontroleerd: ${esc(formatTime(config.last_checked_at))}<br>Laatst verzonden: ${esc(formatTime(config.last_sent_at))}</small>${config.last_error ? `<p class="parade-error">${esc(config.last_error)}</p>` : ''}</form>`;
  }

  root.addEventListener('click', async event => {
    const button = event.target.closest('button'); if (!button) return;
    if (button.hasAttribute('data-refresh')) { refresh(); return; }
    const id = button.dataset.parade;
    const raw = button.dataset.answer;
    if (!Object.hasOwn(labels,id) || !['true','false'].includes(raw) || !getMe?.() || !ready || loading || saving) return;
    const who = getMe().id, value = raw === 'true';
    if (lookup(who,id) === value) return;
    saving = id; draw();
    try {
      const {data,error} = await api.from('parade_answers').upsert({member_id:who,parade_id:id,attending:value},{onConflict:'member_id,parade_id'}).select('member_id,parade_id,attending').single();
      if (error || !data || data.member_id !== who || data.parade_id !== id || data.attending !== value) throw new Error('save failed');
      if (getMe()?.id === who) answers.set(who+':'+id,value);
      notify(`${labels[id]}: ${status(value)} opgeslagen`);
    } catch (_) { notify('Antwoord niet opgeslagen. Probeer opnieuw.'); }
    finally { saving = ''; draw(); }
  });

  adminShortcut.addEventListener('click', () => {
    if (!getMe?.() || !available || !own() || adminDialog.open) return;
    adminDialog.showModal(); drawAdmin(); refresh();
  });
  adminClose.addEventListener('click', () => { if (adminDialog.open) adminDialog.close(); });
  adminDialog.addEventListener('click', e => { if (e.target === adminDialog) adminDialog.close(); });
  adminDialog.addEventListener('close', () => { adminRoot.innerHTML = ''; });
  adminRoot.addEventListener('click', e => { if (own() && e.target.closest('button[data-refresh]')) refresh(); });
  adminRoot.addEventListener('input', e => { if (own() && e.target.id === 'parade-email') { emailDraft = e.target.value; emailDirty = true; } });
  adminRoot.addEventListener('submit', async e => {
    if (e.target.id !== 'parade-mail') return;
    e.preventDefault();
    if (!own() || !config || emailSaving || loading) return;
    const email = emailDraft.trim() || null;
    emailSaving = true; draw();
    try {
      const {data,error} = await api.from('parade_reminder_config').update({email}).eq('id',1).select(configFields).single();
      if (error || !data || data.email !== email) throw new Error('save failed');
      config = data; emailDraft = data.email || ''; emailDirty = false;
      notify(email ? 'E-mailadres opgeslagen' : 'Herinneringsmail uitgezet');
    } catch (_) { notify('E-mailadres niet opgeslagen. Probeer opnieuw.'); }
    finally { emailSaving = false; draw(); }
  });

  window.BouwParades = {configure,sync,refresh,hideAdmin};
})();
