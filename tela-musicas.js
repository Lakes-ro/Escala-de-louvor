/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-musicas.js
 *  Catálogo de Músicas
 *
 *  Funcionalidades:
 *    • Lista todas as músicas do banco local (IndexedDB)
 *    • Busca por título em tempo real
 *    • Busca externa via iTunes Search API + lyrics.ovh
 *    • Formulário de cadastro/edição com preenchimento automático
 *    • Sugestão de música pendente via supabase.rpc('sugerir_musica')
 *    • Navegação para a tela de cifra de cada música
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }     from './auth.js';
import { Router }   from './router.js';
import { DB }       from './db.js';
import { Cifras }   from './cifras.js';
import { supabase } from './db-supabase.js';

const ID_TELA = 'tela-musicas';

const IC = Object.freeze({
  mais:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  editar: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  nota:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  fechar: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  busca:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  seta:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  check:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
});

/* ═══════════════════════════════════════════════════════════════════
   ■ BUSCA EXTERNA VIA API PÚBLICA
   iTunes Search → metadados | lyrics.ovh → letra
═══════════════════════════════════════════════════════════════════ */
const API_ITUNES  = 'https://itunes.apple.com/search';
const API_LETRAS  = 'https://api.lyrics.ovh/v1';
const DEBOUNCE_MS = 420;

let _timerBusca    = null;
let _resultadosAPI = [];

function debounce(fn, ms) {
  return (...args) => {
    clearTimeout(_timerBusca);
    _timerBusca = setTimeout(() => fn(...args), ms);
  };
}

async function buscarNaAPI(termo) {
  if (!termo || termo.trim().length < 3) return [];
  const url = `${API_ITUNES}?term=${encodeURIComponent(termo)}&entity=song&limit=8&country=BR`;
  try {
    const res  = await fetch(url);
    const json = await res.json();
    return (json.results ?? []).map(r => ({
      titulo:  r.trackName  ?? '',
      artista: r.artistName ?? '',
    }));
  } catch (e) {
    console.error('[tela-musicas] Erro iTunes API:', e);
    return [];
  }
}

async function buscarLetra(artista, titulo) {
  if (!artista || !titulo) return '';
  const url = `${API_LETRAS}/${encodeURIComponent(artista)}/${encodeURIComponent(titulo)}`;
  try {
    const res  = await fetch(url);
    const json = await res.json();
    return json.lyrics ?? '';
  } catch (e) {
    console.error('[tela-musicas] Erro lyrics.ovh:', e);
    return '';
  }
}

function renderizarSugestoes(container, resultados, aoSelecionar) {
  container.querySelector('.busca-sugestoes')?.remove();
  if (!resultados.length) return;

  const lista = document.createElement('ul');
  lista.className = 'busca-sugestoes';
  lista.setAttribute('role', 'listbox');

  resultados.forEach(item => {
    const li = document.createElement('li');
    li.className = 'busca-sugestao-item';
    li.setAttribute('role', 'option');
    li.innerHTML = `
      <span class="sugestao-titulo">${item.titulo}</span>
      <span class="sugestao-artista">${item.artista}</span>
    `;
    li.addEventListener('click', () => { lista.remove(); aoSelecionar(item); });
    lista.appendChild(li);
  });

  container.appendChild(lista);
}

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
      if (inputCifra) {
        inputCifra.value = 'Buscando letra…';
        const letra = await buscarLetra(item.artista, item.titulo);
        inputCifra.value = letra ? `[Letra importada — adicione os acordes]\n\n${letra}` : '';
      }
    });
  }, DEBOUNCE_MS);

  inputBusca.addEventListener('input', aoDigitar);
  document.addEventListener('click', (ev) => {
    if (!container.contains(ev.target)) container.querySelector('.busca-sugestoes')?.remove();
  }, { capture: true });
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
function htmlCardMusica(musica) {
  const tom   = musica.tom ? `<span class="badge">${musica.tom}</span>` : '';
  const autor = musica.autor ? `<span class="musica-card-autor">${musica.autor}</span>` : '';

  return `
    <li class="musica-card" data-id="${musica.id}">
      <div class="musica-card-info">
        <span class="musica-card-titulo">${musica.titulo}</span>
        ${autor}
      </div>
      <div class="musica-card-acoes">
        ${tom}
        <button class="btn-icone btn-ver-cifra" type="button"
          data-id="${musica.id}" aria-label="Ver cifra de ${musica.titulo}">
          ${IC.seta}
        </button>
        <button class="btn-icone btn-editar-musica" type="button"
          data-id="${musica.id}" aria-label="Editar ${musica.titulo}">
          ${IC.editar}
        </button>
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
            <span id="fm-busca-status" class="campo-dica"></span>
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fm-titulo">Título *</label>
            <input id="fm-titulo" name="titulo" class="campo-input"
              type="text" required value="${v.titulo ?? ''}"
              placeholder="Nome da música" />
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fm-autor">Autor / Banda</label>
            <input id="fm-autor" name="autor" class="campo-input"
              type="text" value="${v.autor ?? ''}" placeholder="Opcional" />
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fm-tom">Tom original</label>
            <select id="fm-tom" name="tom" class="cifra-tom-select">
              <option value="">— Selecionar —</option>
              ${opcoesTom}
            </select>
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fm-cifra">Cifra / Letra</label>
            <textarea id="fm-cifra" name="cifra" class="campo-input campo-textarea"
              rows="10" placeholder="Cole ou digite a cifra aqui…">${v.cifra ?? ''}</textarea>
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

  try {
    const musicas = await DB.musicas.listarTodas();

    tela.innerHTML = `
      <div class="inner-page musicas-inner">
        <h1 class="dash-secao-titulo">Músicas
          <span class="escala-secao-contagem">${musicas.length}</span>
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

        <div id="musicas-resultado">
          ${_htmlLista(musicas)}
        </div>
      </div>
    `;

    _vincularEventos(tela, musicas);

  } catch (erro) {
    console.error('[TelaMusicas 7° Tom]', erro);
    tela.innerHTML = `<div class="inner-page"><p class="dash-erro">${erro.message}</p></div>`;
  }
}

function _htmlLista(musicas) {
  if (!musicas.length) {
    return `<p class="escala-vazio">Nenhuma música cadastrada ainda. Adicione a primeira!</p>`;
  }
  return `<ul class="musicas-lista" role="list" aria-label="Lista de músicas">
    ${musicas.map(m => htmlCardMusica(m)).join('')}
  </ul>`;
}

async function _atualizarLista(termo = '') {
  const musicas = termo
    ? await DB.musicas.buscarPorTitulo(termo)
    : await DB.musicas.listarTodas();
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

  // Inicializa busca externa após o modal estar no DOM
  inicializarBuscaAPI();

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
      await DB.musicas.salvar({
        ...(musica ?? {}),
        titulo,
        autor:  (fd.get('autor')  ?? '').trim(),
        tom:    fd.get('tom')  ?? '',
        cifra:  fd.get('cifra') ?? '',
      });

      // Se líder quiser sugerir para o banco remoto também
      if (sessao?.path) {
        await sugerirMusica({
          titulo,
          autor:       (fd.get('autor') ?? '').trim(),
          tom:         fd.get('tom')    ?? '',
          cifra_texto: fd.get('cifra')  ?? '',
          path:        sessao.path,
        });
      }

      if (btn) {
        btn.innerHTML = `${IC.check} Salvo!`;
      }
      setTimeout(() => {
        fechar();
        _atualizarLista();
      }, 700);

    } catch (e) {
      console.error('[TelaMusicas] Erro ao salvar:', e);
      if (erroEl) { erroEl.textContent = 'Erro ao salvar. Tente novamente.'; erroEl.hidden = false; }
      if (btn) { btn.disabled = false; btn.textContent = 'Tentar novamente'; }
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