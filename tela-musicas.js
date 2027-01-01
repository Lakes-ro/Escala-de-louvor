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
 *      - Ao abrir a tela, `sincronizarDeRemoto(path)` baixa o
 *        catálogo atual do Supabase e espelha no cache local, e
 *        `sincronizarPendentes(path)` reenvia qualquer música criada
 *        offline que ainda não tinha sido sincronizada.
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

/** Estado local da tela: filtro de coleção atualmente selecionado. */
const _estado = { colecao: '' };

/* ═══════════════════════════════════════════════════════════════════
   ■ BUSCA EXTERNA VIA API PÚBLICA
   iTunes Search → metadados + capa | LRCLIB → letra
═══════════════════════════════════════════════════════════════════ */
const API_ITUNES  = 'https://itunes.apple.com/search';
const API_LETRAS  = 'https://lrclib.net/api/search';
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

/**
 * Remove qualificadores entre parênteses/colchetes do título antes
 * de consultar o serviço de letras, que compara pelo título. Tags como "(Ao Vivo)", "[Salmo 23]", "(feat. Fulano)"
 * quase sempre impedem o match e geram 404 sem necessidade.
 * @param {string} titulo
 * @returns {string}
 */
function _limparTituloParaLetra(titulo) {
  return titulo
    .replace(/[\(\[].*?[\)\]]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Normaliza para comparar títulos/artistas: minúsculas, sem acentos nem pontuação. */
function _normalizarTexto(t = '') {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Consulta o LRCLIB (gratuito, sem chave, cobre muito louvor em português). */
async function _consultarLrclib(params) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${API_LETRAS}?${qs}`);
  if (!res.ok) return [];
  const lista = await res.json();
  return Array.isArray(lista) ? lista : [];
}

/**
 * Escolhe o melhor resultado: título igual (sem acentos) pesa mais,
 * artista igual pesa depois. Ignora resultados só instrumentais.
 */
function _melhorLetra(lista, artista, titulo) {
  const t = _normalizarTexto(titulo);
  const a = _normalizarTexto(artista);
  let melhor = null, melhorNota = -1;
  for (const r of lista) {
    if (r.instrumental || !r.plainLyrics?.trim()) continue;
    const rt = _normalizarTexto(r.trackName ?? r.name ?? '');
    const ra = _normalizarTexto(r.artistName ?? '');
    let nota = 0;
    if (rt === t) nota += 4; else if (rt.includes(t) || t.includes(rt)) nota += 2;
    if (a && ra) { if (ra === a) nota += 3; else if (ra.includes(a) || a.includes(ra)) nota += 2; }
    if (nota > melhorNota) { melhor = r; melhorNota = nota; }
  }
  // Exige pelo menos o título parecido para não trazer a letra de outra música.
  return melhorNota >= 2 ? melhor.plainLyrics.trim() : null;
}

/**
 * Busca a letra no LRCLIB. Primeiro por título + artista; se não achar,
 * só pelo título (louvores costumam ter várias gravações). Retorna null
 * quando não encontra, para quem chama dar um aviso claro.
 * @param {string} artista
 * @param {string} titulo
 * @returns {Promise<string|null>}
 */
async function buscarLetra(artista, titulo) {
  if (!titulo) return null;
  const tituloLimpo = _limparTituloParaLetra(titulo) || titulo;

  try {
    if (artista) {
      const exata = await _consultarLrclib({ track_name: tituloLimpo, artist_name: artista });
      const letra = _melhorLetra(exata, artista, tituloLimpo);
      if (letra) return letra;
    }
    const ampla = await _consultarLrclib({ q: tituloLimpo });
    return _melhorLetra(ampla, artista, tituloLimpo);
  } catch (e) {
    console.warn('[tela-musicas] Busca de letra indisponível:', e.message);
    return null;
  }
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
        // Avisos vão no placeholder: nunca podem ser salvos como se fossem a cifra.
        const placeholderOriginal = inputCifra.placeholder;
        inputCifra.placeholder = 'Buscando letra…';
        const letra = await buscarLetra(item.artista, item.titulo);
        if (letra && !inputCifra.value.trim()) {
          inputCifra.value = letra;
          inputCifra.placeholder = placeholderOriginal;
        } else if (!letra) {
          inputCifra.placeholder = 'Letra não encontrada automaticamente. Cole aqui a cifra (acordes em cima da letra).';
        }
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
              Ao escolher um resultado, a letra é buscada automaticamente (inclui louvor em português).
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
            <textarea id="fm-cifra" name="cifra" class="campo-input campo-textarea"
              rows="10" placeholder="Cole ou digite a cifra aqui…">${esc(v.cifra ?? '')}</textarea>
            <span class="campo-dica" id="fm-letra-status" role="status" aria-live="polite">
              "Buscar letra" usa o título e o autor acima. "Abrir no Cifra Club" abre a busca em nova aba para copiar a cifra.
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

/**
 * Busca músicas por título (se houver termo) e aplica o filtro de
 * coleção atualmente selecionado em _estado.colecao.
 * @param {string} termo
 * @returns {Promise<Array>}
 */
async function _buscarComFiltros(termo = '') {
  let musicas = termo
    ? await DB.musicas.buscarPorTitulo(termo)
    : await DB.musicas.listarTodas();

  if (_estado.colecao) {
    musicas = musicas.filter(m => (m.colecao || '') === _estado.colecao);
  }
  if (_estado.colecao === COLECAO_POR_ALBUM) musicas = _ordenarPorAlbum(musicas);
  return musicas;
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
    return a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true });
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

  tela.innerHTML = `<div class="inner-page">
    <div class="dash-skeleton" style="height:52px"></div>
    <div class="dash-skeleton" style="height:400px"></div>
  </div>`;

  const sessao = Auth.usuario;

  try {
    // Sincronização do catálogo compartilhado — melhor esforço.
    // Sem internet volta na hora; com internet lenta espera pouco. Nos
    // dois casos seguimos com o que está no aparelho, sem travar a tela:
    // ficar offline é o modo normal deste app.
    if (sessao?.path) {
      await DB.esperarPouco(DB.enviarPendentes(sessao.path).then(() => DB.musicas.sincronizarDeRemoto(sessao.path)));
    }

    const totalGeral = (await DB.musicas.listarTodas()).length;
    const musicas     = await _buscarComFiltros();

    tela.innerHTML = `
      <div class="inner-page musicas-inner">
        <h1 class="dash-secao-titulo">Músicas
          <span class="escala-secao-contagem">${totalGeral}</span>
        </h1>

        <div class="musicas-barra">
          <div class="campo-input-wrapper musicas-busca-wrapper">
            <span class="campo-icone campo-icone-esquerda">${IC.busca}</span>
            <input id="input-busca-musica" class="campo-input campo-input-com-icone"
              type="search" placeholder="Buscar por título…"
              autocomplete="off" aria-label="Buscar músicas" />
          </div>
          <button class="btn-acao-pequeno" id="btn-nova-musica" type="button"
            aria-label="Adicionar nova música">
            ${IC.mais} Nova
          </button>
        </div>

        ${htmlFiltrosColecao()}

        <div id="musicas-resultado">
          ${_htmlLista(musicas)}
        </div>
      </div>
    `;

    _vincularEventos(tela, musicas);

  } catch (erro) {
    console.error('[TelaMusicas 7° Tom]', erro);
    tela.innerHTML = `<div class="inner-page"><p class="dash-erro">${esc(erro.message)}</p></div>`;
  }
}

function _htmlLista(musicas) {
  if (!musicas.length) {
    return _estado.colecao
      ? `<p class="escala-vazio">Nenhuma música encontrada em "${esc(_estado.colecao)}".</p>`
      : `<p class="escala-vazio">Nenhuma música cadastrada ainda. Adicione a primeira!</p>`;
  }
  if (_estado.colecao === COLECAO_POR_ALBUM) {
    // Agrupa em blocos por álbum, mantendo a ordem já calculada.
    const grupos = [];
    musicas.forEach(m => {
      const nome = _nomeAlbum(m);
      if (!grupos.length || grupos[grupos.length - 1].nome !== nome) grupos.push({ nome, itens: [] });
      grupos[grupos.length - 1].itens.push(m);
    });
    return grupos.map(g => `
      <h2 class="musicas-album-titulo">${esc(g.nome)}
        <span class="escala-secao-contagem">${g.itens.length}</span></h2>
      <ul class="musicas-lista" role="list" aria-label="${esc(g.nome)}">
        ${g.itens.map(m => htmlCardMusica(m)).join('')}
      </ul>`).join('');
  }
  return `<ul class="musicas-lista" role="list" aria-label="Lista de músicas">
    ${musicas.map(m => htmlCardMusica(m)).join('')}
  </ul>`;
}

async function _atualizarLista(termo = '') {
  const musicas = await _buscarComFiltros(termo);
  const el = document.getElementById('musicas-resultado');
  if (el) {
    el.innerHTML = _htmlLista(musicas);
    _vincularListaEventos(el);
  }
}

/* ═══════════════════════════════════════════════════════════════════
   ■ LISTENERS
═══════════════════════════════════════════════════════════════════ */
function _vincularEventos(tela, musicas) {
  let timer;
  tela.querySelector('#input-busca-musica')?.addEventListener('input', ev => {
    clearTimeout(timer);
    timer = setTimeout(() => _atualizarLista(ev.target.value.trim()), 260);
  });

  tela.querySelector('#btn-nova-musica')?.addEventListener('click', () => {
    _abrirModal(tela, null);
  });

  // Filtro por coleção — re-renderiza a tela inteira para manter o
  // estado ativo do botão sincronizado (mesmo padrão de tela-escalas.js)
  tela.querySelectorAll('.filtro-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _estado.colecao = btn.dataset.colecao;
      renderizar();
    });
  });

  _vincularListaEventos(tela.querySelector('#musicas-resultado'));
}

function _vincularListaEventos(container) {
  if (!container) return;

  container.querySelectorAll('.btn-ver-cifra').forEach(btn => {
    btn.addEventListener('click', () => {
      Router.navegar('cifra', { id: btn.dataset.id });
    });
  });

  container.querySelectorAll('.btn-editar-musica').forEach(btn => {
    btn.addEventListener('click', async () => {
      const musica = await DB.musicas.buscarPorId(Number(btn.dataset.id));
      if (musica) _abrirModal(document.getElementById(ID_TELA), musica);
    });
  });

  container.querySelectorAll('.btn-excluir-musica').forEach(btn => {
    btn.addEventListener('click', async () => {
      const musica = await DB.musicas.buscarPorId(Number(btn.dataset.id));
      if (musica) _abrirModalExcluirMusica(document.getElementById(ID_TELA), musica);
    });
  });

  // Duas pessoas mudaram a mesma música: fica com a versão da equipe.
  container.querySelectorAll('.btn-usar-equipe').forEach(btn => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const ok = await DB.musicas.descartarMinha(Number(btn.dataset.id), Auth.usuario?.path);
      window.__7tomToast?.exibir(ok ? 'Agora vale a versão da equipe.' : 'Sem internet. Para trazer a versão da equipe é preciso conexão.', ok ? 'sucesso' : 'aviso');
      if (ok) _atualizarLista(document.getElementById('input-busca-musica')?.value.trim() ?? ''); else btn.disabled = false;
    });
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
    _atualizarLista();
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
    const campo  = document.getElementById('fm-cifra');
    const status = document.getElementById('fm-letra-status');
    if (!titulo) { document.getElementById('fm-titulo')?.focus(); return; }
    if (!navigator.onLine) { if (status) status.textContent = 'Sem internet: a busca de letra precisa de conexão.'; return; }
    btn.disabled = true;
    if (status) status.textContent = 'Buscando letra…';
    const letra = await buscarLetra(autor, titulo);
    btn.disabled = false;
    if (!letra) {
      if (status) status.textContent = 'Letra não encontrada. Confira o título ou cole a cifra manualmente.';
      return;
    }
    if (campo) {
      const atual = campo.value.trim();
      // Mantém o que já foi digitado (ex.: grade de acordes da análise) e acrescenta a letra.
      campo.value = atual ? `${atual}\n\n(Letra)\n${letra}` : letra;
    }
    if (status) status.textContent = 'Letra encontrada. Agora é só colocar os acordes em cima das linhas.';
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
        _atualizarLista();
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
    if (ev.detail.rota === 'musicas') renderizar();
  });
}

export const TelaMusicas = { init, renderizar };