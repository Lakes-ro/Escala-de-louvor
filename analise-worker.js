/**
 * analise-worker.js — 7° Tom
 * ─────────────────────────────────────────────────────────────────
 * Web Worker da análise de acordes. Roda fora da tela para não
 * travar o app enquanto calcula.
 *
 * Recebe: { tipo: 'analisar', amostras: Float32Array (mono, 22050 Hz),
 *           taxa: 22050, batidasPorCompasso: 4|3|2, origem }
 * Devolve: { tipo: 'progresso', p, etapa } … e no fim
 *          { tipo: 'resultado', resultado } ou { tipo: 'erro', mensagem }
 *
 * Passos:
 *   1. Reduz para 11025 Hz (a harmonia fica abaixo de 2 kHz).
 *   2. Envelope de ataques (fluxo espectral) → andamento (BPM) e
 *      batidas (programação dinâmica).
 *   3. Cromagrama (energia das 12 notas) + cromagrama do baixo.
 *   4. Média do cromagrama em cada batida.
 *   5. Tom da música (perfis de Krumhansl).
 *   6. Acorde de cada batida (moldes de tríades maiores/menores com
 *      harmônicos) suavizado por Viterbi, preferindo trocas no
 *      tempo forte do compasso.
 * ─────────────────────────────────────────────────────────────────
 */
'use strict';

const NOTAS_S = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTAS_B = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/* ── FFT radix-2 (in-place) ─────────────────────────────────────── */
const _twiddles = new Map();
function _tabela(n) {
  if (_twiddles.has(n)) return _twiddles.get(n);
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(-2 * Math.PI * i / n); sin[i] = Math.sin(-2 * Math.PI * i / n); }
  const rev = new Uint32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0, x = i;
    for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; }
    rev[i] = r;
  }
  const t = { cos, sin, rev };
  _twiddles.set(n, t);
  return t;
}

function fft(re, im) {
  const n = re.length;
  const { cos, sin, rev } = _tabela(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let tam = 2; tam <= n; tam <<= 1) {
    const meio = tam >> 1, passo = n / tam;
    for (let i = 0; i < n; i += tam) {
      for (let j = 0, k = 0; j < meio; j++, k += passo) {
        const a = i + j, b = a + meio;
        const tr = re[b] * cos[k] - im[b] * sin[k];
        const ti = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr;        im[a] += ti;
      }
    }
  }
}

function janelaHann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1));
  return w;
}

/** Espectro de magnitude de quadros sucessivos; chama fn(indice, mag). */
function espectrograma(x, n, salto, fn) {
  const w = janelaHann(n);
  const re = new Float64Array(n), im = new Float64Array(n), mag = new Float64Array(n / 2);
  const quadros = Math.max(1, Math.floor((x.length - n) / salto) + 1);
  for (let q = 0; q < quadros; q++) {
    const ini = q * salto;
    for (let i = 0; i < n; i++) { re[i] = (x[ini + i] || 0) * w[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < n / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
    fn(q, mag, quadros);
  }
  return quadros;
}

/* ── 1. Redução de taxa ─────────────────────────────────────────── */
function reduzirPelaMetade(x) {
  // Passa-baixa simples (média de 4 com pesos 1-3-3-1) e descarta 1 de cada 2.
  const y = new Float32Array(Math.floor(x.length / 2));
  for (let i = 0; i < y.length; i++) {
    const j = 2 * i;
    y[i] = ((x[j - 1] || 0) + 3 * x[j] + 3 * (x[j + 1] || 0) + (x[j + 2] || 0)) / 8;
  }
  return y;
}

/* ── 2. Ataques, andamento e batidas ────────────────────────────── */
function envelopeAtaques(x, taxa, progresso) {
  const n = 1024, salto = 256;
  let anterior = null;
  const env = [];
  espectrograma(x, n, salto, (q, mag, total) => {
    const atual = new Float64Array(mag.length);
    let fluxo = 0;
    for (let k = 1; k < mag.length; k++) {
      atual[k] = Math.log(1 + 10 * mag[k]);
      if (anterior) { const d = atual[k] - anterior[k]; if (d > 0) fluxo += d; }
    }
    anterior = atual;
    env.push(fluxo);
    if (q % 400 === 0) progresso(5 + Math.round(20 * q / total), 'Ouvindo o ritmo…');
  });
  // Remove a tendência local (média móvel de ~1 s) e normaliza.
  const fps = taxa / salto;
  const r = Math.round(fps / 2);
  const saida = new Float64Array(env.length);
  let soma = 0;
  const pref = new Float64Array(env.length + 1);
  for (let i = 0; i < env.length; i++) { soma += env[i]; pref[i + 1] = soma; }
  let max = 0;
  for (let i = 0; i < env.length; i++) {
    const a = Math.max(0, i - r), b = Math.min(env.length, i + r + 1);
    const media = (pref[b] - pref[a]) / (b - a);
    saida[i] = Math.max(0, env[i] - media);
    if (saida[i] > max) max = saida[i];
  }
  if (max > 0) for (let i = 0; i < saida.length; i++) saida[i] /= max;
  return { env: saida, fps };
}

function estimarAndamento(env, fps) {
  const minLag = Math.floor(fps * 60 / 200), maxLag = Math.ceil(fps * 60 / 55);
  let melhor = minLag, melhorNota = -Infinity;
  const notas = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let s = 0;
    for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag];
    s /= (env.length - lag);
    const bpm = 60 * fps / lag;
    // Preferência suave por andamentos próximos de 100 BPM (comum no louvor).
    const peso = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 100) / 0.9, 2));
    notas[lag] = s;
    if (s * peso > melhorNota) { melhorNota = s * peso; melhor = lag; }
  }
  // Refina com interpolação parabólica.
  const a = notas[melhor - 1] ?? notas[melhor], b = notas[melhor], c = notas[melhor + 1] ?? notas[melhor];
  const den = a - 2 * b + c;
  const ajuste = den !== 0 ? 0.5 * (a - c) / den : 0;
  const periodo = melhor + Math.max(-0.5, Math.min(0.5, ajuste));
  return { periodo, bpm: 60 * fps / periodo };
}

function rastrearBatidas(env, periodo) {
  const n = env.length;
  const pont = new Float64Array(n), volta = new Int32Array(n).fill(-1);
  const rigidez = 100;
  for (let t = 0; t < n; t++) {
    let melhor = 0, idx = -1;
    const ini = Math.max(0, Math.round(t - 2 * periodo)), fim = Math.round(t - periodo / 2);
    for (let tau = ini; tau <= fim; tau++) {
      const custo = Math.log((t - tau) / periodo);
      const v = pont[tau] - rigidez * custo * custo;
      if (idx === -1 || v > melhor) { melhor = v; idx = tau; }
    }
    pont[t] = env[t] + (idx >= 0 ? Math.max(0, melhor) : 0);
    volta[t] = idx >= 0 && melhor > 0 ? idx : -1;
  }
  // Última batida: melhor pontuação dentro do último período.
  let t = n - 1, max = -Infinity;
  for (let i = Math.max(0, Math.floor(n - periodo)); i < n; i++) if (pont[i] > max) { max = pont[i]; t = i; }
  const batidas = [];
  while (t >= 0) { batidas.push(t); t = volta[t]; }
  batidas.reverse();
  // Completa o início, se a corrente parou antes do começo da música.
  while (batidas.length && batidas[0] - periodo >= 0) batidas.unshift(Math.round(batidas[0] - periodo));
  return batidas;
}

/* ── 3. Cromagrama ──────────────────────────────────────────────── */
function cromagrama(x, taxa, progresso) {
  const n = 8192, salto = 1024;
  const binHz = taxa / n;
  // Para cada bin: nota (0-11) e peso pela distância ao centro do semitom.
  const nota = new Int8Array(n / 2).fill(-1), peso = new Float64Array(n / 2), grave = new Uint8Array(n / 2);
  for (let k = 1; k < n / 2; k++) {
    const f = k * binHz;
    if (f < 55 || f > 2000) continue;
    const midi = 69 + 12 * Math.log2(f / 440);
    const centro = Math.round(midi);
    const dist = Math.abs(midi - centro);
    if (dist > 0.4) continue;
    nota[k] = ((centro % 12) + 12) % 12;
    peso[k] = Math.cos(dist / 0.4 * Math.PI / 2);
    grave[k] = f < 220 ? 1 : 0;
  }
  const croma = [], baixo = [], energia = [];
  espectrograma(x, n, salto, (q, mag, total) => {
    const c = new Float64Array(12), b = new Float64Array(12);
    let e = 0;
    for (let k = 1; k < mag.length; k++) {
      if (nota[k] < 0) continue;
      const v = Math.sqrt(mag[k]) * peso[k];
      e += mag[k] * mag[k];
      if (grave[k]) b[nota[k]] += v; else c[nota[k]] += v;
    }
    croma.push(c); baixo.push(b); energia.push(Math.sqrt(e));
    if (q % 100 === 0) progresso(30 + Math.round(35 * q / total), 'Ouvindo a harmonia…');
  });
  return { croma, baixo, energia, salto, n };
}

/* ── 4. Média por batida ────────────────────────────────────────── */
function cromaPorBatida(cr, batidasSeg, taxa) {
  const tempoQuadro = i => (i * cr.salto + cr.n / 2) / taxa;
  const totalQ = cr.croma.length;
  const res = [];
  for (let j = 0; j < batidasSeg.length; j++) {
    const ini = batidasSeg[j], fim = batidasSeg[j + 1] ?? (ini + (j > 0 ? ini - batidasSeg[j - 1] : 0.6));
    const c = new Float64Array(12), b = new Float64Array(12);
    let e = 0, cont = 0;
    const q0 = Math.max(0, Math.floor((ini * taxa - cr.n / 2) / cr.salto));
    for (let q = q0; q < totalQ && tempoQuadro(q) < fim; q++) {
      if (tempoQuadro(q) < ini) continue;
      for (let p = 0; p < 12; p++) { c[p] += cr.croma[q][p]; b[p] += cr.baixo[q][p]; }
      e += cr.energia[q]; cont++;
    }
    if (!cont) { // batida curta: usa o quadro mais próximo
      const q = Math.min(totalQ - 1, Math.max(0, Math.round((ini * taxa - cr.n / 2) / cr.salto)));
      for (let p = 0; p < 12; p++) { c[p] = cr.croma[q][p]; b[p] = cr.baixo[q][p]; }
      e = cr.energia[q]; cont = 1;
    }
    res.push({ c, b, e: e / cont });
  }
  return res;
}

/* ── 5. Tom ─────────────────────────────────────────────────────── */
const PERFIL_MAIOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const PERFIL_MENOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlacao(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

function detectarTom(total) {
  let melhor = { raiz: 0, menor: false, r: -2 };
  for (let raiz = 0; raiz < 12; raiz++) {
    for (const menor of [false, true]) {
      const perfil = menor ? PERFIL_MENOR : PERFIL_MAIOR;
      const rot = Array.from({ length: 12 }, (_, i) => perfil[(i - raiz + 12) % 12]);
      const r = correlacao(total, rot);
      if (r > melhor.r) melhor = { raiz, menor, r };
    }
  }
  return melhor;
}

/* ── 6. Acordes ─────────────────────────────────────────────────── */
// Molde com harmônicos: cada nota soma 1, + oitava, + quinta (3º harmônico), + terça maior (5º).
function moldeNota(p) {
  const m = new Float64Array(12);
  const s = 0.6;
  m[p] += 1 + s; m[(p + 7) % 12] += s * s; m[p] += s * s * s; m[(p + 4) % 12] += s * s * s * s;
  return m;
}
const MOLDES = [];
for (let raiz = 0; raiz < 12; raiz++) {
  for (const menor of [false, true]) {
    const m = new Float64Array(12);
    for (const iv of [0, menor ? 3 : 4, 7]) {
      const h = moldeNota((raiz + iv) % 12);
      for (let p = 0; p < 12; p++) m[p] += h[p] * (iv === 0 ? 1.1 : 1);
    }
    MOLDES.push({ raiz, menor, m: normalizar(m) });
  }
}

function normalizar(v) {
  let s = 0; for (const x of v) s += x * x;
  s = Math.sqrt(s) || 1;
  return v.map(x => x / s);
}

function cosseno(a, b) { let s = 0; for (let i = 0; i < 12; i++) s += a[i] * b[i]; return s; }

function diatonicos(raiz, menor) {
  const set = new Set();
  const add = (iv, m) => set.add(((raiz + iv) % 12) * 2 + (m ? 1 : 0));
  if (!menor) { add(0, false); add(5, false); add(7, false); add(2, true); add(4, true); add(9, true); }
  else { add(0, true); add(3, false); add(5, true); add(7, true); add(7, false); add(8, false); add(10, false); }
  return set;
}

function tomPelosAcordes(caminho, semAcorde, tomNotas, total) {
  const usados = caminho.filter(s => s !== semAcorde);
  if (!usados.length) return tomNotas;
  let melhor = tomNotas, melhorNota = -Infinity;
  for (let raiz = 0; raiz < 12; raiz++) {
    for (const menor of [false, true]) {
      const campo = diatonicos(raiz, menor);
      const tonica = raiz * 2 + (menor ? 1 : 0);
      let dentro = 0, naTonica = 0;
      for (const s of usados) { if (campo.has(s)) dentro++; if (s === tonica) naTonica++; }
      const perfil = menor ? PERFIL_MENOR : PERFIL_MAIOR;
      const r = correlacao(total, Array.from({ length: 12 }, (_, i) => perfil[(i - raiz + 12) % 12]));
      const nota = dentro / usados.length + 0.5 * naTonica / usados.length
        + (usados[0] === tonica ? 0.1 : 0) + (usados[usados.length - 1] === tonica ? 0.15 : 0) + 0.2 * r;
      if (nota > melhorNota) { melhorNota = nota; melhor = { raiz, menor, r }; }
    }
  }
  return melhor;
}

/** Acordes do campo harmônico do tom (recebem um pequeno bônus). */
function campoHarmonico(tom) {
  const r = tom.raiz, set = new Set();
  const add = (iv, menor) => set.add(((r + iv) % 12) * 2 + (menor ? 1 : 0));
  if (!tom.menor) { add(0, false); add(5, false); add(7, false); add(2, true); add(4, true); add(9, true); add(10, false); }
  else { add(0, true); add(3, false); add(5, true); add(7, true); add(7, false); add(8, false); add(10, false); }
  return set;
}

function viterbi(emissoes, penalidadeTroca) {
  const T = emissoes.length, S = emissoes[0].length;
  const pont = new Float64Array(S), volta = [];
  for (let s = 0; s < S; s++) pont[s] = emissoes[0][s];
  for (let t = 1; t < T; t++) {
    let melhorAnt = 0;
    for (let s = 1; s < S; s++) if (pont[s] > pont[melhorAnt]) melhorAnt = s;
    const nova = new Float64Array(S), v = new Int16Array(S);
    const pen = penalidadeTroca(t);
    for (let s = 0; s < S; s++) {
      const ficar = pont[s], trocar = pont[melhorAnt] - pen;
      if (ficar >= trocar) { nova[s] = ficar + emissoes[t][s]; v[s] = s; }
      else { nova[s] = trocar + emissoes[t][s]; v[s] = melhorAnt; }
    }
    pont.set(nova); volta.push(v);
  }
  let s = 0; for (let i = 1; i < S; i++) if (pont[i] > pont[s]) s = i;
  const caminho = new Array(T); caminho[T - 1] = s;
  for (let t = T - 1; t > 0; t--) { s = volta[t - 1][s]; caminho[t - 1] = s; }
  return caminho;
}

/** Grafia da nota conforme o tom (sustenidos ou bemóis). */
function grafia(p, tom) {
  const bemol = tom.menor ? [2, 7, 0, 5, 10, 3].includes(tom.raiz) : [5, 10, 3, 8, 1].includes(tom.raiz);
  if (!bemol && !tom.menor && tom.raiz === 0) return ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][p];
  if (!bemol && tom.menor && tom.raiz === 9)  return ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'][p];
  return (bemol ? NOTAS_B : NOTAS_S)[p];
}

function nomeTom(tom) {
  const maior = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const menor = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];
  return (tom.menor ? menor : maior)[tom.raiz];
}

function analisar({ amostras, taxa, batidasPorCompasso, origem }) {
  const progresso = (p, etapa) => postMessage({ tipo: 'progresso', p, etapa });
  let x = amostras;
  if (taxa > 16000) { x = reduzirPelaMetade(x); taxa = taxa / 2; }
  const duracao = x.length / taxa;
  if (duracao < 4) throw new Error('audio_muito_curto');

  // Normaliza o volume.
  let pico = 0; for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > pico) pico = a; }
  if (pico < 1e-4) throw new Error('audio_silencioso');
  if (pico < 0.5) { const g = 0.5 / pico; for (let i = 0; i < x.length; i++) x[i] *= g; }

  progresso(5, 'Ouvindo o ritmo…');
  const { env, fps } = envelopeAtaques(x, taxa, progresso);
  const { periodo, bpm } = estimarAndamento(env, fps);
  const batidasQ = rastrearBatidas(env, periodo);
  const batidasSeg = batidasQ.map(q => (q * 256 + 512) / taxa);

  // Estabilidade do andamento: variação dos intervalos entre batidas.
  const ibis = []; for (let i = 1; i < batidasSeg.length; i++) ibis.push(batidasSeg[i] - batidasSeg[i - 1]);
  const mediaIbi = ibis.reduce((s, v) => s + v, 0) / (ibis.length || 1);
  const dp = Math.sqrt(ibis.reduce((s, v) => s + (v - mediaIbi) ** 2, 0) / (ibis.length || 1));
  const instavel = mediaIbi > 0 && dp / mediaIbi > 0.07;

  progresso(30, 'Ouvindo a harmonia…');
  const cr = cromagrama(x, taxa, progresso);
  progresso(68, 'Procurando o tom…');
  const porBatida = cromaPorBatida(cr, batidasSeg, taxa);

  const total = new Float64Array(12);
  for (const pb of porBatida) for (let p = 0; p < 12; p++) total[p] += pb.c[p] + pb.b[p];
  const tomNotas = detectarTom(Array.from(total));
  const campo = campoHarmonico(tomNotas);

  progresso(75, 'Encontrando os acordes…');
  const energias = porBatida.map(pb => pb.e).sort((a, b) => a - b);
  const energiaRef = energias[Math.floor(energias.length * 0.9)] || 1;

  const S = MOLDES.length + 1; // último estado = sem acorde
  const similaridades = [];
  const emissoes = porBatida.map(pb => {
    const c = normalizar(pb.c);
    const b = normalizar(pb.b);
    const em = new Float64Array(S);
    const sims = new Float64Array(MOLDES.length);
    for (let i = 0; i < MOLDES.length; i++) {
      const mo = MOLDES[i];
      let s = cosseno(c, mo.m);
      s += 0.12 * b[mo.raiz] - 0.04 * (b[(mo.raiz + 7) % 12] > b[mo.raiz] ? 1 : 0);
      if (campo.has(i)) s += 0.04;
      sims[i] = s;
      em[i] = 12 * s;
    }
    const silencio = pb.e < 0.08 * energiaRef;
    em[S - 1] = silencio ? 12 * 1.2 : 12 * 0.3;
    similaridades.push(sims);
    return em;
  });

  const bpc = batidasPorCompasso;
  // 1ª passada: troca com custo igual em todas as batidas.
  const caminho1 = viterbi(emissoes, () => 3.2);
  // Tempo forte: fase com mais trocas de acorde.
  const trocasPorFase = new Array(bpc).fill(0);
  for (let t = 1; t < caminho1.length; t++) if (caminho1[t] !== caminho1[t - 1]) trocasPorFase[t % bpc] += 1 + env[batidasQ[t]];
  let fase = 0; for (let f = 1; f < bpc; f++) if (trocasPorFase[f] > trocasPorFase[fase]) fase = f;
  // 2ª passada: trocar no tempo 1 é barato; no meio do compasso, médio; nos outros, caro.
  const meio = bpc === 4 ? 2 : -1;
  const caminho = viterbi(emissoes, t => {
    const pos = ((t - fase) % bpc + bpc) % bpc;
    return pos === 0 ? 1.6 : pos === meio ? 3.0 : 5.0;
  });

  // Tom final: o que melhor explica os acordes encontrados (campo harmônico,
  // tônica frequente, música que começa/termina na tônica) + perfil de notas.
  const tom = tomPelosAcordes(caminho, S - 1, tomNotas, Array.from(total));

  progresso(92, 'Montando a cifra…');
  const acordes = [];
  let confTotal = 0, confN = 0;
  const secao = origem === 'previa' ? 'Trecho analisado' : 'Música';
  for (let t = 0; t < caminho.length; t++) {
    const s = caminho[t];
    if (t > 0 && s === caminho[t - 1]) continue;
    // Duração do trecho e confiança média.
    let fim = t; while (fim + 1 < caminho.length && caminho[fim + 1] === s) fim++;
    if (s === S - 1) { t = fim; continue; }
    let conf = 0;
    for (let k = t; k <= fim; k++) {
      const sims = similaridades[k];
      let segundo = -Infinity; for (let i = 0; i < sims.length; i++) if (i !== s && sims[i] > segundo) segundo = sims[i];
      const margem = sims[s] - segundo;
      conf += Math.max(0, Math.min(1, (sims[s] - 0.55) / 0.35)) * 0.6 + Math.max(0, Math.min(1, margem * 8 + 0.3)) * 0.4;
    }
    conf /= (fim - t + 1);
    confTotal += conf * (fim - t + 1); confN += fim - t + 1;
    const mo = MOLDES[s];
    const rel = t - fase;
    const compasso = Math.floor(rel / bpc) + (fase > 0 ? 2 : 1);
    acordes.push({
      acorde: grafia(mo.raiz, tom) + (mo.menor ? 'm' : ''),
      inicio_ms: Math.round(batidasSeg[t] * 1000),
      compasso: Math.max(1, compasso),
      batida: ((rel % bpc) + bpc) % bpc + 1,
      secao,
      confianca: Math.round(conf * 100) / 100,
    });
    t = fim;
  }
  const confMedia = confN ? confTotal / confN : 0;

  const avisos = [];
  if (confMedia < 0.45) avisos.push('baixa_confianca_audio_ruidoso_ou_ao_vivo');
  if (confMedia < 0.35) avisos.push('simplificado_para_triades');
  if (instavel) avisos.push('andamento_instavel_versao_ao_vivo_provavel');
  const parcial = origem === 'previa' || duracao < 60;
  if (parcial) avisos.push('audio_curto_apenas_trecho_analisado');

  progresso(100, 'Pronto');
  return {
    acordes,
    analise: {
      bpm_global: Math.round(bpm),
      tom_detectado: nomeTom(tom),
      compasso: bpc === 3 ? '3/4' : bpc === 2 ? '6/8' : '4/4',
      cobertura: parcial ? 'parcial' : 'completa',
      avisos,
      confianca_media: Math.round(confMedia * 100) / 100,
      duracao_s: Math.round(duracao),
      gerado_em: new Date().toISOString(),
    },
    grade: {
      batidas_ms: batidasSeg.map(s => Math.round(s * 1000)),
      primeiro_tempo_forte_idx: fase,
    },
  };
}

self.onmessage = (ev) => {
  const msg = ev.data || {};
  if (msg.tipo !== 'analisar') return;
  try {
    const resultado = analisar(msg);
    postMessage({ tipo: 'resultado', resultado });
  } catch (e) {
    postMessage({ tipo: 'erro', mensagem: e?.message || String(e) });
  }
};
