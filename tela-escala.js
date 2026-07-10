/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-escala.js
 *  Tela de Escala Individual
 *
 *  Exibe uma escala completa com:
 *    • Cabeçalho: data, tipo de culto, hora
 *    • Lista de músicas na ordem definida (reordenável por gestor)
 *    • Lista de membros alocados com instrumento
 *    • Alerta visual se alguma música se repete no mesmo dia
 *    • Botão "Ver Cifra" em cada música
 *    • Ações do gestor: adicionar/remover música, alocar/remover membro
 *    • Observações do culto
 *
 *  Recebe o parâmetro ?id=<escalaId> via Router.
 *  Se id não existir, tenta carregar pelo tipoCulto+data via hash.
 *
 *  CORREÇÃO (botões "+ Adicionar" e "+ Alocar" sem função):
 *    Os botões já existiam no HTML (renderizados quando podeGerenciar
 *    é true), mas nunca haviam sido conectados a nenhum listener nem
 *    tinham modal correspondente. Foram adicionados dois modais —
 *    "Adicionar Música" e "Alocar Membro" — seguindo exatamente o
 *    mesmo padrão de tela-equipe.js e tela-musicas.js (lista
 *    selecionável + busca + gravação no DB). Também foi adicionado um
 *    botão de remoção no card de membro alocado, simétrico ao que já
 *    existia para músicas. A entrada continua 100% via CPF; nada de
 *    voluntariado é alterado — o gestor apenas designa quem já está
 *    na equipe.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }   from './auth.js';
import { Router } from './router.js';
import { DB }     from './db.js';
import { Agenda } from './agenda.js';

const ID_TELA = 'tela-escala';

/* ── SVGs inline ── */
const IC = Object.freeze({
  musica:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  usuario:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  seta:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  voltar:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`,
  mais:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  lixo:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  aviso:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  imprimir: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
  fechar:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  busca:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
});

const LABEL_TIPO = Object.freeze({
  'sabado-manha':   'Culto de Sábado',
  'domingo-noite':  'Culto de Domingo',
  'quarta-noite':   'Culto de Quarta',
  'ensaio-sexta':   'Ensaio Oficial',
  'ensaio-extra':   'Ensaio Extra',
  'evento-especial':'Evento Especial',
});

/** Lista de instrumentos/funções para alocação (mesma usada em tela-equipe.js) */
const INSTRUMENTOS = [
  'Vocal', 'Violão', 'Guitarra', 'Baixo', 'Teclado', 'Piano',
  'Bateria', 'Percussão', 'Violino', 'Violoncelo', 'Flauta',
  'Trompete', 'Saxofone', 'Contrabaixo', 'Cajon', 'Pandeiro',
];


/* ═══════════════════════════════════════════════════════════════════
   ■ INJEÇÃO DA TELA NO DOM
═══════════════════════════════════════════════════════════════════ */
function garantirTelaNoDom() {
  if (document.getElementById(ID_TELA)) return;
  const container = document.getElementById('container-app');
  if (!container) return;
  const s = document.createElement('section');
  s.id = ID_TELA;
  s.className = 'tela';
  s.setAttribute('data-tela', 'escala');
  s.setAttribute('aria-hidden', 'true');
  container.appendChild(s);
}

/* ═══════════════════════════════════════════════════════════════════
   ■ UTILITÁRIOS
═══════════════════════════════════════════════════════════════════ */
function _iniciais(nome = '') {
  return nome.trim().split(' ').slice(0, 2).map(p => p[0]).join('').toUpperCase();
}

function _normalizar(s) {
  return (s ?? '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
}


/* ═══════════════════════════════════════════════════════════════════
   ■ CONSTRUTORES HTML — CABEÇALHO, ALERTAS, MÚSICAS, EQUIPE, OBS
═══════════════════════════════════════════════════════════════════ */

function htmlCabecalho(escala, itemAgenda) {
  const label   = LABEL_TIPO[escala.tipoCulto] ?? escala.tipo;
  const dataBR  = itemAgenda?.dataExibicao ?? Agenda.formatarDataExibicao(escala.dataISO);
  const hora    = escala.horaInicio ?? itemAgenda?.hora ?? '';

  return `
    <div class="escala-cabecalho">
      <button class="btn-icone btn-voltar" id="btn-voltar-escala"
        type="button" aria-label="Voltar">
        ${IC.voltar}
      </button>
      <div class="escala-cab-info">
        <span class="escala-cab-label">${label}</span>
        <h1 class="escala-cab-titulo">${escala.titulo || label}</h1>
        <p class="escala-cab-meta">${dataBR}${hora ? ' · ' + hora : ''}</p>
      </div>
      <button class="btn-icone" id="btn-imprimir-escala"
        type="button" aria-label="Imprimir escala">
        ${IC.imprimir}
      </button>
    </div>
  `;
}

function htmlAlertas(alertas) {
  if (!alertas.length) return '';
  const items = alertas.map(a =>
    `<li>Música ID <strong>${a.musicaId}</strong> aparece em mais de uma escala hoje.</li>`
  ).join('');
  return `
    <div class="escala-alerta" role="alert">
      ${IC.aviso}
      <div>
        <strong>Atenção:</strong> músicas repetidas no mesmo dia.
        <ul class="escala-alerta-lista">${items}</ul>
      </div>
    </div>
  `;
}

function htmlItemMusica(musica, idx, podeGerenciar, idEscala) {
  const tom = musica.tom ? `<span class="musica-tom">${musica.tom}</span>` : '';
  return `
    <li class="escala-musica-item" data-musica-id="${musica.id}" data-idx="${idx}">
      <span class="escala-musica-num">${idx + 1}</span>
      <div class="escala-musica-info">
        <span class="escala-musica-titulo">${musica.titulo}</span>
        <span class="escala-musica-autor">${musica.autor || ''}${tom}</span>
      </div>
      <div class="escala-musica-acoes">
        <button class="btn-link escala-btn-cifra"
          type="button"
          data-navegar="cifra"
          data-params='{"id":"${musica.id}","escalaId":"${idEscala}"}'
          aria-label="Ver cifra de ${musica.titulo}">
          Cifra ${IC.seta}
        </button>
        ${podeGerenciar ? `
          <button class="btn-icone btn-icone-perigoso escala-btn-remover-musica"
            type="button"
            data-escala-id="${idEscala}"
            data-musica-id="${musica.id}"
            aria-label="Remover ${musica.titulo} da escala">
            ${IC.lixo}
          </button>
        ` : ''}
      </div>
    </li>
  `;
}

function htmlSecaoMusicas(musicas, podeGerenciar, idEscala) {
  const lista = musicas.length
    ? `<ol class="escala-musicas-lista" role="list" aria-label="Músicas da escala">
        ${musicas.map((m, i) => htmlItemMusica(m, i, podeGerenciar, idEscala)).join('')}
       </ol>`
    : `<p class="escala-vazio">Nenhuma música adicionada ainda.</p>`;

  return `
    <section class="escala-secao" aria-labelledby="titulo-musicas">
      <div class="escala-secao-header">
        <h2 id="titulo-musicas" class="escala-secao-titulo">
          ${IC.musica} Músicas
          <span class="escala-secao-contagem">${musicas.length}</span>
        </h2>
        ${podeGerenciar ? `
          <button class="btn-acao-pequeno" id="btn-adicionar-musica"
            type="button" aria-label="Adicionar música à escala">
            ${IC.mais} Adicionar
          </button>
        ` : ''}
      </div>
      ${lista}
    </section>
  `;
}

function htmlItemMembro(alocacao, usuario, podeGerenciar, idEscala) {
  const nome        = usuario?.nome ?? `CPF ${alocacao.cpf}`;
  const instrumento = alocacao.instrumento || 'Não definido';

  return `
    <li class="escala-membro-item" data-cpf="${alocacao.cpf}">
      <span class="membro-avatar" aria-hidden="true">${_iniciais(nome)}</span>
      <div class="membro-info">
        <span class="membro-nome">${nome}</span>
        <span class="membro-instrumento">${instrumento}</span>
      </div>
      ${podeGerenciar ? `
        <button class="btn-icone btn-icone-perigoso escala-btn-remover-membro"
          type="button"
          data-escala-id="${idEscala}"
          data-cpf="${alocacao.cpf}"
          aria-label="Remover ${nome} da escala">
          ${IC.lixo}
        </button>
      ` : ''}
    </li>
  `;
}

function htmlSecaoEquipe(alocacoes, usuarios, podeGerenciar, idEscala) {
  const lista = alocacoes.length
    ? `<ul class="escala-membros-lista" role="list" aria-label="Membros escalados">
        ${alocacoes.map(a => {
          const u = usuarios.find(u => u.cpf === a.cpf);
          return htmlItemMembro(a, u, podeGerenciar, idEscala);
        }).join('')}
       </ul>`
    : `<p class="escala-vazio">Nenhum membro alocado ainda.</p>`;

  return `
    <section class="escala-secao" aria-labelledby="titulo-equipe">
      <div class="escala-secao-header">
        <h2 id="titulo-equipe" class="escala-secao-titulo">
          ${IC.usuario} Equipe
          <span class="escala-secao-contagem">${alocacoes.length}</span>
        </h2>
        ${podeGerenciar ? `
          <button class="btn-acao-pequeno" id="btn-alocar-membro"
            type="button" aria-label="Alocar membro à escala">
            ${IC.mais} Alocar
          </button>
        ` : ''}
      </div>
      ${lista}
    </section>
  `;
}

function htmlObservacoes(obs, podeGerenciar, idEscala) {
  if (!obs && !podeGerenciar) return '';
  return `
    <section class="escala-secao escala-obs" aria-labelledby="titulo-obs">
      <h2 id="titulo-obs" class="escala-secao-titulo">Observações</h2>
      ${podeGerenciar ? `
        <textarea
          id="campo-observacoes"
          class="campo-input campo-textarea"
          rows="4"
          placeholder="Anotações para este culto…"
          aria-label="Observações da escala"
          data-escala-id="${idEscala}"
        >${obs || ''}</textarea>
        <button class="btn-primario btn-salvar-obs" id="btn-salvar-obs"
          type="button" data-escala-id="${idEscala}">
          Salvar observações
        </button>
      ` : `
        <p class="escala-obs-texto">${obs}</p>
      `}
    </section>
  `;
}


/* ═══════════════════════════════════════════════════════════════════
   ■ MODAL: ADICIONAR MÚSICA À ESCALA
   Lista o catálogo completo (DB.musicas.listarTodas()), excluindo
   as que já estão na escala, com busca em tempo real por título.
   Clicar em "+ Adicionar" já grava direto no escala.musicaIds.
═══════════════════════════════════════════════════════════════════ */

function htmlItemMusicaSelecionavel(m) {
  const autor = m.autor ? `<span class="musica-card-autor">${m.autor}</span>` : '';
  const tom   = m.tom ? `<span class="badge">${m.tom}</span>` : '';

  return `
    <li class="musica-card" data-id="${m.id}">
      <div class="musica-card-corpo">
        <div class="musica-card-info">
          <span class="musica-card-titulo">${m.titulo}</span>
          ${autor}
        </div>
        <div class="musica-card-acoes">
          ${tom}
          <button class="btn-acao-pequeno btn-selecionar-musica" type="button"
            data-id="${m.id}" aria-label="Adicionar ${m.titulo} à escala">
            ${IC.mais} Adicionar
          </button>
        </div>
      </div>
    </li>
  `;
}

function htmlListaMusicasSelecionaveis(musicas) {
  return musicas.length
    ? `<ul class="musicas-lista" role="listbox" aria-label="Músicas disponíveis">
        ${musicas.map(htmlItemMusicaSelecionavel).join('')}
       </ul>`
    : `<p class="escala-vazio">Nenhuma música encontrada.</p>`;
}

function htmlModalAdicionarMusica(musicas) {
  return `
    <div class="modal-overlay" id="modal-add-musica" role="dialog"
      aria-modal="true" aria-labelledby="modal-add-musica-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-add-musica-titulo">Adicionar Música</h2>
          <button class="btn-icone" id="btn-fechar-add-musica"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>

        <div class="campo-grupo">
          <div class="campo-input-wrapper musicas-busca-wrapper">
            <span class="campo-icone campo-icone-esquerda">${IC.busca}</span>
            <input id="input-busca-add-musica" class="campo-input campo-input-com-icone"
              type="search" placeholder="Buscar por título…"
              autocomplete="off" aria-label="Buscar música" />
          </div>
        </div>

        <div id="add-musica-resultado">
          ${htmlListaMusicasSelecionaveis(musicas)}
        </div>
      </div>
    </div>
  `;
}

/**
 * Abre o modal de adicionar música, carregando o catálogo completo
 * e filtrando as que já estão na escala atual.
 * @param {HTMLElement} tela
 * @param {number} escalaId
 */
async function _abrirModalAdicionarMusica(tela, escalaId) {
  document.getElementById('modal-add-musica')?.remove();

  let escala, catalogo;
  try {
    [escala, catalogo] = await Promise.all([
      DB.escalas.buscarPorId(escalaId),
      DB.musicas.listarTodas(),
    ]);
  } catch (e) {
    console.error('[TelaEscala] Erro ao carregar catálogo de músicas:', e);
    return;
  }
  if (!escala) return;

  const idsAtuais   = new Set(escala.musicaIds ?? []);
  const disponiveis = catalogo.filter(m => !idsAtuais.has(m.id));

  tela.insertAdjacentHTML('beforeend', htmlModalAdicionarMusica(disponiveis));

  const modal  = document.getElementById('modal-add-musica');
  const fechar = () => modal.remove();

  document.getElementById('btn-fechar-add-musica')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  const inputBusca = document.getElementById('input-busca-add-musica');
  inputBusca?.addEventListener('input', () => {
    const termo     = _normalizar(inputBusca.value);
    const filtradas = disponiveis.filter(m => _normalizar(m.titulo).includes(termo));
    const resultado = document.getElementById('add-musica-resultado');
    if (resultado) {
      resultado.innerHTML = htmlListaMusicasSelecionaveis(filtradas);
      _vincularSelecaoMusica(resultado, escalaId, fechar);
    }
  });

  _vincularSelecaoMusica(modal, escalaId, fechar);

  requestAnimationFrame(() => inputBusca?.focus());
}

function _vincularSelecaoMusica(escopo, escalaId, fechar) {
  escopo.querySelectorAll('.btn-selecionar-musica').forEach(btn => {
    btn.addEventListener('click', async () => {
      const musicaId = Number(btn.dataset.id);
      btn.disabled = true;
      btn.textContent = 'Adicionando…';

      try {
        const escala = await DB.escalas.buscarPorId(escalaId);
        if (!escala) return;

        const idsAtuais = new Set(escala.musicaIds ?? []);
        idsAtuais.add(musicaId);
        escala.musicaIds = [...idsAtuais];

        await DB.escalas.salvar(escala);
        fechar();
        renderizar({ id: String(escalaId) });
      } catch (e) {
        console.error('[TelaEscala] Erro ao adicionar música:', e);
        btn.disabled = false;
        btn.innerHTML = `${IC.mais} Adicionar`;
      }
    });
  });
}


/* ═══════════════════════════════════════════════════════════════════
   ■ MODAL: ALOCAR MEMBRO NA ESCALA
   Passo 1 — lista membros ativos (DB.usuarios.listarTodos()) que
   ainda não estão alocados nesta escala, com busca por nome.
   Passo 2 — ao escolher um membro, seleciona o instrumento/função
   e confirma, gravando em DB.alocacoes.
═══════════════════════════════════════════════════════════════════ */

function htmlItemMembroSelecionavel(u) {
  const instrs = (u.instrumentos ?? []).join(', ') || '—';

  return `
    <li class="membro-card" data-cpf="${u.cpf}">
      <span class="membro-avatar membro-avatar-lg" aria-hidden="true">${_iniciais(u.nome)}</span>
      <div class="membro-card-info">
        <span class="membro-card-nome">${u.nome}</span>
        <span class="membro-card-instrs">${instrs}</span>
      </div>
      <button class="btn-acao-pequeno btn-selecionar-membro" type="button"
        data-cpf="${u.cpf}" aria-label="Alocar ${u.nome} nesta escala">
        ${IC.mais} Alocar
      </button>
    </li>
  `;
}

function htmlListaMembrosSelecionaveis(usuarios) {
  return usuarios.length
    ? `<ul class="membros-lista" role="listbox" aria-label="Membros disponíveis">
        ${usuarios.map(htmlItemMembroSelecionavel).join('')}
       </ul>`
    : `<p class="escala-vazio">Todos os membros ativos já estão alocados nesta escala.</p>`;
}

function htmlModalAlocarPasso1(usuarios) {
  return `
    <div class="modal-overlay" id="modal-alocar" role="dialog"
      aria-modal="true" aria-labelledby="modal-alocar-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-alocar-titulo">Alocar Membro</h2>
          <button class="btn-icone" id="btn-fechar-alocar"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>

        <div class="campo-grupo">
          <div class="campo-input-wrapper musicas-busca-wrapper">
            <span class="campo-icone campo-icone-esquerda">${IC.busca}</span>
            <input id="input-busca-alocar" class="campo-input campo-input-com-icone"
              type="search" placeholder="Buscar por nome…"
              autocomplete="off" aria-label="Buscar membro" />
          </div>
        </div>

        <div id="alocar-resultado">
          ${htmlListaMembrosSelecionaveis(usuarios)}
        </div>
      </div>
    </div>
  `;
}

function htmlModalAlocarPasso2(usuario) {
  const primeiroInstrumento = usuario.instrumentos?.[0] ?? '';
  const opcoes = INSTRUMENTOS.map(i =>
    `<option value="${i}"${i === primeiroInstrumento ? ' selected' : ''}>${i}</option>`
  ).join('');

  return `
    <div class="modal-cabecalho">
      <h2 id="modal-alocar-titulo">Alocar ${usuario.nome}</h2>
      <button class="btn-icone" id="btn-fechar-alocar"
        type="button" aria-label="Fechar">${IC.fechar}</button>
    </div>
    <form id="form-alocar-instrumento" novalidate>
      <div class="campo-grupo">
        <label class="campo-label" for="fa-instrumento">Instrumento / função</label>
        <select id="fa-instrumento" name="instrumento" class="cifra-tom-select">
          <option value="">— Selecionar —</option>
          ${opcoes}
        </select>
      </div>
      <div class="modal-rodape">
        <button type="button" class="btn-secundario" id="btn-voltar-alocar">Voltar</button>
        <button type="submit" class="btn-primario">Confirmar alocação</button>
      </div>
    </form>
  `;
}

/**
 * Abre o modal de alocação (passo 1: lista de membros disponíveis).
 * @param {HTMLElement} tela
 * @param {number} escalaId
 */
async function _abrirModalAlocar(tela, escalaId) {
  document.getElementById('modal-alocar')?.remove();

  let alocacoesAtuais, todosUsuarios;
  try {
    [alocacoesAtuais, todosUsuarios] = await Promise.all([
      DB.alocacoes.buscarPorEscala(escalaId),
      DB.usuarios.listarTodos(),
    ]);
  } catch (e) {
    console.error('[TelaEscala] Erro ao carregar membros para alocação:', e);
    return;
  }

  const cpfsAtuais  = new Set(alocacoesAtuais.map(a => a.cpf));
  const disponiveis = todosUsuarios.filter(u => !cpfsAtuais.has(u.cpf));

  tela.insertAdjacentHTML('beforeend', htmlModalAlocarPasso1(disponiveis));

  const modal  = document.getElementById('modal-alocar');
  const fechar = () => modal.remove();

  document.getElementById('btn-fechar-alocar')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  const inputBusca = document.getElementById('input-busca-alocar');
  inputBusca?.addEventListener('input', () => {
    const termo     = _normalizar(inputBusca.value);
    const filtrados = disponiveis.filter(u => _normalizar(u.nome).includes(termo));
    const resultado = document.getElementById('alocar-resultado');
    if (resultado) {
      resultado.innerHTML = htmlListaMembrosSelecionaveis(filtrados);
      _vincularSelecaoMembro(resultado, filtrados, modal, tela, escalaId, fechar);
    }
  });

  _vincularSelecaoMembro(modal, disponiveis, modal, tela, escalaId, fechar);

  requestAnimationFrame(() => inputBusca?.focus());
}

/**
 * Vincula os cliques em "+ Alocar" de cada card de membro (passo 1)
 * e avança para o passo 2 (seleção de instrumento) dentro do mesmo
 * modal, sem recarregar a lista inteira.
 */
function _vincularSelecaoMembro(escopo, listaUsuarios, modal, tela, escalaId, fechar) {
  escopo.querySelectorAll('.btn-selecionar-membro').forEach(btn => {
    btn.addEventListener('click', () => {
      const cpf     = btn.dataset.cpf;
      const usuario = listaUsuarios.find(u => u.cpf === cpf);
      if (!usuario) return;

      const caixa = modal.querySelector('.modal-caixa');
      if (!caixa) return;
      caixa.innerHTML = htmlModalAlocarPasso2(usuario);

      document.getElementById('btn-fechar-alocar')?.addEventListener('click', fechar);

      // Voltar reabre o passo 1 do zero (dados sempre frescos)
      document.getElementById('btn-voltar-alocar')?.addEventListener('click', () => {
        modal.remove();
        _abrirModalAlocar(tela, escalaId);
      });

      document.getElementById('form-alocar-instrumento')?.addEventListener('submit', async ev => {
        ev.preventDefault();
        const instrumento = document.getElementById('fa-instrumento')?.value ?? '';
        const btnSubmit    = ev.target.querySelector('[type="submit"]');
        if (btnSubmit) { btnSubmit.disabled = true; btnSubmit.textContent = 'Alocando…'; }

        try {
          await DB.alocacoes.salvar({ escalaId, cpf: usuario.cpf, instrumento });
          fechar();
          renderizar({ id: String(escalaId) });
        } catch (e) {
          console.error('[TelaEscala] Erro ao alocar membro:', e);
          if (btnSubmit) { btnSubmit.disabled = false; btnSubmit.textContent = 'Tentar novamente'; }
        }
      });

      requestAnimationFrame(() =>
        document.getElementById('fa-instrumento')?.focus()
      );
    });
  });
}


/* ═══════════════════════════════════════════════════════════════════
   ■ CARREGAMENTO E RENDERIZAÇÃO
═══════════════════════════════════════════════════════════════════ */
async function renderizar(params = {}) {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;

  const escalaId = params.id ? Number(params.id) : null;

  tela.innerHTML = `
    <div class="inner-page">
      <div class="dash-skeleton" style="height:80px;border-radius:var(--raio-lg)"></div>
      <div class="dash-skeleton" style="height:200px;border-radius:var(--raio-lg)"></div>
      <div class="dash-skeleton" style="height:160px;border-radius:var(--raio-lg)"></div>
    </div>`;

  try {
    if (!escalaId) throw new Error('ID de escala não fornecido.');

    // Carrega escala, alocações e dados das músicas em paralelo
    const [escala, alocacoesRaw] = await Promise.all([
      DB.escalas.buscarPorId(escalaId),
      DB.alocacoes.buscarPorEscala(escalaId),
    ]);

    if (!escala) throw new Error('Escala não encontrada.');

    // Carrega músicas e usuários em paralelo
    const [musicas, usuarios] = await Promise.all([
      Promise.all((escala.musicaIds ?? []).map(id => DB.musicas.buscarPorId(id))),
      Auth.podeGerenciar() ? DB.usuarios.listarTodos() : Promise.resolve([]),
    ]);

    const musicasValidas = musicas.filter(Boolean);

    // Verifica repetições no mesmo dia
    const isoHoje = Agenda.paraISO(new Date());
    const escalasHoje = escala.dataISO === isoHoje
      ? await DB.escalas.listarPorPeriodo(escala.dataISO, escala.dataISO)
      : [];

    const alertas = escalasHoje.length > 1
      ? Agenda.verificarRepeticoes(escalasHoje.map(e => ({
          dataISO:  e.dataISO,
          titulo:   e.titulo,
          musicaIds: e.musicaIds ?? [],
        })))
      : [];

    const podeGer = Auth.podeGerenciar();

    const html = `
      <div class="inner-page escala-inner">
        ${htmlCabecalho(escala, null)}
        ${htmlAlertas(alertas)}
        ${htmlSecaoMusicas(musicasValidas, podeGer, escalaId)}
        ${htmlSecaoEquipe(alocacoesRaw, usuarios, podeGer, escalaId)}
        ${htmlObservacoes(escala.observacoes, podeGer, escalaId)}
      </div>
    `;

    tela.innerHTML = html;
    _vincularEventos(tela, escala);

  } catch (erro) {
    console.error('[TelaEscala 7° Tom]', erro);
    tela.innerHTML = `
      <div class="inner-page">
        <button class="btn-link" id="btn-voltar-erro" type="button">
          ${IC.voltar} Voltar
        </button>
        <p class="dash-erro">${erro.message}</p>
      </div>`;
    document.getElementById('btn-voltar-erro')
      ?.addEventListener('click', () => Router.voltar(), { once: true });
  }
}


/* ═══════════════════════════════════════════════════════════════════
   ■ LISTENERS
═══════════════════════════════════════════════════════════════════ */
function _vincularEventos(tela, escala) {
  // Voltar
  tela.querySelector('#btn-voltar-escala')
    ?.addEventListener('click', () => Router.voltar());

  // Imprimir
  tela.querySelector('#btn-imprimir-escala')
    ?.addEventListener('click', () => window.print());

  // Navegar (cifra, etc.)
  tela.querySelectorAll('[data-navegar]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rota = btn.dataset.navegar;
      let params = {};
      try { if (btn.dataset.params) params = JSON.parse(btn.dataset.params); } catch {}
      Router.navegar(rota, params);
    });
  });

  // Remover música (gestor)
  tela.querySelectorAll('.escala-btn-remover-musica').forEach(btn => {
    btn.addEventListener('click', async () => {
      const escId   = Number(btn.dataset.escalaId);
      const musId   = Number(btn.dataset.musicaId);
      const escala  = await DB.escalas.buscarPorId(escId);
      if (!escala) return;
      escala.musicaIds = (escala.musicaIds ?? []).filter(id => id !== musId);
      await DB.escalas.salvar(escala);
      renderizar({ id: String(escId) });
    });
  });

  // Adicionar música (gestor) — abre o modal de seleção do catálogo
  tela.querySelector('#btn-adicionar-musica')
    ?.addEventListener('click', () => _abrirModalAdicionarMusica(tela, escala.id));

  // Alocar membro (gestor) — abre o modal de seleção de usuários
  tela.querySelector('#btn-alocar-membro')
    ?.addEventListener('click', () => _abrirModalAlocar(tela, escala.id));

  // Remover membro alocado (gestor)
  tela.querySelectorAll('.escala-btn-remover-membro').forEach(btn => {
    btn.addEventListener('click', async () => {
      const escId = Number(btn.dataset.escalaId);
      const cpf   = btn.dataset.cpf;
      try {
        await DB.alocacoes.remover(escId, cpf);
        renderizar({ id: String(escId) });
      } catch (e) {
        console.error('[TelaEscala] Erro ao remover membro:', e);
      }
    });
  });

  // Salvar observações
  tela.querySelector('#btn-salvar-obs')?.addEventListener('click', async (ev) => {
    const escId    = Number(ev.target.dataset.escalaId);
    const campoObs = tela.querySelector('#campo-observacoes');
    const obs      = campoObs?.value ?? '';

    try {
      const escala = await DB.escalas.buscarPorId(escId);
      if (!escala) return;
      escala.observacoes = obs;
      await DB.escalas.salvar(escala);

      // Fecha o teclado no mobile para o toast ficar visível
      campoObs?.blur();

      _mostrarFeedback(ev.target, 'Salvo!');
      window.__7tomToast?.exibir('Observações salvas com sucesso!', 'sucesso');
    } catch (e) {
      console.error('[TelaEscala] Erro ao salvar observações:', e);
      window.__7tomToast?.exibir('Não foi possível salvar as observações. Tente novamente.', 'erro');
    }
  });
}

function _mostrarFeedback(btn, msg) {
  const original = btn.textContent;
  btn.textContent = msg;
  btn.disabled = true;
  setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 1800);
}


/* ═══════════════════════════════════════════════════════════════════
   ■ INIT
═══════════════════════════════════════════════════════════════════ */
function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', (ev) => {
    if (ev.detail.rota === 'escala') renderizar(ev.detail.params);
  });
}

export const TelaEscala = { init, renderizar };