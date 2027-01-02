/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-eventos.js
 *  Tela de Eventos Dinâmicos
 *
 *  Exibe ensaios extras e eventos especiais criados pelo líder.
 *  A confirmação de presença é 100% voluntária — sem coerção.
 *
 *  Para membros:
 *    • Lista de eventos futuros com data, hora, local
 *    • Botões de resposta: Vou / Talvez / Não posso
 *    • Contagem de confirmados exibida publicamente
 *    • Mensagem opcional junto à resposta
 *
 *  Para gestores (diretor/associado):
 *    • Tudo acima +
 *    • Formulário de criação de evento
 *    • Encerrar inscrições (aberto → fechado)
 *    • Ver lista de quem confirmou
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }   from './auth.js';
import { Router } from './router.js';
import { DB }     from './db.js';
import { Agenda } from './agenda.js';
import { esc } from './seguranca.js';
import { comecarTela, trocarConteudo } from './desenho.js';

const ID_TELA = 'tela-eventos';

const IC = Object.freeze({
  mais:       `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  fechar:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  calendario: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
  local:      `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
  equipe:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  check:      `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  lock:       `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  editar:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  lixo:       `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  evento:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
});

const STATUS_LABEL = Object.freeze({
  'confirmado': 'Vou',
  'talvez':     'Talvez',
  'nao-posso':  'Não posso',
});

const STATUS_CLASSE = Object.freeze({
  'confirmado': 'resposta-confirmado',
  'talvez':     'resposta-talvez',
  'nao-posso':  'resposta-nao',
});

const STATUS_ICONE = Object.freeze({
  'confirmado': IC.check,
  'talvez':     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
  'nao-posso':  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
});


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
  s.setAttribute('data-tela', 'eventos');
  s.setAttribute('aria-hidden', 'true');
  c.appendChild(s);
}


/* ═══════════════════════════════════════════════════════════════════
   ■ CONSTRUTORES HTML
═══════════════════════════════════════════════════════════════════ */

/**
 * Card de um evento individual.
 * @param {Object}      evento
 * @param {Object|null} minhaResposta — resposta do usuário logado (ou null)
 * @param {number}      totalConfirmados
 * @param {boolean}     podeGer
 * @param {Object[]}    respostas — todas as respostas (para gestores)
 */
function htmlCardEvento(evento, minhaResposta, totalConfirmados, podeGer, respostas) {
  const tipoLabel = evento.tipo === 'ensaio-extra' ? 'Ensaio Extra' : 'Evento Especial';
  const badgeCls  = evento.tipo === 'ensaio-extra' ? 'badge-ensaio' : 'badge-evento';
  const encerrado = !evento.aberto;

  /* Botões de resposta */
  const botoesResposta = encerrado
    ? `<p class="evento-encerrado">${IC.lock} Inscrições encerradas</p>`
    : `
      <div class="evento-respostas-btns" role="group" aria-label="Sua resposta">
        ${['confirmado', 'talvez', 'nao-posso'].map(s => `
          <button
            class="btn-resposta ${STATUS_CLASSE[s]} ${minhaResposta?.status === s ? 'btn-resposta-ativo' : ''}"
            type="button"
            data-evento-id="${evento.id}"
            data-status="${s}"
            aria-pressed="${minhaResposta?.status === s}"
            aria-label="${STATUS_LABEL[s]}"
          >
            ${STATUS_ICONE[s]} ${STATUS_LABEL[s]}
          </button>
        `).join('')}
      </div>
      ${minhaResposta && minhaResposta.status !== 'nao-posso' ? `
        <p class="evento-resposta-confirmada">
          ${IC.check} Sua presença está registrada como
          <strong>${STATUS_LABEL[minhaResposta.status]}</strong>.
        </p>
      ` : ''}
    `;

  /* Lista de respostas (só quem gerencia vê) */
  const listaConfirmados = respostas.length
    ? `
      <details class="evento-detalhes-respostas">
        <summary class="evento-respostas-summary">
          Ver ${respostas.length} ${respostas.length === 1 ? 'resposta' : 'respostas'}
        </summary>
        <ul class="evento-respostas-lista">
          ${respostas.map(r => `
            <li class="evento-resposta-item">
              <span class="evento-resposta-cpf">${esc(r.nome || 'Membro da equipe')}</span>
              <span class="badge ${STATUS_CLASSE[r.status]}">${STATUS_LABEL[r.status]}</span>
              ${r.mensagem ? `<span class="evento-resposta-msg">"${esc(r.mensagem)}"</span>` : ''}
            </li>
          `).join('')}
        </ul>
      </details>
    `
    : '';

  /* Ações do gestor */
  const acoesGestor = podeGer
    ? `
      <div class="evento-acoes-gestor">
        <button class="btn-acao-pequeno btn-editar-evento" type="button" data-evento-id="${evento.id}"
          aria-label="Editar ${esc(evento.titulo)}">${IC.editar} Editar</button>
        <button class="btn-acao-pequeno btn-excluir-evento" type="button" data-evento-id="${evento.id}"
          aria-label="Excluir ${esc(evento.titulo)}">${IC.lixo} Excluir</button>
        ${evento.aberto ? `
          <button class="btn-acao-pequeno btn-encerrar-inscricoes"
            type="button" data-evento-id="${evento.id}"
            aria-label="Encerrar inscrições para ${esc(evento.titulo)}">
            ${IC.lock} Encerrar inscrições
          </button>
        ` : ''}
      </div>
    `
    : '';

  return `
    <article class="evento-card ${encerrado ? 'evento-card-encerrado' : ''}"
      data-evento-id="${evento.id}" aria-label="${esc(evento.titulo)}">

      <div class="evento-card-topo">
        <span class="badge ${badgeCls}">${tipoLabel}</span>
        <div class="evento-confirmados">
          ${IC.equipe}
          <span>${totalConfirmados} ${totalConfirmados === 1 ? 'confirmado' : 'confirmados'}</span>
        </div>
      </div>

      <h2 class="evento-titulo">${esc(evento.titulo)}</h2>

      <div class="evento-meta">
        <span class="dash-meta-item">
          ${IC.calendario}
          ${esc(evento.dataExibicao)} · ${evento.hora ?? evento.horaInicio}
        </span>
        ${evento.local ? `
          <span class="dash-meta-item">
            ${IC.local} ${esc(evento.local)}
          </span>
        ` : ''}
      </div>

      ${evento.descricao ? `<p class="evento-descricao">${esc(evento.descricao)}</p>` : ''}

      <div class="evento-resposta-area">
        ${botoesResposta}
      </div>

      ${listaConfirmados}
      ${acoesGestor}

    </article>
  `;
}

/** @param {Object|null} ev  evento a editar; null = criar */
function htmlFormEvento(ev = null) {
  const hoje = Agenda.paraISO(new Date());
  return `
    <div class="modal-overlay" id="modal-evento" role="dialog"
      aria-modal="true" aria-labelledby="modal-evento-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-evento-titulo">${ev ? 'Editar evento' : 'Criar Evento'}</h2>
          <button class="btn-icone" id="btn-fechar-modal-evento"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>

        <form id="form-evento" novalidate>

          <div class="campo-grupo">
            <label class="campo-label" for="fev-tipo">Tipo *</label>
            <select id="fev-tipo" name="tipo" class="cifra-tom-select">
              <option value="ensaio-extra">Ensaio Extra</option>
              <option value="evento-especial"${ev?.tipo === 'evento-especial' ? ' selected' : ''}>Evento Especial</option>
            </select>
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fev-titulo">Título *</label>
            <input id="fev-titulo" name="titulo" class="campo-input"
              type="text" required value="${esc(ev?.titulo ?? '')}" placeholder="Ex: Ensaio pós-culto de quarta"
              autocomplete="off" />
          </div>

          <div class="modal-linha-dupla">
            <div class="campo-grupo">
              <label class="campo-label" for="fev-data">Data *</label>
              <input id="fev-data" name="dataISO" class="campo-input"
                type="date" required min="${hoje}" value="${esc(ev?.dataISO ?? '')}" />
            </div>
            <div class="campo-grupo">
              <label class="campo-label" for="fev-hora">Hora *</label>
              <input id="fev-hora" name="horaInicio" class="campo-input"
                type="time" required value="${esc(ev?.horaInicio || '19:30')}" />
            </div>
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fev-local">Local</label>
            <input id="fev-local" name="local" class="campo-input"
              type="text" value="${esc(ev?.local ?? '')}" placeholder="Ex: Templo principal, Sala dos jovens…"
              autocomplete="off" />
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="fev-descricao">Descrição / observações</label>
            <textarea id="fev-descricao" name="descricao"
              class="campo-input campo-textarea" rows="3"
              placeholder="Detalhes adicionais para a equipe…">${esc(ev?.descricao ?? '')}</textarea>
          </div>
          ${ev ? '<p class="campo-dica">As respostas da equipe continuam. Se mudar o dia ou a hora, avise quem já respondeu.</p>' : ''}
          <p id="fev-erro" class="campo-erro" hidden role="alert"></p>

          <div class="modal-rodape">
            <button type="button" class="btn-secundario" id="btn-cancelar-evento">Cancelar</button>
            <button type="submit" class="btn-primario">${ev ? 'Salvar alterações' : 'Criar evento'}</button>
          </div>
        </form>
      </div>
    </div>
  `;
}


/* ═══════════════════════════════════════════════════════════════════
   ■ RENDERIZAÇÃO PRINCIPAL
═══════════════════════════════════════════════════════════════════ */
async function renderizar({ silencioso = false } = {}) {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;

  if (!silencioso) comecarTela(tela, 'eventos', `<div class="inner-page">
    <div class="dash-skeleton" style="height:52px"></div>
    <div class="dash-skeleton" style="height:260px"></div>
    <div class="dash-skeleton" style="height:220px"></div>
  </div>`);

  try {
    const nomes = new Map((await DB.usuarios.listarTodos().catch(() => [])).map(u => [u.cpf, u.nome]));

    const [eventosBrutos, minhasRespostasBrutos] = await Promise.all([
      DB.eventos.listarFuturos(),
      Auth.usuario ? DB.respostas.buscarPorUsuario(Auth.usuario.cpf) : Promise.resolve([]),
    ]);

    // Enriquece eventos com data de exibição
    const eventos = eventosBrutos.map(e => ({
      ...e,
      dataExibicao: Agenda.formatarDataExibicao(e.dataISO),
    }));

    // Mapa: eventoId → minha resposta
    const mapaMinhas = new Map(minhasRespostasBrutos.map(r => [r.eventoId, r]));

    // Para cada evento, carrega respostas (total + lista para gestores)
    const podeGer = Auth.podeGerenciar();
    const dadosEventos = await Promise.all(eventos.map(async ev => {
      const todasRespostas = await DB.respostas.buscarPorEvento(ev.id);
      const confirmados    = todasRespostas.filter(r => r.status === 'confirmado').length;
      return {
        evento:            ev,
        minhaResposta:     mapaMinhas.get(ev.id) ?? null,
        totalConfirmados:  confirmados,
        respostas:         podeGer ? todasRespostas.map(r => ({ ...r, nome: nomes.get(r.cpf) })) : [],
      };
    }));

    const podeGerenciar = Auth.podeGerenciar();

    const listaHTML = dadosEventos.length
      ? dadosEventos.map(({ evento, minhaResposta, totalConfirmados, respostas }) =>
          htmlCardEvento(evento, minhaResposta, totalConfirmados, podeGerenciar, respostas)
        ).join('')
      : `<div class="dash-card vazio" style="margin-top:var(--esp-4)">
           <p class="dash-card-vazio-texto">Nenhum evento próximo. Tudo tranquilo! 🎵</p>
         </div>`;

    const html = `
      <div class="inner-page eventos-inner">
        <div class="escala-secao-header" style="margin-bottom:var(--esp-2)">
          <h1 class="dash-secao-titulo">Eventos
            <span class="escala-secao-contagem">${eventos.length}</span>
          </h1>
          ${podeGerenciar ? `
            <button class="btn-acao-pequeno" id="btn-novo-evento"
              type="button" aria-label="Criar novo evento">
              ${IC.mais} Criar
            </button>
          ` : ''}
        </div>

        <p class="campo-dica" style="margin-bottom:var(--esp-2)">
          Se puder participar, é só responder. Sua resposta ajuda a liderança a se organizar.
        </p>

        <div id="eventos-lista" aria-live="polite">
          ${listaHTML}
        </div>
      </div>
    `;

    if (silencioso && document.querySelector('.modal-overlay')) return;   // abriu uma janela enquanto isso
    if (trocarConteudo(tela, html, { seMudou: silencioso })) _vincularEventos(tela, dadosEventos);

  } catch (erro) {
    console.error('[TelaEventos 7° Tom]', erro);
    tela.innerHTML = `<div class="inner-page"><p class="dash-erro">${esc(erro.message)}</p></div>`;
  }
}


/* ═══════════════════════════════════════════════════════════════════
   ■ LISTENERS
═══════════════════════════════════════════════════════════════════ */
function _vincularEventos(tela, dadosEventos) {
  // Criar evento (gestor)
  tela.querySelector('#btn-novo-evento')?.addEventListener('click', () => {
    _abrirModalEvento(tela);
  });

  const doBotao = (btn) => DB.eventos.buscarPorId(Number(btn.dataset.eventoId));
  tela.querySelectorAll('.btn-editar-evento').forEach(btn => btn.addEventListener('click', async () => {
    const ev = await doBotao(btn);
    if (ev) _abrirModalEvento(tela, ev);
  }));
  tela.querySelectorAll('.btn-excluir-evento').forEach(btn => btn.addEventListener('click', async () => {
    const ev = await doBotao(btn);
    if (ev) _abrirModalExcluir(tela, ev);
  }));

  // Botões de resposta
  tela.querySelectorAll('.btn-resposta').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!Auth.usuario) return;

      const eventoId = Number(btn.dataset.eventoId);
      const status   = btn.dataset.status;

      // Toggle: clicar na resposta ativa a remove
      const dados = dadosEventos.find(d => d.evento.id === eventoId);
      const jaAtivo = dados?.minhaResposta?.status === status;

      try {
        const ev = await DB.eventos.buscarPorId(eventoId);
        let r;
        if (jaAtivo) {
          r = await DB.respostas.removerRemoto(eventoId, Auth.usuario.cpf, ev?.remotoId);
        } else {
          r = await Agenda.responderEvento({
            eventoId,
            cpf:    Auth.usuario.cpf,
            status,
          }, ev?.remotoId);
        }
        if (r && !r.ok) {
          window.__7tomToast?.exibir(r.recusado ? r.erro : 'Sem conexão — sua resposta será enviada quando a internet voltar.', r.recusado ? 'erro' : 'aviso');
        }
        // Re-renderiza apenas este card
        renderizar();
      } catch (e) {
        console.error('[TelaEventos] Falha ao registrar resposta:', e);
      }
    });
  });

  // Encerrar inscrições (gestor)
  tela.querySelectorAll('.btn-encerrar-inscricoes').forEach(btn => {
    btn.addEventListener('click', async () => {
      const eventoId = Number(btn.dataset.eventoId);
      const ev       = await DB.eventos.buscarPorId(eventoId);
      if (!ev) return;
      const r = await DB.eventos.encerrarRemoto(ev);
      if (!r.ok) window.__7tomToast?.exibir(r.recusado ? r.erro : 'Sem conexão — o fim das inscrições será enviado quando a internet voltar.', r.recusado ? 'erro' : 'aviso');
      renderizar();
    });
  });
}

/** A escala que foi criada para este evento, se houver. */
async function _escalaDe(evento) {
  const [escalas, eventos] = await Promise.all([
    DB.escalas.listarPorPeriodo(evento.dataISO, evento.dataISO), DB.eventos.listarFuturos(),
  ]);
  return Agenda.escalaDoEvento(evento, escalas, eventos);
}

/** Salva a edição; a escala criada para o evento acompanha o título, o dia e a hora. */
async function _editarEvento(antes, dados) {
  const escala = await _escalaDe(antes);
  const atual  = (await DB.eventos.buscarPorId(antes.id)) ?? antes;
  const { criadorCPF, aberto, ...mudados } = dados;
  const r = await DB.eventos.salvarRemoto({ ...atual, ...mudados }, Auth.usuario?.path);
  if (r.recusado || !escala) return r;
  const e = await DB.escalas.mudar(escala.id, () => ({
    tipo: dados.tipo, tipoCulto: dados.tipo, titulo: dados.titulo, dataISO: dados.dataISO, horaInicio: dados.horaInicio,
  }), Auth.usuario?.path);
  if (e.recusado) window.__7tomToast?.exibir(`O evento foi salvo, mas a escala dele não: ${e.erro}`, 'erro');
  return r;
}

async function _abrirModalExcluir(tela, evento) {
  const escala    = await _escalaDe(evento);
  const respostas = await DB.respostas.buscarPorEvento(evento.id);
  document.getElementById('modal-excluir-evento')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-excluir-evento" role="dialog" aria-modal="true" aria-labelledby="mee-titulo">
      <div class="modal-caixa" style="max-width:380px">
        <div class="modal-cabecalho">
          <h2 id="mee-titulo">Excluir evento?</h2>
          <button class="btn-icone" data-fechar type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>
        <p><strong>${esc(evento.titulo)}</strong>, de ${esc(Agenda.formatarDataExibicao(evento.dataISO))}, será apagado para toda a equipe${
          respostas.length ? `, com ${respostas.length === 1 ? 'a resposta' : `as ${respostas.length} respostas`}` : ''}. Não dá para desfazer.</p>
        ${escala ? '<p class="campo-dica">A escala criada para ele continua em Escalas. Se não precisar dela, exclua por lá.</p>' : ''}
        <p id="mee-erro" class="campo-erro" hidden role="alert"></p>
        <div class="modal-rodape">
          <button type="button" class="btn-secundario" data-fechar>Cancelar</button>
          <button type="button" class="btn-primario btn-perigo" id="btn-confirmar-excluir-evento">Excluir</button>
        </div>
      </div>
    </div>`);
  const modal = document.getElementById('modal-excluir-evento');
  modal.addEventListener('click', ev => { if (ev.target === modal || ev.target.closest('[data-fechar]')) modal.remove(); });
  modal.querySelector('#btn-confirmar-excluir-evento').addEventListener('click', async ev => {
    const btn = ev.currentTarget, erro = modal.querySelector('#mee-erro');
    btn.disabled = true; btn.textContent = 'Excluindo…';
    const r = await DB.eventos.removerRemoto(evento.id).catch(e => {
      console.error('[TelaEventos] Erro ao excluir:', e);
      return { recusado: true, erro: 'Não foi possível excluir. Tente novamente.' };
    });
    if (r.recusado) { btn.disabled = false; btn.textContent = 'Excluir'; erro.textContent = r.erro; erro.hidden = false; return; }
    modal.remove();
    window.__7tomToast?.exibir(r.ok ? 'Evento excluído.' : 'Evento excluído neste aparelho. A equipe deixa de vê-lo quando a internet voltar.', r.ok ? 'sucesso' : 'aviso');
    renderizar();
  });
}

function _abrirModalEvento(tela, evento = null) {
  document.getElementById('modal-evento')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlFormEvento(evento));

  const modal = document.getElementById('modal-evento');
  const form  = document.getElementById('form-evento');

  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-modal-evento')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-evento')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  form?.addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd = new FormData(form);

    const dados = {
      tipo:       fd.get('tipo'),
      titulo:     (fd.get('titulo') ?? '').trim(),
      dataISO:    fd.get('dataISO'),
      horaInicio: fd.get('horaInicio'),
      local:      (fd.get('local') ?? '').trim(),
      descricao:  (fd.get('descricao') ?? '').trim(),
      criadorCPF: Auth.usuario?.cpf ?? '',
      aberto:     true,
    };

    if (!dados.titulo || !dados.dataISO || !dados.horaInicio) {
      form.querySelector('[required]:invalid')?.focus();
      return;
    }

    const btn = form.querySelector('[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = evento ? 'Salvando…' : 'Criando…'; }

    try {
      const r = evento ? await _editarEvento(evento, dados) : await Agenda.criarEventoDinamico(dados, Auth.usuario?.path);
      if (r.recusado) {
        const erro = form.querySelector('#fev-erro');
        erro.textContent = r.erro; erro.hidden = false;
        if (btn) { btn.disabled = false; btn.textContent = 'Tentar novamente'; }
        return;
      }
      if (!r.ok) {
        window.__7tomToast?.exibir('Sem conexão — o evento será enviado à equipe quando a internet voltar.', 'aviso');
      } else if (evento) window.__7tomToast?.exibir('Evento atualizado.', 'sucesso');
      fechar();
      renderizar();
    } catch (e) {
      console.error('[TelaEventos] Erro ao salvar evento:', e);
      if (btn) { btn.disabled = false; btn.textContent = 'Tentar novamente'; }
    }
  });

  requestAnimationFrame(() => form?.querySelector('#fev-titulo')?.focus());
}


/* ═══════════════════════════════════════════════════════════════════
   ■ INIT
═══════════════════════════════════════════════════════════════════ */
function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', ev => {
    if (ev.detail.rota !== 'eventos') return;
    ev.detail.esperar?.(renderizar());
    // Abre com o que está no aparelho; eventos e respostas da equipe chegam por trás.
    const path = Auth.usuario?.path;
    if (path) DB.enviarPendentes(path).then(() => DB.eventos.sincronizarDeRemoto(path)).then(ok => { if (ok) conferir(); })
      .catch(e => console.warn('[TelaEventos 7° Tom] Atualização por trás falhou:', e));
  });
  // Dados novos do servidor: redesenha se a tela estiver aberta e sem janela aberta.
  const conferir = () => {
    if (Router.rotaAtual === 'eventos' && !document.querySelector('.modal-overlay')) renderizar({ silencioso: true });
  };
  document.addEventListener('7tom:dados-atualizados', conferir);
}

export const TelaEventos = { init, renderizar };
