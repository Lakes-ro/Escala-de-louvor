/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-equipe.js
 *  Gestão da equipe de louvor
 *
 *  NOVO (visível somente para root):
 *    Cada card de membro ganha um botão "📍 Local", que abre um
 *    painel mostrando e permitindo editar de onde a pessoa é / a
 *    qual igreja está filiada — usando o campo `path` (hierarquia
 *    ltree: país.estado.igreja). Um badge de localização também
 *    aparece direto no card, só para root.
 *
 *  NOVO — CRIAÇÃO REAL DE MEMBROS (RPC criar_usuario):
 *    "Convidar Membro" chama `Auth.criarUsuario()`, que exige
 *    confirmação da própria senha de quem convida (Opção A de
 *    segurança) antes de criar o registro real no Supabase. A pessoa
 *    convidada sempre recebe `senha_provisoria = true`, forçando a
 *    troca de senha no onboarding do primeiro acesso.
 *
 *  NOVO — EXCLUSÃO E DESATIVAÇÃO REAIS (RPCs deletar_usuario /
 *  definir_status_membro):
 *    Cada card ganha um botão de excluir (lixeira), que abre um
 *    modal de confirmação pedindo a senha de quem está gerenciando
 *    antes de remover definitivamente o membro do Supabase. Ninguém
 *    pode excluir a si mesmo (bloqueado no cliente e no banco).
 *    O checkbox "Membro ativo" do formulário de edição agora tem
 *    efeito real: ao mudar de estado, um campo de confirmação de
 *    senha aparece dinamicamente, e a mudança é enviada para o
 *    Supabase via `definir_status_membro` — uma conta desativada
 *    passa a ter o login recusado de verdade (antes, esse checkbox
 *    só existia localmente e não impedia login nenhum).
 *    Os demais campos da edição (nome, papel, instrumentos, path)
 *    continuam gravando só localmente por enquanto — fora do escopo
 *    desta mudança, aguardando a sincronização completa de usuários.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }   from './auth.js';
import { Router } from './router.js';
import { DB }     from './db.js';
import { htmlNavEquipe, vincularNavEquipe } from './tela-acessos.js';
import { esc } from './seguranca.js';
import { redefinirSenhaMembro } from './db-supabase.js';

const ID_TELA = 'tela-equipe';

const IC = Object.freeze({
  mais:        `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  editar:      `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  fechar:      `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  busca:       `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
  seta:        `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  check:       `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  localizacao: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
  lixo:        `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  aviso:       `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
});

const PAPEIS = Object.freeze([
  { valor: 'musico',    label: 'Músico' },
  { valor: 'lider_banda', label: 'Líder de banda' },
  { valor: 'associado', label: 'Associado' },
  { valor: 'diretor',   label: 'Diretor' },
  { valor: 'convidado', label: 'Convidado' },
]);

const COR_PAPEL = Object.freeze({
  diretor:   'badge-evento',
  associado: 'badge-ensaio',
  lider_banda: 'badge-ensaio',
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
 * @returns {boolean}
 */
function _ehRootLogado() {
  const u = Auth.usuario;
  return (u?.funcao_id ?? u?.papel) === 'root';
}

/**
 * Formata um path ltree ('brasil.mg.igreja_central') em algo legível.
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

/**
 * Cascata de acessos: o administrador (root) gerencia todo mundo; os
 * líderes (Diretor/Associado) só gerenciam Músicos e Convidados — e a
 * si mesmos. O banco aplica a mesma regra; aqui só escondemos o que não
 * pode ser feito.
 */
const PAPEIS_BASE = new Set(['lider_banda', 'musico', 'convidado']);

function _podeGerenciarMembro(m) {
  if (_ehRootLogado()) return true;
  if (Auth.usuario?.cpf === m.cpf) return true;
  return PAPEIS_BASE.has(m.papel ?? m.funcao_id);
}

/**
 * Converte o que a pessoa digitou na localização para o formato do banco
 * (país.estado.igreja em minúsculas, sem acentos, espaços viram _).
 * Ex.: "Brasil → RJ → Rio das Ostras" → "brasil.rj.rio_das_ostras".
 */
function normalizarPath(texto) {
  return String(texto ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/\p{Mn}/gu, '')
    .replace(/\s*(→|->|>|\/|\\|,|;)\s*/g, '.')
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_.]/g, '')
    .replace(/_+/g, '_')
    .replace(/\.+/g, '.')
    .split('.').map(seg => seg.replace(/^_+|_+$/g, '')).filter(Boolean).join('.');
}

/** Igrejas já usadas pela equipe, para sugerir no campo de localização. */
function _igrejasConhecidas() {
  return [...new Set(_estado.membros.map(m => m.path).filter(Boolean))].sort();
}

function _htmlSugestoesIgreja() {
  return `<datalist id="lista-igrejas">
    ${_igrejasConhecidas().map(p => `<option value="${p}">${formatarPath(p)}</option>`).join('')}
  </datalist>`;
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
  const label  = m.papel === 'root' ? 'Administrador' : (PAPEIS.find(p => p.valor === m.papel)?.label ?? m.papel);
  const ehRootLogado = _ehRootLogado();
  const ehEuMesmo = Auth.usuario?.cpf === m.cpf;
  const podeGerenciar = _podeGerenciarMembro(m);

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
    <li class="membro-card ${m.ativo === false ? 'membro-card-inativo' : ''}" data-cpf="${esc(m.cpf)}">
      <span class="membro-avatar membro-avatar-lg" aria-hidden="true">${esc(iniciais(m.nome))}</span>
      <div class="membro-card-info">
        <span class="membro-card-nome">${esc(m.nome)}</span>
        <span class="membro-card-instrs">${instrs}</span>
        ${m.cpfMascarado ? `<span class="membro-card-instrs">CPF ${m.cpfMascarado}</span>` : ''}
        <div class="membro-card-badges">
          <span class="badge ${cls}">${label}</span>
          ${m.ativo === false ? '<span class="badge">Inativo</span>' : ''}
          ${m.ativo !== false && m.senhaProvisoria ? '<span class="badge acessos-badge-aviso">Aguardando 1º acesso</span>' : ''}
          ${badgeLocalizacao}
        </div>
      </div>
      <div class="membro-card-acoes">
        ${ehRootLogado ? `
          <button class="btn-acao-pequeno btn-ver-localizacao" type="button"
            data-cpf="${esc(m.cpf)}" aria-label="Ver localização de ${esc(m.nome)}">
            ${IC.localizacao} Local
          </button>
        ` : ''}
        ${podeGerenciar ? `
        <button class="btn-acao-pequeno btn-editar-membro" type="button"
          data-cpf="${esc(m.cpf)}" aria-label="Editar ${esc(m.nome)}">
          ${IC.editar} Editar
        </button>` : `<span class="campo-dica" title="Alterações em líderes: abra um chamado na aba Suporte">Líder · via Suporte</span>`}
        ${podeGerenciar && !ehEuMesmo ? `
          <button class="btn-acao-pequeno btn-nova-senha-membro" type="button"
            data-cpf="${esc(m.cpf)}" aria-label="Gerar nova senha provisória para ${esc(m.nome)}">
            Nova senha
          </button>
          <button class="btn-acao-pequeno btn-acao-perigoso btn-excluir-membro" type="button"
            data-cpf="${esc(m.cpf)}" aria-label="Excluir ${esc(m.nome)}">
            ${IC.lixo} Excluir
          </button>
        ` : ''}
      </div>
    </li>
  `;
}

function htmlFormMembro(membro = null) {
  const edit = !!membro;
  const v    = membro ?? {};
  const ehRootLogado = _ehRootLogado();
  // O servidor só envia o CPF completo da própria pessoa. Dos demais, só o
  // Diretor(a) recebe uma versão mascarada (123.***.***-**).
  const cpfFormatado = !v.cpf ? ''
    : /^\d{11}$/.test(v.cpf) ? v.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
    : (v.cpfMascarado || '***.***.***-**');
  const instrCheck = i => (v.instrumentos ?? []).includes(i) ? 'checked' : '';
  const ehEuMesmo = edit && Auth.usuario?.cpf === v.cpf;
  // Cascata: root escolhe qualquer papel; líderes só Músico/Convidado.
  // Ninguém muda o próprio papel (o banco também recusa).
  const papeisPermitidos = ehEuMesmo
    ? PAPEIS.filter(p => p.valor === v.papel).concat(
        PAPEIS.some(p => p.valor === v.papel) ? [] : [{ valor: v.papel, label: 'Administrador' }])
    : ehRootLogado ? PAPEIS : PAPEIS.filter(p => PAPEIS_BASE.has(p.valor));
  const opcoesPapel = papeisPermitidos.map(p =>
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
              required value="${esc(v.nome ?? '')}" placeholder="Nome do músico"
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
            ${edit ? `<span id="cpf-readonly-aviso" class="campo-dica">O CPF não pode ser alterado.</span>`
              : ehRootLogado ? `<span class="campo-dica">Um CPF pode ter até duas contas com papéis diferentes (ex.: a sua de administrador e outra de músico). No login, a senha decide qual conta abre.</span>` : ''}
            <span class="campo-erro" id="fm-cpf-erro" hidden></span>
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="fm-papel">Papel na equipe</label>
            <select id="fm-papel" name="papel" class="cifra-tom-select">
              ${opcoesPapel}
            </select>
            <span class="campo-dica">${ehRootLogado
              ? 'Diretor e Associado são líderes: têm os mesmos privilégios e cadastram os Músicos e Convidados da igreja deles.'
              : 'Você cadastra Músicos e Convidados. Para novos líderes, abra um chamado na aba Suporte.'}</span>
          </div>
          ${ehRootLogado ? `
            <div class="campo-grupo">
              <label class="campo-label" for="fm-path">Localização (igreja/região)</label>
              <input id="fm-path" name="path" class="campo-input" type="text"
                value="${v.path ?? ''}" placeholder="ex: brasil.rj.rio_das_ostras"
                list="lista-igrejas" autocomplete="off" />
              ${_htmlSugestoesIgreja()}
              <span class="campo-dica" id="fm-path-previa">
                Escolha uma igreja da lista ou escreva país, estado e igreja (ex.: Brasil, RJ, Rio das Ostras).
                ${!edit ? 'Deixe em branco para usar a sua própria igreja.' : ''}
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
                <input type="checkbox" id="fm-ativo" name="ativo" ${v.ativo !== false ? 'checked' : ''} />
                Membro ativo
              </label>
              <span class="campo-dica">Desativar impede o login da pessoa de verdade, mas preserva o histórico.</span>
            </div>
            <div class="campo-grupo">
              <label class="campo-label" for="fm-senha-status">Confirme sua senha para salvar *</label>
              <input id="fm-senha-status" name="senhaStatus" class="campo-input" type="password"
                required autocomplete="current-password" placeholder="Sua própria senha de acesso" />
              <span class="campo-dica">Necessária porque essas informações são sincronizadas com o servidor.</span>
            </div>
          ` : `
            <div class="campo-grupo">
              <label class="campo-label" for="fm-senha-inicial">Senha inicial (opcional)</label>
              <input id="fm-senha-inicial" name="senhaInicial" class="campo-input" type="text"
                placeholder="Deixe em branco para gerar uma senha automática"
                autocomplete="off" />
              <span class="campo-dica">
                A pessoa será obrigada a trocar essa senha no primeiro acesso, seja qual for.
              </span>
            </div>
            <div class="campo-grupo">
              <label class="campo-label" for="fm-senha-confirmacao">Confirme sua senha para convidar *</label>
              <input id="fm-senha-confirmacao" name="senhaConfirmacao" class="campo-input"
                type="password" required autocomplete="current-password"
                placeholder="Sua própria senha de acesso" />
              <span class="campo-dica">
                Confirmação de segurança — necessária para criar novos membros no sistema.
              </span>
            </div>
          `}
          <p id="fm-erro" class="campo-erro" hidden role="alert"></p>
          <div class="modal-rodape">
            <button type="button" class="btn-secundario"
              id="btn-cancelar-membro">Cancelar</button>
            <button type="submit" class="btn-primario" id="btn-salvar-membro">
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
            <span class="perfil-card-valor">${esc(membro.nome)}</span>
          </div>
          <div class="perfil-card-linha" style="border-bottom:none">
            <span class="perfil-card-rotulo">Igreja / Região</span>
            <span class="perfil-card-valor" id="localizacao-preview">${formatarPath(membro.path)}</span>
          </div>
        </div>

        <form id="form-localizacao" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="loc-path">Editar path (país.estado.igreja)</label>
            <input id="loc-path" name="path" class="campo-input" type="text" list="lista-igrejas"
              value="${membro.path ?? ''}" placeholder="ex: brasil.mg.igreja_central"
              autocomplete="off" />
            ${_htmlSugestoesIgreja()}
            <span class="campo-dica">Escolha da lista ou escreva país, estado e igreja (ex.: Brasil, RJ, Rio das Ostras).</span>
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="loc-senha">Sua senha (para confirmar)</label>
            <input id="loc-senha" class="campo-input" type="password" autocomplete="current-password" />
          </div>
          <p id="loc-erro" class="campo-erro" hidden role="alert"></p>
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
    const novoPath = normalizarPath(document.getElementById('loc-path')?.value);
    const senha    = document.getElementById('loc-senha')?.value ?? '';
    const erroEl   = document.getElementById('loc-erro');
    const mostrarErro = (msg) => { if (erroEl) { erroEl.textContent = msg; erroEl.hidden = false; } };
    if (!novoPath) { mostrarErro('Escreva a igreja.'); return; }
    if (!senha.trim()) { mostrarErro('Confirme sua senha para salvar.'); document.getElementById('loc-senha')?.focus(); return; }
    const btn = document.getElementById('btn-salvar-localizacao');
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }

    try {
      const r = await Auth.editarUsuario(membro.cpf, { path: novoPath }, senha);
      if (!r.ok) {
        mostrarErro(r.erro);
        if (btn) { btn.disabled = false; btn.textContent = 'Salvar localização'; }
        return;
      }
      await DB.usuarios.salvar({ ...membro, path: novoPath });
      _estado.membros = await DB.usuarios.listarTodos();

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

/**
 * Modal de confirmação de exclusão — pede a senha de quem está
 * excluindo antes de chamar Auth.excluirUsuario(). Ação permanente,
 * por isso o aviso explícito e o botão em vermelho.
 * @param {Object} membro
 */
function htmlModalExcluir(membro) {
  return `
    <div class="modal-overlay" id="modal-excluir" role="dialog"
      aria-modal="true" aria-labelledby="modal-excluir-titulo">
      <div class="modal-caixa" style="max-width:400px">
        <div class="modal-cabecalho">
          <h2 id="modal-excluir-titulo">${IC.aviso} Excluir membro</h2>
          <button class="btn-icone" id="btn-fechar-excluir"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>
        <p style="font-size:var(--texto-sm);color:var(--cor-texto-secundario);margin-bottom:var(--esp-4)">
          Tem certeza que deseja excluir <strong>${esc(membro.nome)}</strong>?
          Essa ação é permanente e não pode ser desfeita.
        </p>
        <form id="form-excluir-membro" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="ex-senha">Confirme sua senha *</label>
            <input id="ex-senha" class="campo-input" type="password" required
              autocomplete="current-password" placeholder="Sua própria senha de acesso" />
          </div>
          <p id="ex-erro" class="campo-erro" hidden role="alert"></p>
          <div class="modal-rodape">
            <button type="button" class="btn-secundario" id="btn-cancelar-excluir">Cancelar</button>
            <button type="submit" class="btn-primario" id="btn-confirmar-excluir"
              style="background-color:var(--cor-erro)">
              ${IC.lixo} Excluir definitivamente
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function _abrirModalExcluir(tela, membro) {
  document.getElementById('modal-excluir')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlModalExcluir(membro));

  const modal  = document.getElementById('modal-excluir');
  const fechar = () => modal.remove();

  document.getElementById('btn-fechar-excluir')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-excluir')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  const form = document.getElementById('form-excluir-membro');
  form?.addEventListener('submit', async ev => {
    ev.preventDefault();
    const senha  = document.getElementById('ex-senha')?.value ?? '';
    const erroEl = document.getElementById('ex-erro');
    const btn    = document.getElementById('btn-confirmar-excluir');
    if (erroEl) erroEl.hidden = true;

    if (!senha.trim()) {
      if (erroEl) { erroEl.textContent = 'Digite sua senha.'; erroEl.hidden = false; }
      return;
    }

    if (btn) { btn.disabled = true; btn.textContent = 'Excluindo…'; }

    const resultado = await Auth.excluirUsuario(membro.cpf, senha);

    if (!resultado.ok) {
      if (erroEl) { erroEl.textContent = resultado.erro; erroEl.hidden = false; }
      if (btn) { btn.disabled = false; btn.innerHTML = `${IC.lixo} Excluir definitivamente`; }
      return;
    }

    await DB.usuarios.remover(membro.cpf);
    _estado.membros = await DB.usuarios.listarTodos();
    fechar();
    _atualizarLista();
    window.__7tomToast?.exibir(`${membro.nome} foi removido da equipe.`, 'sucesso');
  });

  requestAnimationFrame(() => document.getElementById('ex-senha')?.focus());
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
    const sessao = Auth.usuario;
    if (sessao?.path) {
      await DB.usuarios.sincronizarDeRemoto(sessao.path);
    }

    _estado.membros = await DB.usuarios.listarTodos();
    aplicarFiltros();

    tela.innerHTML = `
      <div class="inner-page equipe-inner">
        ${htmlNavEquipe('equipe', `<span class="escala-secao-contagem">${_estado.membros.length}</span>`)}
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
    tela.innerHTML = `<div class="inner-page"><p class="dash-erro">${esc(erro.message)}</p></div>`;
  }
}

function _vincularEventos(tela) {
  vincularNavEquipe(tela);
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

  container.querySelectorAll('.btn-nova-senha-membro').forEach(btn => {
    btn.addEventListener('click', async () => {
      const m = await DB.usuarios.buscarPorCPF(btn.dataset.cpf);
      if (m) _abrirModalNovaSenha(document.getElementById(ID_TELA), m);
    });
  });

  container.querySelectorAll('.btn-excluir-membro').forEach(btn => {
    btn.addEventListener('click', async () => {
      const m = await DB.usuarios.buscarPorCPF(btn.dataset.cpf);
      if (m) _abrirModalExcluir(document.getElementById(ID_TELA), m);
    });
  });
}

function _abrirModal(tela, membro) {
  document.getElementById('modal-membro')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlFormMembro(membro));

  const modal = document.getElementById('modal-membro');
  const form  = document.getElementById('form-membro');
  const erroEl = document.getElementById('fm-erro');

  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-modal-membro')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-membro')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  // Localização: mostra como o texto vai ficar gravado
  const campoPath = form?.querySelector('#fm-path');
  const previaPath = form?.querySelector('#fm-path-previa');
  if (campoPath && previaPath) {
    const textoOriginal = previaPath.textContent;
    campoPath.addEventListener('input', () => {
      const p = normalizarPath(campoPath.value);
      previaPath.textContent = p ? `Vai ficar: ${formatarPath(p)} (${p})` : textoOriginal;
    });
  }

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
    let senhaCriada = null;
    ev.preventDefault();
    if (erroEl) erroEl.hidden = true;

    const fd   = new FormData(form);
    const cpf  = (fd.get('cpf') ?? '').replace(/\D/g, '');
    const nome = (fd.get('nome') ?? '').trim();
    const papel = fd.get('papel') ?? 'musico';

    if (!nome) { form.querySelector('#fm-nome')?.focus(); return; }
    if (!membro && cpf.length !== 11) {
      if (erroEl) { erroEl.textContent = 'CPF inválido.'; erroEl.hidden = false; }
      campoCPF?.focus();
      return;
    }

    const instrumentos = [...form.querySelectorAll('[name="instrumento"]:checked')]
      .map(cb => cb.value);

    const btnSalvar = document.getElementById('btn-salvar-membro');

    try {
      if (!membro) {
        // ── CRIAÇÃO: vai para o Supabase via RPC criar_usuario ──
        const senhaConfirmacao = fd.get('senhaConfirmacao') ?? '';
        const senhaInicial     = fd.get('senhaInicial') ?? '';
        const pathOverride      = _ehRootLogado() ? normalizarPath(fd.get('path')) : '';

        if (!senhaConfirmacao.trim()) {
          if (erroEl) { erroEl.textContent = 'Confirme sua senha para convidar.'; erroEl.hidden = false; }
          form.querySelector('#fm-senha-confirmacao')?.focus();
          return;
        }

        if (btnSalvar) { btnSalvar.disabled = true; btnSalvar.textContent = 'Criando…'; }

        const resultado = await Auth.criarUsuario(cpf, nome, papel, senhaConfirmacao, senhaInicial, pathOverride);

        if (!resultado.ok) {
          if (erroEl) { erroEl.textContent = resultado.erro; erroEl.hidden = false; }
          if (btnSalvar) { btnSalvar.disabled = false; btnSalvar.textContent = 'Adicionar à equipe'; }
          return;
        }

        // A chave local dos outros membros é o uid. Usar o CPF aqui sobrescreveria
        // a própria conta quando o administrador cria a 2ª conta do mesmo CPF.
        if (resultado.uid) {
          await DB.usuarios.salvar({ cpf: resultado.uid, uid: resultado.uid, nome, papel, instrumentos, ativo: true });
        }

        senhaCriada = { nome, senha: resultado.senhaTemporaria || senhaInicial.trim() };
        // Traz do servidor os dados completos (igreja, CPF mascarado, situação).
        try { if (Auth.usuario?.path) await DB.usuarios.sincronizarDeRemoto(Auth.usuario.path); } catch { /* offline */ }

      } else {
        // ── EDIÇÃO: sincroniza tudo (nome, papel, instrumentos,
        // status, path) via editar_usuario, com confirmação de senha ──
        const novoAtivo   = !!form.querySelector('[name="ativo"]')?.checked;
        const senhaStatus = fd.get('senhaStatus') ?? '';
        const pathNovo    = _ehRootLogado() ? normalizarPath(fd.get('path')) : undefined;

        if (!senhaStatus.trim()) {
          if (erroEl) { erroEl.textContent = 'Confirme sua senha para salvar.'; erroEl.hidden = false; }
          form.querySelector('#fm-senha-status')?.focus();
          return;
        }

        if (btnSalvar) { btnSalvar.disabled = true; btnSalvar.textContent = 'Salvando…'; }

        const resultado = await Auth.editarUsuario(membro.cpf, {
          nome,
          papel,
          instrumentos,
          ativo: novoAtivo,
          path:  pathNovo,
        }, senhaStatus);

        if (!resultado.ok) {
          if (erroEl) { erroEl.textContent = resultado.erro; erroEl.hidden = false; }
          if (btnSalvar) { btnSalvar.disabled = false; btnSalvar.textContent = 'Salvar alterações'; }
          return;
        }

        window.__7tomToast?.exibir('Membro atualizado e sincronizado!', 'sucesso');

        await DB.usuarios.salvar({
          ...membro,
          cpf:         membro.cpf,
          nome,
          papel,
          instrumentos,
          ativo:       novoAtivo,
          ...(pathNovo !== undefined ? { path: pathNovo } : {}),
        });
      }

      _estado.membros = await DB.usuarios.listarTodos();
      _atualizarLista();
      fechar();
      if (senhaCriada) _mostrarSenhaProvisoria(tela, senhaCriada.nome, senhaCriada.senha, 'criada');
    } catch (e) {
      console.error('[TelaEquipe] Erro ao salvar:', e);
      if (erroEl) { erroEl.textContent = 'Erro inesperado. Tente novamente.'; erroEl.hidden = false; }
      if (btnSalvar) { btnSalvar.disabled = false; btnSalvar.textContent = membro ? 'Salvar alterações' : 'Adicionar à equipe'; }
    }
  });

  requestAnimationFrame(() => form?.querySelector('#fm-nome')?.focus());
}

/* ═══════════════════════════════════════════════════════════════════
   ■ SENHA PROVISÓRIA (mostrar para avisar a pessoa / gerar nova)
═══════════════════════════════════════════════════════════════════ */
const URL_APP = 'https://setimotom.vercel.app';

function _mensagemAcesso(nome, senha) {
  const primeiro = String(nome ?? '').trim().split(/\s+/)[0] || '';
  return `Olá, ${primeiro}! Seu acesso ao 7° Tom está pronto.\n` +
    `Entre em ${URL_APP} com o seu CPF e a senha provisória: ${senha}\n` +
    `No primeiro acesso o app pede para você criar a sua própria senha.`;
}

/**
 * Mostra a senha provisória com botões para copiar e mandar pelo WhatsApp.
 * A senha só existe neste momento: o banco guarda apenas o código dela.
 */
function _mostrarSenhaProvisoria(tela, nome, senha, tipo = 'criada') {
  document.getElementById('modal-senha-provisoria')?.remove();
  const msg = _mensagemAcesso(nome, senha);
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-senha-provisoria" role="dialog" aria-modal="true" aria-labelledby="msp-titulo">
      <div class="modal-caixa" style="max-width:420px">
        <div class="modal-cabecalho">
          <h2 id="msp-titulo">${tipo === 'criada' ? 'Conta criada' : 'Nova senha provisória'}</h2>
        </div>
        <p class="acessos-modal-texto">
          ${tipo === 'criada' ? `<strong>${esc(nome)}</strong> já pode entrar.` : `A senha antiga de <strong>${esc(nome)}</strong> deixou de funcionar.`}
          Passe esta senha provisória para a pessoa:
        </p>
        <div class="senha-provisoria-caixa">
          <span class="senha-provisoria-valor" id="msp-senha">${esc(senha)}</span>
        </div>
        <p class="campo-dica">Ela entra com o próprio CPF e essa senha, e no primeiro acesso cria uma senha só dela.
          Anote agora: por segurança, essa senha não pode ser vista de novo depois que você fechar. Se perder, use "Nova senha".</p>
        <div class="senha-provisoria-acoes">
          <button type="button" class="btn-secundario" id="msp-copiar-senha">Copiar senha</button>
          <button type="button" class="btn-secundario" id="msp-copiar-msg">Copiar mensagem</button>
          <a class="btn-secundario" id="msp-whatsapp" target="_blank" rel="noopener"
             href="https://wa.me/?text=${encodeURIComponent(msg)}">Enviar no WhatsApp</a>
        </div>
        <div class="modal-rodape">
          <button type="button" class="btn-primario" id="msp-fechar">Já anotei, fechar</button>
        </div>
      </div>
    </div>`);

  const modal = document.getElementById('modal-senha-provisoria');
  const copiar = async (texto, rotulo) => {
    try {
      await navigator.clipboard.writeText(texto);
      window.__7tomToast?.exibir(`${rotulo} copiada.`, 'sucesso');
    } catch {
      window.__7tomToast?.exibir('Não deu para copiar. Selecione e copie manualmente.', 'erro');
    }
  };
  modal.querySelector('#msp-copiar-senha').addEventListener('click', () => copiar(senha, 'Senha'));
  modal.querySelector('#msp-copiar-msg').addEventListener('click', () => copiar(msg, 'Mensagem'));
  modal.querySelector('#msp-fechar').addEventListener('click', () => modal.remove());
}

function _abrirModalNovaSenha(tela, membro) {
  document.getElementById('modal-nova-senha')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-nova-senha" role="dialog" aria-modal="true" aria-labelledby="mns-titulo">
      <div class="modal-caixa" style="max-width:400px">
        <div class="modal-cabecalho">
          <h2 id="mns-titulo">Gerar nova senha</h2>
          <button class="btn-icone" type="button" data-fechar aria-label="Fechar">${IC.fechar}</button>
        </div>
        <p class="acessos-modal-texto">Uma senha provisória nova será criada para <strong>${esc(membro.nome)}</strong>.
          A senha atual deixa de funcionar e a pessoa cria uma senha própria no próximo acesso.</p>
        <form id="mns-form" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="mns-senha">Confirme sua senha *</label>
            <input id="mns-senha" class="campo-input" type="password" required
              autocomplete="current-password" placeholder="Sua própria senha de acesso" />
          </div>
          <p id="mns-erro" class="campo-erro" hidden role="alert"></p>
          <div class="modal-rodape">
            <button type="button" class="btn-secundario" data-fechar>Cancelar</button>
            <button type="submit" class="btn-primario" id="mns-ok">Gerar nova senha</button>
          </div>
        </form>
      </div>
    </div>`);

  const modal = document.getElementById('modal-nova-senha');
  const fechar = () => modal.remove();
  modal.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', fechar));
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  modal.querySelector('#mns-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const senha = modal.querySelector('#mns-senha').value;
    const erro  = modal.querySelector('#mns-erro');
    const btn   = modal.querySelector('#mns-ok');
    erro.hidden = true;
    if (!senha.trim()) { erro.textContent = 'Digite sua senha.'; erro.hidden = false; return; }
    const uid = membro.uid ?? membro.cpf;
    btn.disabled = true; btn.textContent = 'Gerando…';
    const r = await redefinirSenhaMembro(uid, senha);
    const msg = r.error?.message || r.data?.erro;
    if (msg || !r.data?.senhaTemporaria) {
      erro.textContent = /fetch|network/i.test(msg ?? '') ? 'Sem conexão. Tente de novo.' : (msg || 'Não foi possível gerar a senha.');
      erro.hidden = false;
      btn.disabled = false; btn.textContent = 'Gerar nova senha';
      return;
    }
    fechar();
    await DB.usuarios.salvar({ ...membro, senhaProvisoria: true });
    _estado.membros = await DB.usuarios.listarTodos();
    _atualizarLista();
    _mostrarSenhaProvisoria(tela, membro.nome, r.data.senhaTemporaria, 'nova');
  });

  requestAnimationFrame(() => modal.querySelector('#mns-senha')?.focus());
}

function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', ev => {
    if (ev.detail.rota !== 'equipe') return;
    // Vindo da aba Acessos ("Editar"): já abre filtrado pelo nome.
    if (typeof ev.detail.params?.busca === 'string') _estado.termoBusca = ev.detail.params.busca;
    renderizar();
  });
}

export const TelaEquipe = { init, renderizar };