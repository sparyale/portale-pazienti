// Figura animata degli esercizi e calcolo dei bracci di momento.
// Ogni esercizio descrive 2 o più pose chiave (angoli assoluti dei segmenti, in gradi: 0 = verso l'alto, 90 = avanti/destra,
// 180 = verso il basso) oppure posizioni da raggiungere con mani/piedi (cinematica inversa). L'animazione va dalla prima
// all'ultima posa e torna indietro.
// Braccio di momento: distanza perpendicolare tra l'articolazione e la linea d'azione della resistenza (peso = verticale,
// cavo = verso la puleggia, macchina = direzione o profilo della macchina). In cm: la figura è in scala ~1 px = 1 cm.
// L'attivazione dei muscoli di un'articolazione segue il momento richiesto a quell'articolazione istante per istante.
'use strict';

const Figura = (() => {
  const L = { torso: 52, neck: 8, head: 11, uarm: 30, farm: 27, thigh: 44, shank: 42, foot: 17, heel: 6, shW: 17, hipW: 9 };
  const FLOOR = 245;
  const R = Math.PI / 180;
  const dir = a => [Math.sin(a * R), -Math.cos(a * R)];
  const ang = (x, y) => Math.atan2(x, -y) / R;
  const mv = (p, a, l) => { const d = dir(a); return [p[0] + d[0] * l, p[1] + d[1] * l]; };
  const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const minus = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const len = v => Math.hypot(v[0], v[1]);
  const unit = v => { const l = len(v) || 1; return [v[0] / l, v[1] / l]; };
  const f1 = x => (Math.round(x * 10) / 10).toString();

  const MUSCLES = {
    pettorali: 'Pettorali', deltoide_ant: 'Deltoide anteriore', deltoide_lat: 'Deltoide laterale', deltoide_post: 'Deltoide posteriore',
    bicipiti: 'Bicipiti', tricipiti: 'Tricipiti', avambracci: 'Avambracci', addominali: 'Addominali', obliqui: 'Obliqui',
    trapezio: 'Trapezio e romboidi', dorsali: 'Gran dorsale', erettori: 'Erettori spinali', glutei: 'Grande gluteo',
    abduttori: 'Medio gluteo (abduttori)', quadricipiti: 'Quadricipiti', femorali: 'Ischiocrurali', adduttori: 'Adduttori', polpacci: 'Polpacci',
  };
  const JOINTS = { S: 'Spalla', E: 'Gomito', H: 'Anca', K: 'Ginocchio', A: 'Caviglia' };
  const JOINT_COLORS = { S: '#2f80c9', E: '#8a5cd0', H: '#d0587e', K: '#e08a1e', A: '#2a9d8f' };

  // ---------------------------------------------------------------- interpolazione delle pose
  const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
  function lerp(a, b, t) {
    if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
    if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => lerp(x, b[i], t));
    if (isObj(a) && isObj(b)) return mix(a, b, t);
    return t < 0.5 ? a : b;
  }
  function mix(A, B, t) {
    const o = {};
    for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) o[k] = k in A && k in B ? lerp(A[k], B[k], t) : (k in A ? A[k] : B[k]);
    return o;
  }
  const ease = s => s * s * (3 - 2 * s);
  // u in [0,1): andata (0 -> 0.5) e ritorno (0.5 -> 1); s = avanzamento lungo le pose (0 = prima, 1 = ultima)
  function poseAt(ex, u) {
    const F = ex.frames, n = F.length - 1;
    const s = u < 0.5 ? u * 2 : 2 - u * 2;
    // accelerazione e frenata solo all'inizio e alla fine dell'intero movimento: le pose intermedie
    // sono punti di passaggio, non soste (es. lento avanti: un'unica alzata)
    const x = Math.min(n - 1e-9, ease(s) * n), i = Math.floor(x);
    return { p: mix(F[i], F[i + 1], x - i), s };
  }

  // cinematica inversa a due segmenti: radice P, punto da raggiungere T, verso di piegatura sgn (+1 / -1)
  function ik(P, T, l1, l2, sgn) {
    let d = minus(T, P), dist = len(d);
    const max = l1 + l2 - 0.01, min = Math.abs(l1 - l2) + 0.01;
    if (dist > max) { T = plus(P, [d[0] / dist * max, d[1] / dist * max]); d = minus(T, P); dist = max; }
    if (dist < min) { T = plus(P, [d[0] / (dist || 1) * min, d[1] / (dist || 1) * min]); d = minus(T, P); dist = min; }
    const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const M = [P[0] + a * d[0] / dist, P[1] + a * d[1] / dist];
    const J = [M[0] - sgn * h * d[1] / dist, M[1] + sgn * h * d[0] / dist];
    return { J, T, a1: ang(J[0] - P[0], J[1] - P[1]), a2: ang(T[0] - J[0], T[1] - J[1]) };
  }
  const target = (spec, J) => (typeof spec[0] === 'number' ? spec : plus(J[spec[0]], spec[1] || [0, 0]));

  // ---------------------------------------------------------------- posizioni delle articolazioni
  function solve(ex, p) {
    const J = (ex.view || 'side') === 'side' ? solveSide(ex, p) : solveFront(ex, p);
    // rot: rotazione dell'intera figura attorno al punto di ancoraggio (es. plank laterale, figura sdraiata su un fianco)
    if (p.rot) {
      const c = J[(ex.anchor || {}).at || 'C'], a = p.rot * R, co = Math.cos(a), si = Math.sin(a);
      for (const k in J) if (Array.isArray(J[k]) && J[k] !== c) { const d = minus(J[k], c); J[k] = [c[0] + d[0] * co - d[1] * si, c[1] + d[0] * si + d[1] * co]; }
    }
    return J;
  }
  function anchorShift(ex, p, J, def) {
    const an = { ...def, ...(ex.anchor || {}) };
    const pos = p.ap || an.pos;
    const off = minus(pos, J[an.at]);
    for (const k in J) J[k] = plus(J[k], off);
  }
  function solveSide(ex, p) {
    const J = { H: [0, 0] };
    J.S = mv(J.H, p.t, L.torso);
    if (!p.legIK) { J.K = mv(J.H, p.th, L.thigh); J.A = mv(J.K, p.sh, L.shank); J.T = mv(J.A, p.ft ?? 90, L.foot); }
    // uaS: lunghezza apparente del braccio quando è aperto di lato (scorcio nella vista laterale)
    const ul = L.uarm * (p.uaS ?? 1);
    if (!p.armIK) { J.E = mv(J.S, p.ua, ul); J.W = mv(J.E, p.fa, L.farm * (p.faS ?? 1)); }
    anchorShift(ex, p, J, { at: 'A', pos: [150, 238] });
    if (p.legIK) { const r = ik(J.H, target(p.legIK, J), L.thigh, L.shank, p.kb ?? 1); J.K = r.J; J.A = r.T; J.T = mv(J.A, p.ft ?? 90, L.foot); }
    if (p.armIK) { const r = ik(J.S, target(p.armIK, J), ul, L.farm, p.eb ?? 1); J.E = r.J; J.W = r.T; }
    J.heel = mv(J.A, (p.ft ?? 90) + 180, L.heel);
    J.head = mv(J.S, p.t + (p.hd || 0), L.neck + L.head);
    // arti dalla parte opposta (se non indicati coincidono con quelli in primo piano)
    if (p.legIK2) { const r = ik(J.H, target(p.legIK2, J), L.thigh, L.shank, p.kb2 ?? p.kb ?? 1); J.K2 = r.J; J.A2 = r.T; J.T2 = mv(J.A2, p.ft2 ?? p.ft ?? 90, L.foot); }
    else if (p.th2 !== undefined) { J.K2 = mv(J.H, p.th2, L.thigh); J.A2 = mv(J.K2, p.sh2 ?? p.sh, L.shank); J.T2 = mv(J.A2, p.ft2 ?? p.ft ?? 90, L.foot); }
    if (p.armIK2) { const r = ik(J.S, target(p.armIK2, J), ul, L.farm, p.eb2 ?? p.eb ?? 1); J.E2 = r.J; J.W2 = r.T; }
    else if (p.ua2 !== undefined) { J.E2 = mv(J.S, p.ua2, L.uarm); J.W2 = mv(J.E2, p.fa2 ?? p.fa, L.farm); }
    return J;
  }
  // vista frontale (in piedi o seduti) e "sezione" (sdraiati visti dai piedi o busto flesso visto da davanti)
  function solveFront(ex, p) {
    const sec = ex.view === 'section';
    const J = { C: [0, 0] };
    const top = sec ? [0, 0] : mv(J.C, p.t || 0, L.torso * (p.tS ?? 1));
    J.top = top;
    J.Sr = plus(top, sec ? [19, -2] : [L.shW, 0]); J.Sl = plus(top, sec ? [-19, -2] : [-L.shW, 0]);
    J.Hr = [L.hipW, 0]; J.Hl = [-L.hipW, 0];
    if (!sec && ex.legs !== false) {
      const tl = L.thigh * (p.thS ?? (ex.seated ? 0.32 : 1));
      J.Kr = mv(J.Hr, p.th ?? 180, tl); J.Ar = mv(J.Kr, p.sh ?? 180, L.shank * (p.shS ?? 1));
      J.Kl = mv(J.Hl, -(p.th ?? 180), tl); J.Al = mv(J.Kl, -(p.sh ?? 180), L.shank * (p.shS ?? 1));
    }
    const ul = L.uarm * (p.uaS ?? 1);
    if (!p.armIK) {
      J.Er = mv(J.Sr, p.ua, ul); J.Wr = mv(J.Er, p.fa, L.farm * (p.faS ?? 1));
      J.El = mv(J.Sl, -p.ua, ul); J.Wl = mv(J.El, -p.fa, L.farm * (p.faS ?? 1));
    }
    anchorShift(ex, p, J, sec ? { at: 'C', pos: [150, 150] } : { at: 'Ar', pos: [160, 238] });
    if (p.armIK) {
      const T = target(p.armIK, J), cx = J.C[0];
      const r = ik(J.Sr, T, ul, L.farm, p.eb ?? 1), l = ik(J.Sl, [2 * cx - T[0], T[1]], ul, L.farm, -(p.eb ?? 1));
      J.Er = r.J; J.Wr = r.T; J.El = l.J; J.Wl = l.T;
    }
    J.head = sec ? plus(J.C, ex.section === 'prone' ? [0, -12] : [0, -15]) : mv(J.top, p.t || 0, (L.neck + L.head) * (p.hS ?? 1));
    Object.assign(J, { S: J.Sr, E: J.Er, W: J.Wr, H: J.Hr, K: J.Kr, A: J.Ar });
    return J;
  }

  // ---------------------------------------------------------------- bracci di momento
  function curve(arr, s) {
    if (!arr) return 1;
    const x = s * (arr.length - 1), i = Math.min(arr.length - 2, Math.floor(x));
    return arr[i] + (arr[i + 1] - arr[i]) * (x - i);
  }
  function torques(ex, J, s) {
    const ld = ex.load || { type: 'gravity', at: 'W' };
    const out = {};
    if (ld.type === 'profile') { for (const j of ex.joints) out[j] = 30 * curve(ld.curve[j], s); return out; }
    if (ld.type === 'bridge') {
      // carico sul bacino sostenuto da spalle (panca) e piedi: momento all'anca e al ginocchio
      const P = J[ld.at], xs = J[ld.sup[0]][0], xa = J[ld.sup[1]][0], span = Math.abs(xa - xs) || 1;
      const rs = Math.abs(xa - P[0]) / span, ra = Math.abs(P[0] - xs) / span;
      for (const j of ex.joints) out[j] = j === 'H' ? rs * Math.abs(P[0] - xs) : ra * Math.abs(xa - J[j][0]);
      return out;
    }
    const P = plus(J[ld.at], ld.off || [0, 0]);
    if (ld.bw) {
      // peso corporeo + carico (ld.bw = carico / peso corporeo): momento delle masse che stanno sopra l'articolazione
      const at = (a, b, f) => a[0] + (b[0] - a[0]) * f;
      const hat = { x: at(J.H, J.S, 0.6), w: 0.62 }, thigh = { x: at(J.H, J.K, 0.43), w: 0.2 }, shank = { x: at(J.K, J.A, 0.43), w: 0.09 }, load = { x: P[0], w: ld.bw };
      const above = { H: [hat, load], K: [hat, thigh, load], A: [hat, thigh, shank, load], S: [load], E: [load] };
      for (const j of ex.joints) out[j] = Math.abs(above[j].reduce((sum, m) => sum + m.w * (m.x - J[j][0]), 0)) / (1 + ld.bw) * 1.6;
      return out;
    }
    let u = [0, 1], mag = 1;
    if (ld.type === 'cable') u = unit(minus(ld.from, P));
    if (ld.type === 'band') {
      // elastico: verso l'ancoraggio, con intensità che cresce con l'allungamento
      const F = typeof ld.from === 'string' ? J[ld.from] : ld.from, d = minus(F, P);
      u = unit(d); mag = Math.max(0.15, (len(d) - (ld.rest || 0)) / 40);
    }
    if (ld.type === 'dir') u = unit(ld.v);
    for (const j of ex.joints) {
      const r = minus(P, J[j]);
      out[j] = ld.type === 'perp' ? len(r) * curve(ld.cam, s) : Math.abs(r[0] * u[1] - r[1] * u[0]) * mag;
    }
    return out;
  }
  function state(ex, u) {
    const { p, s } = poseAt(ex, u);
    const J = solve(ex, p);
    return { u, s, p, J, tq: ex.base ? {} : torques(ex, J, s) }; // le viste aggiuntive prendono i carichi da quella principale
  }
  // statistiche sull'intero ciclo (memorizzate per esercizio)
  const cache = new Map();
  function stats(ex) {
    const key = ex.id + ':' + (ex.rev || 0);
    if (cache.has(key)) return cache.get(key);
    const N = 72, samples = [];
    for (let i = 0; i < N; i++) samples.push(state(ex, i / N));
    const jmax = {};
    for (const j of ex.joints) jmax[j] = Math.max(...samples.map(x => x.tq[j]));
    const gmax = Math.max(1e-6, ...Object.values(jmax));
    const st = { samples, jmax, gmax };
    cache.set(key, st);
    return st;
  }
  function activations(ex, tq) {
    const st = stats(ex), a = {};
    for (const [m, j, w = 1] of ex.muscles) {
      // ogni muscolo segue il momento della sua articolazione rispetto al massimo di quell'articolazione nel movimento;
      // l'importanza relativa dei muscoli è data dal peso w
      const v = j && st.jmax[j] > 1e-6 ? 0.12 + 0.88 * tq[j] / st.jmax[j] : 0.45;
      a[m] = Math.max(a[m] || 0, Math.min(1, v * w));
    }
    return a;
  }
  // fase concentrica: prima metà (andata) o seconda (ritorno) del ciclo
  const concHalf = ex => (ex.conc === 'second' ? [0.5, 1] : [0, 0.5]);
  // ex.angles: angoli reali di riferimento quando la vista laterale non li mostra (es. spalla abdotta nello shoulder press)
  function jointAngle(ex, J, j, s) {
    if (ex.angles && ex.angles[j] && s !== undefined) return ex.angles[j][0] + (ex.angles[j][1] - ex.angles[j][0]) * s;
    const at = (a, b, c) => { const v1 = unit(minus(a, b)), v2 = unit(minus(c, b)); return Math.acos(Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1]))) / R; };
    if (j === 'K') return at(J.H, J.K, J.A);
    if (j === 'E') return at(J.S, J.E, J.W);
    if (j === 'A') return at(J.K, J.A, J.T || mv(J.A, 90, L.foot));
    if (j === 'H') return at(J.S, J.H, J.K);
    if (j === 'S') return (ex.view || 'side') === 'side' ? at(J.H, J.S, J.E) : at(plus(J.S, [0, 10]), J.S, J.E);
    return 0;
  }
  // momento di massimo sforzo (articolazione principale) nella fase concentrica
  function peak(ex) {
    const st = stats(ex), j = ex.joints[0], [a, b] = concHalf(ex);
    let best = null;
    for (const x of st.samples) if (x.u >= a - 1e-9 && x.u <= b + 1e-9 && (!best || x.tq[j] > best.tq[j])) best = x;
    if (!best) return null;
    const frac = (best.u - a) / (b - a);
    const where = frac < 0.2 ? "all'inizio della fase concentrica" : frac > 0.8 ? 'alla fine della fase concentrica' : 'a metà della fase concentrica';
    return { u: best.u, joint: j, angle: Math.round(jointAngle(ex, best.J, j, best.s)), arm: best.tq[j], where, profile: (ex.load || {}).type === 'profile', bw: !!(ex.load || {}).bw };
  }

  // ---------------------------------------------------------------- disegno
  const COL = { body: '#b4bec4', far: '#d9dfe2', head: '#b4bec4', machine: '#6c777d', bench: '#30373c', metal: '#24292d', floor: '#d5dde1', edge: '#7f8c93', edgeFar: '#bfc8cc' };
  function heat(a) {
    const c0 = [244, 168, 118], c1 = [212, 42, 30];
    const t = Math.max(0, Math.min(1, (a - 0.1) / 0.9));
    return `rgb(${c0.map((x, i) => Math.round(x + (c1[i] - x) * t)).join(',')})`;
  }
  const line = (a, b, w, c, extra = '') => `<line x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"${extra}/>`;
  const circle = (c, r, fill, extra = '') => `<circle cx="${f1(c[0])}" cy="${f1(c[1])}" r="${f1(r)}" fill="${fill}"${extra}/>`;
  // fascia muscolare lungo un segmento (usata solo dove non c'è un contorno volumetrico)
  function stripe(P, Q, w, side, act, t0 = 0.12, t1 = 0.88) {
    if (!act || act < 0.08) return '';
    const d = minus(Q, P), l = len(d), du = unit(d), n = [-du[1], du[0]];
    const o = side * w * 0.22;
    const a = [P[0] + d[0] * t0 + n[0] * o, P[1] + d[1] * t0 + n[1] * o], b = [P[0] + d[0] * t1 + n[0] * o, P[1] + d[1] * t1 + n[1] * o];
    return l > 1 ? line(a, b, w * 0.5, heat(act), ` opacity="${(0.45 + 0.55 * act).toFixed(2)}"`) : '';
  }

  // ---- corpo "volumetrico": contorni morbidi, sfumatura grigia come un cilindro illuminato dall'alto a sinistra,
  // muscoli al lavoro colorati sul corpo
  // contorno chiuso morbido (Catmull-Rom → curve di Bézier)
  function smooth(pts) {
    const n = pts.length; let d = `M${f1(pts[0][0])},${f1(pts[0][1])}`;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)},${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)},${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])},${f1(p2[1])}`;
    }
    return d + 'Z';
  }
  // punto nel riferimento di un segmento: t lungo P→Q, o in perpendicolare (+ = normale [-dy, dx])
  const loc = (P, Q, t, o) => { const d = minus(Q, P), u = unit(d); return [P[0] + d[0] * t - u[1] * o, P[1] + d[1] * t + u[0] * o]; };
  const LIGHT = unit([-0.55, -1]);
  let DEFS = [], GID = 0, GPRE = 'fg';
  const TONES = {
    near: ['#e1e6e9', '#c2cbd0', '#8d999f'], far: ['#eef1f3', '#dde3e6', '#c3ccd0'],
  };
  // sfumatura lungo la direzione A→B (A = lato in luce)
  function grad(A, B, tone) {
    const id = GPRE + (DEFS.length + 1), c = TONES[tone];
    DEFS.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f1(A[0])}" y1="${f1(A[1])}" x2="${f1(B[0])}" y2="${f1(B[1])}"><stop offset="0" stop-color="${c[0]}"/><stop offset="0.4" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>`);
    return `url(#${id})`;
  }
  // sfumatura trasversale a un segmento, con il lato in luce verso la sorgente
  function crossGrad(P, Q, w, tone, t = 0.5) {
    const d = unit(minus(Q, P)), n = [-d[1], d[0]], s = n[0] * LIGHT[0] + n[1] * LIGHT[1] >= 0 ? 1 : -1;
    return grad(loc(P, Q, t, s * w), loc(P, Q, t, -s * w), tone);
  }
  const shape = (d, fill, tone, extra = '') => `<path d="${d}" fill="${fill}" data-k="${tone === 'far' ? COL.edgeFar : COL.edge}" stroke-linejoin="round"${extra}/>`;
  // gruppo di parti del corpo: prima tutti i contorni, poi tutti i riempimenti → un'unica sagoma senza cuciture
  const STK = / data-k="([^"]*)"/g;
  const group = (...parts) => {
    const h = parts.join('');
    return h.replace(STK, ' stroke="$1" stroke-width="1.9"') + h.replace(STK, ' stroke="none"');
  };
  // segmento del corpo: prof = [[t, mezza larghezza lato +, mezza larghezza lato -], ...]
  function seg(P, Q, prof, tone = 'near') {
    if (len(minus(Q, P)) < 0.5) Q = plus(P, [0, 0.5]);
    const l = len(minus(Q, P)), a = prof[0], b = prof[prof.length - 1];
    const pts = [loc(P, Q, a[0] - (a[1] + a[2]) * 0.4 / l, (a[1] - a[2]) / 2)];
    for (const [t, w] of prof) pts.push(loc(P, Q, t, w));
    pts.push(loc(P, Q, b[0] + (b[1] + b[2]) * 0.4 / l, (b[1] - b[2]) / 2));
    for (let i = prof.length - 1; i >= 0; i--) pts.push(loc(P, Q, prof[i][0], -prof[i][2]));
    const w = Math.max(...prof.map(x => Math.max(x[1], x[2])));
    return shape(smooth(pts), crossGrad(P, Q, w, tone), tone);
  }
  function ball(c, r, tone = 'near') {
    const A = plus(c, [LIGHT[0] * r, LIGHT[1] * r]), B = plus(c, [-LIGHT[0] * r, -LIGHT[1] * r]);
    return circle(c, r, grad(A, B, tone), ` data-k="${tone === 'far' ? COL.edgeFar : COL.edge}"`);
  }
  // ventre muscolare sul segmento: lato +1/-1 (0 = al centro), da t0 a t1, w = mezza larghezza del segmento
  function musc(P, Q, w, side, a, t0 = 0.12, t1 = 0.88) {
    if (!a || a < 0.08 || len(minus(Q, P)) < 1) return '';
    const tm = (t0 + t1) / 2, s = side || 0;
    const pts = s ? [loc(P, Q, t0, s * w * 0.4), loc(P, Q, tm, s * w * 0.9), loc(P, Q, t1, s * w * 0.4), loc(P, Q, tm, -s * w * 0.05)]
      : [loc(P, Q, t0, 0), loc(P, Q, tm, w * 0.72), loc(P, Q, t1, 0), loc(P, Q, tm, -w * 0.72)];
    return `<path d="${smooth(pts)}" fill="${heat(a)}" opacity="${(0.5 + 0.5 * a).toFixed(2)}"/>`;
  }
  const PROF = {
    thigh: [[0.04, 9.5, 9.5], [0.42, 8.6, 9], [0.95, 6, 6]],
    shank: [[0.04, 5.6, 5.4], [0.3, 7.4, 5], [0.95, 3.6, 3.4]],
    foot: [[0.04, 3.4, 3], [0.6, 2.8, 2.4], [0.96, 1.9, 1.7]],
    uarm: [[0.04, 6.4, 6.4], [0.45, 5.8, 5.6], [0.95, 4.2, 4.2]],
    farm: [[0.04, 4.6, 4.6], [0.3, 4.9, 4.7], [0.95, 3, 3]],
    torso: [[-0.04, 9, 11], [0.3, 8, 7.6], [0.7, 11, 10.4], [0.97, 7.5, 8.2]],
    neck: [[0, 4.6, 4.6], [0.9, 4, 4]],
    thighF: [[0.04, 8, 8], [0.35, 8.6, 8.6], [0.95, 5.6, 5.6]],
    shankF: [[0.04, 5.4, 5.4], [0.3, 6.4, 6.4], [0.95, 3.6, 3.6]],
  };
  // direzione dell'avambraccio (gomito -> mano); se è in forte scorcio il manubrio resta orizzontale
  const farmDir = (E, W) => { const v = minus(W, E); return len(v) > 6 ? unit(v) : [0, 1]; };
  // manubrio visto dal lato dell'impugnatura, perpendicolare all'avambraccio.
  // k = 1: di profilo pieno; k < 1: di tre quarti (impugnatura più corta, dischi che si vedono in parte di faccia)
  // axis: 'v' = verticale (goblet, tenuto per il disco superiore); 'farm' = in linea con le braccia (pullover)
  function dumbbell(W, E, k, axis) {
    let d = farmDir(E, W), n = [-d[1], d[0]];
    if (axis === 'v') { W = plus(W, [0, 11]); n = [0, 1]; d = [-1, 0]; k = 1; }
    if (axis === 'farm') { W = plus(W, [d[0] * 11, d[1] * 11]); n = d; d = [-n[1], n[0]]; k = 1; }
    const hl = 9 * k + 4;
    const rot = (Math.atan2(d[1], d[0]) * 180 / Math.PI - 90).toFixed(1);
    const plate = (c, lite) => `<ellipse cx="${f1(c[0])}" cy="${f1(c[1])}" rx="${f1(Math.max(2.6, 5 * Math.sqrt(1 - k * k)))}" ry="7.5" transform="rotate(${rot} ${f1(c[0])} ${f1(c[1])})" fill="${lite ? '#3a4247' : COL.metal}" stroke="#4a555b" stroke-width="1"/>`;
    const a = plus(W, [n[0] * hl, n[1] * hl]), b = plus(W, [-n[0] * hl, -n[1] * hl]);
    return plate(b, false) + line(plus(W, [n[0] * (hl - 1), n[1] * (hl - 1)]), plus(W, [-n[0] * (hl - 1), -n[1] * (hl - 1)]), 3, COL.metal) + plate(a, k < 1);
  }
  // maniglia del cavo / dell'elastico nel pugno
  const handleAt = (W, E) => { const d = farmDir(E, W), n = [-d[1] * 5, d[0] * 5]; return line(plus(W, n), minus(W, n), 4, COL.metal); };
  function equipment(kind, at, J, ex, view) {
    if (!kind || kind === 'none') return '';
    const P = plus(typeof at === 'string' ? J[at] : at, (ex.equip && ex.equip.off) || [0, 0]);
    if (view === 'side') {
      if (kind === 'barbell' || kind === 'ez') return plateSide(P, kind === 'ez' ? 16 : 22);
      // di lato: presa neutra = manubrio di profilo; presa prona/supina = di tre quarti
      if (kind === 'dumbbell') return dumbbell(P, J.E, ex.equip.grip === 'neutral' ? 1 : 0.6, ex.equip.axis);
      if (kind === 'kettlebell') return kb(P);
      if (kind === 'ball') return circle(P, 11, '#8a6f5a') + line(plus(P, [-11, 0]), plus(P, [11, 0]), 1.2, '#6e5646');
      if (kind === 'handle') return handleAt(P, J.E);
      if (kind === 'latbar') return circle(P, 3.4, COL.metal);
      if (kind === 'pad') return circle(P, 7, COL.machine);
      return '';
    }
    // vista frontale / sezione / dall'alto: attrezzo su entrambe le mani
    const Wr = J.Wr, Wl = J.Wl;
    if (kind === 'barbell' || kind === 'ez' || kind === 'latbar') {
      // lunghezza fissa, centrata tra le mani
      const y = (Wr[1] + Wl[1]) / 2, cx = (Wr[0] + Wl[0]) / 2, half = ((ex.equip && ex.equip.len) || (kind === 'latbar' ? 124 : 150)) / 2;
      const x0 = cx - half, x1 = cx + half;
      if (kind === 'latbar') return `<path d="M${f1(x0)},${f1(y + 7)} L${f1(x0 + 14)},${f1(y)} L${f1(x1 - 14)},${f1(y)} L${f1(x1)},${f1(y + 7)}" fill="none" stroke="${COL.metal}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`;
      const pl = x => `<rect x="${f1(x - 4.5)}" y="${f1(y - 20)}" width="9" height="40" rx="2" fill="${COL.metal}" stroke="#4a555b" stroke-width="1"/>`;
      return line([x0 - 6, y], [x1 + 6, y], 3.4, COL.metal) + pl(x0 + 4) + pl(x1 - 4);
    }
    // di fronte / dai piedi / dall'alto: presa prona/supina = di profilo; presa neutra = di tre quarti
    if (kind === 'dumbbell') { const k = ex.equip.grip === 'neutral' ? 0.6 : 1; return dumbbell(Wr, J.Er, k, ex.equip.axis) + dumbbell(Wl, J.El, k, ex.equip.axis); }
    if (kind === 'handle') return handleAt(Wr, J.Er) + handleAt(Wl, J.El);
    if (kind === 'kettlebell') return kb(Wr) + kb(Wl);
    if (kind === 'pad') return circle(Wr, 6, COL.machine) + circle(Wl, 6, COL.machine);
    return '';
  }
  // disco visto di lato (bilanciere, leg press)
  const plateSide = (P, r) => circle(P, r, COL.metal, ' opacity="0.94"') + `<circle cx="${f1(P[0])}" cy="${f1(P[1])}" r="${f1(r - 7)}" fill="none" stroke="#4a555b" stroke-width="1.5"/>` + circle(P, 3.5, '#aab4b9');
  // kettlebell: maniglia nel punto di presa, sfera sotto
  const kb = P => `<path d="M${f1(P[0] - 5)},${f1(P[1] + 4)} L${f1(P[0] - 5)},${f1(P[1] - 2)} Q${f1(P[0])},${f1(P[1] - 7)} ${f1(P[0] + 5)},${f1(P[1] - 2)} L${f1(P[0] + 5)},${f1(P[1] + 4)}" fill="none" stroke="${COL.metal}" stroke-width="2.6"/>` + circle(plus(P, [0, 11]), 9, COL.metal);
  // pacco pesi della macchina: telaio, guide, piastre (le ultime k salgono con il movimento) e puleggia in alto
  function stack(x, prog) {
    const w = x.w || 26, top = x.top ?? 40, cx = x.x, n = x.n || 10, k = x.k || 4, lift = (x.lift ?? 16) * prog, bot = x.bot ?? FLOOR;
    let s = line([cx - w / 2 - 3, bot], [cx - w / 2 - 3, top], 4, COL.machine) + line([cx + w / 2 + 3, bot], [cx + w / 2 + 3, top], 4, COL.machine) + line([cx - w / 2 - 6, top], [cx + w / 2 + 6, top], 5, COL.machine);
    s += line([cx - 4, bot - 2], [cx - 4, top + 8], 1.2, '#9aa5ab') + line([cx + 4, bot - 2], [cx + 4, top + 8], 1.2, '#9aa5ab');
    for (let i = 0; i < n; i++) {
      const y = bot - 4 - (i + 1) * 6 - (i >= n - k ? lift : 0);
      s += `<rect x="${f1(cx - w / 2)}" y="${f1(y)}" width="${w}" height="5" rx="1" fill="${COL.metal}"/>`;
    }
    const yTop = bot - 4 - n * 6 - lift;
    s += line([cx, yTop], [cx, top + 6], 1.4, '#55656d') + circle([cx, top + 6], 4.5, '#3c464c') + circle([cx, top + 6], 1.6, '#aab4b9');
    return s;
  }
  function props(list, J, when, stt, ex) {
    const prog = stt ? ((ex && ex.conc === 'second') ? 1 - stt.s : stt.s) : 0;
    return (list || []).filter(x => (x.front ? 'front' : 'back') === when).map(x => {
      const pt = v => (v === 'mid' ? [(J.Wr[0] + J.Wl[0]) / 2, (J.Wr[1] + J.Wl[1]) / 2] : typeof v === 'string' ? J[v] : v);
      if (x.t === 'rect') return `<rect x="${x.x}" y="${x.y}" width="${x.w}" height="${x.h}" rx="${x.rx ?? 2}" fill="${x.c || COL.bench}"${x.rot ? ` transform="rotate(${x.rot} ${x.cx ?? x.x} ${x.cy ?? x.y})"` : ''}/>`;
      if (x.t === 'line') return line(plus(pt(x.a), x.offA || [0, 0]), plus(pt(x.b), x.offB || [0, 0]), x.w || 6, x.c || COL.bench);
      if (x.t === 'path') return `<polyline points="${x.pts.map(v => pt(v).map(f1).join(',')).join(' ')}" fill="none" stroke="${x.c || COL.machine}" stroke-width="${x.w || 5}" stroke-linecap="round" stroke-linejoin="round"/>`;
      if (x.t === 'circle') return circle(plus(pt(x.c), x.off || [0, 0]), x.r || 6, x.fill || COL.machine);
      if (x.t === 'stack') return stack(x, x.inv ? 1 - prog : prog);
      if (x.t === 'plate') return plateSide(plus(pt(x.at), x.off || [0, 0]), x.r || 14);
      if (x.t === 'pulley') { const c = pt(x.c); return circle(c, x.r || 5, '#3c464c') + circle(c, 1.6, '#aab4b9'); }
      if (x.t === 'band' || x.t === 'strap') {
        // elastico (arancione, più sottile quando è allungato) o cinghia da sospensione (TRX)
        const mirror = v => (typeof v === 'string' ? J[v.replace(/r$/, 'l')] : [2 * J.C[0] - v[0], v[1]]);
        const ends = x.both && J.Wl ? [[pt(x.from), J.Wr], [mirror(x.from), J.Wl]] : [[pt(x.from), pt(x.to)]];
        return ends.map(([a, b]) => (x.t === 'strap' ? line(a, b, 2.6, '#c9952f') + circle(a, 3.5, 'none', ` stroke="${COL.metal}" stroke-width="2"`)
          : line(a, b, Math.max(1.6, 4 - len(minus(b, a)) / 60), '#e07a3f', ' opacity="0.9"'))).join('');
      }
      if (x.t === 'pad') return circle(plus(pt(x.at), x.off || [0, 0]), x.r || 7, x.fill || COL.machine);
      if (x.t === 'cable') {
        const ends = x.to === 'W' && J.Wl && x.both ? [[x.from, J.Wr], [[2 * J.C[0] - x.from[0], x.from[1]], J.Wl]] : [[x.from, pt(x.to)]];
        return ends.map(([a, b]) => line(a, b, 1.4, '#55656d') + circle(a, 5, '#3c464c') + circle(a, 1.6, '#aab4b9')).join('');
      }
      if (x.t === 'plat') {
        const c = plus(pt(x.at), x.off || [0, 0]), d = dir(x.a);
        return line([c[0] - d[0] * x.len / 2, c[1] - d[1] * x.len / 2], [c[0] + d[0] * x.len / 2, c[1] + d[1] * x.len / 2], x.w || 6, x.c || COL.machine);
      }
      return '';
    }).join('');
  }

  // punti di vista: quello principale dell'esercizio più quelli aggiuntivi in ex.alt (stesse fasi e muscoli,
  // geometria propria). L'attivazione dei muscoli viene sempre dalla vista principale.
  const VLABEL = { side: 'Di lato', front: 'Di fronte', section: 'Dai piedi' };
  const viewsCache = new Map();
  function views(ex) {
    if (viewsCache.has(ex)) return viewsCache.get(ex);
    const out = [{ label: ex.vlabel || VLABEL[ex.view || 'side'], ex }];
    (ex.alt || []).forEach((a, i) => out.push({ label: a.vlabel || VLABEL[a.view || 'side'], ex: {
      ...ex, anchor: undefined, props: undefined, vb: undefined, floor: undefined, seated: undefined, section: undefined, legs: undefined,
      ...a, id: ex.id + '~' + (i + 1), base: ex, alt: undefined } }));
    viewsCache.set(ex, out);
    return out;
  }

  // inquadratura: tutte le posizioni del movimento (con attrezzi e pulegge), proporzioni 300:260
  const vbCache = new Map();
  function viewBox(ex) {
    const key = ex.id + ':' + (ex.rev || 0);
    if (vbCache.has(key)) return vbCache.get(key);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const addPt = (p, r = 0) => { x0 = Math.min(x0, p[0] - r); y0 = Math.min(y0, p[1] - r); x1 = Math.max(x1, p[0] + r); y1 = Math.max(y1, p[1] + r); };
    const er = ex.equip ? ({ barbell: 22, ez: 16, dumbbell: 12, kettlebell: 21, ball: 12 }[ex.equip.kind] || 6) : 0;
    for (const s of stats(ex).samples) {
      for (const [k, p] of Object.entries(s.J)) if (Array.isArray(p) && k !== 'top') addPt(p, k === 'head' ? L.head + 2 : 8);
      if (ex.equip) {
        if ((ex.view || 'side') === 'side') addPt(plus(s.J[ex.equip.at || 'W'], ex.equip.off || [0, 0]), er);
        else if (['barbell', 'ez', 'latbar'].includes(ex.equip.kind)) {
          const cx = (s.J.Wr[0] + s.J.Wl[0]) / 2, y = (s.J.Wr[1] + s.J.Wl[1]) / 2, half = (ex.equip.len || (ex.equip.kind === 'latbar' ? 124 : 150)) / 2 + 6;
          addPt([cx - half, y - 20]); addPt([cx + half, y + 20]);
        }
      }
    }
    for (const x of ex.props || []) if ((x.t === 'band' || x.t === 'strap') && Array.isArray(x.from)) addPt(x.from, 6);
    for (const x of ex.props || []) if (x.t === 'cable') { addPt(x.from, 6); if (x.both) addPt([2 * stats(ex).samples[0].J.C[0] - x.from[0], x.from[1]], 6); }
    for (const x of ex.props || []) if (x.t === 'stack' && !x.noFit) { addPt([x.x - (x.w || 26) / 2 - 8, x.top ?? 40]); addPt([x.x + (x.w || 26) / 2 + 8, x.top ?? 40]); }
    for (const x of ex.props || []) if (x.fit) for (const p of x.fit) addPt(p);
    if (ex.floor !== false) y1 = Math.max(y1, FLOOR + 3);
    let w = x1 - x0 + 24, h = y1 - y0 + 20;
    if (w / h < 300 / 260) w = h * 300 / 260; else h = w * 260 / 300;
    w = Math.max(w, 150); h = Math.max(h, 130);
    const cx = (x0 + x1) / 2, vb = [cx - w / 2, Math.min(y0 - 10, y1 + 6 - h), w, h].map(v => Math.round(v));
    vbCache.set(key, vb);
    return vb;
  }

  // figura nella posa dell'istante u, con i muscoli colorati secondo l'attivazione
  function svgFigure(ex, u, opt = {}) {
    const stt = state(ex, u), J = stt.J, base = ex.base || ex, act = activations(base, (ex.base ? state(base, u) : stt).tq);
    const view = ex.view || 'side';
    DEFS = []; GPRE = 'fg' + (++GID).toString(36) + '_';
    const P = PROF, op = a => ` opacity="${(0.5 + 0.5 * a).toFixed(2)}"`;
    let s = '';
    if (ex.floor !== false) {
      // pavimento con ombra morbida sotto la figura
      const xs = Object.values(J).filter(Array.isArray).map(p => p[0]), x0 = Math.min(...xs), x1 = Math.max(...xs);
      s += line([20, FLOOR], [280, FLOOR], 1.5, COL.floor);
      s += `<ellipse cx="${f1((x0 + x1) / 2)}" cy="${FLOOR + 1}" rx="${f1((x1 - x0) / 2 + 14)}" ry="4.5" fill="#24313a" opacity="0.1"/>`;
    }
    s += props(ex.props, J, 'back', stt, base);
    const delt = Math.max(act.deltoide_ant || 0, act.deltoide_lat || 0, act.deltoide_post || 0);
    const deltBlob = (S, r) => (delt > 0.08 ? circle(S, r, heat(delt), op(delt)) : '');
    if (view === 'side') {
      // arti lontani (più chiari)
      const far = [];
      if (J.K2) far.push(seg(J.H, J.K2, P.thigh, 'far'), seg(J.K2, J.A2, P.shank, 'far'), seg(mv(J.A2, (stt.p.ft2 ?? stt.p.ft ?? 90) + 180, L.heel), J.T2, P.foot, 'far'));
      if (J.E2) far.push(seg(J.S, J.E2, P.uarm, 'far'), seg(J.E2, J.W2, P.farm, 'far'), ball(J.W2, 3.6, 'far'));
      if (far.length) s += group(...far);
      // gambe, busto, testa
      s += group(seg(J.K, J.A, P.shank), seg(J.heel, J.T, P.foot), seg(J.H, J.K, P.thigh), seg(J.H, J.S, P.torso),
        seg(J.S, mv(J.S, ang(...minus(J.head, J.S)), L.neck + 3), P.neck), ball(J.head, L.head));
      // muscoli di busto e gambe
      s += musc(J.H, J.S, 11, -1, act.glutei, -0.14, 0.16);
      s += musc(J.H, J.S, 8, 1, Math.max(act.addominali || 0, act.obliqui || 0), 0.08, 0.5) + musc(J.H, J.S, 11, 1, act.pettorali, 0.56, 0.92);
      s += musc(J.H, J.S, 8, -1, act.erettori, 0.06, 0.44) + musc(J.H, J.S, 10.4, -1, act.dorsali, 0.38, 0.82) + musc(J.H, J.S, 8.2, -1, act.trapezio, 0.8, 1.06);
      s += musc(J.H, J.K, 9, -1, act.quadricipiti) + musc(J.H, J.K, 9, 1, act.femorali) + musc(J.K, J.A, 7.4, 1, act.polpacci, 0.1, 0.62);
      // braccio in primo piano
      s += group(seg(J.S, J.E, P.uarm), seg(J.E, J.W, P.farm), ball(J.S, 7.2), ball(J.W, 3.8));
      s += musc(J.S, J.E, 6, -1, act.bicipiti) + musc(J.S, J.E, 6, 1, act.tricipiti) + musc(J.E, J.W, 4.8, -1, act.avambracci, 0.08, 0.75);
      s += deltBlob(J.S, 6.6);
    } else {
      const sec = view === 'section';
      const C = J.C;
      if (sec && ex.section === 'prone') {
        s += group(seg(plus(C, [-8, 8]), [C[0] - 11, FLOOR - 6], P.shankF, 'far'), seg(plus(C, [8, 8]), [C[0] + 11, FLOOR - 6], P.shankF, 'far'));
      }
      if (!sec) {
        // gambe, busto (spalle larghe, vita stretta), collo e testa in un'unica sagoma
        const body = [], top = J.top, T = (t, o) => loc(C, top, t, o);
        if (J.Kr) for (const [H, K, A, side] of [[J.Hr, J.Kr, J.Ar, 1], [J.Hl, J.Kl, J.Al, -1]]) {
          const ft = plus(A, [side * 5, 3]);
          body.push(`<ellipse cx="${f1(ft[0])}" cy="${f1(ft[1])}" rx="6.5" ry="3.6" fill="${grad(plus(ft, [0, -3.6]), plus(ft, [0, 3.6]), 'near')}" data-k="${COL.edge}"/>`, seg(K, A, P.shankF), seg(H, K, P.thighF));
        }
        const pts = [T(-0.07, 0), T(0.02, 11.5), T(0.34, 12), T(0.68, 15.5), T(0.9, 19), T(1.01, 15), T(1.05, 5), T(1.05, -5), T(1.01, -15), T(0.9, -19), T(0.68, -15.5), T(0.34, -12), T(0.02, -11.5)];
        body.push(seg(top, mv(top, ang(...minus(J.head, top)), L.neck + 3), P.neck), shape(smooth(pts), crossGrad(C, top, 18, 'near', 0.6), 'near'), ball(J.head, L.head));
        s += group(...body);
        if (J.Kr) for (const [H, K, A, side] of [[J.Hr, J.Kr, J.Ar, 1], [J.Hl, J.Kl, J.Al, -1]]) {
          s += musc(H, K, 8.6, 0, act.quadricipiti, 0.1, 0.9) + musc(H, K, 8.6, side, act.adduttori, 0.05, 0.6) + musc(K, A, 6.4, 0, act.polpacci, 0.08, 0.6);
        }
        // offset delle zone muscolari ruotati insieme alla figura (plank laterale)
        const rr = (stt.p.rot || 0) * R, P2 = (b, v) => plus(b, [v[0] * Math.cos(rr) - v[1] * Math.sin(rr), v[0] * Math.sin(rr) + v[1] * Math.cos(rr)]);
        const blob = (c, rx, ry, a) => (a > 0.08 ? `<ellipse cx="${f1(c[0])}" cy="${f1(c[1])}" rx="${rx}" ry="${ry}" fill="${heat(a)}"${op(a)}${rr ? ` transform="rotate(${f1(stt.p.rot)} ${f1(c[0])} ${f1(c[1])})"` : ''}/>` : '');
        const tv = (stt.p.tS ?? 1) < 0.6; // vista dall'alto: si vedono solo spalle e petto
        s += blob(P2(top, [-8, tv ? 7 : 10]), 7.5, tv ? 4.5 : 6, act.pettorali) + blob(P2(top, [8, tv ? 7 : 10]), 7.5, tv ? 4.5 : 6, act.pettorali);
        if (!tv) {
          s += blob(P2(top, [-12, 30]), 3.6, 10, act.obliqui) + blob(P2(top, [12, 30]), 3.6, 10, act.obliqui);
          s += blob(P2(top, [0, 32]), 5, 13, act.addominali) + blob(P2(J.Hr, [8, -2]), 3.6, 7, act.abduttori) + blob(P2(J.Hl, [-8, -2]), 3.6, 7, act.abduttori);
        }
        s += blob(P2(top, [-11, 3]), 5.5, 3.6, act.trapezio) + blob(P2(top, [11, 3]), 5.5, 3.6, act.trapezio);
      } else {
        const torso = `<ellipse cx="${f1(C[0])}" cy="${f1(C[1])}" rx="24" ry="12" fill="${grad(plus(C, [0, -12]), plus(C, [0, 12]), 'near')}" data-k="${COL.edge}"/>`;
        s += ex.section === 'prone' ? group(torso, ball(J.head, L.head)) : group(ball(J.head, L.head)) + group(torso);
        const band = ex.section === 'prone' ? Math.max(act.trapezio || 0, act.dorsali || 0) : (act.pettorali || 0);
        if (band > 0.08) s += `<ellipse cx="${f1(C[0])}" cy="${f1(C[1] - 3)}" rx="18" ry="6" fill="${heat(band)}"${op(band)}/>`;
      }
      // braccia
      for (const [S, E, Wr] of [[J.Sr, J.Er, J.Wr], [J.Sl, J.El, J.Wl]]) {
        s += group(seg(S, E, P.uarm), seg(E, Wr, P.farm), ball(Wr, 3.8), ball(S, 7));
        s += musc(S, E, 6, 0, sec && ex.section === 'prone' ? act.tricipiti : act.bicipiti) + musc(E, Wr, 4.8, 0, act.avambracci, 0.1, 0.75);
        s += deltBlob(S, 6.4);
      }
    }
    if (ex.equip) s += equipment(ex.equip.kind, ex.equip.at || 'W', J, ex, view);
    s += props(ex.props, J, 'front', stt, base);
    // freccia della resistenza (direzione della forza sul carico); non nelle viste aggiuntive
    if (opt.arrow !== false && !ex.base && ex.load && ['gravity', 'cable', 'dir', 'band'].includes(ex.load.type || 'gravity')) {
      const P = plus(J[ex.load.at || 'W'], ex.load.off || [0, 0]);
      const u = ex.load.type === 'cable' ? unit(minus(ex.load.from, P)) : ex.load.type === 'band' ? unit(minus(typeof ex.load.from === 'string' ? J[ex.load.from] : ex.load.from, P)) : ex.load.type === 'dir' ? unit(ex.load.v) : [0, 1];
      const B = plus(P, [u[0] * 26, u[1] * 26]);
      s += line(P, B, 1.6, '#c0392b', ' opacity="0.8"') + circle(B, 2.2, '#c0392b', ' opacity="0.8"');
    }
    const vb = ex.vb || viewBox(ex);
    return `<svg viewBox="${vb.join(' ')}" class="fig-svg" ${opt.width ? `width="${opt.width}"` : ''} xmlns="http://www.w3.org/2000/svg"><defs>${DEFS.join('')}</defs>${s}</svg>`;
  }

  // ---------------------------------------------------------------- mappa muscolare (fronte e retro)
  const SIL = `<circle cx="100" cy="34" r="20"/><rect x="90" y="50" width="20" height="18"/>`;
  const HALF_BODY = `<path d="M100,62 C88,62 72,64 60,72 C52,77 50,86 52,96 L58,130 C62,150 66,165 68,178 C66,192 63,204 62,214 L100,222 Z"/>
    <line x1="55" y1="84" x2="45" y2="158" stroke-width="22"/><line x1="45" y1="160" x2="39" y2="226" stroke-width="17"/><circle cx="38" cy="236" r="8"/>
    <line x1="81" y1="214" x2="80" y2="312" stroke-width="34"/><line x1="80" y1="314" x2="80" y2="404" stroke-width="24"/><ellipse cx="78" cy="416" rx="13" ry="7"/>`;
  const MAP = {
    front: [
      ['trapezio', '<path d="M93,62 C84,64 74,67 64,72 L76,76 C84,73 90,69 93,62 Z"/>'],
      ['pettorali', '<path d="M98,80 C88,75 74,76 64,86 C62,98 66,111 77,116 C87,119 96,115 98,108 Z"/>'],
      ['deltoide_ant', '<ellipse cx="62" cy="88" rx="8.5" ry="13" transform="rotate(-15 62 88)"/>'],
      ['deltoide_lat', '<ellipse cx="52" cy="90" rx="6.5" ry="12" transform="rotate(12 52 90)"/>'],
      ['bicipiti', '<ellipse cx="49" cy="121" rx="8.5" ry="22" transform="rotate(8 49 121)"/>'],
      ['avambracci', '<ellipse cx="42" cy="190" rx="8" ry="28" transform="rotate(5 42 190)"/>'],
      ['addominali', '<rect x="86" y="120" width="12" height="86" rx="5"/>'],
      ['obliqui', '<path d="M84,124 C74,130 66,142 66,162 C68,182 74,198 84,206 Z"/>'],
      ['abduttori', '<ellipse cx="66" cy="208" rx="6" ry="11"/>'],
      ['quadricipiti', '<ellipse cx="82" cy="264" rx="15" ry="44"/>'],
      ['adduttori', '<path d="M98,224 C91,227 88,242 90,274 C94,264 98,250 98,236 Z"/>'],
      ['polpacci', '<ellipse cx="86" cy="346" rx="6" ry="22"/>'],
    ],
    back: [
      ['dorsali', '<path d="M98,112 C88,104 72,96 60,94 C60,120 66,150 76,172 C86,176 94,176 98,170 Z"/>'],
      ['trapezio', '<path d="M100,52 L100,142 C94,128 84,104 66,76 C80,68 92,62 100,52 Z"/>'],
      ['deltoide_post', '<ellipse cx="60" cy="88" rx="9" ry="12"/>'],
      ['deltoide_lat', '<ellipse cx="52" cy="90" rx="6.5" ry="12" transform="rotate(12 52 90)"/>'],
      ['tricipiti', '<ellipse cx="48" cy="123" rx="8.5" ry="22" transform="rotate(8 48 123)"/>'],
      ['avambracci', '<ellipse cx="42" cy="190" rx="8" ry="28" transform="rotate(5 42 190)"/>'],
      ['erettori', '<rect x="88" y="150" width="11" height="58" rx="5"/>'],
      ['abduttori', '<ellipse cx="68" cy="200" rx="9" ry="10"/>'],
      ['glutei', '<ellipse cx="82" cy="223" rx="17" ry="17"/>'],
      ['femorali', '<ellipse cx="81" cy="276" rx="14" ry="40"/>'],
      ['adduttori', '<path d="M98,250 C94,252 92,270 94,290 C97,280 98,265 98,256 Z"/>'],
      ['polpacci', '<ellipse cx="80" cy="346" rx="11" ry="25"/>'],
    ],
  };
  function svgMap(act, opt = {}) {
    const one = (side, dx) => {
      const regions = MAP[side].map(([m, shape]) => {
        const a = act[m] || 0;
        const fill = a > 0.08 ? heat(a) : '#e3e9ec';
        const g = `<g fill="${fill}" stroke="#fff" stroke-width="1.2"${a > 0.08 ? ` opacity="${(0.55 + 0.45 * a).toFixed(2)}"` : ''}><title>${MUSCLES[m]}${a > 0.08 ? ` · ${Math.round(a * 100)}%` : ''}</title>${shape}</g>`;
        return g;
      }).join('');
      const half = `<g fill="#cfd8dd" stroke="#cfd8dd" stroke-linecap="round">${HALF_BODY}</g>${regions}`;
      return `<g transform="translate(${dx},0)"><g fill="#cfd8dd">${SIL}</g>${half}<g transform="translate(200,0) scale(-1,1)">${half}</g>
        ${opt.labels !== false ? `<text x="100" y="446" text-anchor="middle" font-size="16" fill="#5f7480">${side === 'front' ? 'Fronte' : 'Retro'}</text>` : ''}</g>`;
    };
    return `<svg viewBox="0 0 420 ${opt.labels !== false ? 452 : 432}" class="map-svg" ${opt.width ? `width="${opt.width}"` : ''} xmlns="http://www.w3.org/2000/svg">${one('front', 0)}${one('back', 220)}</svg>`;
  }
  // attivazione massima di ogni muscolo nell'intero ciclo (per mappa riassuntiva e stampa)
  function maxActivations(ex) {
    const st = stats(ex), out = {};
    for (const x of st.samples) for (const [m, v] of Object.entries(activations(ex, x.tq))) out[m] = Math.max(out[m] || 0, v);
    return out;
  }

  // ---------------------------------------------------------------- grafico dei bracci di momento nel ciclo
  function svgChart(ex, u, opt = {}) {
    const st = stats(ex), W = opt.w || 320, H = opt.h || 130, Lp = 34, Rp = 8, T = 10, B = 24;
    const prof = ['profile', 'band'].includes((ex.load || {}).type) || !!(ex.load || {}).bw;
    const maxV = Math.max(...Object.values(st.jmax), 1);
    const top = prof ? maxV : Math.ceil(maxV / 10) * 10;
    const x = v => Lp + v * (W - Lp - Rp), y = v => T + (1 - v / top) * (H - T - B);
    const [ca, cb] = concHalf(ex);
    let s = `<rect x="${f1(x(ca))}" y="${T}" width="${f1(x(cb) - x(ca))}" height="${H - T - B}" fill="#eef6f8"/>`;
    s += `<text x="${f1((x(ca) + x(cb)) / 2)}" y="${H - 6}" font-size="9.5" text-anchor="middle" fill="#2f8197">concentrica</text>`;
    s += `<text x="${f1((x(cb === 1 ? 0 : 0.5) + x(cb === 1 ? 0.5 : 1)) / 2)}" y="${H - 6}" font-size="9.5" text-anchor="middle" fill="#8a9aa2">eccentrica</text>`;
    const steps = prof ? [0, top / 2, top] : [0, top / 2, top];
    for (const g of steps) s += `<line x1="${Lp}" x2="${W - Rp}" y1="${f1(y(g))}" y2="${f1(y(g))}" stroke="#e3eaee"/><text x="${Lp - 4}" y="${f1(y(g) + 3)}" font-size="9" text-anchor="end" fill="#6f8790">${prof ? Math.round(g / top * 100) + '%' : Math.round(g)}</text>`;
    for (const j of ex.joints) {
      const pts = st.samples.concat([{ ...st.samples[0], u: 1 }]).map(p => `${f1(x(p.u))},${f1(y(p.tq[j]))}`).join(' ');
      s += `<polyline points="${pts}" fill="none" stroke="${JOINT_COLORS[j]}" stroke-width="2"/>`;
    }
    if (u !== undefined && u !== null) s += `<line x1="${f1(x(u))}" x2="${f1(x(u))}" y1="${T}" y2="${H - B}" stroke="#0f3b4e" stroke-width="1.4"/>`;
    return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
  }

  return { L, MUSCLES, JOINTS, JOINT_COLORS, views, state, stats, activations, maxActivations, peak, jointAngle, svgFigure, svgMap, svgChart, heat, concHalf };
})();
