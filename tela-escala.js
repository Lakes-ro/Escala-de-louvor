/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-escala.js
 *  Tela de Escala Individual
 *
 *  NOVO — SINCRONIZAÇÃO:
 *    Ao abrir, sincroniza escalas+alocações do Supabase antes de
 *    carregar a escala específica. Adicionar/remover música, salvar
 *    observações, alocar/remover membro — tudo isso agora chama
 *    DB.escalas.salvarRemoto / DB.alocacoes.salvarRemoto /
 *    DB.alocacoes.removerRemoto, usando o `remotoId` da escala já
 *    carregada. Sem conexão, cai para gravação local com aviso.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }   from './auth.js';
import { Router } from './router.js';
import { DB }     from './db.js';
import { Agenda } from './agenda.js';
import { esc } from './seguranca.js';
import { comecarTela, trocarConteudo, desenharLista, semAcento } from './desenho.js';
import { Cifras } from './cifras.js';
import { htmlFolhaEscala } from './impressao-escala.js';
import { EH_IOS } from './aparelho.js';
import { oQueFaco, prepararLinks, htmlLinksMusica, htmlDicaLinks } from './links-musica.js';
import { htmlOpcoesFuncoes } from './funcoes.js';
import { htmlOpcoesLider, definirLider } from './lider-banda.js';
import { usoDasMusicas, textoUso } from './uso-musica.js';

const ID_TELA = 'tela-escala';

const IC = Object.freeze({
  musica:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  usuario:  `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  subir:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>`,
  seta:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  voltar:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`,
  mais:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  lixo:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  aviso:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  whatsapp: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.6 7.3L3 20.5l1.8-5.2A8.4 8.4 0 1 1 21 11.5z"/><path d="M9 9.5c.3 1.6 1.9 3.6 4.2 4.6l1.2-1.2 2 .9-.4 1.6c-3.4.4-7.7-3.5-7.6-6.7l1.6-.4.9 2z"/></svg>`,
  imprimir: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
  fechar:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  busca:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  editar:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
});

const LABEL_TIPO = Object.freeze({
  'sabado-manha':   'Culto de Sábado',
  'domingo-noite':  'Culto de Domingo',
  'quarta-noite':   'Culto de Quarta',
  'ensaio-sexta':   'Ensaio Oficial',
  'ensaio-extra':   'Ensaio Extra',
  'evento-especial':'Evento Especial',
});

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

function _iniciais(nome = '') {
  return nome.trim().split(' ').slice(0, 2).map(p => p[0]).join('').toUpperCase();
}

function htmlCabecalho(escala, itemAgenda, podeGerenciar) {
  const label   = Agenda.rotuloCulto(escala.tipoCulto);
  const dataBR  = itemAgenda?.dataExibicao ?? Agenda.formatarDataExibicao(escala.dataISO);
  const hora    = escala.horaInicio ?? itemAgenda?.hora ?? '';

  return `
    <div class="escala-cabecalho">
      <button class="btn-icone btn-voltar" id="btn-voltar-escala"
        type="button" aria-label="Voltar">
        ${IC.voltar}
      </button>
      <div class="escala-cab-info">
        <span class="escala-cab-label">${esc(label)}</span>
        <h1 class="escala-cab-titulo">${esc(escala.titulo || label)}</h1>
        <p class="escala-cab-meta">${esc(dataBR)}${hora ? ' · ' + esc(hora) : ''}</p>
      </div>
      ${podeGerenciar ? `
        <button class="btn-icone" id="btn-editar-escala"
          type="button" aria-label="Editar informações da escala">
          ${IC.editar}
        </button>
        <button class="btn-icone btn-icone-perigoso" id="btn-excluir-escala"
          type="button" aria-label="Excluir esta escala" title="Excluir escala">
          ${IC.lixo}
        </button>
      ` : ''}
      <button class="btn-icone" id="btn-whatsapp-escala"
        type="button" aria-label="Compartilhar escala no WhatsApp" title="Compartilhar no WhatsApp">
        ${IC.whatsapp}
      </button>
      <button class="btn-icone" id="btn-imprimir-escala"
        type="button" aria-label="Imprimir escala">
        ${IC.imprimir}
      </button>
    </div>
  `;
}

/**
 * Modal para editar as informações centrais da escala (tipo de
 * culto, título, data, hora) — antes só era possível editar músicas,
 * equipe e observações, nunca esses campos. Útil para o líder poder
 * ajustar a escala a qualquer momento, inclusive de última hora.
 * @param {Object} escala
 */
function htmlModalEditarEscala(escala) {
  const TIPOS_CULTO = Agenda.opcoesCulto(escala.tipoCulto);
  const opcoes = TIPOS_CULTO.map(t =>
    `<option value="${esc(t.valor)}"${t.valor === escala.tipoCulto ? ' selected' : ''}>${esc(t.label)}</option>`
  ).join('');

  return `
    <div class="modal-overlay" id="modal-editar-escala" role="dialog"
      aria-modal="true" aria-labelledby="modal-editar-escala-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-editar-escala-titulo">Editar Escala</h2>
          <button class="btn-icone" id="btn-fechar-editar-escala"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>

        <form id="form-editar-escala" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="ee-tipo">Tipo de culto</label>
            <select id="ee-tipo" name="tipoCulto" class="cifra-tom-select">
              ${opcoes}
            </select>
          </div>

          <div class="campo-grupo">
            <label class="campo-label" for="ee-titulo">Título</label>
            <input id="ee-titulo" name="titulo" class="campo-input"
              type="text" value="${esc(escala.titulo ?? '')}"
              placeholder="Deixe em branco para usar o padrão" />
          </div>

          <div class="modal-linha-dupla">
            <div class="campo-grupo">
              <label class="campo-label" for="ee-data">Data *</label>
              <input id="ee-data" name="dataISO" class="campo-input"
                type="date" required value="${escala.dataISO ?? ''}" />
            </div>
            <div class="campo-grupo">
              <label class="campo-label" for="ee-hora">Hora</label>
              <input id="ee-hora" name="horaInicio" class="campo-input"
                type="time" value="${escala.horaInicio ?? ''}" />
            </div>
          </div>

          <p id="ee-erro" class="campo-erro" hidden role="alert"></p>

          <div class="modal-rodape">
            <button type="button" class="btn-secundario" id="btn-cancelar-editar-escala">Cancelar</button>
            <button type="submit" class="btn-primario">Salvar alterações</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

/**
 * Abre o modal de edição das informações centrais da escala e
 * salva via DB.escalas.salvarRemoto (mesma sincronização já usada
 * para músicas/observações).
 * @param {HTMLElement} tela
 * @param {Object} escala
 */
function _abrirModalEditarEscala(tela, escala) {
  document.getElementById('modal-editar-escala')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlModalEditarEscala(escala));

  const modal  = document.getElementById('modal-editar-escala');
  const form   = document.getElementById('form-editar-escala');
  const erroEl = document.getElementById('ee-erro');

  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-editar-escala')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-editar-escala')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  form?.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (erroEl) erroEl.hidden = true;

    const fd      = new FormData(form);
    const dataISO = fd.get('dataISO');
    if (!dataISO) {
      form.querySelector('#ee-data')?.focus();
      return;
    }

    const btn = form.querySelector('[type="submit"]');
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }

    try {
      // Só o que a pessoa mudou nesta janela: o resto pode ter sido mudado por outra enquanto isso.
      const nova = { tipoCulto: fd.get('tipoCulto'), titulo: (fd.get('titulo') ?? '').trim(), dataISO, horaInicio: fd.get('horaInicio') ?? '' };
      const mudados = Object.fromEntries(Object.entries(nova).filter(([campo, valor]) => valor !== (escala[campo] ?? '')));
      const resultado = await DB.escalas.mudar(escala.id, () => (Object.keys(mudados).length ? mudados : null), Auth.usuario?.path);

      if (resultado.recusado) {
        if (erroEl) { erroEl.textContent = resultado.erro; erroEl.hidden = false; }
        if (btn) { btn.disabled = false; btn.textContent = 'Salvar alterações'; }
        return;
      }

      window.__7tomToast?.exibir(
        resultado.ok
          ? 'Escala atualizada e sincronizada!'
          : 'Sem conexão — salvo localmente, será sincronizado depois.',
        resultado.ok ? 'sucesso' : 'aviso'
      );

      fechar();
      renderizar({ id: String(resultado.escala.id) });
    } catch (e) {
      console.error('[TelaEscala] Erro ao editar escala:', e);
      if (erroEl) { erroEl.textContent = 'Erro ao salvar. Tente novamente.'; erroEl.hidden = false; }
      if (btn) { btn.disabled = false; btn.textContent = 'Salvar alterações'; }
    }
  });

  requestAnimationFrame(() => form?.querySelector('#ee-titulo')?.focus());
}

/** O servidor recusou (mostra o motivo) ou faltou internet (mostra `semInternet`). */
function _avisarNaoEnviado(resultado, semInternet) {
  window.__7tomToast?.exibir(resultado.recusado ? resultado.erro : semInternet, resultado.recusado ? 'erro' : 'aviso');
}

function htmlAlertas(alertas) {
  if (!alertas.length) return '';
  const items = alertas.map(a =>
    `<li><strong>${esc(a.nome)}</strong>: ${esc(a.titulos.join(' e '))}.</li>`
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

/** Tom da música nesta escala: o escolhido pelo líder ou o tom cadastrado. */
function _tomNaEscala(musica, tons = {}) {
  return tons?.[musica.id] || musica.tom || '';
}

function htmlSeletorTomEscala(musica, tons) {
  const atual = tons?.[musica.id] ?? '';
  const opcoes = Cifras.TONS_DISPONIVEIS.map(t =>
    `<option value="${t}"${t === atual ? ' selected' : ''}>${t}</option>`).join('');
  return `
    <label class="escala-tom-label">
      <span class="sr-only">Tom de ${esc(musica.titulo)} nesta escala</span>
      <select class="escala-tom-select" data-musica-id="${musica.id}" aria-label="Tom de ${esc(musica.titulo)} nesta escala">
        <option value="">Tom ${esc(musica.tom || 'original')}</option>
        ${opcoes}
      </select>
    </label>`;
}

function htmlItemMusica(musica, idx, podeGerenciar, idEscala, tons = {}, tiposLink = []) {
  const tomEscala = _tomNaEscala(musica, tons);
  const tom = podeGerenciar
    ? htmlSeletorTomEscala(musica, tons)
    : (tomEscala ? `<span class="musica-tom">${esc(tomEscala)}</span>` : '');
  return `
    <li class="escala-musica-item" data-musica-id="${musica.id}" data-idx="${idx}">
      <span class="escala-musica-num">${idx + 1}</span>
      <div class="escala-musica-info">
        <span class="escala-musica-titulo">${esc(musica.titulo)}</span>
        <span class="escala-musica-autor">${esc(musica.autor || '')}${podeGerenciar ? '' : tom}</span>
      </div>
      ${podeGerenciar ? tom : ''}
      <div class="escala-musica-acoes">
        <button class="btn-link escala-btn-cifra"
          type="button"
          data-navegar="cifra"
          data-params='${esc(JSON.stringify({ id: String(musica.id), escalaId: String(idEscala), tom: tomEscala }))}'
          aria-label="Ver cifra de ${esc(musica.titulo)}">
          Cifra ${IC.seta}
        </button>
        ${podeGerenciar && idx > 0 ? `
          <button class="btn-icone escala-btn-subir-musica"
            type="button"
            data-escala-id="${idEscala}"
            data-musica-id="${musica.id}"
            aria-label="Tocar ${esc(musica.titulo)} antes" title="Subir na ordem">
            ${IC.subir}
          </button>
        ` : ''}
        ${podeGerenciar ? `
          <button class="btn-icone btn-icone-perigoso escala-btn-remover-musica"
            type="button"
            data-escala-id="${idEscala}"
            data-musica-id="${musica.id}"
            aria-label="Remover ${esc(musica.titulo)} da escala">
            ${IC.lixo}
          </button>
        ` : ''}
      </div>
      ${htmlLinksMusica(musica, tiposLink)}
    </li>
  `;
}

function htmlSecaoMusicas(musicas, podeGerenciar, idEscala, tons = {}, tiposLink = []) {
  const lista = musicas.length
    ? `${htmlDicaLinks(tiposLink)}
       <ol class="escala-musicas-lista" role="list" aria-label="Músicas da escala">
        ${musicas.map((m, i) => htmlItemMusica(m, i, podeGerenciar, idEscala, tons, tiposLink)).join('')}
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
    <li class="escala-membro-item" data-cpf="${esc(alocacao.cpf)}">
      <span class="membro-avatar" aria-hidden="true">${esc(_iniciais(nome))}</span>
      <div class="membro-info">
        <span class="membro-nome">${esc(nome)}${alocacao.lider ? ' <span class="badge badge-ensaio">Líder da banda</span>' : ''}</span>
        <span class="membro-instrumento">${esc(instrumento)}${alocacao.herdada
          ? ` · <span class="membro-via">via ${esc(Agenda.rotuloCulto('sabado-manha'))}</span>` : ''}</span>
      </div>
      ${podeGerenciar && !alocacao.herdada ? `
        <button class="btn-icone btn-icone-perigoso escala-btn-remover-membro"
          type="button"
          data-escala-id="${idEscala}"
          data-cpf="${esc(alocacao.cpf)}"
          aria-label="Remover ${esc(nome)} da escala">
          ${IC.lixo}
        </button>
      ` : ''}
    </li>
  `;
}

function htmlSecaoEquipe(alocacoes, usuarios, podeGerenciar, idEscala, opcoesLider = '') {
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
      ${podeGerenciar ? `
        <div class="campo-grupo">
          <label class="campo-label" for="sel-lider-banda">Líder da banda nesta escala</label>
          <select id="sel-lider-banda" class="cifra-tom-select">${opcoesLider}</select>
          <span class="campo-dica">Pode ajustar tom, músicas, ordem e observações só desta escala.</span>
        </div>` : ''}
      ${lista}
    </section>
  `;
}

/** Quem marcou que não pode tocar na data (para quem monta ou conduz a escala). */
function htmlIndisponiveis(indisp, usuarios) {
  if (!indisp.size) return '';
  const itens = [...indisp.entries()].map(([cpf, motivo]) => {
    const u = usuarios.find(x => x.cpf === cpf);
    if (!u) return '';
    return `<li>${esc(u.nome)}${motivo ? ` <span class="escala-indisp-motivo">(${esc(motivo)})</span>` : ''}</li>`;
  }).filter(Boolean);
  if (!itens.length) return '';
  return `
    <section class="escala-secao escala-indisp" aria-labelledby="titulo-indisp">
      <h2 id="titulo-indisp" class="escala-secao-titulo">Não podem tocar nesta data
        <span class="escala-secao-contagem">${itens.length}</span>
      </h2>
      <ul class="escala-indisp-lista">${itens.join('')}</ul>
    </section>`;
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
        >${esc(obs || '')}</textarea>
        <button class="btn-primario btn-salvar-obs" id="btn-salvar-obs"
          type="button" data-escala-id="${idEscala}">
          Salvar observações
        </button>
      ` : `
        <p class="escala-obs-texto">${esc(obs)}</p>
      `}
    </section>
  `;
}

function htmlItemMusicaSelecionavel(m, uso) {
  const quando = textoUso(uso, m);
  const autor = m.autor ? `<span class="musica-card-autor">${esc(m.autor)}</span>` : '';
  const tom   = m.tom ? `<span class="badge">${esc(m.tom)}</span>` : '';

  return `
    <li class="musica-card" data-id="${m.id}">
      <div class="musica-card-corpo">
        <div class="musica-card-info">
          <span class="musica-card-titulo">${esc(m.titulo)}</span>
          ${autor}
        </div>
        <div class="musica-card-acoes">
          ${tom}
          <button class="btn-link btn-ver-cifra-preview" type="button"
            data-id="${m.id}" aria-label="Ver cifra de ${esc(m.titulo)}">
            Cifra ${IC.seta}
          </button>
          <button class="btn-acao-pequeno btn-selecionar-musica" type="button"
            data-id="${m.id}" aria-label="Adicionar ${esc(m.titulo)} à escala">
            ${IC.mais} Adicionar
          </button>
        </div>
      </div>
      ${quando ? `<p class="musica-uso">${esc(quando)}</p>` : ''}
    </li>
  `;
}

function _mostrarMusicasSelecionaveis(alvo, musicas, uso) {
  desenharLista(alvo, [{ abre: '<ul class="musicas-lista" role="list" aria-label="Músicas disponíveis">', itens: musicas }],
    m => htmlItemMusicaSelecionavel(m, uso));
  if (!musicas.length) alvo.innerHTML = '<p class="escala-vazio">Nenhuma música encontrada.</p>';
}

function htmlModalAdicionarMusica(uso) {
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

        ${uso ? '<p class="musica-uso musica-uso-dica">Sem data: não aparece nos cultos dos últimos 6 meses.</p>' : ''}

        <div id="add-musica-resultado"></div>
      </div>
    </div>
  `;
}

async function _abrirModalAdicionarMusica(tela, escalaId) {
  document.getElementById('modal-add-musica')?.remove();

  let escala, catalogo, uso;
  try {
    [escala, catalogo, uso] = await Promise.all([
      DB.escalas.buscarPorId(escalaId),
      DB.musicas.listarTodas(),
      usoDasMusicas().catch(() => null),
    ]);
  } catch (e) {
    console.error('[TelaEscala] Erro ao carregar catálogo de músicas:', e);
    return;
  }
  if (!escala) return;

  document.getElementById('modal-add-musica')?.remove();   // dois toques seguidos no botão
  const idsAtuais   = new Set(escala.musicaIds ?? []);
  const disponiveis = catalogo.filter(m => !idsAtuais.has(m.id)).map(m => ({ ...m, paraBusca: semAcento(m.titulo) }));

  tela.insertAdjacentHTML('beforeend', htmlModalAdicionarMusica(uso));

  const modal  = document.getElementById('modal-add-musica');
  const fechar = () => modal.remove();

  document.getElementById('btn-fechar-add-musica')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  const resultado  = document.getElementById('add-musica-resultado');
  const inputBusca = document.getElementById('input-busca-add-musica');
  inputBusca?.addEventListener('input', () => {
    const termo = semAcento(inputBusca.value.trim());
    _mostrarMusicasSelecionaveis(resultado, disponiveis.filter(m => m.paraBusca.includes(termo)), uso);
  });

  _mostrarMusicasSelecionaveis(resultado, disponiveis, uso);
  _vincularSelecaoMusica(resultado, escalaId, fechar);

  requestAnimationFrame(() => inputBusca?.focus());
}

/** Um ouvinte só para a lista inteira: as músicas entram aos poucos, conforme a rolagem. */
function _vincularSelecaoMusica(lista, escalaId, fechar) {
  let adicionando = false;
  lista.addEventListener('click', async ev => {
    const btn = ev.target.closest('button[data-id]');
    if (!btn) return;
    if (btn.matches('.btn-ver-cifra-preview')) { Router.navegar('cifra', { id: btn.dataset.id }); return; }
    if (adicionando) return;
    adicionando = true;

    const musicaId = Number(btn.dataset.id);
    btn.disabled = true;
    btn.textContent = 'Adicionando…';

    try {
      const resultado = await DB.escalas.mudar(escalaId,
        e => ({ musicaIds: [...new Set([...(e.musicaIds ?? []), musicaId])] }), Auth.usuario?.path);
      if (!resultado.ok) {
        _avisarNaoEnviado(resultado, 'Sem conexão — salvo no aparelho, será enviado depois.');
      }

      fechar();
      renderizar({ id: String(escalaId) });
    } catch (e) {
      console.error('[TelaEscala] Erro ao adicionar música:', e);
      btn.disabled = false;
      btn.innerHTML = `${IC.mais} Adicionar`;
    } finally {
      adicionando = false;
    }
  });
}

function htmlItemMembroSelecionavel(u) {
  const instrs = (u.instrumentos ?? []).join(', ') || '—';
  const aviso  = u.indisponivel
    ? `<span class="badge badge-indisponivel">Não pode nesta data${u.motivoIndisponivel ? ': ' + esc(u.motivoIndisponivel) : ''}</span>`
    : '';

  return `
    <li class="membro-card" data-cpf="${esc(u.cpf)}">
      <span class="membro-avatar membro-avatar-lg" aria-hidden="true">${esc(_iniciais(u.nome))}</span>
      <div class="membro-card-info">
        <span class="membro-card-nome">${esc(u.nome)}</span>
        <span class="membro-card-instrs">${esc(instrs)}</span>
        ${aviso}
      </div>
      <button class="btn-acao-pequeno btn-selecionar-membro" type="button"
        data-cpf="${esc(u.cpf)}" aria-label="Alocar ${esc(u.nome)} nesta escala">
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
  const opcoes = htmlOpcoesFuncoes(usuario.instrumentos);

  return `
    <div class="modal-cabecalho">
      <h2 id="modal-alocar-titulo">Alocar ${esc(usuario.nome)}</h2>
      <button class="btn-icone" id="btn-fechar-alocar"
        type="button" aria-label="Fechar">${IC.fechar}</button>
    </div>
    <form id="form-alocar-instrumento" novalidate>
      ${usuario.indisponivel ? `
        <p class="campo-dica campo-aviso-indisponivel" role="note">
          ${esc(usuario.nome)} marcou que não pode tocar nesta data${usuario.motivoIndisponivel ? ` (${esc(usuario.motivoIndisponivel)})` : ''}.
          Combine com a pessoa antes de escalar.
        </p>` : ''}
      <div class="campo-grupo">
        <label class="campo-label" for="fa-instrumento">Instrumento ou voz</label>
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

/** Quem ainda pode entrar na escala, pelo que está no aparelho. */
async function _membrosDisponiveis(escalaId) {
  const [escala, alocacoes, usuarios] = await Promise.all([
    DB.escalas.buscarPorId(escalaId),
    DB.alocacoes.buscarPorEscala(escalaId),
    DB.usuarios.listarTodos(),
  ]);
  const jaEstao = new Set(alocacoes.map(a => a.cpf));
  const indisp  = escala ? await _indisponiveisNaData(escala.dataISO) : new Map();
  // Quem tem conta de gestão e conta de músico no mesmo CPF só aparece pela
  // conta de músico (o servidor também redireciona, por segurança).
  return usuarios
    .filter(u => !jaEstao.has(u.cpf) && u.escalavel !== false && u.ativo !== false)
    .map(u => ({ ...u, indisponivel: indisp.has(u.cpf), motivoIndisponivel: indisp.get(u.cpf) ?? '' }))
    // Quem pode tocar aparece primeiro; quem marcou que não pode vai para o fim.
    .sort((a, b) => Number(a.indisponivel) - Number(b.indisponivel) || (a.nome ?? '').localeCompare(b.nome ?? ''));
}

async function _abrirModalAlocar(tela, escalaId) {
  document.getElementById('modal-alocar')?.remove();

  let disponiveis;
  try {
    disponiveis = await _membrosDisponiveis(escalaId);
  } catch (e) {
    console.error('[TelaEscala] Erro ao carregar membros para alocação:', e);
    return;
  }

  document.getElementById('modal-alocar')?.remove();   // dois toques seguidos no botão
  tela.insertAdjacentHTML('beforeend', htmlModalAlocarPasso1(disponiveis));

  const modal  = document.getElementById('modal-alocar');
  const fechar = () => modal.remove();

  document.getElementById('btn-fechar-alocar')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  const inputBusca = document.getElementById('input-busca-alocar');
  const mostrar = () => {
    const resultado = document.getElementById('alocar-resultado');
    if (!modal.isConnected || !resultado) return;   // fechou, ou já escolheu a pessoa
    const termo     = semAcento(inputBusca.value);
    const filtrados = disponiveis.filter(u => semAcento(u.nome).includes(termo));
    resultado.innerHTML = htmlListaMembrosSelecionaveis(filtrados);
    _vincularSelecaoMembro(resultado, filtrados, modal, tela, escalaId, fechar);
  };
  inputBusca?.addEventListener('input', mostrar);

  _vincularSelecaoMembro(modal, disponiveis, modal, tela, escalaId, fechar);

  // A equipe atual do servidor chega por trás; a lista só muda se alguém entrou ou saiu.
  const path = Auth.usuario?.path;
  if (path) DB.usuarios.sincronizarDeRemoto(path).then(async ok => {
    if (!ok || !modal.isConnected) return;
    const novos   = await _membrosDisponiveis(escalaId);
    const retrato = (l) => JSON.stringify(l.map(({ atualizadoEm, ...u }) => u));
    if (retrato(novos) === retrato(disponiveis)) return;
    disponiveis = novos;
    mostrar();
  }).catch(e => console.warn('[TelaEscala] Equipe não atualizada:', e));

  requestAnimationFrame(() => inputBusca?.focus());
}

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
          const escala = await DB.escalas.buscarPorId(escalaId);
          const resultado = await DB.alocacoes.salvarRemoto(
            { escalaId, cpf: usuario.cpf, instrumento },
            escala?.remotoId
          );
          if (!resultado.ok) {
            _avisarNaoEnviado(resultado, 'Sem conexão — salvo no aparelho, será enviado depois.');
          }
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

/** Monta o texto da escala e abre o WhatsApp para a pessoa escolher o grupo. */
async function _compartilharWhatsApp(escala) {
  const atual    = (await DB.escalas.buscarPorId(escala.id)) ?? escala;
  const label    = Agenda.rotuloCulto(atual.tipoCulto);
  const musicas  = (await Promise.all((atual.musicaIds ?? []).map(id => DB.musicas.buscarPorId(id)))).filter(Boolean);
  const alocs    = await DB.alocacoes.buscarPorEscala(atual.id);
  const usuarios = await DB.usuarios.listarTodos();
  const nomeDe   = (cpf) => usuarios.find(u => u.cpf === cpf)?.nome ?? 'Membro da equipe';

  const linhas = [
    `*${atual.titulo || label}*`,
    `${Agenda.formatarDataExibicao(atual.dataISO)}${atual.horaInicio ? ' · ' + atual.horaInicio : ''}`,
  ];
  if (musicas.length) {
    linhas.push('', '*Músicas*');
    musicas.forEach((m, i) => {
      const tom = _tomNaEscala(m, atual.tons);
      linhas.push(`${i + 1}. ${m.titulo}${tom ? ` (${tom})` : ''}`);
    });
  }
  if (alocs.length) {
    linhas.push('', '*Equipe*');
    alocs.forEach(a => linhas.push(`• ${nomeDe(a.cpf)}${a.instrumento ? ' — ' + a.instrumento : ''}${a.lider ? ' (líder da banda)' : ''}`));
  }
  if (atual.tipoCulto === 'sabado-manha') linhas.push('', `Quem está nesta escala participa do ${Agenda.rotuloCulto('ensaio-sexta')}.`);
  if (atual.observacoes) linhas.push('', atual.observacoes);
  linhas.push('', 'Cifras no app 7° Tom.');

  const texto = linhas.join('\n');
  if (navigator.share && (EH_IOS || /Android/i.test(navigator.userAgent))) {
    try { await navigator.share({ text: texto }); return; }
    catch (e) { if (e?.name === 'AbortError') return; /* a pessoa desistiu */ }
  }
  const link = `https://wa.me/?text=${encodeURIComponent(texto)}`;
  // O iPhone bloqueia janela nova aberta depois de buscar dados.
  if (EH_IOS) window.location.href = link;
  else window.open(link, '_blank', 'noopener');
}

/** cpf → motivo, de quem marcou que não pode tocar na data. */
async function _indisponiveisNaData(dataISO) {
  const lista = await DB.indisponiveis.listar().catch(() => []);
  return new Map(lista.filter(i => i.dataISO === dataISO).map(i => [i.cpf, i.motivo || '']));
}

async function renderizar(params = {}, { silencioso = false } = {}) {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;

  const escalaId = params.id ? Number(params.id) : null;

  const jaTinha = silencioso || comecarTela(tela, `escala:${escalaId}`, `
    <div class="inner-page">
      <div class="dash-skeleton" style="height:80px;border-radius:var(--raio-lg)"></div>
      <div class="dash-skeleton" style="height:200px;border-radius:var(--raio-lg)"></div>
      <div class="dash-skeleton" style="height:160px;border-radius:var(--raio-lg)"></div>
    </div>`);

  try {
    if (!escalaId) throw new Error('ID de escala não fornecido.');

    // Só espera o servidor se esta escala ainda não está no aparelho (ex.: aberta por um link).
    const path = Auth.usuario?.path;
    if (path && !jaTinha && !(await DB.escalas.buscarPorId(escalaId))) {
      await DB.esperarPouco(DB.escalas.sincronizarDeRemoto(path));
    }

    const [escala, alocacoesRaw] = await Promise.all([
      DB.escalas.buscarPorId(escalaId),
      DB.alocacoes.buscarPorEscala(escalaId),
    ]);

    if (!escala) throw new Error(ESCALA_SUMIU);

    const [musicas, usuarios] = await Promise.all([
      Promise.all((escala.musicaIds ?? []).map(id => DB.musicas.buscarPorId(id))),
      DB.usuarios.listarTodos(),
    ]);

    const musicasValidas = musicas.filter(Boolean);

    const escalasDoDia = await DB.escalas.listarPorPeriodo(escala.dataISO, escala.dataISO);
    const alertas = escalasDoDia.length > 1
      ? Agenda.verificarRepeticoes(escalasDoDia.map(e => ({
          dataISO:  e.dataISO,
          titulo:   e.titulo || Agenda.rotuloCulto(e.tipoCulto),
          musicaIds: e.musicaIds ?? [],
        }))).map(a => ({ ...a, nome: musicasValidas.find(m => m.id === a.musicaId)?.titulo })).filter(a => a.nome)
      : [];

    const podeGer = Auth.podeGerenciar();
    // O líder da banda conduz (tom, músicas, observações) só a escala em que foi escolhido.
    const podeConduzir = podeGer || alocacoesRaw.some(a => a.lider && a.cpf === Auth.usuario?.cpf);
    const opcoesLider  = podeGer ? await htmlOpcoesLider({ tipoCulto: escala.tipoCulto, dataISO: escala.dataISO, alocacoes: alocacoesRaw }) : '';
    const indisp = podeConduzir ? await _indisponiveisNaData(escala.dataISO) : new Map();

    const minhaAlocacao = alocacoesRaw.find(a => a.cpf === Auth.usuario?.cpf);
    await prepararLinks();
    const tiposLink = await oQueFaco(minhaAlocacao?.instrumento);

    const html = `
      <div class="inner-page escala-inner">
        ${htmlCabecalho(escala, null, podeGer)}
        ${htmlAlertas(alertas)}
        ${htmlSecaoMusicas(musicasValidas, podeConduzir, escalaId, escala.tons, tiposLink)}
        ${htmlSecaoEquipe(alocacoesRaw, usuarios, podeGer, escalaId, opcoesLider)}
        ${podeConduzir ? htmlIndisponiveis(indisp, usuarios) : ''}
        ${htmlObservacoes(escala.observacoes, podeConduzir, escalaId)}
      </div>
      ${htmlFolhaEscala({
        escala, usuarios,
        musicas:   musicasValidas,
        alocacoes: alocacoesRaw,
        tomDe:     (m) => _tomNaEscala(m, escala.tons),
      })}
    `;

    // Enquanto buscava, a pessoa pode ter começado a escrever ou aberto uma janela: não apaga.
    if (silencioso && _ocupada(tela)) return;
    // Observação digitada e ainda não salva continua na caixa quando o resto da tela muda.
    const obs = tela.querySelector('#campo-observacoes');
    const rascunho = obs && obs.value !== obs.defaultValue ? obs.value : null;
    if (trocarConteudo(tela, html, { seMudou: silencioso })) {
      const nova = tela.querySelector('#campo-observacoes');
      if (rascunho != null && nova) nova.value = rascunho;
      _vincularEventos(tela, escala);
    }

  } catch (erro) {
    if (erro.message === ESCALA_SUMIU) console.warn('[TelaEscala 7° Tom]', erro.message);
    else console.error('[TelaEscala 7° Tom]', erro);
    tela.innerHTML = `
      <div class="inner-page">
        <button class="btn-link" id="btn-voltar-erro" type="button">
          ${IC.voltar} Voltar
        </button>
        <p class="dash-erro">${esc(erro.message)}</p>
      </div>`;
    document.getElementById('btn-voltar-erro')
      ?.addEventListener('click', () => Router.voltar(), { once: true });
  }
}

const ESCALA_SUMIU = 'Esta escala não existe mais. Ela pode ter sido excluída por outra pessoa.';

/** Há algo que um redesenho faria a pessoa perder? */
function _ocupada(tela) {
  const obs = tela.querySelector('#campo-observacoes');
  return !!document.querySelector('.modal-overlay') || tela.contains(document.activeElement) && /^(TEXTAREA|SELECT|INPUT)$/.test(document.activeElement.tagName)
    || (!!obs && obs.value !== obs.defaultValue);
}

function _vincularEventos(tela, escala) {
  tela.querySelector('#btn-voltar-escala')
    ?.addEventListener('click', () => Router.voltar());

  tela.querySelector('#btn-imprimir-escala')
    ?.addEventListener('click', () => window.print());

  tela.querySelector('#btn-whatsapp-escala')
    ?.addEventListener('click', () => _compartilharWhatsApp(escala));

  tela.querySelectorAll('.escala-tom-select').forEach(sel => {
    sel.addEventListener('change', async () => {
      sel.disabled = true;
      const atual = await DB.escalas.buscarPorId(escala.id);
      const r = await DB.definirTomNaEscala(atual, Number(sel.dataset.musicaId), sel.value);
      sel.disabled = false;
      if (!r.ok) {
        window.__7tomToast?.exibir(r.erro, 'aviso');
        sel.value = atual?.tons?.[sel.dataset.musicaId] ?? '';
        return;
      }
      window.__7tomToast?.exibir((sel.value ? `Tom desta escala: ${sel.value}.` : 'Voltou ao tom da música.')
        + (r.pendente ? ' Será enviado quando a internet voltar.' : ''), r.pendente ? 'aviso' : 'sucesso');
      renderizar({ id: String(escala.id) });
    });
  });

  tela.querySelector('#btn-editar-escala')
    ?.addEventListener('click', () => _abrirModalEditarEscala(tela, escala));

  tela.querySelector('#btn-excluir-escala')
    ?.addEventListener('click', () => _abrirModalExcluirEscala(tela, escala));

  tela.querySelectorAll('[data-navegar]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rota = btn.dataset.navegar;
      let params = {};
      try { if (btn.dataset.params) params = JSON.parse(btn.dataset.params); } catch {}
      Router.navegar(rota, params);
    });
  });

  tela.querySelectorAll('.escala-btn-remover-musica').forEach(btn => {
    btn.addEventListener('click', async () => {
      const escId   = Number(btn.dataset.escalaId);
      const musId   = Number(btn.dataset.musicaId);
      btn.disabled = true;
      const resultado = await DB.escalas.mudar(escId,
        e => ({ musicaIds: (e.musicaIds ?? []).filter(id => id !== musId) }), Auth.usuario?.path);
      if (!resultado.ok) {
        _avisarNaoEnviado(resultado, 'Sem conexão — removida no aparelho, será enviado depois.');
      }
      renderizar({ id: String(escId) });
    });
  });

  tela.querySelectorAll('.escala-btn-subir-musica').forEach(btn => {
    btn.addEventListener('click', async () => {
      const escId = Number(btn.dataset.escalaId);
      const musId = Number(btn.dataset.musicaId);
      btn.disabled = true;
      const resultado = await DB.escalas.mudar(escId, e => {
        const ids = [...(e.musicaIds ?? [])];
        const i = ids.indexOf(musId);
        if (i <= 0) return null;
        [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
        return { musicaIds: ids };
      }, Auth.usuario?.path);
      if (!resultado.ok) {
        _avisarNaoEnviado(resultado, 'Sem conexão — ordem salva no aparelho, será enviada depois.');
      }
      renderizar({ id: String(escId) });
    });
  });

  tela.querySelector('#btn-adicionar-musica')
    ?.addEventListener('click', () => _abrirModalAdicionarMusica(tela, escala.id));

  tela.querySelector('#sel-lider-banda')?.addEventListener('change', async ev => {
    const nome = ev.target.value && ev.target.selectedOptions[0].textContent.trim();
    ev.target.disabled = true;
    const r = await definirLider(escala.id, ev.target.value)
      .catch(e => { console.error('[TelaEscala] Erro ao definir o líder:', e); return { recusado: true, erro: 'Não foi possível trocar o líder. Tente de novo.' }; });
    if (r.ok) window.__7tomToast?.exibir(nome ? `Líder da banda: ${nome}.` : 'Escala sem líder escolhido.', 'sucesso');
    else _avisarNaoEnviado(r, 'Sem conexão — líder salvo no aparelho, será enviado depois.');
    renderizar({ id: String(escala.id) });
  });

  tela.querySelector('#btn-alocar-membro')
    ?.addEventListener('click', () => _abrirModalAlocar(tela, escala.id));

  tela.querySelectorAll('.escala-btn-remover-membro').forEach(btn => {
    btn.addEventListener('click', async () => {
      const escId = Number(btn.dataset.escalaId);
      const cpf   = btn.dataset.cpf;
      try {
        const escalaAtual = await DB.escalas.buscarPorId(escId);
        const resultado = await DB.alocacoes.removerRemoto(escId, cpf, escalaAtual?.remotoId);
        if (!resultado.ok) {
          _avisarNaoEnviado(resultado, 'Sem conexão — a retirada será enviada quando a internet voltar.');
        }
        renderizar({ id: String(escId) });
      } catch (e) {
        console.error('[TelaEscala] Erro ao remover membro:', e);
      }
    });
  });

  tela.querySelector('#btn-salvar-obs')?.addEventListener('click', async (ev) => {
    const escId = Number(ev.target.dataset.escalaId);
    const obs   = tela.querySelector('#campo-observacoes')?.value ?? '';

    try {
      const resultado = await DB.escalas.mudar(escId, () => ({ observacoes: obs }), Auth.usuario?.path);

      if (resultado.recusado) { _avisarNaoEnviado(resultado); return; }

      const caixa = tela.querySelector('#campo-observacoes');
      if (caixa) {
        caixa.defaultValue = resultado.escala?.observacoes ?? obs;   // salvo: deixa de ser rascunho
        if (caixa.value === obs) caixa.value = caixa.defaultValue;   // pode ter vindo junto o que outra pessoa escreveu
      }

      _mostrarFeedback(ev.target, 'Salvo!');
      window.__7tomToast?.exibir(
        resultado.ok
          ? 'Observações salvas e sincronizadas!'
          : 'Sem conexão — salvo localmente, será sincronizado depois.',
        resultado.ok ? 'sucesso' : 'aviso'
      );
    } catch (e) {
      console.error('[TelaEscala] Erro ao salvar observações:', e);
      window.__7tomToast?.exibir('Não foi possível salvar as observações. Tente novamente.', 'erro');
    }
  });
}

function _abrirModalExcluirEscala(tela, escala) {
  document.getElementById('modal-excluir-escala')?.remove();
  const nome = escala.titulo || Agenda.rotuloCulto(escala.tipoCulto);
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-excluir-escala" role="dialog" aria-modal="true" aria-labelledby="modal-excluir-escala-titulo">
      <div class="modal-caixa" style="max-width:380px">
        <div class="modal-cabecalho">
          <h2 id="modal-excluir-escala-titulo">Excluir escala?</h2>
          <button class="btn-icone" id="btn-fechar-excluir-escala" type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>
        <p>A escala <strong>${esc(nome)}</strong> de ${esc(Agenda.formatarDataExibicao(escala.dataISO))} será apagada para toda a equipe, com as músicas, o tom e quem estava escalado. Não dá para desfazer.</p>
        <p id="excluir-escala-erro" class="campo-erro" hidden role="alert"></p>
        <div class="modal-rodape">
          <button type="button" class="btn-secundario" id="btn-cancelar-excluir-escala">Cancelar</button>
          <button type="button" class="btn-primario btn-perigo" id="btn-confirmar-excluir-escala">Excluir</button>
        </div>
      </div>
    </div>`);
  const modal  = document.getElementById('modal-excluir-escala');
  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-excluir-escala')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-excluir-escala')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });
  document.getElementById('btn-confirmar-excluir-escala')?.addEventListener('click', async (ev) => {
    const btn  = ev.currentTarget;
    const erro = document.getElementById('excluir-escala-erro');
    btn.disabled = true; btn.textContent = 'Excluindo…';
    const atual = await DB.escalas.buscarPorId(escala.id);
    const r = await DB.escalas.removerRemoto(escala.id, Auth.usuario?.path, atual?.remotoId);
    if (r.recusado) {
      btn.disabled = false; btn.textContent = 'Excluir';
      erro.textContent = r.erro;
      erro.hidden = false;
      return;
    }
    fechar();
    window.__7tomToast?.exibir(r.ok ? 'Escala excluída.' : 'Escala excluída neste aparelho. A equipe deixa de vê-la quando a internet voltar.', r.ok ? 'sucesso' : 'aviso');
    Router.navegar('escalas', {}, true);
  });
}

function _mostrarFeedback(btn, msg) {
  const original = btn.textContent;
  btn.textContent = msg;
  btn.disabled = true;
  setTimeout(() => { btn.textContent = original; btn.disabled = false; }, 1800);
}

/** Dados novos do servidor: redesenha se a tela estiver aberta e ninguém estiver mexendo nela. */
function _conferir() {
  const tela = document.getElementById(ID_TELA);
  if (Router.rotaAtual === 'escala' && tela && !_ocupada(tela)) renderizar(Router.parametros, { silencioso: true });
}

function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', (ev) => {
    if (ev.detail.rota !== 'escala') return;
    ev.detail.esperar?.(renderizar(ev.detail.params));
    // Abre com o que está no aparelho; o que a equipe mudou chega por trás.
    const path = Auth.usuario?.path;
    if (path) DB.escalas.sincronizarDeRemoto(path).then(ok => { if (ok) _conferir(); })
      .catch(e => console.warn('[TelaEscala 7° Tom] Atualização por trás falhou:', e));
  });
  document.addEventListener('7tom:dados-atualizados', _conferir);
}

export const TelaEscala = { init, renderizar };