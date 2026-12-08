// Portale pazienti: il paziente accede con email e password e consulta dieta e scheda pubblicate dal suo professionista.
// Firebase via API REST: Authentication (email/password) e Firestore (documento "pazienti/{uid}", leggibile solo dal paziente).
'use strict';

(() => {
  const CFG = window.PORTALE_CONFIG || {};
  const ID = 'https://identitytoolkit.googleapis.com/v1/accounts:';
  const FS = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(CFG.projectId || '')}/databases/(default)/documents`;
  const LS_SESS = 'portaleSessione', LS_CACHE = 'portaleDati:';
  const $app = document.getElementById('app');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const itDate = iso => { if (!iso) return ''; const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso); return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }); };
  const nl = s => esc(s).replace(/\n/g, '<br>');

  const UI = { view: 'dieta', day: null, wDay: 0, msg: '', err: '', busy: false, open: {}, pov: {}, version: null, versions: null };
  let DATA = null; // { nome, studio, dieta, scheda }

  // ---------------------------------------------------------------- sessione
  const sess = () => { try { return JSON.parse(localStorage.getItem(LS_SESS) || 'null'); } catch (e) { return null; } };
  const setSess = s => { if (s) localStorage.setItem(LS_SESS, JSON.stringify(s)); else localStorage.removeItem(LS_SESS); };
  const ERR = {
    INVALID_LOGIN_CREDENTIALS: 'Email o password non corrette.', INVALID_PASSWORD: 'Email o password non corrette.', EMAIL_NOT_FOUND: 'Email o password non corrette.',
    INVALID_EMAIL: 'Indirizzo email non valido.', USER_DISABLED: 'Account disattivato: contatta il tuo professionista.',
    EXPIRED_OOB_CODE: 'Il link è scaduto: richiedine uno nuovo.', INVALID_OOB_CODE: 'Il link non è valido o è già stato usato: richiedine uno nuovo.',
    WEAK_PASSWORD: 'Password troppo debole.', PASSWORD_DOES_NOT_MEET_REQUIREMENTS: 'La password non rispetta i requisiti richiesti.',
    TOO_MANY_ATTEMPTS_TRY_LATER: 'Troppi tentativi: riprova tra qualche minuto.', PERMISSION_DENIED: 'Accesso non autorizzato.', NOT_FOUND: 'Non ci sono ancora contenuti pubblicati per te.',
  };
  const human = e => { const m = String((e && e.message) || e); return ERR[m.split(' ')[0].split(':')[0]] || m; };
  async function call(url, opt = {}) {
    let res;
    try { res = await fetch(url, opt); } catch (e) { throw new Error('OFFLINE'); }
    const txt = await res.text(), data = txt ? JSON.parse(txt) : {};
    if (!res.ok) throw new Error((data.error && (data.error.message || data.error.status)) || ('HTTP ' + res.status));
    return data;
  }
  const post = (url, body, headers = {}) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

  async function login(email, password) {
    const r = await post(`${ID}signInWithPassword?key=${CFG.apiKey}`, { email, password, returnSecureToken: true });
    setSess({ uid: r.localId, email: r.email, refresh: r.refreshToken, id: r.idToken, exp: Date.now() + (Number(r.expiresIn) - 60) * 1000 });
  }
  async function token() {
    const s = sess();
    if (!s) throw new Error('LOGIN');
    if (s.exp > Date.now()) return s.id;
    const r = await call(`https://securetoken.googleapis.com/v1/token?key=${CFG.apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(s.refresh),
    });
    setSess({ ...s, id: r.id_token, refresh: r.refresh_token, exp: Date.now() + (Number(r.expires_in) - 60) * 1000 });
    return r.id_token;
  }
  const getJSON = async url => call(url, { headers: { Authorization: 'Bearer ' + await token() } });
  const parse = f => { try { return f && f.stringValue ? JSON.parse(f.stringValue) : null; } catch (e) { return null; } };

  // dati: dalla rete, altrimenti l'ultima copia salvata sul telefono
  async function load() {
    const s = sess();
    try {
      const doc = await getJSON(`${FS}/pazienti/${s.uid}`);
      const f = doc.fields || {};
      DATA = { nome: (f.nome || {}).stringValue || '', studio: parse(f.studio) || {}, dieta: parse(f.dieta), scheda: parse(f.scheda), informativa: parse(f.informativa), offline: false };
      // consenso: vale l'ultima registrazione, se è un'accettazione della versione attuale dell'informativa
      if (DATA.informativa) {
        const r = await getJSON(`${FS}/pazienti/${s.uid}/consensi?pageSize=300`);
        const v = x => (x ? x.stringValue ?? x.timestampValue ?? '' : '');
        const list = (r.documents || []).map(d => ({ tipo: v(d.fields.tipo), versione: v(d.fields.versione), firma: v(d.fields.firma), quando: v(d.fields.quando) }));
        // i consensi già scaricati dal professionista sono cancellati: online ne resta solo lo stato (senza nome)
        const stato = parse(f.consensoStato);
        if (stato && stato.quando) list.push({ ...stato, firma: '' });
        list.sort((a, b) => a.quando.localeCompare(b.quando));
        DATA.consenso = list[list.length - 1] || null;
        DATA.needConsent = !(DATA.consenso && DATA.consenso.tipo === 'accettato' && DATA.consenso.versione === DATA.informativa.versione);
      } else {
        // senza informativa non si mostra nulla: il consenso è obbligatorio prima di vedere i contenuti
        DATA.needConsent = true;
      }
      // la copia sul telefono si tiene solo se il consenso è valido
      if (DATA.needConsent) localStorage.removeItem(LS_CACHE + s.uid);
      else try { localStorage.setItem(LS_CACHE + s.uid, JSON.stringify(DATA)); } catch (e) { /* spazio esaurito: si continua senza copia */ }
    } catch (e) {
      const m = String(e.message);
      if (m === 'LOGIN' || /TOKEN|INVALID_REFRESH|USER_NOT_FOUND|USER_DISABLED/.test(m)) { logout(); UI.err = m === 'LOGIN' ? '' : 'Sessione scaduta: accedi di nuovo.'; return; }
      // la copia sul telefono si usa solo senza rete; per altri errori (permessi, ecc.) non si mostra nulla
      const cached = m === 'OFFLINE' && localStorage.getItem(LS_CACHE + s.uid);
      if (cached) { DATA = { ...JSON.parse(cached), offline: true }; return; }
      if (m !== 'OFFLINE') localStorage.removeItem(LS_CACHE + s.uid);
      DATA = { nome: '', studio: {}, dieta: null, scheda: null, offline: m === 'OFFLINE', error: m === 'OFFLINE' ? '' : human(e) };
    }
    if (!DATA.dieta && DATA.scheda) UI.view = 'scheda';
  }
  async function loadVersions() {
    const s = sess();
    const r = await getJSON(`${FS}/pazienti/${s.uid}/versioni?pageSize=50&orderBy=data%20desc`);
    UI.versions = (r.documents || []).map(d => ({ id: d.name.split('/').pop(), tipo: d.fields.tipo.stringValue, titolo: (d.fields.titolo || {}).stringValue || '', data: (d.fields.data || {}).timestampValue, contenuto: d.fields.contenuto }));
  }
  // registra accettazione o revoca: documento nuovo, con data e ora del server (le regole vietano di modificarlo)
  async function writeConsent(tipo, firma) {
    const s = sess(), info = DATA.informativa;
    const AB = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    const id = Array.from(crypto.getRandomValues(new Uint8Array(20)), b => AB[b % AB.length]).join('');
    const sv = x => ({ stringValue: String(x) });
    const fields = { tipo: sv(tipo), versione: sv(info.versione), firma: sv(firma), ua: sv(navigator.userAgent.slice(0, 300)) };
    if (tipo === 'accettato') fields.testo = sv(info.testo);
    await call(`${FS}:commit`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await token() },
      body: JSON.stringify({ writes: [{ update: { name: `projects/${CFG.projectId}/databases/(default)/documents/pazienti/${s.uid}/consensi/${id}`, fields },
        updateTransforms: [{ fieldPath: 'quando', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] }),
    });
  }
  function logout() {
    const s = sess();
    if (s) localStorage.removeItem(LS_CACHE + s.uid);
    setSess(null); DATA = null; UI.version = null; UI.versions = null;
  }

  // ---------------------------------------------------------------- tema dello studio
  // i colori dello studio (impostati nel gestionale) si ricordano sul telefono, così anche la schermata di accesso li usa
  const LS_THEME = 'portaleTema';
  function theme() {
    let st = (DATA && DATA.studio) || {};
    if (st.accent || st.accentDark) { try { localStorage.setItem(LS_THEME, JSON.stringify({ accent: st.accent, accentDark: st.accentDark })); } catch (e) { /* niente */ } }
    else { try { st = JSON.parse(localStorage.getItem(LS_THEME) || '{}'); } catch (e) { st = {}; } }
    const r = document.documentElement.style;
    if (st.accent) r.setProperty('--accent', st.accent);
    if (st.accentDark) { r.setProperty('--accent-dark', st.accentDark); document.querySelector('meta[name=theme-color]').content = st.accentDark; }
  }

  // ---------------------------------------------------------------- viste
  function viewLogin() {
    const notConf = !CFG.apiKey || !CFG.projectId;
    return `<div class="login"><div class="login-card">
      <div class="brand-big">Il mio piano</div>
      <div class="sub">Dieta e allenamento preparati dal tuo professionista</div>
      ${notConf ? '<div class="err">Portale non ancora configurato.</div>' : ''}
      <form id="f-login" autocomplete="on">
        <label>Email<input type="email" name="email" autocomplete="username" required></label>
        <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
        ${UI.err ? `<div class="err">${esc(UI.err)}</div>` : ''}${UI.msg ? `<div class="ok">${esc(UI.msg)}</div>` : ''}
        <button class="btn primary" ${UI.busy ? 'disabled' : ''}>${UI.busy ? 'Accesso…' : 'Accedi'}</button>
      </form>
      <button class="link" data-act="forgot">Primo accesso o link di attivazione scaduto? Password dimenticata?</button>
      <div class="tiny">Al primo accesso usa il link ricevuto via email per scegliere la tua password personale. Il link vale circa un'ora: se è scaduto prima che tu lo aprissi, premi qui sopra e richiedine uno nuovo, senza dover contattare lo studio.</div>
    </div></div>`;
  }
  function viewForgot() {
    return `<div class="login"><div class="login-card">
      <div class="brand-big">Attiva l'account o scegli la password</div>
      <div class="sub">Inserisci l'email con cui il tuo professionista ti ha registrato: riceverai un nuovo link per scegliere la password (vale anche se il primo link è scaduto).</div>
      <form id="f-forgot"><label>Email<input type="email" name="email" autocomplete="username" required></label>
        ${UI.err ? `<div class="err">${esc(UI.err)}</div>` : ''}${UI.msg ? `<div class="ok">${esc(UI.msg)}</div>` : ''}
        <button class="btn primary" ${UI.busy ? 'disabled' : ''}>Invia il link</button></form>
      <button class="link" data-act="back-login">‹ Torna all'accesso</button></div></div>`;
  }

  // ---------------------------------------------------------------- scelta della password (link ricevuto via email)
  // regole: almeno 8 caratteri, una maiuscola, un numero e un simbolo
  const PW_RULES = [
    ['len', 'Almeno 8 caratteri', v => v.length >= 8],
    ['up', 'Una lettera maiuscola', v => /\p{Lu}/u.test(v)],
    ['num', 'Un numero', v => /\d/.test(v)],
    // stessi simboli accettati dalla policy di Firebase (Authentication › Impostazioni › Policy relative alle password)
    ['sym', 'Un simbolo tra ! ? @ # $ % & * . , : ; - _ / ( )', v => /[\^$*.[\]{}()?"!@#%&\/\\,><':;|_~`-]/.test(v)],
  ];
  const pwOk = v => PW_RULES.every(r => r[2](v));
  function viewReset() {
    const R = UI.reset;
    if (R.done) {
      return `<div class="login"><div class="login-card"><div class="brand-big">Password impostata</div>
        <div class="ok">La tua nuova password è attiva.</div>
        <button class="btn primary" data-act="reset-close">Vai all'accesso</button></div></div>`;
    }
    if (R.bad) {
      return `<div class="login"><div class="login-card"><div class="brand-big">Link non valido</div>
        <div class="err">${esc(R.bad)}</div>
        <div class="sub" style="margin:10px 0">Succede spesso al primo accesso: il link di attivazione vale circa un'ora. Nessun problema, il tuo account è già pronto: richiedi un nuovo link e attivalo.</div>
        <button class="btn primary" data-act="reset-new">Richiedi un nuovo link</button></div></div>`;
    }
    if (!R.email) return '<div class="loading">Verifica del link…</div>';
    return `<div class="login"><div class="login-card">
      <div class="brand-big">Scegli la password</div>
      <div class="sub">Account: <b>${esc(R.email)}</b></div>
      <form id="f-reset" autocomplete="on">
        <input type="email" name="username" value="${esc(R.email)}" autocomplete="username" hidden>
        <label>Nuova password<input type="password" name="pw" autocomplete="new-password" required maxlength="128"></label>
        <ul class="pw-rules">${PW_RULES.map(r => `<li data-r="${r[0]}">${esc(r[1])}</li>`).join('')}</ul>
        <label>Ripeti la password<input type="password" name="pw2" autocomplete="new-password" required maxlength="128"></label>
        <div class="pw-match" hidden>Le due password non coincidono</div>
        <label class="pw-show"><input type="checkbox" name="show"> Mostra password</label>
        ${UI.err ? `<div class="err">${esc(UI.err)}</div>` : ''}
        <button class="btn primary" ${UI.busy ? 'disabled' : ''}>${UI.busy ? 'Salvataggio…' : 'Salva la password'}</button>
      </form></div></div>`;
  }
  // controllo mentre si scrive (senza ridisegnare la pagina, così non si perde il cursore)
  function pwCheck(form) {
    const v = form.pw.value, v2 = form.pw2.value;
    form.pw.type = form.pw2.type = form.show.checked ? 'text' : 'password';
    for (const r of PW_RULES) form.querySelector(`[data-r="${r[0]}"]`).classList.toggle('on', r[2](v));
    form.querySelector('.pw-match').hidden = !v2 || v === v2;
  }
  // il link dell'email arriva qui con ?mode=resetPassword&oobCode=…
  async function startReset() {
    const q = new URLSearchParams(location.search);
    if (q.get('mode') !== 'resetPassword' || !q.get('oobCode')) return false;
    UI.reset = { code: q.get('oobCode'), email: null };
    history.replaceState(null, '', location.pathname); // il codice non resta nella barra né nella cronologia
    render();
    try { UI.reset.email = (await post(`${ID}resetPassword?key=${CFG.apiKey}`, { oobCode: UI.reset.code })).email; }
    catch (e) { UI.reset.bad = String(e.message) === 'OFFLINE' ? 'Nessuna connessione: riapri il link quando sei online.' : human(e); }
    render();
    return true;
  }

  function header() {
    const st = DATA.studio || {};
    return `<header class="top">${st.logo ? `<img class="logo" src="${esc(st.logo)}" alt="">` : ''}<div class="who"><small>${esc(st.label || '')}</small><b>${esc(st.name || 'Il mio piano')}</b></div>
      <button class="icon" data-act="menu" aria-label="Menu">⋯</button></header>
      ${UI.open.menu ? `<div class="menu"><div class="sub">Accesso come ${esc(sess().email)}</div>
        ${DATA.needConsent ? '' : '<button data-act="versions">Versioni precedenti</button>'}<button data-act="reload">Aggiorna</button>${DATA.informativa && !DATA.needConsent ? '<button data-act="privacy">Privacy e consenso</button>' : ''}<button data-act="logout">Esci</button>
        ${st.phone || st.email ? `<div class="contacts">${st.phone ? `<a href="tel:${esc(st.phone.replace(/\s/g, ''))}">${esc(st.phone)}</a>` : ''}${st.email ? `<a href="mailto:${esc(st.email)}">${esc(st.email)}</a>` : ''}</div>` : ''}</div>` : ''}
      ${DATA.offline ? '<div class="offline">Sei offline: stai vedendo l\'ultima versione salvata sul telefono.</div>' : ''}
      ${UI.version ? `<div class="offline">Stai vedendo una versione precedente (${esc(itDate(UI.version.data))}). <button class="link" data-act="version-close">Torna alla attuale</button></div>` : ''}`;
  }
  function tabs() {
    const t = (k, label, icon) => `<button class="${UI.view === k ? 'on' : ''}" data-act="view" data-v="${k}"><span>${icon}</span>${label}</button>`;
    return `<nav class="tabs">${t('dieta', 'Dieta', '🥗')}${t('scheda', 'Allenamento', '🏋')}</nav>`;
  }
  const current = kind => (UI.version && UI.version.tipo === kind ? UI.version.obj : DATA[kind]);

  // ---------------------------------------------------------------- dieta
  const DOW = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const qty = x => `<b>${esc(x.q)}</b>${x.n ? (x.sep === ' di ' ? ' di ' : ' ') + esc(x.n) : ''}${x.k ? ` <span class="fk">${esc(Number(x.k).toLocaleString('it-IT'))} kcal</span>` : ''}`;
  // kcal medie e torta dei macronutrienti (solo se il professionista ha scelto di mostrarli a questo paziente)
  function summary(d) {
    if (!d.kcal && !d.macro) return '';
    let pie = '';
    if (d.macro) {
      const R = 52, C = 60; let a0 = -Math.PI / 2;
      const pt = a => `${(C + R * Math.cos(a)).toFixed(2)},${(C + R * Math.sin(a)).toFixed(2)}`;
      const slices = d.macro.parts.map(p => {
        const frac = p.pct / 100, a1 = a0 + frac * 2 * Math.PI, mid = (a0 + a1) / 2;
        const path = frac >= 0.999 ? `<circle cx="${C}" cy="${C}" r="${R}" fill="${esc(p.color)}"/>`
          : `<path d="M${C},${C} L${pt(a0)} A${R},${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(a1)} Z" fill="${esc(p.color)}" stroke="#fff" stroke-width="1.5"/>`;
        const lbl = frac > 0.07 ? `<text x="${(C + R * 0.6 * Math.cos(mid)).toFixed(1)}" y="${(C + R * 0.6 * Math.sin(mid) + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${Math.round(p.pct)}%</text>` : '';
        a0 = a1; return path + lbl;
      }).join('');
      pie = `<div><div class="macro-h">Macronutrienti (media giornaliera)</div><div class="macro"><svg viewBox="0 0 120 120" aria-hidden="true">${slices}</svg>
        <table>${d.macro.parts.map(p => `<tr><td><span class="pdot" style="background:${esc(p.color)}"></span>${esc(p.label)}</td><td class="r"><b>${esc(String(p.pct).replace('.', ','))}%</b></td><td class="r">${esc(p.gDay)} g</td></tr>`).join('')}
        <tr><td><span class="pdot" style="background:#5aa469"></span>Fibre</td><td></td><td class="r">${esc(d.macro.fibreDay)} g</td></tr></table></div></div>`;
    }
    return `<section class="card summary">${d.kcal ? `<div class="kcal-box"><small>Apporto calorico medio giornaliero</small><b>${esc(Number(d.kcal).toLocaleString('it-IT'))}<span>kcal</span></b></div>` : ''}${pie}</section>`;
  }
  function viewDiet() {
    const d = current('dieta');
    if (!d) return '<div class="empty card">La dieta non è ancora stata pubblicata.</div>';
    if (UI.day === null || UI.day >= d.days.length) {
      const today = DOW[new Date().getDay()];
      const i = d.days.findIndex(x => x.name.toLowerCase().startsWith(today.slice(0, 3)));
      UI.day = i >= 0 ? i : 0;
    }
    const day = d.days[UI.day];
    const chips = d.days.map((x, i) => `<button class="chip ${i === UI.day ? 'on' : ''}" data-act="day" data-i="${i}">${esc(x.name.length > 10 ? x.name.slice(0, 10) + '…' : x.name)}</button>`).join('');
    const meals = day ? day.meals.map(m => `<section class="meal" style="--mc:${esc(m.color || 'var(--accent)')}"><h3>${esc(m.name)}</h3>
        ${m.note ? `<div class="mnote">${nl(m.note)}</div>` : ''}
        ${m.items.map(it => `<div class="food"><div>${qty(it)}</div>${it.note ? `<div class="fnote">${nl(it.note)}</div>` : ''}
          ${(it.comps || []).map(c => `<div class="comp">· ${qty(c)}</div>`).join('')}
          ${(it.alts || []).length ? `<div class="alts"><span class="opp">oppure</span>${it.alts.map(a => `<div class="alt">${qty(a)}${a.note ? ` <i>(${esc(a.note)})</i>` : ''}</div>`).join('')}</div>` : ''}</div>`).join('')}</section>`).join('') : '';
    const fold = (k, title, html) => `<section class="card fold"><button class="fold-h" data-act="fold" data-k="${k}">${title}<span>${UI.open[k] ? '−' : '+'}</span></button>${UI.open[k] ? `<div class="fold-b">${html}</div>` : ''}</section>`;
    return `<div class="titlebar"><h1>${esc(d.title)}</h1><div class="sub">${esc(itDate(d.date))}</div></div>
      ${summary(d)}
      <div class="chips">${chips}</div>
      ${meals}
      ${d.intro ? fold('intro', 'Indicazioni generali', `<div class="text">${nl(d.intro)}</div>`) : ''}
      ${d.notes ? fold('notes', 'Note al piano', `<div class="text">${nl(d.notes)}</div>`) : ''}
      ${(d.shopping || []).length ? fold('shop', 'Lista della spesa (settimana)', d.shopping.map(g => `<h4>${esc(g.name)}</h4>${g.items.map(i => `<div class="shop"><span>${esc(i.n)}</span><span>${esc(i.q)}</span></div>`).join('')}`).join('')) : ''}`;
  }

  // ---------------------------------------------------------------- scheda di allenamento
  // l'archivio esercizi è una costante globale di esercizi.js (non una proprietà di window)
  const LIST = typeof ESERCIZI !== 'undefined' ? ESERCIZI : (window.ESERCIZI || []);
  const EX = id => LIST.find(e => e.id === id);
  // ---------------------------------------------------------------- carichi usati (solo su questo telefono, mai inviati online)
  const LS_KG = 'portaleKg:';
  const kgKey = () => { const s = sess(); return LS_KG + (s ? s.uid : ''); };
  const kgAll = () => { try { return JSON.parse(localStorage.getItem(kgKey()) || '{}'); } catch (e) { return {}; } };
  const kgStore = all => { try { localStorage.setItem(kgKey(), JSON.stringify(all)); return true; } catch (e) { return false; } };
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const shortDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: '2-digit' });
  function kgBox(k, key) {
    const list = kgAll()[k] || [], last = list[list.length - 1], open = UI.open['kg' + key];
    return `<div class="kg"><form class="kg-f" data-k="${esc(k)}"><label><small>I miei kg di oggi</small>
        <input name="kg" inputmode="decimal" autocomplete="off" maxlength="30" placeholder="es. 12,5 oppure 40-42-45"></label><button class="btn small">Salva</button></form>
      ${last ? `<button class="kg-last" data-act="fold" data-k="kg${key}"><span>Ultima volta: <b>${esc(last.kg)} kg</b> · ${shortDate(last.d)}</span><span>${list.length > 1 ? `storico (${list.length}) ` : ''}${open ? '−' : '+'}</span></button>` : ''}
      ${open && list.length ? `<ul class="kg-h">${list.map((x, j) => ({ x, j })).reverse().map(({ x, j }) => `<li><span>${shortDate(x.d)}</span><b>${esc(x.kg)} kg</b><button data-act="kg-del" data-k="${esc(k)}" data-i="${j}" aria-label="Elimina">✕</button></li>`).join('')}</ul>` : ''}
      <div class="kg-info">Salvati solo su questo telefono: non vengono inviati a nessuno.</div></div>`;
  }
  // ---------------------------------------------------------------- diario degli allenamenti (solo su questo telefono, mai inviato online)
  const LS_DIARY = 'portaleDiario:', LS_RUN = 'portaleInCorso:', LS_MODE = 'portaleModo:';
  const uidKey = k => { const s = sess(); return k + (s ? s.uid : ''); };
  const lsGet = (k, def) => { try { const v = localStorage.getItem(uidKey(k)); return v ? JSON.parse(v) : def; } catch (e) { return def; } };
  const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(uidKey(k)); else localStorage.setItem(uidKey(k), JSON.stringify(v)); return true; } catch (e) { return false; } };
  const diaryOn = () => lsGet(LS_MODE, 'diario') === 'diario';
  const diary = () => lsGet(LS_DIARY, []);
  let RUN; // allenamento in corso (copia anche sul telefono, così sopravvive a schermo bloccato o ricarica)
  const getRun = () => (RUN === undefined ? (RUN = lsGet(LS_RUN, null)) : RUN);
  const saveRun = () => lsSet(LS_RUN, RUN);
  const noKg = it => it.kind === 'iso' || it.kind === 'mob';
  const hhmm = t => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const mmss = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const dur = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
  // recupero scritto nella scheda: 90", 2', 1'30", 2 min
  const restSec = r => {
    const s = String(r || '').replace(',', '.'), re = /(\d+(?:\.\d+)?)\s*(?:['’′]|min)/i;
    const m = s.match(re), x = s.replace(re, '').match(/(\d+)/);
    return Math.min(600, Math.round((m ? parseFloat(m[1]) * 60 : 0) + (x ? parseInt(x[1], 10) : 0)));
  };
  // ultime serie registrate per un esercizio (dal diario, poi dai kg segnati al volo)
  function lastSets(exId) {
    for (const s of diary()) { const it = s.items.find(x => x.exId === exId); if (it && it.sets.length) return it.sets; }
    const q = (kgAll()[exId] || []).slice(-1)[0];
    return q ? q.kg.split(/\s*[-–/]\s*/).map(kg => ({ kg, reps: '' })) : null;
  }
  function startRun(w, di) {
    const day = w.days[di];
    RUN = {
      start: Date.now(), title: w.title, day: day.name, wDay: di, note: '',
      items: day.items.map(it => {
        const n = Math.max(1, Math.min(10, (it.perSet && it.perSet.length) || parseInt(it.sets, 10) || 3));
        return { exId: it.exId, n: it.n, lab: it.lab, kind: it.kind || '', rest: it.rest || '',
          goal: `${it.perSet && it.perSet.length ? it.perSet.map(x => x.reps).join('-') : `${n} × ${it.reps || '–'}`}${it.load ? ' · ' + it.load : ''}${it.rest ? ' · recupero ' + it.rest : ''}`,
          sets: Array.from({ length: n }, (_, j) => ({ kg: '', reps: '', done: false, tr: String((it.perSet && it.perSet[j] && it.perSet[j].reps) || it.reps || ''), tk: String((it.perSet && it.perSet[j] && it.perSet[j].load) || it.load || '').replace(/\s*kg$/i, '') })) };
      }),
    };
    saveRun(); UI.runOpen = true; keepAwake(true);
  }
  // schermo sempre acceso durante l'allenamento (dove il telefono lo permette)
  let wake = null;
  async function keepAwake(on) {
    try { if (on && !wake && navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); if (!on && wake) { await wake.release(); wake = null; } } catch (e) { wake = null; }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && getRun() && UI.runOpen) { wake = null; keepAwake(true); } });
  // suono di fine recupero (Web Audio). Su iPhone l'audio si può avviare solo dopo un tocco: il contesto
  // si sblocca quando il paziente segna la serie con ✓ (o tocca +15"). Con il telefono in silenzioso non suona.
  let actx = null;
  function audioUnlock() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!actx) {
        actx = new AC();
        const o = actx.createOscillator(), g = actx.createGain(); // suono muto: sblocca l'uscita audio su iOS
        g.gain.value = 0; o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.05);
      }
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { actx = null; }
  }
  function beep() {
    if (!actx) return;
    try {
      if (actx.state === 'suspended') actx.resume();
      const t = actx.currentTime + 0.02;
      [[0, 880], [0.22, 880], [0.44, 1320]].forEach(([d, f]) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t + d);
        g.gain.exponentialRampToValueAtTime(0.35, t + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d + (f > 1000 ? 0.32 : 0.16));
        o.connect(g); g.connect(actx.destination);
        o.start(t + d); o.stop(t + d + 0.35);
      });
    } catch (e) { /* niente */ }
  }
  // cronometro dell'allenamento e conto alla rovescia del recupero
  setInterval(() => {
    const r = getRun(), c = document.getElementById('run-clock');
    if (r && c) c.textContent = mmss((Date.now() - r.start) / 1000);
    const b = document.getElementById('rest');
    if (!b) return;
    if (!UI.rest) { b.hidden = true; return; }
    const left = Math.ceil((UI.rest.end - Date.now()) / 1000);
    b.hidden = false;
    if (left > 0) b.querySelector('b').textContent = mmss(left);
    else if (!UI.rest.over) { UI.rest.over = true; b.classList.add('over'); b.querySelector('span').textContent = 'Recupero finito: prossima serie!'; b.querySelector('b').textContent = ''; beep(); try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { /* niente */ } }
    else if (left < -6) { UI.rest = null; b.hidden = true; b.classList.remove('over'); }
  }, 500);

  function viewRun() {
    const r = getRun();
    const cards = r.items.map((x, i) => {
      const last = lastSets(x.exId), lk = noKg(x);
      const rows = x.sets.map((s, j) => {
        const pk = (last && last[j] && last[j].kg) || (j && x.sets[j - 1].kg) || s.tk, pr = (last && last[j] && last[j].reps) || s.tr;
        return `<tr class="${s.done ? 'done' : ''}"><td>${j + 1}</td>
          ${lk ? '' : `<td><input inputmode="decimal" data-run="${i}:${j}:kg" value="${esc(s.kg)}" placeholder="${esc(pk)}" maxlength="8"></td>`}
          <td><input inputmode="${lk ? 'text' : 'numeric'}" data-run="${i}:${j}:reps" value="${esc(s.reps)}" placeholder="${esc(pr)}" maxlength="10"></td>
          <td><button class="tick ${s.done ? 'on' : ''}" data-act="run-set" data-i="${i}" data-j="${j}" aria-label="Serie fatta">✓</button></td></tr>`;
      }).join('');
      const lastTxt = last ? last.filter(s => s.kg || s.reps).map(s => (s.kg ? `${esc(s.kg)}${s.reps ? '×' + esc(s.reps) : ' kg'}` : esc(s.reps))).join(' · ') : '';
      return `<section class="card run-ex"><div class="ex-h"><span class="lab">${esc(x.lab)}</span><div><h3>${esc(x.n)}</h3><div class="sub">${esc(x.goal)}</div></div></div>
        ${lastTxt ? `<div class="run-last">Ultima volta: ${lastTxt}</div>` : ''}
        <table class="run-t"><tr><th>Serie</th>${lk ? '' : '<th>Kg</th>'}<th>${x.kind === 'iso' ? 'Tenuta' : 'Rip.'}</th><th></th></tr>${rows}</table>
        <div class="run-more"><button class="btn small" data-act="run-add" data-i="${i}">+ Serie</button>${x.sets.length > 1 ? `<button class="btn small" data-act="run-rem" data-i="${i}">− Serie</button>` : ''}</div></section>`;
    }).join('');
    const done = r.items.reduce((a, x) => a + x.sets.filter(s => s.done).length, 0), tot = r.items.reduce((a, x) => a + x.sets.length, 0);
    return `<div class="titlebar run-h"><div><h1>${esc(r.day)}</h1><div class="sub">${esc(r.title)} · iniziato alle ${hhmm(r.start)}</div></div><div class="clock" id="run-clock">${mmss((Date.now() - r.start) / 1000)}</div></div>
      <div class="run-prog"><div style="width:${tot ? Math.round(done / tot * 100) : 0}%"></div></div>
      <div class="hint">Scrivi kg e ripetizioni e tocca ✓ quando finisci la serie: se lasci vuoto vale il valore in grigio (l'ultima volta o la scheda). Parte il recupero.</div>
      ${cards}
      <div class="card"><label class="run-note"><small>Note sull'allenamento (facoltative)</small><textarea data-run="note" rows="2" placeholder="Es. stanco, dolore al ginocchio, ottimo pump…">${esc(r.note)}</textarea></label></div>
      <div class="row-btns"><button class="btn primary" data-act="run-end">Termina e salva nel diario</button><button class="btn" data-act="run-hide">‹ Torna alla scheda</button></div>
      <div class="row-btns"><button class="btn danger" data-act="run-cancel">Annulla allenamento</button></div>
      <div id="rest" class="rest" hidden><span>Recupero</span><b></b><button data-act="rest-add" title="Aggiungi 15 secondi al recupero">+15"</button><button data-act="rest-skip">Salta</button></div>`;
  }
  function viewDiary() {
    const list = diary();
    const body = !list.length ? '<div class="empty card">Nessun allenamento nel diario. Dalla scheda premi “Inizia allenamento”: alla fine lo trovi qui.</div>'
      : list.map((s, i) => `<section class="card dia"><div class="dia-h"><div><b>${esc(s.day)}</b> · ${esc(itDate(s.d))}<div class="sub">${esc(s.title)} · ${hhmm(s.start)} · ${dur(s.end - s.start)}</div></div><button class="x" data-act="dia-del" data-i="${i}" aria-label="Elimina">✕</button></div>
        ${s.items.map(x => `<div class="dia-ex"><span>${esc(x.n)}</span><b>${x.sets.map(t => (t.kg ? `${esc(t.kg)}${t.reps ? '×' + esc(t.reps) : ' kg'}` : esc(t.reps || '✓'))).join(' · ')}</b></div>`).join('')}
        ${s.note ? `<div class="note">${nl(s.note)}</div>` : ''}</section>`).join('');
    return `<div class="titlebar"><h1>Il mio diario</h1><div class="sub">Allenamenti fatti, dal più recente. Restano solo su questo telefono: non vengono inviati a nessuno.</div></div>
      ${body}<button class="btn" data-act="diary-close">‹ Torna alla scheda</button>`;
  }
  // barra in cima alla scheda: modalità e avvio/ripresa dell'allenamento
  function diaryBar(w, day) {
    const on = diaryOn(), r = getRun(), n = diary().length;
    const mode = `<div class="mode"><button class="${on ? '' : 'on'}" data-act="mode" data-v="scheda">Solo scheda</button><button class="${on ? 'on' : ''}" data-act="mode" data-v="diario">Scheda + diario</button></div>`;
    if (r) return mode + `<button class="btn primary big" data-act="run-show">▶ Riprendi l'allenamento in corso · ${esc(r.day)} (dalle ${hhmm(r.start)})</button>`;
    if (!on) return mode;
    return mode + `${day && day.items.length ? `<button class="btn primary big" data-act="run-start">▶ Inizia allenamento · ${esc(day.name)}</button>` : ''}
      <button class="btn diary-btn" data-act="diary-open">Il mio diario${n ? ` (${n})` : ''}</button>`;
  }
  function viewWorkout() {
    const w = current('scheda');
    if (!w) return '<div class="empty card">La scheda di allenamento non è ancora stata pubblicata.</div>';
    if (UI.wDay >= w.days.length) UI.wDay = 0;
    const day = w.days[UI.wDay];
    const chips = w.days.map((x, i) => `<button class="chip ${i === UI.wDay ? 'on' : ''}" data-act="wday" data-i="${i}">${esc(x.name)}</button>`).join('');
    const cards = day ? day.items.map((it, i) => {
      const ex = EX(it.exId);
      const key = UI.wDay + ':' + i;
      const cell = (l, v) => (v ? `<div><small>${l}</small><b>${esc(v)}</b></div>` : '');
      const ps = it.perSet && it.perSet.length ? `<table class="ps"><tr><th>Serie</th><th>Ripetizioni</th>${it.perSet.some(x => x.load) ? '<th>Carico</th>' : ''}${it.perSet.some(x => x.rpe) ? '<th>RPE</th>' : ''}</tr>
        ${it.perSet.map((x, j) => `<tr><td>${j + 1}ª</td><td>${esc(x.reps || '–')}</td>${it.perSet.some(y => y.load) ? `<td>${esc(x.load || '–')}</td>` : ''}${it.perSet.some(y => y.rpe) ? `<td>${esc(x.rpe || '–')}</td>` : ''}</tr>`).join('')}</table>` : '';
      return `${it.group ? `<div class="grp">${esc(it.group)}</div>` : ''}<section class="ex card">
        <div class="ex-h"><span class="lab">${esc(it.lab)}</span><div><h3>${esc(it.n)}</h3><div class="sub">${esc(it.eq)}</div></div></div>
        <div class="fig" data-ex="${esc(it.exId)}" data-v="${UI.pov[key] || 0}" data-act="toggle-anim">${ex ? Figura.svgFigure(povEx(ex, UI.pov[key]), 0) : ''}</div>
        ${ex && Figura.views(ex).length > 1 ? `<div class="povs">${Figura.views(ex).map((v, j) => `<button class="pov ${(UI.pov[key] || 0) === j ? 'on' : ''}" data-act="pov" data-k="${key}" data-i="${j}">${esc(v.label)}</button>`).join('')}</div>` : ''}
        <div class="pres">${it.perSet && it.perSet.length ? cell('Serie', String(it.perSet.length)) : cell('Serie', it.sets)}${it.perSet && it.perSet.length ? '' : cell(it.kind === 'iso' ? 'Tenuta' : 'Ripetizioni', it.reps)}${cell('Recupero', it.rest)}${it.perSet && it.perSet.length ? '' : cell('Carico', it.load) + cell('RPE', it.rpe)}</div>
        ${ps}
        ${noKg(it) || !diaryOn() ? '' : kgBox(it.exId || it.n, key)}
        ${it.tech ? `<div class="tech"><b>${esc(it.tech)}</b>${it.techText ? `<div>${esc(it.techText)}</div>` : ''}</div>` : ''}
        ${it.note ? `<div class="note">${nl(it.note)}</div>` : ''}
        <button class="fold-h small" data-act="fold" data-k="ex${key}">Come si esegue<span>${UI.open['ex' + key] ? '−' : '+'}</span></button>
        ${UI.open['ex' + key] ? `<div class="how"><ul>${it.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul><div class="peak">${esc(it.peak)}</div>
          <div class="mus"><b>Muscoli principali:</b> ${esc(it.primary.join(', '))}${it.secondary.length ? `<br><b>Secondari:</b> ${esc(it.secondary.join(', '))}` : ''}</div>
          ${ex ? `<div class="map">${Figura.svgMap(Figura.maxActivations(ex))}</div>` : ''}</div>` : ''}
      </section>`;
    }).join('') : '';
    const fold = (k, title, html) => `<section class="card fold"><button class="fold-h" data-act="fold" data-k="${k}">${title}<span>${UI.open[k] ? '−' : '+'}</span></button>${UI.open[k] ? `<div class="fold-b">${html}</div>` : ''}</section>`;
    return `<div class="titlebar"><h1>${esc(w.title)}</h1><div class="sub">${esc(itDate(w.date))}</div></div>
      ${w.notes ? `<div class="card text">${nl(w.notes)}</div>` : ''}
      <div class="chips">${chips}</div>
      ${diaryBar(w, day)}
      <div class="hint">Le figure si muovono da sole: tocca una figura per fermarla. I muscoli che lavorano sono colorati.</div>
      ${cards}
      ${w.rpeScale ? fold('rpe', 'Scala RPE (sforzo percepito)', `<table class="ps">${w.rpeScale.map(([v, t]) => `<tr><td><b>${esc(v)}</b></td><td>${esc(t)}</td></tr>`).join('')}</table><div class="tiny">Le ripetizioni in riserva sono quelle che riusciresti ancora a fare con buona tecnica alla fine della serie.</div>`) : ''}
      ${(w.techs || []).length ? fold('techs', 'Tecniche della scheda', w.techs.map(t => `<div class="tk"><b>${esc(t.n)}</b><div>${esc(t.d)}</div></div>`).join('')) : ''}`;
  }

  function viewVersions() {
    const list = UI.versions;
    const body = !list ? '<div class="empty">Caricamento…</div>' : !list.length ? '<div class="empty">Nessuna versione.</div>'
      : list.map((v, i) => `<button class="ver" data-act="version-open" data-i="${i}"><b>${v.tipo === 'dieta' ? 'Dieta' : 'Scheda'}</b> ${esc(v.titolo)}<span class="sub">${esc(itDate(v.data))}</span></button>`).join('');
    return `<div class="titlebar"><h1>Versioni precedenti</h1><div class="sub">Tutto ciò che ti è stato pubblicato, dalla più recente.</div></div><div class="card">${body}</div>
      <button class="btn" data-act="versions-close">‹ Indietro</button>`;
  }

  // ---------------------------------------------------------------- informativa e consenso
  function viewConsent() {
    const info = DATA.informativa, c = DATA.consenso;
    if (!info) return `<div class="titlebar"><h1>Quasi pronto</h1></div><div class="card text">Il tuo professionista non ha ancora attivato l'informativa sulla privacy per il tuo accesso. Quando lo farà, qui potrai leggerla e dare il consenso; poi vedrai il tuo piano.</div>
      <div class="row-btns"><button class="btn" data-act="reload">Aggiorna</button><button class="btn" data-act="logout">Esci</button></div>`;
    const why = c && c.tipo === 'revocato' ? 'Hai revocato il consenso: per tornare a usare il portale devi accettare di nuovo.'
      : c ? 'L\'informativa è stata aggiornata: leggila e conferma per continuare.' : 'Prima di vedere il tuo piano leggi l\'informativa sul trattamento dei dati e dai il tuo consenso.';
    if (UI.declined) {
      return `<div class="titlebar"><h1>Consenso non dato</h1></div><div class="card text">Senza il consenso non è possibile usare il portale. Non cambia nulla per il tuo percorso: il tuo professionista ti darà il piano su carta o in PDF. Se cambi idea puoi tornare qui in qualsiasi momento.</div>
        <div class="row-btns"><button class="btn" data-act="consent-back">‹ Rileggi l'informativa</button><button class="btn" data-act="logout">Esci</button></div>`;
    }
    return `<div class="titlebar"><h1>Prima di iniziare</h1><div class="sub">${esc(why)}</div></div>
      <div class="card consent-text">${nl(info.testo)}</div>
      <form id="f-consent" class="card consent-form">
        <label class="check"><input type="checkbox" name="ok" required> <span>Ho letto l'informativa e <b>acconsento</b> al trattamento dei miei dati, compresi quelli relativi alla salute, per usare il portale.</span></label>
        <label>Nome e cognome (vale come firma)<input type="text" name="firma" autocomplete="name" required minlength="3" maxlength="100"></label>
        ${UI.err ? `<div class="err">${esc(UI.err)}</div>` : ''}
        <button class="btn primary" ${UI.busy ? 'disabled' : ''}>${UI.busy ? 'Registrazione…' : 'Accetto e continuo'}</button>
        <button type="button" class="link" data-act="consent-no">Non accetto</button>
        <div class="tiny">Verranno registrati data e ora, il nome indicato, la versione dell'informativa (${esc(info.versione)}) e il tipo di dispositivo.</div>
      </form>`;
  }
  function viewPrivacy() {
    const c = DATA.consenso;
    return `<div class="titlebar"><h1>Privacy e consenso</h1>${c && c.tipo === 'accettato' ? `<div class="sub">Consenso dato${c.firma ? ' da ' + esc(c.firma) : ''} il ${esc(new Date(c.quando).toLocaleString('it-IT'))}</div>` : ''}</div>
      <div class="card consent-text">${nl(DATA.informativa.testo)}</div>
      ${UI.err ? `<div class="err">${esc(UI.err)}</div>` : ''}
      <div class="card"><b>Revoca del consenso</b><div class="sub" style="margin:4px 0 10px">Non vedrai più dieta e scheda nel portale e il tuo professionista ne sarà informato. Puoi dare di nuovo il consenso quando vuoi.</div>
        <button class="btn danger" data-act="consent-revoke" ${UI.busy ? 'disabled' : ''}>Revoca il consenso</button></div>
      <button class="btn" data-act="privacy-close">‹ Indietro</button>`;
  }

  function render() {
    if (UI.reset) { theme(); $app.innerHTML = viewReset(); return; }
    if (!sess()) { theme(); $app.innerHTML = UI.forgot ? viewForgot() : viewLogin(); return; }
    if (!DATA) { $app.innerHTML = '<div class="loading">Caricamento…</div>'; return; }
    theme();
    let body;
    if (DATA.needConsent && !DATA.error) { $app.innerHTML = header() + `<main>${viewConsent()}</main>`; return; }
    if (UI.showPrivacy) body = viewPrivacy();
    else if (UI.showVersions) body = viewVersions();
    else if (DATA.error) body = `<div class="empty card">${esc(DATA.error)}</div>`;
    else if (UI.view === 'scheda' && UI.runOpen && getRun()) body = viewRun();
    else if (UI.view === 'scheda' && UI.showDiary) body = viewDiary();
    else body = UI.view === 'scheda' ? viewWorkout() : viewDiet();
    $app.innerHTML = header() + `<main>${body}</main>` + (UI.showVersions || UI.showPrivacy ? '' : tabs());
    startAnim();
  }

  // ---------------------------------------------------------------- animazione delle figure visibili
  let raf = null, t0 = performance.now(), lastPaint = 0;
  const paused = new Set();
  let visible = new Set();
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => { for (const e of es) (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)); }, { rootMargin: '100px' }) : null;
  // punto di vista scelto per la figura (laterale, frontale, dall'alto…)
  const povEx = (ex, i) => { const v = Figura.views(ex); return (v[i || 0] || v[0]).ex; };
  function startAnim() {
    visible = new Set();
    document.querySelectorAll('.fig[data-ex]').forEach(el => (io ? io.observe(el) : visible.add(el)));
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick(now) {
    raf = null;
    if (!document.querySelector('.fig[data-ex]')) return;
    if (now - lastPaint > 45 && !document.hidden) {
      lastPaint = now;
      const u = ((now - t0) / 3600) % 1;
      for (const el of visible) {
        if (!el.isConnected || paused.has(el.dataset.ex + el.closest('.ex').querySelector('.lab').textContent)) continue;
        const ex = EX(el.dataset.ex);
        if (ex) el.innerHTML = Figura.svgFigure(povEx(ex, Number(el.dataset.v)), u);
      }
    }
    raf = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- eventi
  const actions = {
    forgot: () => { UI.forgot = true; UI.err = UI.msg = ''; render(); },
    'reset-close': () => { UI.reset = null; UI.forgot = false; UI.err = UI.msg = ''; render(); },
    'reset-new': () => { UI.reset = null; UI.forgot = true; UI.err = UI.msg = ''; render(); },
    'back-login': () => { UI.forgot = false; UI.err = UI.msg = ''; render(); },
    view: el => { UI.view = el.dataset.v; UI.open.menu = false; render(); window.scrollTo(0, 0); },
    day: el => { UI.day = Number(el.dataset.i); render(); },
    wday: el => { UI.wDay = Number(el.dataset.i); render(); window.scrollTo(0, 0); },
    fold: el => { UI.open[el.dataset.k] = !UI.open[el.dataset.k]; render(); },
    menu: () => { UI.open.menu = !UI.open.menu; render(); },
    logout: () => { logout(); RUN = undefined; UI.runOpen = UI.showDiary = false; UI.rest = null; UI.open = {}; UI.declined = UI.showPrivacy = UI.showVersions = false; UI.err = ''; render(); },
    reload: async () => { UI.open.menu = false; DATA = null; render(); await load(); render(); },
    mode: el => { lsSet(LS_MODE, el.dataset.v); render(); },
    'run-start': () => { const w = current('scheda'); if (!w || !w.days[UI.wDay]) return; startRun(w, UI.wDay); render(); window.scrollTo(0, 0); },
    'run-show': () => { UI.runOpen = true; UI.showDiary = false; keepAwake(true); render(); window.scrollTo(0, 0); },
    'run-hide': () => { UI.runOpen = false; render(); window.scrollTo(0, 0); },
    'run-set': el => {
      const r = getRun(), j = Number(el.dataset.j), x = r.items[Number(el.dataset.i)], s = x.sets[j];
      s.done = !s.done;
      if (s.done) {
        // campi lasciati vuoti: valgono i valori suggeriti (ultima volta o scheda)
        const last = lastSets(x.exId);
        if (!s.kg && !noKg(x)) s.kg = (last && last[j] && last[j].kg) || (j && x.sets[j - 1].kg) || s.tk || '';
        if (!s.reps) s.reps = (last && last[j] && last[j].reps) || s.tr || '';
        const sec = restSec(x.rest);
        UI.rest = sec ? { end: Date.now() + sec * 1000 } : null;
        if (sec) audioUnlock();
      }
      saveRun(); render();
    },
    'run-add': el => { const x = getRun().items[Number(el.dataset.i)], p = x.sets[x.sets.length - 1]; x.sets.push({ kg: '', reps: '', done: false, tr: p.tr, tk: p.tk }); saveRun(); render(); },
    'run-rem': el => { const x = getRun().items[Number(el.dataset.i)]; if (x.sets.length > 1) x.sets.pop(); saveRun(); render(); },
    'rest-add': () => {
      // +15": se il recupero era già finito riparte da 15 secondi
      if (!UI.rest) return;
      audioUnlock();
      const now = Date.now();
      UI.rest.end = Math.max(UI.rest.end, now) + 15000;
      if (UI.rest.over) {
        UI.rest.over = false;
        const b = document.getElementById('rest');
        if (b) { b.classList.remove('over'); b.querySelector('span').textContent = 'Recupero'; }
      }
      const b = document.getElementById('rest');
      if (b) b.querySelector('b').textContent = mmss(Math.ceil((UI.rest.end - now) / 1000));
    },
    'rest-skip': () => { UI.rest = null; const b = document.getElementById('rest'); if (b) b.hidden = true; },
    'run-cancel': () => {
      if (!confirm('Annullare l\'allenamento? Quello che hai segnato non verrà salvato.')) return;
      RUN = null; saveRun(); UI.runOpen = false; UI.rest = null; keepAwake(false); render(); window.scrollTo(0, 0);
    },
    'run-end': () => {
      const r = getRun();
      const items = r.items.map(x => ({ exId: x.exId, n: x.n, sets: x.sets.filter(s => s.done || s.kg || s.reps).map(s => ({ kg: s.kg, reps: s.reps })) })).filter(x => x.sets.length);
      if (!items.length && !confirm('Non hai segnato nessuna serie. Salvare comunque l\'allenamento nel diario?')) return;
      const all = diary();
      all.unshift({ id: Date.now().toString(36), d: todayISO(), start: r.start, end: Date.now(), title: r.title, day: r.day, items, note: r.note });
      if (all.length > 300) all.length = 300;
      if (!lsSet(LS_DIARY, all)) { alert('Spazio esaurito sul telefono: impossibile salvare il diario.'); return; }
      // i carichi usati diventano anche l'"ultima volta" nella scheda
      const kg = kgAll(), d = todayISO();
      for (const x of items) {
        const v = x.sets.map(s => s.kg).filter(Boolean).join('-');
        if (!v) continue;
        const l = kg[x.exId] || (kg[x.exId] = []);
        if (l.length && l[l.length - 1].d === d) l[l.length - 1].kg = v; else l.push({ d, kg: v });
      }
      kgStore(kg);
      RUN = null; saveRun(); UI.runOpen = false; UI.rest = null; UI.showDiary = true; keepAwake(false); render(); window.scrollTo(0, 0);
    },
    'diary-open': () => { UI.showDiary = true; render(); window.scrollTo(0, 0); },
    'diary-close': () => { UI.showDiary = false; render(); window.scrollTo(0, 0); },
    'dia-del': el => { if (!confirm('Eliminare questo allenamento dal diario?')) return; const all = diary(); all.splice(Number(el.dataset.i), 1); lsSet(LS_DIARY, all); render(); },
    'kg-del': el => {
      if (!confirm('Eliminare questo carico dallo storico?')) return;
      const all = kgAll(), l = all[el.dataset.k] || [];
      l.splice(Number(el.dataset.i), 1);
      if (!l.length) delete all[el.dataset.k];
      kgStore(all); render();
    },
    pov: el => { UI.pov[el.dataset.k] = Number(el.dataset.i) || 0; render(); },
    'toggle-anim': el => { const k = el.dataset.ex + el.closest('.ex').querySelector('.lab').textContent; paused.has(k) ? paused.delete(k) : paused.add(k); },
    versions: async () => {
      UI.open.menu = false; UI.showVersions = true; UI.versions = null; render();
      try { await loadVersions(); } catch (e) { UI.versions = []; }
      render();
    },
    'versions-close': () => { UI.showVersions = false; render(); },
    'version-open': el => {
      const v = UI.versions[Number(el.dataset.i)];
      UI.version = { ...v, obj: parse(v.contenuto) }; UI.view = v.tipo; UI.showVersions = false; UI.day = null; UI.wDay = 0; render(); window.scrollTo(0, 0);
    },
    'version-close': () => { UI.version = null; UI.day = null; render(); },
    privacy: () => { UI.open.menu = false; UI.showPrivacy = true; UI.showVersions = false; UI.err = ''; render(); window.scrollTo(0, 0); },
    'privacy-close': () => { UI.showPrivacy = false; render(); },
    'consent-no': () => { UI.declined = true; UI.err = ''; render(); window.scrollTo(0, 0); },
    'consent-back': () => { UI.declined = false; render(); },
    'consent-revoke': async () => {
      if (!confirm('Revocare il consenso? Non vedrai più dieta e scheda nel portale.')) return;
      UI.busy = true; UI.err = ''; render();
      try {
        await writeConsent('revocato', (DATA.consenso && DATA.consenso.firma) || '');
        UI.showPrivacy = false; UI.declined = false; DATA = null; render(); await load();
      } catch (e) { UI.err = String(e.message) === 'OFFLINE' ? 'Nessuna connessione: riprova quando sei online.' : human(e); }
      UI.busy = false; render();
    },
  };
  $app.addEventListener('click', ev => {
    const el = ev.target.closest('[data-act]');
    if (el && actions[el.dataset.act]) { ev.preventDefault(); actions[el.dataset.act](el); }
  });
  // allenamento in corso: kg, ripetizioni e note si salvano mentre si scrive (senza ridisegnare la pagina)
  $app.addEventListener('input', ev => {
    if (ev.target.form && ev.target.form.id === 'f-reset') { pwCheck(ev.target.form); return; }
    const k = ev.target.dataset && ev.target.dataset.run, r = getRun();
    if (!k || !r) return;
    if (k === 'note') r.note = ev.target.value.slice(0, 1000);
    else { const [i, j, f] = k.split(':'); r.items[Number(i)].sets[Number(j)][f] = ev.target.value.trim().slice(0, 10); }
    saveRun();
  });
  $app.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (ev.target.classList.contains('kg-f')) {
      const v = String(new FormData(ev.target).get('kg') || '').trim().replace(/\s+/g, ' ').replace(/\s*kg$/i, '');
      if (!/\d/.test(v)) return;
      const k = ev.target.dataset.k, all = kgAll(), l = all[k] || (all[k] = []), d = todayISO();
      if (l.length && l[l.length - 1].d === d) l[l.length - 1].kg = v; else l.push({ d, kg: v });
      if (l.length > 100) l.splice(0, l.length - 100);
      if (!kgStore(all)) alert('Spazio esaurito sul telefono: impossibile salvare.');
      render();
      return;
    }
    const f = new FormData(ev.target);
    if (ev.target.id === 'f-reset') {
      // controllo prima dell'invio, senza ridisegnare (le password scritte restano nei campi)
      const pw = String(f.get('pw') || ''), m = !pwOk(pw) ? 'La password deve avere almeno 8 caratteri, una maiuscola, un numero e un simbolo.' : pw !== f.get('pw2') ? 'Le due password non coincidono.' : '';
      if (m) {
        let e = ev.target.querySelector('.err');
        if (!e) { e = document.createElement('div'); e.className = 'err'; ev.target.querySelector('button').before(e); }
        e.textContent = m;
        return;
      }
    }
    UI.err = UI.msg = ''; UI.busy = true; render();
    try {
      if (ev.target.id === 'f-reset') {
        const pw = String(f.get('pw') || ''), pw2 = String(f.get('pw2') || '');
        if (!pwOk(pw)) throw new Error('La password deve avere almeno 8 caratteri, una maiuscola, un numero e un simbolo.');
        if (pw !== pw2) throw new Error('Le due password non coincidono.');
        await post(`${ID}resetPassword?key=${CFG.apiKey}`, { oobCode: UI.reset.code, newPassword: pw });
        logout(); DATA = null; UI.reset.done = true;
      } else if (ev.target.id === 'f-login') {
        await login(String(f.get('email')).trim(), String(f.get('password')));
        UI.busy = false; render(); await load();
      } else if (ev.target.id === 'f-consent') {
        const firma = String(f.get('firma') || '').trim().replace(/\s+/g, ' ');
        if (!f.get('ok') || firma.length < 3) throw new Error('Spunta la casella e scrivi nome e cognome.');
        await writeConsent('accettato', firma);
        DATA = null; UI.busy = false; render(); await load(); window.scrollTo(0, 0);
      } else {
        await post(`${ID}sendOobCode?key=${CFG.apiKey}`, { requestType: 'PASSWORD_RESET', email: String(f.get('email')).trim() }, { 'X-Firebase-Locale': 'it' });
        UI.msg = 'Se l\'email è registrata riceverai a breve il link (controlla anche lo spam).';
      }
    } catch (e) { UI.err = String(e.message) === 'OFFLINE' ? 'Nessuna connessione.' : human(e); }
    UI.busy = false; render();
  });

  // ---------------------------------------------------------------- avvio
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  (async () => { if (await startReset()) return; render(); if (sess()) { await load(); render(); } })();
})();
