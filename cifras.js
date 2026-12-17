/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — cifras.js
 *  Motor de Cifras: Parser · Transpositor · Renderizador
 *
 *  Funcionalidades:
 *    • Lê os dois formatos: acordes em cima da letra (como nos sites
 *      de cifra) e acordes entre colchetes no meio da letra ([G]Deus)
 *    • Reconhece a notação brasileira: C7M, D7(9), Am7(b5), E7/9, Bº
 *    • Transpõe todos os acordes para qualquer tom com um clique
 *    • Renderiza a cifra em HTML com acordes destacados
 *    • Suporta sustenidos (#) e bemóis (b) com conversão automática
 *    • Modo "só letra" (oculta acordes para quem só canta)
 *    • Detecta o tom original da cifra automaticamente
 *    • Capo: calcula qual casa usar para tocar em tom diferente
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';


/* ═══════════════════════════════════════════════════════════════════
   ■ TABELAS CROMÁTICAS
═══════════════════════════════════════════════════════════════════ */

/**
 * Escala cromática com sustenidos (padrão para transposição).
 * Índice 0 = C, índice 1 = C#, …, índice 11 = B
 */
const CROMATICA_S = Object.freeze([
  'C', 'C#', 'D', 'D#', 'E', 'F',
  'F#', 'G', 'G#', 'A', 'A#', 'B',
]);

/**
 * Escala cromática com bemóis (usada em tons que preferem bemóis).
 */
const CROMATICA_B = Object.freeze([
  'C', 'Db', 'D', 'Eb', 'E', 'F',
  'Gb', 'G', 'Ab', 'A', 'Bb', 'B',
]);

/**
 * Tons que naturalmente usam bemóis na notação.
 */
const TONS_COM_BEMOL = new Set([
  'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb',
  'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm',
]);

/**
 * Todos os tons principais (maior e menor) para o seletor de tom.
 */
const TONS_DISPONIVEIS = Object.freeze([
  'C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F',
  'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B',
  'Cm', 'C#m', 'Dm', 'D#m', 'Ebm', 'Em', 'Fm',
  'F#m', 'Gm', 'G#m', 'Am', 'A#m', 'Bbm', 'Bm',
]);

/**
 * Nomes completos dos tons para exibição.
 */
const NOME_TOM = Object.freeze({
  'C': 'Dó maior',    'Cm': 'Dó menor',
  'C#': 'Dó# maior', 'C#m': 'Dó# menor',
  'Db': 'Réb maior',  'Dbm': 'Réb menor',
  'D': 'Ré maior',    'Dm': 'Ré menor',
  'D#': 'Ré# maior', 'D#m': 'Ré# menor',
  'Eb': 'Mib maior',  'Ebm': 'Mib menor',
  'E': 'Mi maior',    'Em': 'Mi menor',
  'F': 'Fá maior',    'Fm': 'Fá menor',
  'F#': 'Fá# maior', 'F#m': 'Fá# menor',
  'Gb': 'Solb maior', 'Gbm': 'Solb menor',
  'G': 'Sol maior',   'Gm': 'Sol menor',
  'G#': 'Sol# maior','G#m': 'Sol# menor',
  'Ab': 'Láb maior',  'Abm': 'Láb menor',
  'A': 'Lá maior',    'Am': 'Lá menor',
  'A#': 'Lá# maior', 'A#m': 'Lá# menor',
  'Bb': 'Sib maior',  'Bbm': 'Sib menor',
  'B': 'Si maior',    'Bm': 'Si menor',
});




/** Grafia preferida de cada tom (índice cromático → nome), como os músicos escrevem. */
const TOM_MAIOR = Object.freeze(['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']);
const TOM_MENOR = Object.freeze(['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm']);


/* ═══════════════════════════════════════════════════════════════════
   ■ RECONHECIMENTO DE ACORDES
   Aceita a notação usada no Brasil: C7M, D7(9), Am7(b5), E7/9, Bº,
   C°, F#m7/E, Dsus4, G4, A2, C(add9), Bb7+, Cmaj7, Ebdim, D/F#…
═══════════════════════════════════════════════════════════════════ */

/** Um acorde sozinho (o texto inteiro precisa ser o acorde). */
const REGEX_ACORDE = /^([A-G](?:#|b)?)((?:maj|min|dim|aug|sus|add|m|M|º|°|ø|\+|-|\d|\(|\)|#|b|,|\/(?:\d+|[A-G](?:#|b)?)(?=$|[^a-z]))*)$/;

/** Acordes entre colchetes no meio da letra (formato ChordPro: "Deus [G]enviou"). */
const REGEX_ACORDE_COLCHETE = /\[([A-G][#b]?[^\]\s]*)\]/g;

/** Marcas que podem aparecer numa linha de acordes sem ser acorde. */
const REGEX_MARCA_LINHA = /^(\||\|\||%|-+|\/|x\d+|\d+x|\(\d+x\)|\(x\d+\)|\.{2,}|:|\(|\))$/i;

/** Rótulo de seção: [Intro], (Refrão), Ponte:, [Solo] … */
const REGEX_ROTULO = /^(\[[^\]]+\]|\([^)]+\)|[A-Za-zÀ-ú][A-Za-zÀ-ú0-9 ]{1,20}:)/;

const REGEX_NOTA_RAIZ = /^([A-G][#b]?)/;

function ehAcorde(texto) {
  return REGEX_ACORDE.test(texto);
}

/** Tira parênteses, colchetes e pontuação em volta: "(C)" → "C", "G." → "G". */
function _limparToken(texto) {
  return texto.replace(/^[([]+/, '').replace(/[)\].,;]+$/, '');
}


/* ═══════════════════════════════════════════════════════════════════
   ■ UTILITÁRIOS DE NOTA E ACORDE
═══════════════════════════════════════════════════════════════════ */

function normalizarNota(nota) {
  const mapa = { 'Db': 'C#', 'Eb': 'D#', 'Gb': 'F#', 'Ab': 'G#', 'Bb': 'A#', 'Cb': 'B', 'Fb': 'E', 'E#': 'F', 'B#': 'C' };
  return mapa[nota] ?? nota;
}

function indiceCromatico(nota) {
  return CROMATICA_S.indexOf(normalizarNota(nota));
}

/** Nota no índice, com bemol ou sustenido conforme o tom de destino. */
function notaNoIndice(indice, tomDestino = '') {
  const idx = ((indice % 12) + 12) % 12;
  return TONS_COM_BEMOL.has(tomDestino) ? CROMATICA_B[idx] : CROMATICA_S[idx];
}

function extrairRaiz(acorde) {
  const match = String(acorde ?? '').match(REGEX_NOTA_RAIZ);
  return match ? match[1] : acorde;
}

/** true quando o tom/acorde é menor (Am, F#m7, Bbm…), mas não maj/M. */
function ehMenor(acorde) {
  const sufixo = String(acorde ?? '').replace(REGEX_NOTA_RAIZ, '');
  return /^m(?!aj)/.test(sufixo);
}

/** Nome do tom no índice dado, mantendo maior/menor, na grafia usual. */
function nomeDoTom(indice, menor) {
  const idx = ((indice % 12) + 12) % 12;
  return (menor ? TOM_MENOR : TOM_MAIOR)[idx];
}

function transporNota(nota, semitons, tomDestino) {
  const idx = indiceCromatico(nota);
  if (idx === -1) return nota;
  return notaNoIndice(idx + semitons, tomDestino);
}

/** Transpõe um acorde inteiro, incluindo o baixo (G/B → A/C#). Números após "/" (E7/9) ficam. */
function transporAcorde(acorde, semitons, tomDestino) {
  if (!semitons) return acorde;
  const m = acorde.match(/^([A-G][#b]?)(.*)$/);
  if (!m) return acorde;
  const [, raiz, resto] = m;
  const restoTransposto = resto.replace(/\/([A-G][#b]?)/, (_, baixo) => '/' + transporNota(baixo, semitons, tomDestino));
  return transporNota(raiz, semitons, tomDestino) + restoTransposto;
}

/** Semitons de um tom para outro (só as raízes contam). */
function calcularSemitons(tomOrigem, tomDestino) {
  const idxOrigem  = indiceCromatico(extrairRaiz(tomOrigem));
  const idxDestino = indiceCromatico(extrairRaiz(tomDestino));
  if (idxOrigem === -1 || idxDestino === -1) return 0;
  return ((idxDestino - idxOrigem) + 12) % 12;
}


/* ═══════════════════════════════════════════════════════════════════
   ■ LEITURA DA CIFRA (linha a linha)
═══════════════════════════════════════════════════════════════════ */

const TIPO_LINHA = Object.freeze({
  ACORDE: 'acorde',   // só acordes (formato de site: acordes em cima da letra)
  LETRA:  'letra',    // letra, podendo ter [C] no meio
  SECAO:  'secao',    // [Intro], (Refrão), Ponte:
  VAZIA:  'vazia',
});

/**
 * Separa a linha em pedaços com a coluna em que cada um começa.
 * @returns {{texto:string, col:number}[]}
 */
function _tokens(linha) {
  const lista = [];
  const re = /\S+/g;
  let m;
  while ((m = re.exec(linha)) !== null) lista.push({ texto: m[0], col: m.index });
  return lista;
}

/** Tira o rótulo do começo da linha ("[Intro] G D" → rótulo "[Intro]", resto "  G D"). */
function _separarRotulo(linha) {
  const semEspaco = linha.trimStart();
  const m = semEspaco.match(REGEX_ROTULO);
  if (!m) return { rotulo: '', resto: linha };
  // "[G]" e "(G)" são acordes, não rótulos
  const miolo = m[1].replace(/^[[(]|[\])]$|:$/g, '').trim();
  if (ehAcorde(miolo)) return { rotulo: '', resto: linha };
  const inicio = linha.length - semEspaco.length;
  const fim = inicio + m[1].length;
  return { rotulo: m[1], resto: ' '.repeat(fim) + linha.slice(fim) };
}

/** Linha só com acordes (e marcas como |, x2, -)? Precisa de ao menos um acorde. */
function _ehLinhaDeAcordes(linha) {
  const tokens = _tokens(linha);
  if (!tokens.length) return false;
  let acordes = 0;
  for (const { texto } of tokens) {
    const limpo = _limparToken(texto);
    if (ehAcorde(limpo)) acordes++;
    else if (!REGEX_MARCA_LINHA.test(texto)) return false;
  }
  return acordes > 0;
}

function classificarLinha(linha) {
  const trimada = linha.trim();
  if (!trimada) return TIPO_LINHA.VAZIA;
  const { rotulo, resto } = _separarRotulo(linha);
  if (rotulo && !resto.trim()) return TIPO_LINHA.SECAO;
  if (_ehLinhaDeAcordes(resto)) return TIPO_LINHA.ACORDE;
  return TIPO_LINHA.LETRA;
}

/** Todos os acordes da cifra, nos dois formatos, na ordem em que aparecem. */
function extrairAcordes(textoCifra) {
  const acordes = [];
  for (const linha of String(textoCifra ?? '').split('\n')) {
    if (classificarLinha(linha) === TIPO_LINHA.ACORDE) {
      const { resto } = _separarRotulo(linha);
      for (const { texto } of _tokens(resto)) {
        const limpo = _limparToken(texto);
        if (ehAcorde(limpo)) acordes.push(limpo);
      }
    } else {
      for (const m of linha.matchAll(REGEX_ACORDE_COLCHETE)) {
        if (ehAcorde(m[1])) acordes.push(m[1]);
      }
    }
  }
  return acordes;
}


/* ═══════════════════════════════════════════════════════════════════
   ■ DETECÇÃO DO TOM
   Pontua os 12 tons maiores pelos acordes do campo harmônico
   (I ii iii IV V vi), com peso extra para o primeiro e o último
   acorde. Se a música começa ou termina no vi, o tom é o relativo menor.
═══════════════════════════════════════════════════════════════════ */
function detectarTom(textoCifra) {
  const acordes = extrairAcordes(textoCifra);
  if (!acordes.length) return null;

  const graus = [[0, false], [2, true], [4, true], [5, false], [7, false], [9, true]];
  const info = acordes.map(a => ({ idx: indiceCromatico(extrairRaiz(a)), menor: ehMenor(a) }))
    .filter(a => a.idx !== -1);
  if (!info.length) return null;
  const primeiro = info[0];
  const ultimo   = info[info.length - 1];

  let melhor = { pontos: -1, tonica: 0 };
  for (let tonica = 0; tonica < 12; tonica++) {
    let pontos = 0;
    for (const a of info) {
      const grau = ((a.idx - tonica) + 12) % 12;
      if (graus.some(([g, menor]) => g === grau && menor === a.menor)) pontos += 1;
    }
    for (const a of [primeiro, ultimo]) {
      if (a.idx === tonica && !a.menor) pontos += 1.5;
      if (a.idx === (tonica + 9) % 12 && a.menor) pontos += 1.5;
    }
    if (pontos > melhor.pontos) melhor = { pontos, tonica };
  }

  const relativo = (melhor.tonica + 9) % 12;
  const fechaNoMenor = [primeiro, ultimo].some(a => a.idx === relativo && a.menor);
  const fechaNoMaior = [primeiro, ultimo].some(a => a.idx === melhor.tonica && !a.menor);
  return fechaNoMenor && !fechaNoMaior ? nomeDoTom(relativo, true) : nomeDoTom(melhor.tonica, false);
}


/* ═══════════════════════════════════════════════════════════════════
   ■ TRANSPOSIÇÃO DO TEXTO
═══════════════════════════════════════════════════════════════════ */

/** Transpõe uma linha de acordes mantendo cada acorde na sua coluna (em cima da sílaba). */
function _transporLinhaDeAcordes(linha, semitons, tomDestino) {
  const { rotulo, resto } = _separarRotulo(linha);
  let saida = '';
  if (rotulo) saida = linha.slice(0, linha.indexOf(rotulo) + rotulo.length);
  for (const { texto, col } of _tokens(resto)) {
    const novo = texto.replace(/[A-G][#b]?[^\s()[\].,;]*/, (acorde) => (
      ehAcorde(acorde) ? transporAcorde(acorde, semitons, tomDestino) : acorde
    ));
    if (saida.length < col) saida += ' '.repeat(col - saida.length);
    else if (saida.length && !saida.endsWith(' ')) saida += ' ';
    saida += novo;
  }
  return saida;
}

function transporCifra(textoCifra, semitons, tomDestino = '') {
  if (!semitons || !textoCifra) return textoCifra;
  return textoCifra.split('\n').map(linha => {
    if (classificarLinha(linha) === TIPO_LINHA.ACORDE) {
      return _transporLinhaDeAcordes(linha, semitons, tomDestino);
    }
    return linha.replace(REGEX_ACORDE_COLCHETE, (inteiro, acorde) => (
      ehAcorde(acorde) ? `[${transporAcorde(acorde, semitons, tomDestino)}]` : inteiro
    ));
  }).join('\n');
}

function transporDeTomParaTom(textoCifra, tomOrigem, tomDestino) {
  return transporCifra(textoCifra, calcularSemitons(tomOrigem, tomDestino), tomDestino);
}


/* ═══════════════════════════════════════════════════════════════════
   ■ CAPOTRASTE
═══════════════════════════════════════════════════════════════════ */
function sugerirCapo(tomOriginal) {
  const idxOriginal = indiceCromatico(extrairRaiz(tomOriginal));
  if (idxOriginal === -1) return [];
  const menor = ehMenor(tomOriginal);
  const FACEIS = menor ? ['Am', 'Em', 'Dm'] : ['C', 'D', 'E', 'G', 'A'];
  const sugestoes = [];
  for (let casa = 1; casa <= 7 && sugestoes.length < 3; casa++) {
    const tocarEm = nomeDoTom(idxOriginal - casa, menor);
    if (FACEIS.includes(tocarEm)) sugestoes.push({ casa, tocarEm, soaEm: tomOriginal });
  }
  return sugestoes;
}


/* ═══════════════════════════════════════════════════════════════════
   ■ RENDERIZADOR HTML
   Fonte monoespaçada para o acorde ficar exatamente em cima da sílaba.
   Acordes entre colchetes no meio da letra viram uma linha de acordes
   em cima da letra. Todo texto é escapado.
═══════════════════════════════════════════════════════════════════ */
const _ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const _esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => _ESC[c]);

function renderizarAcorde(acorde) {
  return `<span class="cifra-acorde">${_esc(acorde)}</span>`;
}

/** Linha de acordes: acordes destacados, espaços preservados. */
function _htmlLinhaDeAcordes(linha) {
  const { rotulo, resto } = _separarRotulo(linha);
  let html = '';
  let pos = 0;
  if (rotulo) {
    const inicio = linha.indexOf(rotulo);
    html += _esc(linha.slice(0, inicio)) + `<span class="cifra-rotulo">${_esc(rotulo)}</span>`;
    pos = inicio + rotulo.length;
  }
  for (const { texto, col } of _tokens(resto)) {
    if (col < pos) continue;
    html += _esc(resto.slice(pos, col));
    const limpo = _limparToken(texto);
    html += ehAcorde(limpo)
      ? _esc(texto.slice(0, texto.indexOf(limpo))) + renderizarAcorde(limpo) + _esc(texto.slice(texto.indexOf(limpo) + limpo.length))
      : _esc(texto);
    pos = col + texto.length;
  }
  return html;
}

/** "Deus [G]enviou" → { acordes: "     G", letra: "Deus enviou" } */
function _separarColchetes(linha) {
  let letra = '';
  let acordes = '';
  let ultimo = 0;
  for (const m of linha.matchAll(REGEX_ACORDE_COLCHETE)) {
    if (!ehAcorde(m[1])) continue;
    letra += linha.slice(ultimo, m.index);
    ultimo = m.index + m[0].length;
    let col = letra.length;
    if (acordes.length && acordes.length >= col) col = acordes.length + 1;
    acordes += ' '.repeat(Math.max(0, col - acordes.length)) + m[1];
  }
  letra += linha.slice(ultimo);
  return { acordes, letra };
}

function renderizarCifra(textoCifra, opcoes = {}) {
  const { soLetra = false, compacto = false } = opcoes;
  if (!textoCifra) return '<p class="cifra-vazia">Cifra não disponível.</p>';

  const partes = [];
  let vaziaConsecutiva = 0;
  const linhaHTML = (classe, html) => partes.push(`<span class="cifra-linha ${classe}">${html || '&nbsp;'}</span>`);

  for (const linha of textoCifra.replace(/\r/g, '').split('\n')) {
    const tipo = classificarLinha(linha);

    if (tipo === TIPO_LINHA.VAZIA) {
      vaziaConsecutiva++;
      if (!compacto || vaziaConsecutiva <= 1) linhaHTML('cifra-linha-vazia', '');
      continue;
    }
    vaziaConsecutiva = 0;

    if (tipo === TIPO_LINHA.SECAO) {
      const texto = linha.trim().replace(/^[[(]|[\])]$|:$/g, '');
      partes.push(`<span class="cifra-linha cifra-secao">${_esc(texto)}</span>`);
      continue;
    }

    if (tipo === TIPO_LINHA.ACORDE) {
      if (soLetra) {
        const { rotulo } = _separarRotulo(linha);
        if (rotulo) partes.push(`<span class="cifra-linha cifra-secao">${_esc(rotulo.replace(/^[[(]|[\])]$|:$/g, ''))}</span>`);
      } else {
        linhaHTML('cifra-linha-acorde', _htmlLinhaDeAcordes(linha));
      }
      continue;
    }

    const { acordes, letra } = _separarColchetes(linha);
    if (acordes && !soLetra) linhaHTML('cifra-linha-acorde', _htmlLinhaDeAcordes(acordes));
    linhaHTML('cifra-linha-letra', _esc(letra));
  }

  return `<div class="cifra-corpo">${partes.join('')}</div>`;
}


/* ═══════════════════════════════════════════════════════════════════
   ■ COMPONENTE DE CIFRA INTERATIVA
═══════════════════════════════════════════════════════════════════ */
function criarComponenteCifra(container, musica) {
  if (!container || !musica) return null;

  let tomOriginal  = musica.tom || detectarTom(musica.cifra) || 'C';
  let tomAtual     = tomOriginal;
  let soLetra      = false;
  let tamanhoFonte = 16;
  const MIN_FONTE = 12;
  const MAX_FONTE = 28;

  function renderizar() {
    const texto = tomAtual !== tomOriginal
      ? transporDeTomParaTom(musica.cifra, tomOriginal, tomAtual)
      : musica.cifra;

    let corpoEl = container.querySelector('.cifra-wrapper');
    if (!corpoEl) {
      container.innerHTML = '';
      corpoEl = document.createElement('div');
      corpoEl.className = 'cifra-wrapper';
      container.appendChild(corpoEl);
    }
    corpoEl.innerHTML = renderizarCifra(texto, { soLetra });
    corpoEl.style.fontSize = `${tamanhoFonte}px`;

    container.dispatchEvent(new CustomEvent('cifra:renderizada', {
      detail: { tomAtual, tomOriginal, soLetra },
      bubbles: true,
    }));
  }

  /** Sobe/desce meio tom mantendo maior/menor (Am +1 → Bbm). */
  function transporPor(delta) {
    const idx = indiceCromatico(extrairRaiz(tomAtual));
    if (idx === -1) return;
    tomAtual = nomeDoTom(idx + delta, ehMenor(tomAtual));
    renderizar();
  }

  /** Vai direto para um tom escolhido no seletor. */
  function definirTom(tom) {
    if (indiceCromatico(extrairRaiz(tom)) === -1) return;
    tomAtual = tom;
    renderizar();
  }

  function aumentarFonte() { if (tamanhoFonte < MAX_FONTE) { tamanhoFonte += 1; renderizar(); } }
  function diminuirFonte() { if (tamanhoFonte > MIN_FONTE) { tamanhoFonte -= 1; renderizar(); } }
  function alternarSoLetra() { soLetra = !soLetra; renderizar(); }
  function resetarTom() { tomAtual = tomOriginal; renderizar(); }

  renderizar();

  return {
    renderizar,
    transporPor,
    definirTom,
    aumentarFonte,
    diminuirFonte,
    alternarSoLetra,
    resetarTom,
    get tomAtual()    { return tomAtual; },
    get tomOriginal() { return tomOriginal; },
    get soLetra()     { return soLetra; },
    get tamanhoFonte(){ return tamanhoFonte; },
  };
}


/* ═══════════════════════════════════════════════════════════════════
   ■ EXPORTAÇÃO
═══════════════════════════════════════════════════════════════════ */
export const Cifras = {
  // Tabelas
  TONS_DISPONIVEIS,
  NOME_TOM,
  CROMATICA_S,
  CROMATICA_B,

  // Notas e acordes
  ehAcorde,
  ehMenor,
  indiceCromatico,
  extrairRaiz,
  extrairAcordes,
  transporNota,
  transporAcorde,
  calcularSemitons,
  detectarTom,

  // Transposição de texto
  transporCifra,
  transporDeTomParaTom,

  // Capo
  sugerirCapo,

  // Renderização
  renderizarCifra,
  renderizarAcorde,
  classificarLinha,
  TIPO_LINHA,

  // Componente interativo
  criarComponenteCifra,
};
