/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-cifra.js
 *  Tela de Leitura de Cifra
 *
 *  Funcionalidades:
 *    • Exibe a cifra completa com acordes renderizados
 *    • Transpositor de tom: sobe/desce 1 semitom por toque
 *    • Seletor direto de tom (lista completa)
 *    • Botão "Só letra" oculta acordes para quem só canta
 *    • Controle de tamanho de fonte (A- / A+)
 *    • Sugestão de Capo para o tom atual
 *    • Visualizador de partitura PDF integrado (se houver)
 *    • Wake Lock: tela não apaga durante a leitura no celular
 *    • Impressão limpa via @media print
 *    • Cifra extraída de áudio (analise-audio.js): faixa com BPM/tom,
 *      avisos de confiança, revisão acorde a acorde (baixa confiança
 *      destacada) e edição livre do texto da cifra
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }   from './auth.js';
import { Router } from './router.js';
import { DB }     from './db.js';
import { Cifras } from './cifras.js';
import { esc, urlSegura } from './seguranca.js';
import { comecarTela } from './desenho.js';
import { EH_IOS } from './aparelho.js';
import { htmlLinksMusica, prepararLinks } from './links-musica.js';
import { usoDasMusicas, textoUso } from './uso-musica.js';
// analise-audio.js é opcional: se o arquivo não estiver publicado, o resto da tela funciona normalmente.
let AnaliseAudio = null;
const _carregarAnalise = import('./analise-audio.js')
  .then(m => (AnaliseAudio = m.AnaliseAudio ?? null))
  .catch(() => null);

const ID_TELA = 'tela-cifra';

const IC = Object.freeze({
  voltar:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`,
  mais:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  menos:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  pdf:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`,
  imprimir:`<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
  editar:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  fechar:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  nota:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
});

/* Wake Lock handle */
let _wakeLock = null;

async function ativarWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    _wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* ignora — funcionalidade não crítica */ }
}

async function liberarWakeLock() {
  if (_wakeLock) { await _wakeLock.release(); _wakeLock = null; }
}

/* Reativa wake lock se a aba voltar ao foco */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && document.getElementById(ID_TELA)?.classList.contains('tela-ativa')) {
    ativarWakeLock();
  }
});


/* ═══════════════════════════════════════════════════════════════════
   ■ GARANTIA DE TELA NO DOM
═══════════════════════════════════════════════════════════════════ */
function garantirTelaNoDom() {
  if (document.getElementById(ID_TELA)) return;
  const c = document.getElementById('container-app');
  if (!c) return;
  const s = document.createElement('section');
  s.id = ID_TELA;
  s.className = 'tela';
  s.setAttribute('data-tela', 'cifra');
  s.setAttribute('aria-hidden', 'true');
  c.appendChild(s);
}


/* ═══════════════════════════════════════════════════════════════════
   ■ SELETOR DE TOM
═══════════════════════════════════════════════════════════════════ */
function htmlSeletorTom(tomAtual) {
  const opcoes = Cifras.TONS_DISPONIVEIS.map(t =>
    `<option value="${t}"${t === tomAtual ? ' selected' : ''}>${t}</option>`
  ).join('');

  return `
    <div class="cifra-tom-wrapper">
      <span class="cifra-tom-label">Tom:</span>
      <select id="select-tom" class="cifra-tom-select" aria-label="Selecionar tom">
        ${opcoes}
      </select>
    </div>
  `;
}


/* ═══════════════════════════════════════════════════════════════════
   ■ BARRA DE CONTROLES
═══════════════════════════════════════════════════════════════════ */
function htmlControles(musica, tomAtual) {
  const sugestoes = Cifras.sugerirCapo(tomAtual);
  const capoHtml = sugestoes.length
    ? sugestoes.map(s =>
        `<span class="cifra-capo-item">Capo ${s.casa} → tocar em <strong>${esc(s.tocarEm)}</strong></span>`
      ).join('')
    : '';

  return `
    <div class="cifra-controles" role="toolbar" aria-label="Controles da cifra">

      <!-- Tom -->
      <div class="cifra-ctrl-grupo cifra-ctrl-tom">
        <button class="btn-ctrl" id="btn-tom-menos" type="button" aria-label="Descer 1 semitom">
          <span aria-hidden="true">−1</span>
        </button>
        ${htmlSeletorTom(tomAtual)}
        <button class="btn-ctrl" id="btn-tom-mais" type="button" aria-label="Subir 1 semitom">
          <span aria-hidden="true">+1</span>
        </button>
      </div>

      <!-- Divisor -->
      <div class="cifra-ctrl-divisor" aria-hidden="true"></div>

      <!-- Fonte -->
      <div class="cifra-ctrl-grupo">
        <button class="btn-ctrl" id="btn-fonte-menos" type="button" aria-label="Diminuir fonte">
          <span class="btn-ctrl-fonte-a btn-ctrl-fonte-a-pequeno">A</span>
        </button>
        <button class="btn-ctrl" id="btn-fonte-mais" type="button" aria-label="Aumentar fonte">
          <span class="btn-ctrl-fonte-a btn-ctrl-fonte-a-grande">A</span>
        </button>
      </div>

      <!-- Divisor -->
      <div class="cifra-ctrl-divisor" aria-hidden="true"></div>

      <!-- Modo -->
      <button class="btn-ctrl btn-ctrl-toggle" id="btn-so-letra"
        type="button" aria-pressed="false" aria-label="Alternar modo só letra">
        Só letra
      </button>

      <!-- Imprimir -->
      <button class="btn-icone" id="btn-imprimir-cifra" type="button" aria-label="Imprimir cifra">
        ${IC.imprimir}
      </button>

    </div>

    <!-- Sugestões de capo -->
    ${capoHtml ? `
      <div class="cifra-capo" id="cifra-capo-info" aria-label="Sugestões de capo">
        <span class="cifra-capo-titulo">Capo sugerido:</span>
        ${capoHtml}
      </div>
    ` : ''}
  `;
}


/** Último uso da música, só para quem monta ou ajusta o repertório. */
async function _htmlUso(musica, escalaId) {
  if (!Auth.podeGerenciar() && !(escalaId && await DB.alocacoes.ehLider(Number(escalaId), Auth.usuario?.cpf))) return '';
  const uso = await usoDasMusicas().catch(() => null);
  if (!uso) return '';
  return `<p class="musica-uso">${esc(textoUso(uso, musica) || 'Não aparece nos cultos dos últimos 6 meses.')}</p>`;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ CIFRA EXTRAÍDA DE ÁUDIO — FAIXA INFORMATIVA E EDIÇÃO
═══════════════════════════════════════════════════════════════════ */
const REGEX_ACORDE_VALIDO = /^[A-G][#b]?(?:m|M|maj|min|aug|dim|sus|add)?(?:\d+)?(?:[#b]\d+)?(?:\/[A-G][#b]?)?$/;

const AVISOS_TEXTO = Object.freeze({
  'simplificado_para_triades':                  'Áudio difícil: acordes simplificados para tríades.',
  'baixa_confianca_audio_ruidoso_ou_ao_vivo':   'Baixa confiança (áudio ruidoso ou ao vivo): revise os acordes.',
  'andamento_instavel_versao_ao_vivo_provavel': 'Andamento instável (provável versão ao vivo).',
  'audio_curto_apenas_trecho_analisado':        'Apenas um trecho do áudio foi analisado.',
});

function _mmss(ms) {
  const t = Math.floor(ms / 1000);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

function htmlBannerAnalise(mapa) {
  if (!mapa?.analise) return '';
  const a = mapa.analise;
  const avisos = (a.avisos ?? []).map(k => AVISOS_TEXTO[k]).filter(Boolean);
  if (a.cobertura !== 'completa') {
    avisos.push('Análise feita só com a prévia. Para cifrar a música inteira, anexe o áudio completo ao editar a música.');
  }
  const editado = mapa.revisao?.editado_por_usuario ? ' · revisada' : '';

  return `
    <div class="cifra-analise-info" role="note">
      <span>Cifra extraída do áudio${editado}</span>
      <span><strong>${esc(a.bpm_global)}</strong> BPM</span>
      <span>Tom <strong>${esc(a.tom_detectado)}</strong></span>
      <span>${esc(a.compasso)}</span>
      <div class="cifra-analise-acoes">
        <button class="btn-acao-pequeno" id="btn-revisar-acordes" type="button">
          ${IC.editar} Revisar acordes
        </button>
      </div>
      ${avisos.map(t => `<span class="cifra-analise-aviso">⚠ ${esc(t)}</span>`).join('')}
    </div>
  `;
}

async function _salvarCifra(musica, novaCifra) {
  const resultado = await DB.musicas.salvarRemoto({ ...musica, cifra: novaCifra }, Auth.usuario?.path);
  if (resultado.recusado) {
    window.__7tomToast?.exibir(resultado.erro, 'erro');
    return false;
  }
  window.__7tomToast?.exibir(
    !resultado.ok ? 'Sem conexão — cifra salva no aparelho, será enviada depois.'
      : resultado.musica?.origemId && !musica.origemId ? 'Cifra salva para a sua igreja.' : 'Cifra salva.',
    resultado.ok ? 'sucesso' : 'aviso');
  // O ID muda quando a música criada offline é enviada ou quando a do catálogo comum vira a versão da igreja.
  const idAtual = resultado?.musica?.id ?? musica.id;
  const params  = Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] ?? ''));
  if (Number(idAtual) !== Number(musica.id)) Router.navegar('cifra', { ...params, id: String(idAtual) }, true);
  else renderizar({ ...params, id: String(idAtual) });
  return true;
}

function _abrirEditorTexto(tela, musica, textoAtual) {
  document.getElementById('modal-editar-cifra')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-editar-cifra" role="dialog"
      aria-modal="true" aria-labelledby="modal-editar-cifra-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-editar-cifra-titulo">Editar cifra</h2>
          <button class="btn-icone" id="btn-fechar-editar-cifra" type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>
        <div class="campo-grupo">
          <textarea id="ec-texto" class="campo-input campo-textarea" rows="16"
            aria-label="Texto da cifra"></textarea>
          <span class="campo-dica">Cole a cifra como nos sites (acordes na linha de cima da letra) ou use [Acorde] no ponto da sílaba. Títulos de seção: [Refrão], (Ponte).</span>
        </div>
        <div class="modal-rodape">
          <button type="button" class="btn-secundario" id="btn-cancelar-editar-cifra">Cancelar</button>
          <button type="button" class="btn-primario" id="btn-salvar-editar-cifra">Salvar cifra</button>
        </div>
      </div>
    </div>`);

  const modal  = document.getElementById('modal-editar-cifra');
  const fechar = () => modal.remove();
  document.getElementById('ec-texto').value = textoAtual ?? '';
  document.getElementById('btn-fechar-editar-cifra')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-editar-cifra')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  document.getElementById('btn-salvar-editar-cifra')?.addEventListener('click', async ev => {
    ev.target.disabled = true;
    try {
      if (!await _salvarCifra(musica, document.getElementById('ec-texto').value)) { ev.target.disabled = false; return; }
      fechar();
    } catch (e) {
      console.error('[TelaCifra] Erro ao salvar cifra:', e);
      ev.target.disabled = false;
      window.__7tomToast?.exibir('Não foi possível salvar a cifra.', 'erro');
    }
  });
}

function _abrirEditorAcordes(tela, musica, mapa) {
  document.getElementById('modal-acordes')?.remove();

  let secaoAtual = null;
  const itens = mapa.acordes.map((a, i) => {
    const cabec = a.secao !== secaoAtual
      ? `<li class="acordes-editor-secao">${esc(a.secao || 'Cifra')}</li>` : '';
    secaoAtual = a.secao;
    const baixa = a.confianca < 0.5;
    return `${cabec}
      <li class="acordes-editor-item ${baixa ? 'acordes-editor-item-baixa' : ''}">
        <span class="acordes-editor-pos">Comp. ${Math.max(1, Number(a.compasso) || 1)}.${esc(a.batida)}</span>
        <input class="campo-input acordes-editor-input" data-i="${i}" data-original="${esc(a.acorde)}"
          value="${esc(a.acorde)}" maxlength="12" autocomplete="off" spellcheck="false"
          aria-label="Acorde no compasso ${Math.max(1, a.compasso)}" />
        <span class="acordes-editor-tempo">${_mmss(a.inicio_ms)}</span>
        <span class="acordes-editor-conf">${Math.round(a.confianca * 100)}%</span>
      </li>`;
  }).join('');

  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-acordes" role="dialog"
      aria-modal="true" aria-labelledby="modal-acordes-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-acordes-titulo">Revisar acordes</h2>
          <button class="btn-icone" id="btn-fechar-acordes" type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>
        <p class="campo-dica" style="margin-bottom:var(--esp-3)">
          Trechos destacados têm baixa confiança. Corrija o que estiver diferente do áudio.
        </p>
        <ul class="acordes-editor-lista">${itens}</ul>
        <p id="ea-erro" class="campo-erro" hidden role="alert"></p>
        <div class="modal-rodape">
          <button type="button" class="btn-secundario" id="btn-cancelar-acordes">Cancelar</button>
          <button type="button" class="btn-primario" id="btn-salvar-acordes">Salvar revisão</button>
        </div>
      </div>
    </div>`);

  const modal  = document.getElementById('modal-acordes');
  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-acordes')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-acordes')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  document.getElementById('btn-salvar-acordes')?.addEventListener('click', async ev => {
    const erroEl = document.getElementById('ea-erro');
    const inputs = [...modal.querySelectorAll('.acordes-editor-input')];
    let invalido = null, editados = 0;

    inputs.forEach(inp => {
      const v = inp.value.trim();
      inp.classList.toggle('estado-erro', !REGEX_ACORDE_VALIDO.test(v));
      if (!REGEX_ACORDE_VALIDO.test(v) && !invalido) invalido = inp;
    });
    if (invalido) {
      erroEl.textContent = 'Há acordes inválidos (ex.: C, Am7, F#m, G/B). Corrija os campos em vermelho.';
      erroEl.hidden = false;
      invalido.focus();
      return;
    }
    erroEl.hidden = true;

    inputs.forEach(inp => {
      const v = inp.value.trim();
      if (v !== inp.dataset.original) {
        const a = mapa.acordes[Number(inp.dataset.i)];
        a.acorde = v; a.confianca = 1; a.editado = true;
        editados++;
      }
    });

    const grade = AnaliseAudio?.gerarTextoCifra(mapa) ?? (mapa.cifra_gerada ?? '');
    let cifra   = musica.cifra ?? '';
    const antiga = mapa.cifra_gerada ?? '';

    if (antiga && cifra.startsWith(antiga)) cifra = grade + cifra.slice(antiga.length);
    else if (!cifra.trim())                 cifra = grade;
    else if (window.confirm('A cifra foi editada manualmente. Substituir todo o texto pela grade de acordes revisada?')) cifra = grade;
    else return;

    ev.target.disabled = true;
    try {
      mapa.cifra_gerada = grade;
      mapa.revisao = {
        editado_por_usuario: true,
        acordes_editados: (mapa.revisao?.acordes_editados ?? 0) + editados,
      };
      await DB.config.set(`mapa-acordes:${musica.id}`, mapa);
      if (!await _salvarCifra(musica, cifra)) { ev.target.disabled = false; return; }
      fechar();
    } catch (e) {
      console.error('[TelaCifra] Erro ao salvar revisão:', e);
      ev.target.disabled = false;
      window.__7tomToast?.exibir('Não foi possível salvar a revisão.', 'erro');
    }
  });
}


/* ═══════════════════════════════════════════════════════════════════
   ■ RENDERIZAÇÃO PRINCIPAL
═══════════════════════════════════════════════════════════════════ */
async function renderizar(params = {}) {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;

  const musicaId = params.id ? Number(params.id) : null;

  comecarTela(tela, `cifra:${musicaId}:${params.tom ?? ''}`, `
    <div class="inner-page">
      <div class="dash-skeleton" style="height:56px"></div>
      <div class="dash-skeleton" style="height:80px"></div>
      <div class="dash-skeleton" style="height:400px"></div>
    </div>`);

  // Ativa wake lock para não apagar tela durante a leitura
  ativarWakeLock();

  try {
    if (!musicaId) throw new Error('ID de música não fornecido.');

    const musica = await DB.musicas.buscarPorId(musicaId);
    if (!musica) throw new Error('Música não encontrada.');

    // Mapa de acordes extraído do áudio (se a música foi analisada)
    let mapa = null;
    try { mapa = await DB.config.get(`mapa-acordes:${musica.id}`); } catch { /* sem mapa */ }

    const cifraTexto  = musica.cifra || (mapa ? (AnaliseAudio?.gerarTextoCifra(mapa) ?? mapa.cifra_gerada ?? '') : '');
    const musicaExib  = { ...musica, cifra: cifraTexto };
    const tomInicial  = musica.tom || mapa?.analise?.tom_detectado || Cifras.detectarTom(cifraTexto) || 'C';
    const nomeTom     = Cifras.NOME_TOM[tomInicial] ?? tomInicial;
    const urlPdf      = urlSegura(musica.urlPartitura);
    // Vindo de uma escala, a cifra abre no tom escolhido para aquele culto.
    const tomEscala   = Cifras.TONS_DISPONIVEIS.includes(params.tom) ? params.tom : '';
    const tomExibir   = tomEscala || tomInicial;
    const usoHtml     = await _htmlUso(musica, params.escalaId);
    await prepararLinks();

    tela.innerHTML = `
      <div class="cifra-tela-inner">

        <!-- Cabeçalho fixo -->
        <div class="cifra-header" role="banner">
          <button class="btn-icone btn-voltar" id="btn-voltar-cifra"
            type="button" aria-label="Voltar">
            ${IC.voltar}
          </button>
          <div class="cifra-header-info">
            <h1 class="cifra-titulo">${esc(musica.titulo)}</h1>
            <p class="cifra-subtitulo">${esc(musica.autor || '')}</p>
          </div>
          <button class="btn-icone" id="btn-editar-cifra"
            type="button" aria-label="Editar cifra">
            ${IC.editar}
          </button>
          ${urlPdf ? `
            <button class="btn-icone" id="btn-toggle-pdf"
              type="button" aria-label="Ver partitura PDF" aria-pressed="false">
              ${IC.pdf}
            </button>
          ` : ''}
        </div>

        ${usoHtml}

        <!-- Aqui os dois aparecem sempre: a tela serve a quem toca e a quem canta -->
        ${htmlLinksMusica(musica, ['tocar', 'cantar'], { completo: true })}

        ${htmlBannerAnalise(mapa)}

        <!-- Barra de controles -->
        ${htmlControles(musica, tomExibir)}

        <!-- Visor da cifra -->
        <div class="cifra-visor" id="cifra-visor" aria-label="Cifra de ${esc(musica.titulo)}">
        </div>

        <!-- Visor PDF (oculto por padrão) -->
        ${urlPdf ? `
          <div class="cifra-pdf-visor" id="cifra-pdf-visor" hidden
            aria-label="Partitura PDF de ${esc(musica.titulo)}">
            <a class="btn-link cifra-pdf-abrir" href="${esc(urlPdf)}" target="_blank" rel="noopener">
              Abrir partitura em tela cheia
            </a>
            ${EH_IOS ? '' : /* no iPhone o PDF embutido mostra só a 1ª página */ `
            <iframe
              src="${esc(urlPdf)}"
              class="cifra-pdf-frame"
              title="Partitura: ${esc(musica.titulo)}"
              aria-label="Partitura em PDF"
              loading="lazy"
            ></iframe>`}
          </div>
        ` : ''}

      </div>
    `;

    // Monta o componente de cifra interativo
    const visor      = tela.querySelector('#cifra-visor');
    const componente = Cifras.criarComponenteCifra(visor, { ...musicaExib, tom: tomInicial });
    if (!componente) throw new Error('Erro ao criar componente de cifra.');
    if (tomEscala && tomEscala !== tomInicial) componente.definirTom(tomEscala);

    _vincularControles(tela, componente, musica, mapa, cifraTexto);

  } catch (erro) {
    console.error('[TelaCifra 7° Tom]', erro);
    liberarWakeLock();
    tela.innerHTML = `
      <div class="inner-page">
        <button class="btn-link" type="button" id="btn-voltar-erro">
          ${IC.voltar} Voltar
        </button>
        <p class="dash-erro">${esc(erro.message)}</p>
      </div>`;
    document.getElementById('btn-voltar-erro')
      ?.addEventListener('click', () => Router.voltar(), { once: true });
  }
}


/* ═══════════════════════════════════════════════════════════════════
   ■ VINCULAÇÃO DE CONTROLES
═══════════════════════════════════════════════════════════════════ */
function _vincularControles(tela, componente, musica, mapa = null, cifraTexto = '') {
  const selectTom  = tela.querySelector('#select-tom');
  const btnTomMais = tela.querySelector('#btn-tom-mais');
  const btnTomMenos= tela.querySelector('#btn-tom-menos');
  const btnFntMais = tela.querySelector('#btn-fonte-mais');
  const btnFntMenos= tela.querySelector('#btn-fonte-menos');
  const btnLetra   = tela.querySelector('#btn-so-letra');
  const btnPDF     = tela.querySelector('#btn-toggle-pdf');
  const visorPDF   = tela.querySelector('#cifra-pdf-visor');
  const capoInfo   = tela.querySelector('#cifra-capo-info');

  /** Atualiza o select de tom e o capo sempre que o componente muda */
  function atualizarUI() {
    if (selectTom) selectTom.value = componente.tomAtual;

    // Atualiza sugestões de capo
    if (capoInfo) {
      const sugestoes = Cifras.sugerirCapo(componente.tomAtual);
      if (sugestoes.length) {
        capoInfo.innerHTML = `<span class="cifra-capo-titulo">Capo sugerido:</span>`
          + sugestoes.map(s =>
              `<span class="cifra-capo-item">Capo ${s.casa} → tocar em <strong>${esc(s.tocarEm)}</strong></span>`
            ).join('');
        capoInfo.hidden = false;
      } else {
        capoInfo.hidden = true;
      }
    }
  }

  // Transpor pelo seletor
  selectTom?.addEventListener('change', () => {
    componente.definirTom(selectTom.value);
    atualizarUI();
  });

  // +1 / -1 semitom
  btnTomMais?.addEventListener('click', () => { componente.transporPor(1);  atualizarUI(); });
  btnTomMenos?.addEventListener('click',() => { componente.transporPor(-1); atualizarUI(); });

  // Fonte
  btnFntMais?.addEventListener('click',  () => componente.aumentarFonte());
  btnFntMenos?.addEventListener('click', () => componente.diminuirFonte());

  // Só letra
  btnLetra?.addEventListener('click', () => {
    componente.alternarSoLetra();
    const ativo = componente.soLetra;
    btnLetra.setAttribute('aria-pressed', String(ativo));
    btnLetra.classList.toggle('btn-ctrl-toggle-ativo', ativo);
  });

  // Toggle PDF
  btnPDF?.addEventListener('click', () => {
    const aberto = visorPDF && !visorPDF.hidden;
    if (visorPDF) visorPDF.hidden = aberto;
    btnPDF.setAttribute('aria-pressed', String(!aberto));
    btnPDF.classList.toggle('btn-icone-ativo', !aberto);
    tela.querySelector('.cifra-visor').hidden = !aberto;
  });

  // Editar cifra (texto livre) e revisar acordes extraídos do áudio
  tela.querySelector('#btn-editar-cifra')
    ?.addEventListener('click', () => _abrirEditorTexto(tela, musica, cifraTexto));
  tela.querySelector('#btn-revisar-acordes')
    ?.addEventListener('click', () => _abrirEditorAcordes(tela, musica, mapa));

  // Imprimir
  tela.querySelector('#btn-imprimir-cifra')
    ?.addEventListener('click', () => window.print());

  // Voltar
  tela.querySelector('#btn-voltar-cifra')
    ?.addEventListener('click', () => { liberarWakeLock(); Router.voltar(); });

  // Swipe horizontal para transpor (gesture mobile)
  _registrarSwipe(tela.querySelector('.cifra-visor'), componente, atualizarUI);
}

/**
 * Registra gesto de swipe horizontal para transpor tom no mobile.
 * Swipe direita = +1 semitom | Swipe esquerda = -1 semitom
 *
 * Não conta como swipe: rolar a cifra para ler uma linha longa, rolar na
 * vertical, pinça de zoom e o gesto de voltar do iPhone (borda da tela).
 */
function _registrarSwipe(el, componente, cb) {
  if (!el) return;
  let inicio = null;
  const LIMIAR = 60; // px
  const BORDA  = 30; // px

  el.addEventListener('touchstart', e => {
    const t      = e.touches[0];
    const corpo  = e.target.closest?.('.cifra-corpo');
    const rolaH  = !!corpo && corpo.scrollWidth > corpo.clientWidth + 1;
    const naBorda = t.clientX < BORDA || t.clientX > window.innerWidth - BORDA;
    inicio = (e.touches.length > 1 || rolaH || naBorda) ? null : { x: t.clientX, y: t.clientY };
  }, { passive: true });

  el.addEventListener('touchcancel', () => { inicio = null; }, { passive: true });

  el.addEventListener('touchend', e => {
    if (!inicio) return;
    const delta  = e.changedTouches[0].clientX - inicio.x;
    const deltaY = e.changedTouches[0].clientY - inicio.y;
    inicio = null;
    if (Math.abs(delta) < LIMIAR || Math.abs(delta) < Math.abs(deltaY) * 2) return;
    componente.transporPor(delta > 0 ? 1 : -1);
    cb();
  }, { passive: true });
}


/* ═══════════════════════════════════════════════════════════════════
   ■ INIT
═══════════════════════════════════════════════════════════════════ */
function init() {
  garantirTelaNoDom();

  document.addEventListener('7tom:rota-entrada', (ev) => {
    if (ev.detail.rota === 'cifra') ev.detail.esperar?.(renderizar(ev.detail.params));
  });

  document.addEventListener('7tom:rota-saida', (ev) => {
    if (ev.detail.rota === 'cifra') liberarWakeLock();
  });
}

export const TelaCifra = { init, renderizar };
