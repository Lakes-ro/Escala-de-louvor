/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-equipe.js
 *  Gestão da equipe de louvor
 *
 *  NOVO (visível somente para root):
 *    Cada card de membro ganha um botão "📍 Local", que abre um
 *    painel somente-leitura mostrando de onde a pessoa é / a qual
 *    igreja está filiada — usando o campo `path` (hierarquia
 *    ltree: país.estado.igreja), o mesmo modelo já usado para
 *    escopo multi-tenant no restante do sistema.
 *
 *    Esse campo `path` não existia antes na store local `usuarios`;
 *    agora é gravado como uma propriedade opcional do registro
 *    (IndexedDB não exige schema fixo para isso — não foi preciso
 *    alterar VERSAO_BANCO nem os índices de db.js). O campo de
 *    edição do path só aparece no formulário quando quem está
 *    logado é root — diretor/associado não veem nem editam essa
 *    informação, apenas o administrador.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }   from './auth.js';
import { Router } from './router.js';
import { DB }     from './db.js';

const ID_TELA = 'tela-equipe';

const IC = Object.freeze({
  mais:        `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  editar:      `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  fechar:      `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  busca:       `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  seta:        `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  check:       `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  localizacao: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
});

const PAPEIS = Object.freeze([
  { valor: 'musico',    label: 'Músico' },
  { valor: 'associado', label: 'Associado' },
  { valor: 'diretor',   label: 'Diretor' },
  { valor: 'convidado', label: 'Convidado' },
]);

const COR_PAPEL = Object.freeze({
  diretor:   'badge-evento',
  associado: 'badge-ensaio',
  musico:    'badge-culto',
  convidado: '',
});

const INSTRUMENTOS = [
  'Vocal','Violão','Guitarra','Baixo','Teclado','Piano',
  'Bateria','Percussão','Violino','Violoncelo','Flauta',
  'Trompete','Saxofone','Contrabaixo','Cajon','Pandeiro',
];

const _estado = { membros: [], filtrados: [], termoBusca: '' };

function garantirTelaNoDom() {
  if (document.getElementById(ID_TELA)) return;
  const c = document.getElementById('container-app');
  if (!c) return;
  const s = document.createElement('section');
  s.id = ID_TELA;
  s.className = 'tela';
  s.setAttribute('data-tela', 'equipe');
  s.setAttribute('aria-hidden', 'true');
  c.appendChild(s);
}

function normalizar(s) {
  return (s ?? '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
}

/**
 * Verifica se o usuário atualmente logado é root (administrador).
 * Diferente de Auth.podeGerenciar() — que também inclui diretor e
 * associado — esse é usado exclusivamente para o botão/campo de
 * localização, que só o administrador deve ver.
 * @returns {boolean}
 */
function _ehRootLogado() {
  const u = Auth.usuario;
  return (u?.funcao_id ?? u?.papel) === 'root';
}

/**
 * Formata um path ltree ('brasil.mg.igreja_central') em algo legível
 * para exibição: 'Brasil → Mg → Igreja Central'.
 * @param {string} path
 * @returns {string}
 */
function formatarPath(path) {
  if (!path || !path.trim()) return 'Nenhuma localização definida.';
  return path
    .split('.')
    .map(seg => seg.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()))
    .join(' → ');
}

function aplicarFiltros() {
  const t = normalizar(_estado.termoBusca);
  _estado.filtrados = t
    ? _estado.membros.filter(m => normalizar(m.nome).includes(t))
    : [..._estado.membros];
}

function iniciais(nome = '') {
  return nome.trim().split(' ').slice(0, 2).map(p => p[0]).join('').toUpperCase();
}

function htmlCardMembro(m) {
  const instrs = (m.instrumentos ?? []).join(', ') || '—';
  const cls    = COR_PAPEL[m.papel] ?? '';
  const label  = PAPEIS.find(p => p.valor === m.papel)?.label ?? m.papel;
  const ehRootLogado = _ehRootLogado();

  // A regionalidade (igreja/região) só é exibida para root — mesma
  // regra do botão "Local". Se o membro ainda não tem path definido,
  // mostramos um badge sutil convidando o admin a cadastrar.
  const badgeLocalizacao = ehRootLogado
    ? (m.path
        ? `<span class="badge badge-localizacao" title="Visível apenas para administradores">
            ${IC.localizacao} ${formatarPath(m.path)}
          </span>`
        : `<span class="badge badge-localizacao badge-localizacao-vazia" title="Visível apenas para administradores">
            ${IC.localizacao} Sem localização
          </span>`)
    : '';

  return `
    <li class="membro-card ${m.ativo ? '' : 'membro-card-inativo'}" data-cpf="${m.cpf}">
      <span class="membro-avatar membro-avatar-lg" aria-hidden="true">${iniciais(m.nome)}</span>
      <div class="membro-card-info">
        <span class="membro-card-nome">${m.nome}</span>
        <span class="membro-card-instrs">${instrs}</span>
        <div class="membro-card-badges">
          <span class="badge ${cls}">${label}</span>
          ${!m.ativo ? '<span class="badge">Inativo</span>' : ''}
          ${badgeLocalizacao}
        </div>
      </div>
      <div class="membro-card-acoes">
        ${ehRootLogado ? `
          <button class="btn-acao-pequeno btn-ver-localizacao" type="button"
            data-cpf="${m.cpf}" aria-label="Ver localização de ${m.nome}">
            ${IC.localizacao} Local
          </button>
        ` : ''}
        <button class="btn-icone btn-editar-membro" type="button"
          data-cpf="${m.cpf}" aria-label="Editar ${m.nome}">
          ${IC.editar}
        </button>
      </div>
    </li>
  `;
}

function htmlFormMembro(membro = null) {
  const edit = !!membro;
  const v    = membro ?? {};
  const ehRootLogado = _ehRootLogado();
  const cpfFormatado = v.cpf
    ? v.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : '';
  const instrCheck = i => (v.instrumentos ?? []).includes(i) ? 'checked' : '';
  const opcoesPapel = PAPEIS.map(p =>
    `<option value="${p.valor}"${p.valor === (v.papel ?? 'musico') ? ' selected' : ''}>${p.label}</option>`
  ).join('');

  return `
    <div class="modal-overlay" id="modal-membro" role="dialog"
      aria-modal="true" aria-labelledby="modal-membro-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-membro-titulo">${edit ? 'Editar Membro' : 'Convidar Membro'}</h2>
          <button class="btn-icone" id="btn-fechar-modal-membro"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>
        <form id="form-membro" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="fm-nome">Nome completo *</label>
            <input id="fm-nome" name="nome" class="campo-input" type="text"
              required value="${v.nome ?? ''}" placeholder="Nome do músico"
              autocomplete="name" />
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="fm-cpf">CPF *</label>
            <input id="fm-cpf" name="cpf" class="campo-input"
              type="text" inputmode="numeric" maxlength="14"
              required value="${cpfFormatado}"
              placeholder="000.000.000-00"
              ${edit ? 'readonly aria-describedby="cpf-readonly-aviso"' : ''}
              autocomplete="off" />
            ${edit ? `<span id="cpf-readonly-aviso" class="campo-dica">O CPF não pode ser alterado.</span>` : ''}
            <span class="campo-erro" id="fm-cpf-erro" hidden></span>
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="fm-papel">Papel na equipe</label>
            <select id="fm-papel" name="papel" class="cifra-tom-select">
              ${opcoesPapel}
            </select>
            <span class="campo-dica">Diretor e Associado têm os mesmos privilégios no app.</span>
          </div>
          ${ehRootLogado ? `
            <div class="campo-grupo">
              <label class="campo-label" for="fm-path">Localização (igreja/região)</label>
              <input id="fm-path" name="path" class="campo-input" type="text"
                value="${v.path ?? ''}" placeholder="ex: brasil.mg.igreja_central"
                autocomplete="off" />
              <span class="campo-dica">
                Formato hierárquico separado por pontos (país.estado.igreja).
                Visível apenas para administradores.
              </span>
            </div>
          ` : ''}
          <div class="campo-grupo">
            <span class="campo-label">Instrumentos</span>
            <div class="checkbox-grupo" role="group" aria-label="Instrumentos do membro">
              ${INSTRUMENTOS.map(i => `
                <label class="checkbox-label">
                  <input type="checkbox" name="instrumento" value="${i}" ${instrCheck(i)} />
                  ${i}
                </label>
              `).join('')}
            </div>
          </div>
          ${edit ? `
            <div class="campo-grupo">
              <label class="checkbox-label campo-label-toggle">
                <input type="checkbox" name="ativo" ${v.ativo ? 'checked' : ''} />
                Membro ativo
              </label>
              <span class="campo-dica">Membros inativos preservam o histórico.</span>
            </div>
          ` : ''}
          <div class="modal-rodape">
            <button type="button" class="btn-secundario"
              id="btn-cancelar-membro">Cancelar</button>
            <button type="submit" class="btn-primario">
              ${edit ? 'Salvar alterações' : 'Adicionar à equipe'}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

/**
 * Modal de localização/filiação de um membro — leitura + edição.
 * Só é aberto quando _ehRootLogado() é true (botão nem aparece
 * para outros papéis). Permite editar e salvar o path direto aqui,
 * sem precisar abrir o formulário completo de edição do membro.
 * @param {Object} membro
 */
function htmlModalLocalizacao(membro) {
  return `
    <div class="modal-overlay" id="modal-localizacao" role="dialog"
      aria-modal="true" aria-labelledby="modal-localizacao-titulo">
      <div class="modal-caixa" style="max-width:400px">
        <div class="modal-cabecalho">
          <h2 id="modal-localizacao-titulo">${IC.localizacao} Localização</h2>
          <button class="btn-icone" id="btn-fechar-localizacao"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>

        <div class="perfil-card" style="margin-bottom:var(--esp-4)">
          <div class="perfil-card-linha">
            <span class="perfil-card-rotulo">Membro</span>
            <span class="perfil-card-valor">${membro.nome}</span>
          </div>
          <div class="perfil-card-linha" style="border-bottom:none">
            <span class="perfil-card-rotulo">Igreja / Região</span>
            <span class="perfil-card-valor" id="localizacao-preview">${formatarPath(membro.path)}</span>
          </div>
        </div>

        <form id="form-localizacao" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="loc-path">Editar path (país.estado.igreja)</label>
            <input id="loc-path" name="path" class="campo-input" type="text"
              value="${membro.path ?? ''}" placeholder="ex: brasil.mg.igreja_central"
              autocomplete="off" />
            <span class="campo-dica">Separe os níveis por pontos, sem espaços ou acentos.</span>
          </div>
          <div class="modal-rodape">
            <button type="button" class="btn-secundario" id="btn-cancelar-localizacao">Cancelar</button>
            <button type="submit" class="btn-primario" id="btn-salvar-localizacao">
              Salvar localização
            </button>
          </div>
        </form>

        <p class="campo-dica" style="text-align:center;margin-top:var(--esp-4)">
          Essa informação é visível apenas para administradores.
        </p>
      </div>
    </div>
  `;
}

function _abrirModalLocalizacao(tela, membro) {
  document.getElementById('modal-localizacao')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlModalLocalizacao(membro));

  const modal  = document.getElementById('modal-localizacao');
  const fechar = () => modal.remove();

  document.getElementById('btn-fechar-localizacao')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-localizacao')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  const form = document.getElementById('form-localizacao');
  form?.addEventListener('submit', async ev => {
    ev.preventDefault();
    const novoPath = document.getElementById('loc-path')?.value.trim() ?? '';
    const btn = document.getElementById('btn-salvar-localizacao');
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }

    try {
      await DB.usuarios.salvar({ ...membro, path: novoPath });
      _estado.membros = await DB.usuarios.listarTodos();

      // Atualiza o preview formatado dentro do próprio modal
      const preview = document.getElementById('localizacao-preview');
      if (preview) preview.textContent = formatarPath(novoPath);

      if (btn) {
        btn.innerHTML = `${IC.check} Salvo!`;
        btn.style.background = 'var(--cor-sucesso-bg)';
        btn.style.color = 'var(--cor-sucesso)';
      }
      setTimeout(() => { fechar(); _atualizarLista(); }, 900);
    } catch (e) {
      console.error('[TelaEquipe] Erro ao salvar localização:', e);
      if (btn) { btn.disabled = false; btn.textContent = 'Tentar novamente'; }
    }
  });

  requestAnimationFrame(() => document.getElementById('loc-path')?.focus());
}

function _htmlLista() {
  if (!_estado.filtrados.length) {
    return `<p class="escala-vazio">
      ${_estado.termoBusca ? 'Nenhum membro encontrado.' : 'Equipe vazia. Convide o primeiro membro!'}
    </p>`;
  }
  return `<ul class="membros-lista" role="list" aria-label="Membros da equipe" aria-live="polite">
    ${_estado.filtrados.map(m => htmlCardMembro(m)).join('')}
  </ul>`;
}

function _atualizarLista() {
  aplicarFiltros();
  const el = document.getElementById('equipe-resultado');
  if (el) {
    el.innerHTML = _htmlLista();
    _vincularListaEventos(el);
  }
}

async function renderizar() {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;

  if (!Auth.podeGerenciar()) {
    Router.navegar('dashboard', {}, true);
    return;
  }

  tela.innerHTML = `<div class="inner-page">
    <div class="dash-skeleton" style="height:52px"></div>
    <div class="dash-skeleton" style="height:320px"></div>
  </div>`;

  try {
    _estado.membros = await DB.usuarios.listarTodos();
    aplicarFiltros();

    tela.innerHTML = `
      <div class="inner-page equipe-inner">
        <h1 class="dash-secao-titulo">Equipe
          <span class="escala-secao-contagem">${_estado.membros.length}</span>
        </h1>
        <div class="musicas-barra">
          <div class="campo-input-wrapper musicas-busca-wrapper">
            <span class="campo-icone campo-icone-esquerda">${IC.busca}</span>
            <input id="input-busca-membro" class="campo-input campo-input-com-icone"
              type="search" placeholder="Buscar por nome…"
              value="${_estado.termoBusca}" aria-label="Buscar membros"
              autocomplete="off" />
          </div>
          <button class="btn-acao-pequeno" id="btn-novo-membro" type="button"
            aria-label="Convidar novo membro">
            ${IC.mais} Convidar
          </button>
        </div>
        <div id="equipe-resultado">
          ${_htmlLista()}
        </div>
        <p class="campo-dica" style="text-align:center">
          A entrada é exclusivamente pelo CPF. Participação voluntária.
        </p>
      </div>
    `;

    _vincularEventos(tela);

  } catch (erro) {
    console.error('[TelaEquipe 7° Tom]', erro);
    tela.innerHTML = `<div class="inner-page"><p class="dash-erro">${erro.message}</p></div>`;
  }
}

function _vincularEventos(tela) {
  let timer;
  tela.querySelector('#input-busca-membro')?.addEventListener('input', ev => {
    clearTimeout(timer);
    timer = setTimeout(() => { _estado.termoBusca = ev.target.value; _atualizarLista(); }, 260);
  });
  tela.querySelector('#btn-novo-membro')?.addEventListener('click', () => {
    _abrirModal(tela, null);
  });
  _vincularListaEventos(tela.querySelector('#equipe-resultado'));
}

function _vincularListaEventos(container) {
  if (!container) return;

  container.querySelectorAll('.btn-editar-membro').forEach(btn => {
    btn.addEventListener('click', async () => {
      const m = await DB.usuarios.buscarPorCPF(btn.dataset.cpf);
      if (m) _abrirModal(document.getElementById(ID_TELA), m);
    });
  });

  container.querySelectorAll('.btn-ver-localizacao').forEach(btn => {
    btn.addEventListener('click', async () => {
      const m = await DB.usuarios.buscarPorCPF(btn.dataset.cpf);
      if (m) _abrirModalLocalizacao(document.getElementById(ID_TELA), m);
    });
  });
}

function _abrirModal(tela, membro) {
  document.getElementById('modal-membro')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlFormMembro(membro));

  const modal = document.getElementById('modal-membro');
  const form  = document.getElementById('form-membro');
  const erroEl = document.getElementById('fm-cpf-erro');

  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-modal-membro')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-membro')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  // Máscara CPF
  const campoCPF = form?.querySelector('#fm-cpf');
  if (campoCPF && !membro) {
    campoCPF.addEventListener('input', ev => {
      const d = ev.target.value.replace(/\D/g, '').slice(0, 11);
      let m = d;
      if (d.length > 3)  m = d.slice(0,3) + '.' + d.slice(3);
      if (d.length > 6)  m = d.slice(0,3) + '.' + d.slice(3,6) + '.' + d.slice(6);
      if (d.length > 9)  m = d.slice(0,3) + '.' + d.slice(3,6) + '.' + d.slice(6,9) + '-' + d.slice(9);
      ev.target.value = m;
    });
  }

  form?.addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd   = new FormData(form);
    const cpf  = (fd.get('cpf') ?? '').replace(/\D/g, '');
    const nome = (fd.get('nome') ?? '').trim();

    if (!nome) { form.querySelector('#fm-nome')?.focus(); return; }
    if (!membro && cpf.length !== 11) {
      if (erroEl) { erroEl.textContent = 'CPF inválido.'; erroEl.hidden = false; }
      campoCPF?.focus();
      return;
    }

    const instrumentos = [...form.querySelectorAll('[name="instrumento"]:checked')]
      .map(cb => cb.value);
    const ativo = membro ? !!form.querySelector('[name="ativo"]')?.checked : true;

    try {
      await DB.usuarios.salvar({
        ...(membro ?? {}),
        cpf:         membro ? membro.cpf : cpf,
        nome,
        papel:       fd.get('papel') ?? 'musico',
        instrumentos,
        ativo,
        // O campo path só é enviado quando o formulário o exibiu
        // (ou seja, quando quem está logado é root) — assim não
        // sobrescrevemos acidentalmente o valor existente quando
        // um diretor/associado edita outros dados do membro.
        ...(_ehRootLogado() ? { path: (fd.get('path') ?? '').trim() } : {}),
      });
      _estado.membros = await DB.usuarios.listarTodos();
      _atualizarLista();
      fechar();
    } catch (e) {
      console.error('[TelaEquipe] Erro ao salvar:', e);
    }
  });

  requestAnimationFrame(() => form?.querySelector('#fm-nome')?.focus());
}

function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', ev => {
    if (ev.detail.rota === 'equipe') renderizar();
  });
}

export const TelaEquipe = { init, renderizar };