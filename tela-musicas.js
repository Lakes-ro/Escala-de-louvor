/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-musicas.js
 *  Catálogo de Músicas
 *
 *  Funcionalidades:
 *    • Lista músicas do catálogo COMPARTILHADO (Supabase, escopo por
 *      path) com cache offline local em IndexedDB
 *    • Busca por título em tempo real
 *    • Busca externa via iTunes Search API + LRCLIB (letras)
 *    • Formulário de cadastro/edição com preenchimento automático
 *    • Navegação para a tela de cifra de cada música
 *
 *  SINCRONIZAÇÃO DE CATÁLOGO (Hinário Adventista / CD Jovem):
 *    Antes, `DB.musicas.salvar()` gravava só no IndexedDB local —
 *    cada igreja cadastrava o mesmo hino/CD Jovem separadamente,
 *    sem nenhum reaproveitamento entre congregações. As funções
 *    `DB.musicas.sincronizarDeRemoto` e `DB.musicas.salvarRemoto`
 *    já existiam prontas em db.js, mas nunca eram chamadas por esta
 *    tela. Agora:
 *      - A tela abre na hora com o que está no aparelho. Por trás,
 *        `enviarPendentes(path)` reenvia o que foi criado offline e
 *        `sincronizarDeRemoto(path)` baixa o catálogo atual; a lista só
 *        é redesenhada se algo mudou. Filtro e busca usam o catálogo que
 *        já está na memória, sem passar pelo servidor.
 *      - Ao salvar, `salvarRemoto(musica, path)` grava direto no
 *        catálogo compartilhado; se não houver conexão, cai para
 *        gravação local com `pendenteSync: true` e sincroniza
 *        automaticamente na próxima vez que a tela abrir com
 *        internet — sem o usuário precisar fazer nada.
 *    O antigo fluxo de "sugestão pendente" (supabase.rpc
 *    'sugerir_musica') continua definido em `sugerirMusica()` para
 *    uso futuro, mas não é mais chamado automaticamente ao salvar —
 *    foi substituído pela sincronização direta acima.
 *
 *  ANÁLISE AUTOMÁTICA DE ACORDES (analise-audio.js):
 *    • Ao escolher um resultado da busca, a prévia (30 s, a única
 *      parte que a API pública fornece) é analisada em background.
 *    • Ao anexar o arquivo de áudio completo, a faixa inteira é
 *      analisada (0:00 → último compasso). O mapa de acordes é salvo
 *      em DB.config (`mapa-acordes:<id>`) e a cifra já nasce pronta.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }     from './auth.js';
import { Router }   from './router.js';
import { DB }       from './db.js';
import { Cifras }   from './cifras.js';
import { supabase } from './db-supabase.js';
import { esc } from './seguranca.js';
import { linkMusica } from './links-musica.js';
import { buscarLetras } from './busca-letra.js';
import { comecarTela, trocarConteudo, desenharLista, semAcento } from './desenho.js';
// analise-audio.js é opcional: se o arquivo não estiver publicado, o resto da tela funciona normalmente.
let AnaliseAudio = null;
const _carregarAnalise = import('./analise-audio.js')
  .then(m => (AnaliseAudio = m.AnaliseAudio ?? null))
  .catch(() => null);

const ID_TELA = 'tela-musicas';

const IC = Object.freeze({
  mais:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  editar: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  nota:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  fechar: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  busca:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  seta:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  check:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  lixo:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
});

/**
 * Ícone de fallback (nota musical) usado como thumbnail quando o
 * resultado da API não tem capa (artworkUrl) ou a imagem falha ao
 * carregar. É um data URI, então funciona 100% offline também.
 */
const PLACEHOLDER_CAPA = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none">
    <rect width="48" height="48" rx="8" fill="#2e2d45"/>
    <path d="M18 32V15l14-2v15" stroke="#818cf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="15" cy="32" r="3.5" stroke="#818cf8" stroke-width="2"/>
    <circle cx="29" cy="30" r="3.5" stroke="#818cf8" stroke-width="2"/>
  </svg>
`);

/**
 * Coleções/categorias comuns do repertório adventista, usadas para
 * organizar e filtrar o catálogo de músicas. A maioria do repertório
 * tocado nas igrejas vem dessas coleções padronizadas (Hinário,
 * CD Jovem), em vez de músicas avulsas — por isso valem um campo
 * próprio em vez de ficarem soltas no campo "Autor/Banda".
 */
const COLECOES = Object.freeze([
  'Hinário Adventista',
  'Novo Hinário Adventista',
  'CD Jovem',
  'Louvor Contemporâneo',
  'Outro',
]);

/** Estado local da tela: filtro e busca em uso, e o catálogo já lido do aparelho. */
const _estado = { colecao: '', termo: '', musicas: [], retrato: '' };

/** Não baixa o catálogo de novo se ele acabou de ser conferido. */
const INTERVALO_SYNC_MS = 60 * 1000;
let _ultimoSync = { em: 0, path: '' };

/* ═══════════════════════════════════════════════════════════════════
   ■ BUSCA EXTERNA VIA API PÚBLICA
   iTunes Search → metadados + capa | LRCLIB → letra (busca-letra.js)
═══════════════════════════════════════════════════════════════════ */
const API_ITUNES  = 'https://itunes.apple.com/search';
const DEBOUNCE_MS = 420;

let _timerBusca    = null;
let _resultadosAPI = [];

function debounce(fn, ms) {
  return (...args) => {
    clearTimeout(_timerBusca);
    _timerBusca = setTimeout(() => fn(...args), ms);
  };
}

/**
 * Artistas/canais fortemente associados ao repertório adventista
 * (CD Jovem, Hinário, Ministério Jovem) — usados para PRIORIZAR
 * (não filtrar) resultados da busca externa. A iTunes Search API é
 * genérica e não sabe o que é "adventista"; esta lista é uma
 * heurística client-side para colocar esses resultados no topo,
 * já que eles são a maioria do repertório real das igrejas.
 */
const ARTISTAS_PRIORITARIOS = Object.freeze([
  'novo tempo',
  'adoradores',
  'adoradores novo tempo',
  'menos um',
  'prisma brasil',
  'novo tom',
  'ministério jovem',
  'ministerio jovem',
  'igreja adventista',
  'iasd',
]);

/**
 * Verifica se um nome de artista corresponde a algum canal/coletânea
 * associado ao repertório adventista.
 * @param {string} nomeArtista
 * @returns {boolean}
 */
function _ehArtistaPrioritario(nomeArtista = '') {
  const normalizado = nomeArtista.toLowerCase();
  return ARTISTAS_PRIORITARIOS.some(termo => normalizado.includes(termo));
}

async function buscarNaAPI(termo) {
  if (!termo || termo.trim().length < 3) return [];
  const url = `${API_ITUNES}?term=${encodeURIComponent(termo)}&entity=song&limit=8&country=BR`;
  try {
    const res  = await fetch(url);
    const json = await res.json();
    const resultados = (json.results ?? []).map(r => ({
      titulo:  r.trackName  ?? '',
      previewUrl: r.previewUrl ?? '',
      artista: r.artistName ?? '',
      // artworkUrl100 é maior/mais nítida; artworkUrl60 como reserva.
      capa:    r.artworkUrl100 ?? r.artworkUrl60 ?? '',
      prioritario: _ehArtistaPrioritario(r.artistName ?? ''),
    }));

    // Reordena colocando os resultados prioritários primeiro, SEM
    // descartar nenhum resultado — apenas muda a ordem de exibição.
    // .sort é estável no JS moderno, então a ordem relativa original
    // (relevância da própria iTunes) é preservada dentro de cada grupo.
    return resultados.sort((a, b) => (a.prioritario === b.prioritario ? 0 : a.prioritario ? -1 : 1));
  } catch (e) {
    console.error('[tela-musicas] Erro iTunes API:', e);
    return [];
  }
}

/** Última letra colocada no campo pela busca: uma nova escolha troca, não acumula. */
let _ultimaLetra = '';
/** Número da busca em andamento: a resposta de uma busca antiga é ignorada. */
let _buscaLetraAtual = 0;

/** Coloca a letra escolhida no campo, mantendo a grade de acordes que já estiver lá. */
function _usarLetra(letra) {
  const campo = document.getElementById('fm-cifra');
  if (!campo) return;
  const anterior      = campo.value;
  const ultimaAntiga  = _ultimaLetra;
  const secaoLetra    = /(^|\n)\(Letra\)[ \t]*\n[\s\S]*$/u;
  let trocou = true;

  if (_ultimaLetra && anterior.includes(_ultimaLetra)) {
    campo.value = anterior.replace(_ultimaLetra, () => letra);
  } else if (secaoLetra.test(anterior)) {
    campo.value = anterior.replace(secaoLetra, (_, inicio) => `${inicio}(Letra)\n${letra}`);
  } else {
    trocou = false;
    const atual = anterior.trim();
    campo.value = atual ? `${atual}\n\n(Letra)\n${letra}` : letra;
  }
  _ultimaLetra = letra;

  const status = document.getElementById('fm-letra-status');
  if (!status) return;
  status.textContent = trocou
    ? 'A letra que estava no campo foi trocada. '
    : 'Letra colocada. Agora é só pôr os acordes em cima das linhas.';
  if (!trocou) return;
  const desfazer = document.createElement('button');
  desfazer.type = 'button';
  desfazer.className = 'btn-acao-pequeno';
  desfazer.textContent = 'Desfazer';
  desfazer.addEventListener('click', () => {
    campo.value  = anterior;
    _ultimaLetra = ultimaAntiga;
    status.textContent = 'A letra anterior voltou.';
  });
  status.appendChild(desfazer);
}

/**
 * Busca a letra e mostra as opções para a pessoa conferir. Nada entra
 * no campo sem ela tocar em "Usar esta letra".
 */
async function _procurarLetra(autor, titulo) {
  const painel = document.getElementById('fm-letra-opcoes');
  const status = document.getElementById('fm-letra-status');
  if (!painel || !status) return;
  const busca = ++_buscaLetraAtual;
  painel.hidden = true;
  painel.innerHTML = '';
  status.textContent = 'Buscando letra…';

  const { opcoes, falhou } = await buscarLetras(autor, titulo);
  if (busca !== _buscaLetraAtual || !painel.isConnected) return;

  if (!opcoes.length) {
    status.textContent = falhou
      ? 'O serviço de letras não respondeu agora. Tente de novo daqui a pouco.'
      : `Não achei a letra de "${titulo}". Confira o título e o autor ou cole a letra no campo.`;
    return;
  }

  const igual = opcoes[0].tituloIgual;
  status.textContent = '';
  painel.innerHTML = `
    <p class="letra-opcoes-titulo" role="status">${igual
      ? 'Confira os primeiros versos antes de usar:'
      : `Não achei "${esc(titulo)}". Estas têm nome parecido e podem ser outra música:`}</p>
    ${opcoes.map((o, i) => `
      <div class="letra-opcao">
        <strong>${esc(o.titulo)}</strong>
        <span class="letra-opcao-autor">${esc([o.artista, o.album].filter(Boolean).join(' · '))}</span>
        <p class="letra-opcao-versos">${esc(o.letra.split('\n').filter(l => l.trim()).slice(0, 4).join('\n'))}</p>
        <button type="button" class="btn-acao-pequeno" data-letra="${i}">Usar esta letra</button>
      </div>`).join('')}
    <button type="button" class="btn-acao-pequeno" data-letra="nenhuma">Nenhuma destas</button>`;
  painel.hidden = false;

  painel.querySelectorAll('[data-letra]').forEach(btn => btn.addEventListener('click', () => {
    const escolhida = opcoes[btn.dataset.letra];
    painel.hidden = true;
    painel.innerHTML = '';
    if (escolhida) _usarLetra(escolhida.letra);
    else status.textContent = 'Nada foi colocado. Você pode colar a letra no campo.';
  }));
}

/**
 * Renderiza a lista de sugestões como cards com thumbnail, título e
 * artista. Cada item é clicável (mouse) e navegável por teclado
 * (Enter/Espaço), preenchendo o formulário ao ser escolhido.
 * @param {HTMLElement} container   — elemento pai onde o dropdown é inserido
 * @param {Array}       resultados  — [{ titulo, artista, capa }]
 * @param {Function}    aoSelecionar
 */
function renderizarSugestoes(container, resultados, aoSelecionar) {
  container.querySelector('.busca-sugestoes')?.remove();
  if (!resultados.length) return;

  const lista = document.createElement('ul');
  lista.className = 'busca-sugestoes';
  lista.setAttribute('role', 'listbox');
  lista.setAttribute('aria-label', 'Resultados da busca');

  resultados.forEach(item => {
    const li = document.createElement('li');
    li.className = 'busca-sugestao-item';
    li.setAttribute('role', 'option');
    li.tabIndex = 0;

    const capaSrc = item.capa || PLACEHOLDER_CAPA;

    li.innerHTML = `
      <img
        class="sugestao-capa"
        src="${esc(capaSrc)}"
        alt=""
        width="48"
        height="48"
        loading="lazy"
        referrerpolicy="no-referrer"
      />
      <div class="sugestao-texto">
        <span class="sugestao-titulo">${esc(item.titulo)}</span>
        <span class="sugestao-artista">${esc(item.artista)}</span>
      </div>
      ${item.prioritario ? `
        <span class="sugestao-selo" title="Repertório adventista">★</span>
      ` : ''}
    `;

    // Fallback caso a URL da capa falhe (offline, 404, CORS, etc.)
    const img = li.querySelector('.sugestao-capa');
    img?.addEventListener('error', () => { img.src = PLACEHOLDER_CAPA; }, { once: true });

    const selecionar = () => { lista.remove(); aoSelecionar(item); };

    li.addEventListener('click', selecionar);
    li.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        selecionar();
      }
    });

    lista.appendChild(li);
  });

  container.appendChild(lista);
}

/** Referência ao listener de "fechar sugestões ao clicar fora",
 *  para poder removê-lo antes de registrar um novo — evita acumular
 *  um listener no document a cada vez que o modal "Nova Música" é
 *  aberto (vazamento silencioso de memória em sessões longas). */
let _listenerFecharSugestoes = null;

function inicializarBuscaAPI() {
  const inputBusca  = document.getElementById('fm-busca-api');
  const inputTitulo = document.getElementById('fm-titulo');
  const inputAutor  = document.getElementById('fm-autor');
  const inputCifra  = document.getElementById('fm-cifra');
  const spanStatus  = document.getElementById('fm-busca-status');
  const container   = inputBusca?.parentElement;

  if (!inputBusca || !container) return;

  const aoDigitar = debounce(async (ev) => {
    const termo = ev.target.value.trim();
    if (termo.length < 3) { container.querySelector('.busca-sugestoes')?.remove(); return; }

    if (spanStatus) spanStatus.textContent = 'Buscando…';
    _resultadosAPI = await buscarNaAPI(termo);
    if (spanStatus) spanStatus.textContent = '';

    renderizarSugestoes(container, _resultadosAPI, async (item) => {
      if (inputTitulo) inputTitulo.value = item.titulo;
      if (inputAutor)  inputAutor.value  = item.artista;
      if (inputBusca)  inputBusca.value  = `${item.titulo} — ${item.artista}`;
      if (inputCifra && !inputCifra.value.trim()) {
        _procurarLetra(item.artista, item.titulo);
      }
      // Importação automática: analisa a prévia em background
      _analisarPrevia(item);
    });
  }, DEBOUNCE_MS);

  inputBusca.addEventListener('input', aoDigitar);

  // Remove o listener da abertura anterior do modal antes de criar um novo
  if (_listenerFecharSugestoes) {
    document.removeEventListener('click', _listenerFecharSugestoes, { capture: true });
  }
  _listenerFecharSugestoes = (ev) => {
    if (!container.contains(ev.target)) container.querySelector('.busca-sugestoes')?.remove();
  };
  document.addEventListener('click', _listenerFecharSugestoes, { capture: true });
}

/* ═══════════════════════════════════════════════════════════════════
   ■ ANÁLISE AUTOMÁTICA DE ACORDES (áudio → cifra)
═══════════════════════════════════════════════════════════════════ */

/** Mapa de acordes da análise em andamento/concluída no modal aberto. */
let _mapaAtual  = null;
/** Grade de acordes que foi inserida no campo da cifra (para re-análises). */
let _ultimaGrade = '';
/** Cópia do último áudio analisado (a decodificação consome o original): permite reanalisar com outro compasso. */
let _ultimoAudio = null;
/** Evita duas análises simultâneas no mesmo modal. */
let _analisando  = false;

function _statusAnalise(msg, pct = null) {
  const status = document.getElementById('fm-analise-status');
  const wrap   = document.getElementById('fm-analise-progresso');
  const barra  = document.getElementById('fm-analise-barra');
  if (status) status.textContent = msg ?? '';
  if (wrap && barra) {
    wrap.hidden = pct === null;
    if (pct !== null) barra.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }
}

/** Remove os textos provisórios que a busca de letra deixa no campo. */
function _limparPlaceholders(texto) {
  return (texto ?? '')
    .replace(/^Buscando letra…\s*/u, '')
    .replace(/^\[Letra (importada|não encontrada)[^\n]*\n*/u, '')
    .trim();
}

function _aplicarMapaNoFormulario(mapa) {
  const grade = AnaliseAudio?.gerarTextoCifra(mapa) ?? '';
  mapa.cifra_gerada = grade;

  const campo = document.getElementById('fm-cifra');
  if (campo) {
    let base = campo.value;
    if (_ultimaGrade && base.startsWith(_ultimaGrade)) {
      base = base.slice(_ultimaGrade.length).replace(/^\s*\(Letra\)\s*/u, '');
    }
    base = _limparPlaceholders(base);
    campo.value = base ? `${grade}\n\n(Letra)\n${base}` : grade;
    _ultimaGrade = grade;
  }

  const selTom = document.getElementById('fm-tom');
  if (selTom && !selTom.value && mapa.analise.tom_detectado) {
    selTom.value = mapa.analise.tom_detectado;
  }
}

const _AVISOS_TEXTO = Object.freeze({
  'simplificado_para_triades':                'áudio difícil — acordes simplificados para tríades',
  'baixa_confianca_audio_ruidoso_ou_ao_vivo': 'baixa confiança (áudio ruidoso ou ao vivo) — revise os acordes',
  'andamento_instavel_versao_ao_vivo_provavel': 'andamento instável (provável versão ao vivo)',
  'audio_curto_apenas_trecho_analisado':      'apenas um trecho foi analisado',
});

/**
 * Executa a análise (Web Worker) e aplica o resultado no formulário.
 * @param {ArrayBuffer} buffer
 * @param {{ origem: 'arquivo'|'previa', titulo?: string, artista?: string }} meta
 */
async function _executarAnalise(buffer, meta) {
  if (_analisando) {
    _statusAnalise('Aguarde a análise atual terminar e escolha o áudio de novo.', null);
    return;
  }
  _analisando = true;
  const selCompasso = document.getElementById('fm-compasso');
  if (selCompasso) selCompasso.disabled = true;

  try {
    // Guarda uma cópia: decodeAudioData consome o ArrayBuffer original.
    _ultimoAudio = { buffer: buffer.slice(0), meta };

    if (!(await _carregarAnalise)) {
      _statusAnalise('A análise automática de acordes ainda não está disponível. Você pode digitar a cifra manualmente.', null);
      return;
    }
    _statusAnalise('Analisando acordes…', 1);
    const mapa = await AnaliseAudio.analisar(buffer, {
      ...meta,
      compasso: selCompasso?.value || '4/4',
      onProgresso: (p, etapa) => _statusAnalise(`${etapa} ${p}%`, p),
    });

    _mapaAtual = mapa;
    _aplicarMapaNoFormulario(mapa);

    const a = mapa.analise;
    const avisos = a.avisos.map(k => _AVISOS_TEXTO[k]).filter(Boolean);
    const parcial = a.cobertura !== 'completa'
      ? ' Prévia de ~30 s: anexe o arquivo completo para cifrar a música inteira.'
      : '';
    _statusAnalise(
      `Pronto: ${a.bpm_global} BPM · compasso ${a.compasso} · tom ${a.tom_detectado} · ${mapa.acordes.length} acordes.`
      + parcial + (avisos.length ? ` Atenção: ${avisos.join('; ')}.` : ''),
      null
    );
  } catch (e) {
    console.error('[tela-musicas] Análise de áudio falhou:', e);
    _statusAnalise('Não foi possível analisar este áudio. Você pode digitar a cifra manualmente.', null);
  } finally {
    _analisando = false;
    if (selCompasso) selCompasso.disabled = false;
  }
}

async function _analisarPrevia(item) {
  if (!item.previewUrl) return;
  try {
    _statusAnalise('Baixando prévia para análise…', 1);
    const res = await fetch(item.previewUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buffer = await res.arrayBuffer();
    await _executarAnalise(buffer, { origem: 'previa', titulo: item.titulo, artista: item.artista });
  } catch (e) {
    console.warn('[tela-musicas] Prévia indisponível para análise:', e.message);
    _statusAnalise('Prévia indisponível (offline ou bloqueada). Anexe o arquivo de áudio para extrair os acordes.', null);
  }
}

function inicializarAnaliseArquivo() {
  // Trocar o compasso (4/4, 3/4, 6/8) reanalisa o mesmo áudio sem pedir o arquivo de novo.
  document.getElementById('fm-compasso')?.addEventListener('change', () => {
    if (_ultimoAudio) _executarAnalise(_ultimoAudio.buffer.slice(0), _ultimoAudio.meta);
  });

  const input = document.getElementById('fm-audio-arquivo');
  input?.addEventListener('change', async () => {
    const arquivo = input.files?.[0];
    if (!arquivo) return;
    const buffer = await arquivo.arrayBuffer();
    await _executarAnalise(buffer, {
      origem: 'arquivo',
      titulo:  document.getElementById('fm-titulo')?.value.trim() ?? '',
      artista: document.getElementById('fm-autor')?.value.trim()  ?? '',
    });
  });
}

async function sugerirMusica(dados) {
  if (!dados.titulo?.trim()) return { ok: false, erro: 'Título obrigatório.' };
  let error;
  try {
    ({ error } = await supabase.rpc('sugerir_musica', {
      titulo_input: dados.titulo.trim(),
      autor_input:  dados.autor?.trim()       ?? '',
      tom_input:    dados.tom?.trim()         ?? '',
      cifra_input:  dados.cifra_texto?.trim() ?? '',
      path_input:   dados.path,
      status_input: 'pendente',
    }));
  } catch (e) {
    console.error('[tela-musicas] Erro ao sugerir música:', e);
    return { ok: false, erro: 'Sem conexão com o servidor.' };
  }
  if (error) return { ok: false, erro: 'Não foi possível enviar a sugestão.' };
  return { ok: true };
}

/* ═══════════════════════════════════════════════════════════════════
   ■ INJEÇÃO NO DOM
═══════════════════════════════════════════════════════════════════ */
function garantirTelaNoDom() {
  if (document.getElementById(ID_TELA)) return;
  const c = document.getElementById('container-app');
  if (!c) return;
  const s = document.createElement('section');
  s.id = ID_TELA;
  s.className = 'tela';
  s.setAttribute('data-tela', 'musicas');
  s.setAttribute('aria-hidden', 'true');
  c.appendChild(s);
}

/* ═══════════════════════════════════════════════════════════════════
   ■ CONSTRUTORES HTML
═══════════════════════════════════════════════════════════════════ */
/**
 * Música do catálogo de todas as igrejas, para quem não é o administrador:
 * editar cria a versão da igreja; excluir é só com o administrador.
 */
function _ehDoCatalogoComum(musica) {
  const u = Auth.usuario;
  if (!u?.path || !musica?.path || (u.funcao_id ?? u.papel) === 'root') return false;
  return u.path.startsWith(`${musica.path}.`);
}

function htmlCardMusica(musica) {
  const tom   = musica.tom ? `<span class="badge">${esc(musica.tom)}</span>` : '';
  const autor = musica.autor ? `<span class="musica-card-autor">${esc(musica.autor)}</span>` : '';
  const tags = [
    musica.colecao  ? `<span class="musica-tag">${esc(musica.colecao)}</span>` : '',
    musica.origemId ? '<span class="musica-tag">Versão da sua igreja</span>' : '',
    musica.pendenteSync && musica.recusa
      ? `<span class="badge badge-indisponivel musica-recusa">Não enviada: ${esc(musica.recusa)}</span>
         ${musica.remotoId != null ? `<button class="btn-acao-pequeno btn-usar-equipe" type="button" data-id="${musica.id}">Usar a da equipe</button>` : ''}` : '',
  ].join('');
  const colecaoTag = tags ? `<div class="musica-card-tags">${tags}</div>` : '';

  return `
    <li class="musica-card" data-id="${musica.id}">
      <div class="musica-card-info">
        <span class="musica-card-titulo">${esc(musica.titulo)}</span>
        ${autor}
        ${colecaoTag}
      </div>
      <div class="musica-card-acoes">
        ${tom}
        <button class="btn-icone btn-ver-cifra" type="button"
          data-id="${musica.id}" aria-label="Ver cifra de ${esc(musica.titulo)}">
          ${IC.seta}
        </button>
        <button class="btn-icone btn-editar-musica" type="button"
          data-id="${musica.id}" aria-label="Editar ${esc(musica.titulo)}">
          ${IC.editar}
        </button>
        ${_ehDoCatalogoComum(musica) ? '' : `
        <button class="btn-icone btn-icone-perigoso btn-excluir-musica" type="button"
          data-id="${musica.id}" aria-label="Excluir ${esc(musica.titulo)}">
          ${IC.lixo}
        </button>`}
      </div>
    </li>
  `;
}

function htmlFormMusica(musica = null) {
  const edit = !!musica;
  const v    = musica ?? {};

  const opcoesTom = (Cifras?.TONS_DISPONIVEIS ?? [
    'C','C#','D','D#','E','F','F#','G','G#','A','A#','B',
    'Cm','C#m','Dm','D#m','Em','Fm','F#m','Gm','G#m','Am','A#m','Bm',
  ]).map(t => `<option value="${t}"${t === (v.tom ?? '') ? ' selected' : ''}>${t}</option>`).join('');

  return `
    <div class="modal-overlay" id="modal-musica" role="dialog"
      aria-modal="true" aria-labelledby="modal-musica-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-musica-titulo">${edit ? 'Editar Música' : 'Nova Música'}</h2>
          <button class="btn-icone" id="btn-fechar-musica"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>

        ${edit && _ehDoCatalogoComum(musica)
          ? '<p class="campo-dica">Esta música é do catálogo de todas as igrejas. O que você mudar vale só para a sua igreja.</p>' : ''}

        <form id="form-nova-musica" novalidate>

          <!-- Busca externa via API -->
          <div class="campo-grupo">
            <label class="campo-label" for="fm-busca-api">Buscar na internet</label>
            <div class="campo-input-wrapper">
              <span class="campo-icone campo-icone-esquerda">${IC.busca}</span>
              <input id="fm-busca-api" class="campo-input campo-input-com-icone"
                type="search" placeholder="Digite o nome da música…"
                autocomplete="off" />
            </div>
            <span class="campo-dica">
              Ao escolher um resultado, o app procura a letra e mostra as opções para você conferir.
              Se a música não aparecer aqui, digite o título abaixo e use "Buscar letra".
            </span>
            <span id="fm-busca-status" class="campo-dica"></span>
          </div>

          <!-- Extração automática de acordes -->
          <div class="campo-grupo">
            <label class="campo-label" for="fm-audio-arquivo">Extrair acordes do áudio</label>
            <input id="fm-audio-arquivo" class="campo-input campo-input-arquivo"
              type="file" accept="audio/*,.mp3,.m4a,.aac,.wav" />
            <div class="campo-grupo">
              <label class="campo-label" for="fm-compasso">Compasso da música</label>
              <select id="fm-compasso" class="cifra-tom-select">
                <option value="4/4" selected>4/4 (padrão)</option>
                <option value="3/4">3/4 (valsa)</option>
                <option value="6/8">6/8 (dois pulsos)</option>
              </select>
              <span class="campo-dica">Ao trocar, o áudio já anexado é analisado de novo.</span>
            </div>
            <div class="analise-progresso" id="fm-analise-progresso" hidden>
              <div class="analise-progresso-barra" id="fm-analise-barra"></div>
            </div>
            <span id="fm-analise-status" class="campo-dica" role="status" aria-live="polite"></span>
            <span class="campo-dica">
              Anexe o arquivo completo (mp3, m4a, wav) para cifrar do primeiro ao último compasso.
              Ao escolher um resultado da busca acima, a prévia de 30 s é analisada automaticamente.
            </span>
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fm-titulo">Título *</label>
            <input id="fm-titulo" name="titulo" class="campo-input"
              type="text" required value="${esc(v.titulo ?? '')}"
              placeholder="Nome da música" />
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fm-autor">Autor / Banda</label>
            <input id="fm-autor" name="autor" class="campo-input"
              type="text" value="${esc(v.autor ?? '')}" placeholder="Opcional" />
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fm-tom">Tom original</label>
            <select id="fm-tom" name="tom" class="cifra-tom-select">
              <option value="">— Selecionar —</option>
              ${opcoesTom}
            </select>
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fm-colecao-btn">Coleção</label>
            <button type="button" id="fm-colecao-btn" class="campo-input select-custom-trigger"
              aria-haspopup="listbox" aria-expanded="false">
              <span id="fm-colecao-label">${esc(v.colecao || '— Selecionar —')}</span>
              <svg class="select-custom-seta" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <polyline points="6 9 12 15 18 9"/>
              </svg>
            </button>
            <input type="hidden" id="fm-colecao" name="colecao" value="${esc(v.colecao ?? '')}" />
            <span class="campo-dica">
              Ajuda a organizar e filtrar o catálogo (Hinário, CD Jovem, etc.).
            </span>
          </div>

          <div class="campo-grupo">
            <div class="escala-secao-header" style="margin-bottom:0">
              <label class="campo-label" for="fm-cifra" style="margin-bottom:0">Cifra / Letra</label>
              <span style="display:flex;gap:6px;flex-wrap:wrap">
                <button type="button" class="btn-acao-pequeno" id="btn-buscar-letra">
                  ${IC.busca} Buscar letra
                </button>
                <button type="button" class="btn-acao-pequeno" id="btn-cifraclub">
                  ${IC.busca} Abrir no Cifra Club
                </button>
              </span>
            </div>
            <div id="fm-letra-opcoes" class="letra-opcoes" hidden></div>
            <textarea id="fm-cifra" name="cifra" class="campo-input campo-textarea"
              rows="10" placeholder="Cole ou digite a cifra aqui…">${esc(v.cifra ?? '')}</textarea>
            <span class="campo-dica" id="fm-letra-status" role="status" aria-live="polite">
              "Buscar letra" usa o título e o autor acima e mostra as opções para você conferir. "Abrir no Cifra Club" abre a busca em nova aba para copiar a cifra.
            </span>
          </div>

          <p id="fm-erro" class="campo-erro" hidden role="alert"></p>

          <div class="modal-rodape">
            <button type="button" class="btn-secundario"
              id="btn-cancelar-musica">Cancelar</button>
            <button type="submit" class="btn-primario" id="btn-salvar-musica">
              ${edit ? 'Salvar alterações' : 'Adicionar música'}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

/**
 * Monta a lista de botões de filtro por coleção ("Todas" + cada
 * valor de COLECOES), no mesmo padrão visual do filtro de período
 * já usado em tela-escalas.js.
 * @returns {string}
 */
function htmlFiltrosColecao() {
  const opcoes = ['Todas', ...COLECOES];
  return `
    <div class="filtro-grupo" role="group" aria-label="Filtrar músicas por coleção">
      ${opcoes.map(op => {
        const valor = op === 'Todas' ? '' : op;
        const ativo = _estado.colecao === valor;
        return `
          <button class="filtro-btn ${ativo ? 'filtro-btn-ativo' : ''}"
            type="button" data-colecao="${valor}" aria-pressed="${ativo}">
            ${op}
          </button>
        `;
      }).join('')}
    </div>
  `;
}

/** Só o que aparece na lista: se isto não mudou, não há por que redesenhar. */
const _retratoDaLista = (musicas) => JSON.stringify(musicas.map(m =>
  [m.id, m.titulo, m.autor, m.tom, m.colecao, m.tags, m.path, m.origemId, m.remotoId, m.pendenteSync, m.recusa]));

/** Lê o catálogo do aparelho. @returns {Promise<boolean>} true = mudou algo que aparece na lista */
async function _lerCatalogo() {
  const musicas = await DB.musicas.listarTodas();
  const retrato = _retratoDaLista(musicas);
  const mudou   = retrato !== _estado.retrato;
  _estado.musicas = musicas.map(m => ({ ...m, paraBusca: semAcento(m.titulo) }));
  _estado.retrato = retrato;
  return mudou;
}

/** Aplica a busca e o filtro de coleção ao catálogo que já está na memória. */
function _filtradas() {
  const termo = semAcento(_estado.termo);
  const lista = _estado.musicas.filter(m =>
    (!termo || m.paraBusca.includes(termo)) && (!_estado.colecao || (m.colecao || '') === _estado.colecao));
  return _estado.colecao === COLECAO_POR_ALBUM ? _ordenarPorAlbum(lista) : lista;
}

/* ── CD Jovem por álbum ──────────────────────────────────────────────
   Cada música do CD Jovem traz a tag "cdjovem:ANO:FAIXA" e o álbum no
   campo autor ("CD Jovem 2015 - Eu Sou a Mensagem"). Na aba CD Jovem a
   lista sai agrupada por álbum: do mais novo para o mais antigo, cada
   um na ordem das faixas. Sem a tag, a música vai para o fim. */
const COLECAO_POR_ALBUM = 'CD Jovem';

function _chaveAlbum(m) {
  const tag = (m.tags ?? []).find(t => /^cdjovem:\d{4}:\d+$/.test(t));
  if (!tag) return { ano: 0, faixa: 0 };
  const [, ano, faixa] = tag.split(':');
  return { ano: Number(ano), faixa: Number(faixa) };
}

function _ordenarPorAlbum(musicas) {
  return [...musicas].sort((a, b) => {
    const ka = _chaveAlbum(a), kb = _chaveAlbum(b);
    if (ka.ano !== kb.ano) return kb.ano - ka.ano;
    if (ka.ano && ka.faixa !== kb.faixa) return ka.faixa - kb.faixa;
    return 0;   // o catálogo já vem na ordem do título
  });
}

function _nomeAlbum(m) {
  return _chaveAlbum(m).ano ? (m.autor || 'CD Jovem') : 'Outras músicas do CD Jovem';
}

/* ═══════════════════════════════════════════════════════════════════
   ■ RENDERIZAÇÃO PRINCIPAL
═══════════════════════════════════════════════════════════════════ */
async function renderizar() {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;

  const path    = Auth.usuario?.path;
  const jaTinha = comecarTela(tela, 'musicas', `<div class="inner-page">
    <div class="dash-skeleton" style="height:52px"></div>
    <div class="dash-skeleton" style="height:400px"></div>
  </div>`);

  if (!jaTinha) _estado.termo = '';

  try {
    const mudou = await _lerCatalogo();
    // Aparelho ainda sem catálogo: aí sim vale esperar um pouco pelo servidor.
    if (!_estado.musicas.length && path) {
      await DB.esperarPouco(_sincronizar(path));
      await _lerCatalogo();
    }
    if (!jaTinha) _desenhar(tela);
    else if (mudou) _atualizarLista({ manter: true });

    _sincronizar(path).then(ok => { if (ok) return _conferir(); })
      .catch(e => console.warn('[TelaMusicas 7° Tom] Atualização por trás falhou:', e));

  } catch (erro) {
    console.error('[TelaMusicas 7° Tom]', erro);
    tela.innerHTML = `<div class="inner-page"><p class="dash-erro">${esc(erro.message)}</p></div>`;
  }
}

/** Envia o que ficou pendente e baixa o catálogo, sem segurar a tela. @returns {Promise<boolean>} baixou? */
async function _sincronizar(path) {
  if (!path || (_ultimoSync.path === path && Date.now() - _ultimoSync.em < INTERVALO_SYNC_MS)) return false;
  _ultimoSync = { em: Date.now(), path };
  await DB.enviarPendentes(path);
  const ok = !!(await DB.musicas.sincronizarDeRemoto(path));
  if (!ok) _ultimoSync.em = 0;   // sem internet: tenta de novo na próxima vez
  return ok;
}

/** Chegaram dados do servidor: mexe na lista só se ela mudou, e sem tirar a pessoa do lugar. */
async function _conferir() {
  if (Router.rotaAtual !== 'musicas') return;   // ao voltar, renderizar() lê de novo
  if (await _lerCatalogo()) _atualizarLista({ manter: true });
}

function _desenhar(tela) {
  trocarConteudo(tela, `
      <div class="inner-page musicas-inner">
        <h1 class="dash-secao-titulo">Músicas
          <span class="escala-secao-contagem" id="musicas-total"></span>
        </h1>

        <div class="musicas-barra">
          <div class="campo-input-wrapper musicas-busca-wrapper">
            <span class="campo-icone campo-icone-esquerda">${IC.busca}</span>
            <input id="input-busca-musica" class="campo-input campo-input-com-icone"
              type="search" placeholder="Buscar por título…" value="${esc(_estado.termo)}"
              autocomplete="off" aria-label="Buscar músicas" />
          </div>
          <button class="btn-acao-pequeno" id="btn-nova-musica" type="button"
            aria-label="Adicionar nova música">
            ${IC.mais} Nova
          </button>
        </div>

        ${htmlFiltrosColecao()}

        <div id="musicas-resultado"></div>
      </div>
    `);
  _vincularEventos(tela);
  _atualizarLista();
}

/** @param {{ manter?: boolean }} [opcoes]  true = mesma lista com dados novos: não volta ao começo */
function _atualizarLista({ manter = false } = {}) {
  const el = document.getElementById('musicas-resultado');
  if (!el) return;
  document.getElementById('musicas-total').textContent = _estado.musicas.length;

  const musicas = _filtradas();
  if (!musicas.length) {
    desenharLista(el, [], htmlCardMusica);
    el.innerHTML = `<p class="escala-vazio">${
      _estado.termo    ? `Nenhuma música com "${esc(_estado.termo)}"${_estado.colecao ? ` em ${esc(_estado.colecao)}` : ''}.`
      : _estado.colecao ? `Nenhuma música encontrada em "${esc(_estado.colecao)}".`
      : 'Nenhuma música cadastrada ainda. Adicione a primeira!'}</p>`;
    return;
  }

  let grupos;
  if (_estado.colecao === COLECAO_POR_ALBUM) {
    // Agrupa em blocos por álbum, mantendo a ordem já calculada.
    grupos = [];
    musicas.forEach(m => {
      const nome = _nomeAlbum(m);
      if (grupos.at(-1)?.nome !== nome) grupos.push({ nome, itens: [] });
      grupos.at(-1).itens.push(m);
    });
    grupos = grupos.map(({ nome, itens }) => ({
      antes: `<h2 class="musicas-album-titulo">${esc(nome)}
        <span class="escala-secao-contagem">${itens.length}</span></h2>`,
      abre: `<ul class="musicas-lista" role="list" aria-label="${esc(nome)}">`,
      itens,
    }));
  } else {
    grupos = [{ abre: '<ul class="musicas-lista" role="list" aria-label="Lista de músicas">', itens: musicas }];
  }

  const tela    = document.getElementById(ID_TELA);
  const rolagem = tela.scrollTop;
  desenharLista(el, grupos, htmlCardMusica, { manter });
  if (manter) tela.scrollTop = rolagem;
}

/** Depois de salvar ou excluir: lê de novo o aparelho e mantém filtro, busca e lugar na lista. */
async function _recarregarLista() {
  await _lerCatalogo();
  _atualizarLista({ manter: true });
}

/* ═══════════════════════════════════════════════════════════════════
   ■ LISTENERS
═══════════════════════════════════════════════════════════════════ */
function _vincularEventos(tela) {
  let timer;
  tela.querySelector('#input-busca-musica').addEventListener('input', ev => {
    clearTimeout(timer);
    timer = setTimeout(() => { _estado.termo = ev.target.value.trim(); _atualizarLista(); }, 120);
  });

  tela.querySelector('#btn-nova-musica').addEventListener('click', () => {
    _abrirModal(tela, null);
  });

  // Filtro por coleção: só a lista muda; o resto da tela fica onde está.
  tela.querySelectorAll('.filtro-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _estado.colecao = btn.dataset.colecao;
      tela.querySelectorAll('.filtro-btn').forEach(b => {
        b.classList.toggle('filtro-btn-ativo', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      });
      _atualizarLista();
    });
  });

  // Um ouvinte só para a lista inteira: os cartões entram aos poucos, conforme a rolagem.
  tela.querySelector('#musicas-resultado').addEventListener('click', async ev => {
    const btn = ev.target.closest('button[data-id]');
    if (!btn) return;
    if (btn.matches('.btn-ver-cifra')) { Router.navegar('cifra', { id: btn.dataset.id }); return; }

    // Duas pessoas mudaram a mesma música: fica com a versão da equipe.
    if (btn.matches('.btn-usar-equipe')) {
      btn.disabled = true;
      const ok = await DB.musicas.descartarMinha(Number(btn.dataset.id), Auth.usuario?.path);
      window.__7tomToast?.exibir(ok ? 'Agora vale a versão da equipe.' : 'Sem internet. Para trazer a versão da equipe é preciso conexão.', ok ? 'sucesso' : 'aviso');
      if (ok) _recarregarLista(); else btn.disabled = false;
      return;
    }

    const musica = await DB.musicas.buscarPorId(Number(btn.dataset.id));
    if (!musica) return;
    if (btn.matches('.btn-editar-musica'))  _abrirModal(tela, musica);
    if (btn.matches('.btn-excluir-musica')) _abrirModalExcluirMusica(tela, musica);
  });
}

/**
 * Modal de confirmação simples para excluir música do catálogo.
 * Diferente da exclusão de usuários, não exige senha — remover uma
 * música é uma ação de gestão de catálogo, não de conta/segurança.
 * @param {Object} musica
 */
function htmlModalExcluirMusica(musica) {
  return `
    <div class="modal-overlay" id="modal-excluir-musica" role="dialog"
      aria-modal="true" aria-labelledby="modal-excluir-musica-titulo">
      <div class="modal-caixa" style="max-width:400px">
        <div class="modal-cabecalho">
          <h2 id="modal-excluir-musica-titulo">Excluir música</h2>
          <button class="btn-icone" id="btn-fechar-excluir-musica"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>
        <p style="font-size:var(--texto-sm);color:var(--cor-texto-secundario);margin-bottom:var(--esp-4)">
          ${musica.origemId
            ? `Excluir a versão da sua igreja de <strong>${esc(musica.titulo)}</strong>? O que vocês mudaram nela se perde, e volta a valer a música do catálogo de todas as igrejas.`
            : `Tem certeza que deseja excluir <strong>${esc(musica.titulo)}</strong>? Ela sai também das escalas. Não dá para desfazer.`}
        </p>
        <div class="modal-rodape">
          <button type="button" class="btn-secundario" id="btn-cancelar-excluir-musica">Cancelar</button>
          <button type="button" class="btn-primario" id="btn-confirmar-excluir-musica"
            style="background-color:var(--cor-erro)">
            ${IC.lixo} Excluir definitivamente
          </button>
        </div>
      </div>
    </div>
  `;
}

function _abrirModalExcluirMusica(tela, musica) {
  document.getElementById('modal-excluir-musica')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlModalExcluirMusica(musica));

  const modal  = document.getElementById('modal-excluir-musica');
  const fechar = () => modal.remove();

  document.getElementById('btn-fechar-excluir-musica')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-excluir-musica')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  document.getElementById('btn-confirmar-excluir-musica')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-confirmar-excluir-musica');
    if (btn) { btn.disabled = true; btn.textContent = 'Excluindo…'; }

    const resultado = await DB.musicas.removerRemoto(musica.id, Auth.usuario?.path, musica.remotoId);

    fechar();
    window.__7tomToast?.exibir(
      resultado.ok
        ? (musica.origemId ? 'Voltou a valer a música do catálogo.' : `${musica.titulo} foi excluída.`)
        : (resultado.erro ?? 'Sem conexão — a exclusão será enviada quando a internet voltar.'),
      resultado.ok ? 'sucesso' : resultado.recusado ? 'erro' : 'aviso'
    );
    // A música do catálogo volta do servidor no lugar da versão excluída.
    if (resultado.ok && musica.origemId) await DB.musicas.sincronizarDeRemoto(Auth.usuario?.path);
    _recarregarLista();
  });
}

/** Referência ao listener de "fechar ao clicar fora" do dropdown de
 *  Coleção, para não acumular um por cada abertura do modal. */
let _listenerFecharColecaoDropdown = null;

/**
 * Inicializa o dropdown customizado do campo "Coleção", que substitui
 * um <select> nativo. Um <select> nativo dentro de um modal, perto do
 * fim da tela, pode abrir sua lista de opções parcialmente fora da
 * viewport — o navegador não garante reposicionamento automático.
 * Esse componente calcula a posição via getBoundingClientRect() e
 * sempre encaixa dentro da tela, abrindo para cima quando não há
 * espaço suficiente embaixo.
 */
function _inicializarSelectColecao() {
  const btn    = document.getElementById('fm-colecao-btn');
  const label  = document.getElementById('fm-colecao-label');
  const hidden = document.getElementById('fm-colecao');
  if (!btn || !hidden) return;

  let lista = null;

  const fechar = () => {
    lista?.remove();
    lista = null;
    btn.setAttribute('aria-expanded', 'false');
  };

  btn.addEventListener('click', () => {
    if (lista) { fechar(); return; }

    lista = document.createElement('ul');
    lista.className = 'select-custom-lista';
    lista.setAttribute('role', 'listbox');
    lista.setAttribute('aria-label', 'Selecionar coleção');

    ['', ...COLECOES].forEach(op => {
      const li = document.createElement('li');
      li.className = 'select-custom-item' + (op === hidden.value ? ' select-custom-item-ativo' : '');
      li.setAttribute('role', 'option');
      li.tabIndex = 0;
      li.textContent = op || '— Selecionar —';
      const selecionar = () => {
        hidden.value = op;
        if (label) label.textContent = op || '— Selecionar —';
        fechar();
      };
      li.addEventListener('click', selecionar);
      li.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selecionar(); }
      });
      lista.appendChild(li);
    });

    document.body.appendChild(lista);

    // Posiciona sempre dentro da viewport — abre para cima se não
    // houver espaço suficiente embaixo do botão.
    const rectBtn      = btn.getBoundingClientRect();
    const alturaLista  = Math.min(lista.scrollHeight, 240);
    const espacoAbaixo = window.innerHeight - rectBtn.bottom;
    const abrirParaCima = espacoAbaixo < (alturaLista + 12) && rectBtn.top > alturaLista;

    lista.style.position  = 'fixed';
    lista.style.left      = `${rectBtn.left}px`;
    lista.style.width     = `${rectBtn.width}px`;
    lista.style.maxHeight = '240px';

    if (abrirParaCima) {
      lista.style.top    = 'auto';
      lista.style.bottom = `${window.innerHeight - rectBtn.top + 6}px`;
    } else {
      lista.style.top    = `${rectBtn.bottom + 6}px`;
      lista.style.bottom = 'auto';
    }

    btn.setAttribute('aria-expanded', 'true');
  });

  // Remove o listener de uma abertura anterior do modal antes de
  // registrar um novo (evita acumular listeners no document).
  if (_listenerFecharColecaoDropdown) {
    document.removeEventListener('click', _listenerFecharColecaoDropdown);
  }
  _listenerFecharColecaoDropdown = (ev) => {
    if (!lista) return;
    if (btn.contains(ev.target) || lista.contains(ev.target)) return;
    fechar();
  };
  document.addEventListener('click', _listenerFecharColecaoDropdown);
}

function _abrirModal(tela, musica) {
  document.getElementById('modal-musica')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlFormMusica(musica));

  const modal   = document.getElementById('modal-musica');
  const form    = document.getElementById('form-nova-musica');
  const erroEl  = document.getElementById('fm-erro');
  const sessao  = Auth.usuario;

  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-musica')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-musica')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  // Estado da análise é sempre por modal aberto
  _mapaAtual   = null;
  _ultimaGrade = '';
  _ultimaLetra = '';
  _buscaLetraAtual++;
  _ultimoAudio = null;
  _analisando  = false;

  // Inicializa busca externa, análise de áudio e o dropdown customizado de Coleção
  inicializarBuscaAPI();
  inicializarAnaliseArquivo();
  _inicializarSelectColecao();

  // Busca a letra pelo título/autor digitados (sem precisar da busca do iTunes).
  document.getElementById('btn-buscar-letra')?.addEventListener('click', async (ev) => {
    const btn    = ev.currentTarget;
    const titulo = document.getElementById('fm-titulo')?.value.trim() ?? '';
    const autor  = document.getElementById('fm-autor')?.value.trim() ?? '';
    const status = document.getElementById('fm-letra-status');
    if (!titulo) { document.getElementById('fm-titulo')?.focus(); return; }
    if (!navigator.onLine) { if (status) status.textContent = 'Sem internet: a busca de letra precisa de conexão.'; return; }
    btn.disabled = true;
    await _procurarLetra(autor, titulo);
    btn.disabled = false;
  });

  // Abre uma busca no Cifra Club em nova aba, usando título+autor já
  // preenchidos. Não baixa nem reproduz nenhum conteúdo automatica-
  // mente — só poupa o trabalho de abrir o site e digitar de novo.
  // A pessoa copia a cifra manualmente de lá e cola no campo abaixo.
  document.getElementById('btn-cifraclub')?.addEventListener('click', () => {
    const tituloAtual = document.getElementById('fm-titulo')?.value.trim() ?? '';
    const autorAtual  = document.getElementById('fm-autor')?.value.trim() ?? '';
    const url = linkMusica('tocar', { titulo: tituloAtual, autor: autorAtual });

    if (!url) {
      document.getElementById('fm-titulo')?.focus();
      return;
    }

    window.open(url, '_blank', 'noopener,noreferrer');
  });

  form?.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (erroEl) erroEl.hidden = true;

    const fd     = new FormData(form);
    const titulo = (fd.get('titulo') ?? '').trim();
    if (!titulo) {
      if (erroEl) { erroEl.textContent = 'Título obrigatório.'; erroEl.hidden = false; }
      return;
    }

    const btn = document.getElementById('btn-salvar-musica');
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }

    try {
      // salvarRemoto grava direto no catálogo compartilhado
      // (Supabase, escopado por path). Sem conexão, ela mesma cai
      // para gravação local com pendenteSync=true e nunca lança
      // erro nesse caso — o catch abaixo só pega falha real de
      // gravação (ex: IndexedDB indisponível).
      // O mapa de acordes vai junto: DB.musicas.salvarRemoto guarda o mapa
      // sob o ID definitivo (ou temporário, se estiver offline) e o envia
      // ao catálogo compartilhado quando a migração de extras existir.
      const resultado = await DB.musicas.salvarRemoto({
        ...(musica ?? {}),
        titulo,
        autor:   (fd.get('autor')   ?? '').trim(),
        tom:     fd.get('tom')      ?? '',
        cifra:   fd.get('cifra')    ?? '',
        colecao: fd.get('colecao')  ?? '',
      }, sessao?.path, _mapaAtual ?? undefined);

      if (resultado.recusado) {
        if (erroEl) { erroEl.textContent = resultado.erro; erroEl.hidden = false; }
        if (btn) { btn.disabled = false; btn.textContent = 'Tentar novamente'; }
        return;
      }

      if (btn) {
        btn.innerHTML = resultado.ok
          ? `${IC.check} Sincronizada!`
          : `${IC.check} Salva localmente`;
      }

      window.__7tomToast?.exibir(
        resultado.ok
          ? (resultado.musica?.origemId ? 'Música salva para a sua igreja.' : 'Música salva.')
          : 'Sem conexão — salva no aparelho, será enviada depois.',
        resultado.ok ? 'sucesso' : 'aviso'
      );

      setTimeout(() => {
        fechar();
        _recarregarLista();
      }, 700);

    } catch (e) {
      console.error('[TelaMusicas] Erro ao salvar:', e);
      if (erroEl) { erroEl.textContent = 'Erro ao salvar. Tente novamente.'; erroEl.hidden = false; }
      if (btn) { btn.disabled = false; btn.textContent = 'Tentar novamente'; }
      window.__7tomToast?.exibir('Não foi possível salvar a música. Tente novamente.', 'erro');
    }
  });

  requestAnimationFrame(() => document.getElementById('fm-titulo')?.focus());
}

/* ═══════════════════════════════════════════════════════════════════
   ■ INIT
═══════════════════════════════════════════════════════════════════ */
function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', ev => {
    if (ev.detail.rota === 'musicas') ev.detail.esperar?.(renderizar());
  });
  document.addEventListener('7tom:dados-atualizados', () => _conferir().catch(() => {}));
}

export const TelaMusicas = { init, renderizar };