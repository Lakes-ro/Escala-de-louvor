/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-perfil.js
 *  Perfil do Usuário Logado
 *
 *  Seções:
 *    • Avatar com iniciais e dados do usuário (nome, papel, CPF)
 *    • Lista de instrumentos
 *    • Histórico: escalas em que o usuário participou
 *    • Edição de nome e instrumentos (o papel só o gestor altera)
 *    • Botão "Sair" com confirmação (encerra sessão e volta ao login)
 *    • Acesso secreto ao admin (apenas funcao_id === 'root')
 *      → 5 toques no avatar em até 3 segundos → modal de senha → admin.html
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }     from './auth.js';
import { Router }   from './router.js';
import { DB }       from './db.js';
import { Agenda }   from './agenda.js';
import { supabase } from './db-supabase.js';
import { esc } from './seguranca.js';

const ID_TELA = 'tela-perfil';

const IC = Object.freeze({
  usuario:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  editar:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  sair:      `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
  seta:      `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`,
  fechar:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  historico: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.95"/></svg>`,
  check:     `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  escudo:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  olhoAberto:`<svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`,
  olhoFechado:`<svg viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`,
});

const NOME_PAPEL = Object.freeze({
  lider:     'Líder',
  diretor:   'Diretor de Louvor',
  associado: 'Associado',
  lider_banda: 'Líder de banda',
  musico:    'Músico',
  convidado: 'Convidado',
  root:      'Administrador',
});

const INSTRUMENTOS_LISTA = [
  'Vocal', 'Violão', 'Guitarra', 'Baixo', 'Teclado', 'Piano',
  'Bateria', 'Percussão', 'Violino', 'Violoncelo', 'Flauta',
  'Trompete', 'Saxofone', 'Contrabaixo', 'Cajon', 'Pandeiro',
];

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
  s.setAttribute('data-tela', 'perfil');
  s.setAttribute('aria-hidden', 'true');
  c.appendChild(s);
}

/* ═══════════════════════════════════════════════════════════════════
   ■ UTILITÁRIOS
═══════════════════════════════════════════════════════════════════ */
function iniciais(nome = '') {
  return nome.trim().split(' ').slice(0, 2).map(p => p[0]).join('').toUpperCase();
}

function formatarCPF(cpf = '') {
  return cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

/* ═══════════════════════════════════════════════════════════════════
   ■ ACESSO SECRETO AO ADMIN
   Apenas ativo para funcao_id === 'root'.
   Gesto: 5 cliques no avatar em até 3 segundos.
   Após o gesto: modal de senha → verifica via supabase.rpc → admin.html
═══════════════════════════════════════════════════════════════════ */
const CLIQUES_NECESSARIOS = 5;
const JANELA_MS           = 3000;

function _ativarGestoSecreto(avatarEl, cpf) {
  let contagem = 0;
  let timer    = null;

  avatarEl.addEventListener('click', () => {
    contagem++;
    clearTimeout(timer);
    timer = setTimeout(() => { contagem = 0; }, JANELA_MS);

    if (contagem >= CLIQUES_NECESSARIOS) {
      contagem = 0;
      clearTimeout(timer);
      _abrirModalAdmin(cpf);
    }
  });
}

function _htmlModalAdmin() {
  return `
    <div class="modal-overlay" id="modal-admin-acesso" role="dialog"
      aria-modal="true" aria-labelledby="modal-admin-titulo">
      <div class="modal-caixa" style="max-width:360px">
        <div class="modal-cabecalho">
          <h2 id="modal-admin-titulo" style="display:flex;align-items:center;gap:8px">
            ${IC.escudo} Acesso Restrito
          </h2>
          <button class="btn-icone" id="btn-fechar-admin"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>

        <form id="form-admin-acesso" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="admin-senha">Senha de segurança</label>
            <div class="campo-input-wrapper">
              <input
                id="admin-senha"
                class="campo-input"
                type="password"
                autocomplete="current-password"
                placeholder="Digite sua senha"
                aria-required="true"
              />
              <button type="button" class="btn-olho" id="btn-olho-admin"
                aria-label="Mostrar senha">
                <span class="olho-aberto">${IC.olhoAberto}</span>
                <span class="olho-fechado">${IC.olhoFechado}</span>
              </button>
            </div>
          </div>

          <p id="admin-erro" class="campo-erro" hidden role="alert"></p>

          <div class="modal-rodape">
            <button type="button" class="btn-secundario"
              id="btn-cancelar-admin">Cancelar</button>
            <button type="submit" class="btn-primario" id="btn-confirmar-admin">
              <span class="btn-texto">Confirmar</span>
              <span class="btn-spinner" hidden></span>
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function _abrirModalAdmin(cpf) {
  document.getElementById('modal-admin-acesso')?.remove();

  const tela = document.getElementById(ID_TELA);
  tela.insertAdjacentHTML('beforeend', _htmlModalAdmin());

  const modal   = document.getElementById('modal-admin-acesso');
  const form    = document.getElementById('form-admin-acesso');
  const erroEl  = document.getElementById('admin-erro');
  const btnConf = document.getElementById('btn-confirmar-admin');

  const fechar = () => modal.remove();

  document.getElementById('btn-fechar-admin')
    ?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-admin')
    ?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => {
    if (ev.target === modal) fechar();
  });

  // Olhinho — modal admin
  const btnOlhoAdmin  = document.getElementById('btn-olho-admin');
  const inputPwdAdmin = document.getElementById('admin-senha');
  btnOlhoAdmin?.addEventListener('click', () => {
    const visivel = inputPwdAdmin.type === 'text';
    inputPwdAdmin.type = visivel ? 'password' : 'text';
    btnOlhoAdmin.classList.toggle('ativo', !visivel);
    btnOlhoAdmin.setAttribute('aria-label', visivel ? 'Mostrar senha' : 'Ocultar senha');
  });

  form.addEventListener('submit', async ev => {
    ev.preventDefault();

    const senha = inputPwdAdmin?.value ?? '';

    if (!senha.trim()) {
      erroEl.textContent = 'Digite sua senha.';
      erroEl.hidden = false;
      return;
    }

    btnConf.disabled = true;
    btnConf.querySelector('.btn-texto').textContent = 'Verificando…';
    btnConf.querySelector('.btn-spinner').hidden = false;
    erroEl.hidden = true;

    try {
      const { data, error } = await supabase.rpc('autenticar_usuario', {
        cpf_input:   cpf,
        senha_input: senha,
      });

      if (error) throw new Error(error.message);

      if (!data || data.length === 0) {
        erroEl.textContent = 'Senha incorreta. Acesso negado.';
        erroEl.hidden = false;
        btnConf.disabled = false;
        btnConf.querySelector('.btn-texto').textContent = 'Confirmar';
        btnConf.querySelector('.btn-spinner').hidden = true;
        return;
      }

      if (data[0].funcao_id !== 'root') {
        erroEl.textContent = 'Permissão insuficiente.';
        erroEl.hidden = false;
        btnConf.disabled = false;
        btnConf.querySelector('.btn-texto').textContent = 'Confirmar';
        btnConf.querySelector('.btn-spinner').hidden = true;
        return;
      }

      // Grava flag de sessão admin com TTL de 10 minutos
      const expira = Date.now() + 10 * 60 * 1000;
      sessionStorage.setItem('7tom:admin-session', JSON.stringify({
        cpf,
        expira,
        autorizado: true,
      }));

      btnConf.querySelector('.btn-texto').textContent = 'Acessando…';
      setTimeout(() => {
        fechar();
        window.location.href = './admin.html';
      }, 600);

    } catch (e) {
      console.error('[Admin] Erro na verificação:', e);
      erroEl.textContent = 'Erro ao verificar. Tente novamente.';
      erroEl.hidden = false;
      btnConf.disabled = false;
      btnConf.querySelector('.btn-texto').textContent = 'Confirmar';
      btnConf.querySelector('.btn-spinner').hidden = true;
    }
  });

  requestAnimationFrame(() => inputPwdAdmin?.focus());
}

/* ═══════════════════════════════════════════════════════════════════
   ■ CONSTRUTORES HTML
═══════════════════════════════════════════════════════════════════ */
function htmlCabecalhoPerfil(usuario) {
const papel = NOME_PAPEL[usuario.funcao_id ?? usuario.papel] ?? usuario.funcao_id ?? usuario.papel ?? '';  const instrs = (usuario.instrumentos ?? []).join(' · ') || 'Nenhum cadastrado';
  const ehRoot = usuario.funcao_id === 'root' || usuario.papel === 'root';

  return `
    <div class="perfil-hero">
      <div class="perfil-avatar ${ehRoot ? 'perfil-avatar-root' : ''}"
        id="perfil-avatar-clicavel"
        aria-hidden="true"
        title="${ehRoot ? 'Administrador' : ''}">
        ${esc(iniciais(usuario.nome))}
      </div>
      <div class="perfil-info">
        <h1 class="perfil-nome">${esc(usuario.nome)}</h1>
        <span class="perfil-papel">${papel}</span>
        <span class="perfil-cpf">${formatarCPF(usuario.cpf)}</span>
      </div>
    </div>

    <div class="perfil-card">
      <div class="perfil-card-linha">
        <span class="perfil-card-rotulo">Instrumentos</span>
        <span class="perfil-card-valor">${instrs}</span>
      </div>
      <div class="perfil-card-linha">
        <span class="perfil-card-rotulo">Papel</span>
        <span class="perfil-card-valor">${papel}</span>
      </div>
    </div>
  `;
}

function htmlAcoesRapidas() {
  return `
    <div class="perfil-acoes">
      <button class="perfil-acao-btn" id="btn-editar-perfil" type="button"
        aria-label="Editar meu perfil">
        <span class="perfil-acao-icone">${IC.editar}</span>
        <span class="perfil-acao-texto">
          <strong>Editar perfil</strong>
          <span>Alterar nome e instrumentos</span>
        </span>
        ${IC.seta}
      </button>

      <button class="perfil-acao-btn perfil-acao-sair" id="btn-sair"
        type="button" aria-label="Sair do aplicativo">
        <span class="perfil-acao-icone perfil-acao-icone-sair">${IC.sair}</span>
        <span class="perfil-acao-texto">
          <strong>Sair</strong>
          <span>Encerrar esta sessão</span>
        </span>
        ${IC.seta}
      </button>
    </div>
  `;
}

function htmlHistoricoParticipacoes(alocacoes, escalas) {
  if (!alocacoes.length) {
    return `
      <section class="dash-secao" aria-labelledby="titulo-hist">
        <h2 id="titulo-hist" class="dash-secao-titulo">
          ${IC.historico} Meu histórico
        </h2>
        <p class="escala-vazio">Você ainda não foi escalado para nenhum culto.</p>
      </section>
    `;
  }

  const mapaEscalas = new Map(escalas.map(e => [e.id, e]));
  const itens = alocacoes
    .map(a => {
      const escala = mapaEscalas.get(a.escalaId);
      if (!escala) return null;
      return { ...a, escala };
    })
    .filter(Boolean)
    .sort((a, b) => b.escala.dataISO.localeCompare(a.escala.dataISO))
    .slice(0, 20);

  const listaHTML = itens.map(item => {
    const titulo  = item.escala.titulo || item.escala.tipoCulto;
    const data    = Agenda.formatarDataExibicao(item.escala.dataISO);
    const instr   = item.instrumento || 'Instrumento não definido';
    const passado = item.escala.dataISO < Agenda.paraISO(new Date());

    return `
      <li class="hist-item ${passado ? 'hist-item-passado' : ''}">
        <div class="hist-item-data">
          <span class="agenda-dia-semana">
            ${Agenda.NOMES_DIA[Agenda.deISO(item.escala.dataISO).getDay()].slice(0,3)}
          </span>
          <span class="agenda-dia-num">${item.escala.dataISO.slice(8)}</span>
        </div>
        <div class="hist-item-info">
          <span class="hist-item-titulo">${esc(titulo)}</span>
          <span class="hist-item-sub">${data} · ${instr}</span>
        </div>
        <button class="btn-icone hist-item-btn"
          type="button"
          data-navegar="escala"
          data-params='{"id":"${item.escalaId}"}'
          aria-label="Ver escala de ${esc(titulo)}">
          ${IC.seta}
        </button>
      </li>
    `;
  }).join('');

  return `
    <section class="dash-secao" aria-labelledby="titulo-hist">
      <h2 id="titulo-hist" class="dash-secao-titulo">
        ${IC.historico} Meu histórico
        <span class="escala-secao-contagem">${itens.length}</span>
      </h2>
      <ul class="hist-lista" role="list" aria-label="Histórico de participações">
        ${listaHTML}
      </ul>
    </section>
  `;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ DATAS EM QUE NÃO POSSO TOCAR
   O líder vê o aviso ao montar a escala; ninguém precisa recusar depois.
═══════════════════════════════════════════════════════════════════ */
function htmlIndisponibilidade(minhas) {
  const hoje = Agenda.paraISO(new Date());
  const itens = minhas.length
    ? `<ul class="indisp-lista">${minhas.map(i => `
        <li class="indisp-item">
          <span><strong>${esc(Agenda.formatarDataExibicao(i.dataISO))}</strong>${i.motivo ? ` · ${esc(i.motivo)}` : ''}</span>
          <button class="btn-link btn-remover-indisp" type="button" data-data="${esc(i.dataISO)}"
            aria-label="Remover ${esc(Agenda.formatarDataExibicao(i.dataISO))}">Remover</button>
        </li>`).join('')}</ul>`
    : '<p class="campo-dica">Nenhuma data marcada.</p>';
  return `
    <section class="escala-secao" aria-labelledby="titulo-indisp">
      <h2 id="titulo-indisp" class="escala-secao-titulo">Datas em que não posso tocar</h2>
      <p class="campo-dica">Marque com antecedência. A liderança vê o aviso ao montar a escala.</p>
      ${itens}
      <form id="form-indisp" class="indisp-form" novalidate>
        <input id="indisp-data" class="campo-input" type="date" min="${hoje}" required aria-label="Data" />
        <input id="indisp-motivo" class="campo-input" type="text" maxlength="120"
          placeholder="Motivo (opcional)" aria-label="Motivo (opcional)" />
        <button type="submit" class="btn-acao-pequeno">Marcar data</button>
      </form>
      <p id="indisp-erro" class="campo-erro" hidden role="alert"></p>
    </section>`;
}

function _vincularIndisponibilidade(tela, cpf) {
  const erro = tela.querySelector('#indisp-erro');
  const mostrarErro = (msg) => { if (erro) { erro.textContent = msg; erro.hidden = false; } };

  tela.querySelector('#form-indisp')?.addEventListener('submit', async ev => {
    ev.preventDefault();
    const data   = tela.querySelector('#indisp-data')?.value;
    const motivo = tela.querySelector('#indisp-motivo')?.value?.trim() ?? '';
    if (!data) { mostrarErro('Escolha a data.'); return; }
    const btn = ev.target.querySelector('[type="submit"]');
    if (btn) btn.disabled = true;
    const r = await DB.indisponiveis.definir(cpf, data, true, motivo);
    if (btn) btn.disabled = false;
    if (!r.ok) { mostrarErro(r.erro); return; }
    window.__7tomToast?.exibir('Data marcada. Obrigado por avisar!', 'sucesso');
    renderizar();
  });

  tela.querySelectorAll('.btn-remover-indisp').forEach(btn => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const r = await DB.indisponiveis.definir(cpf, btn.dataset.data, false);
      if (!r.ok) { btn.disabled = false; mostrarErro(r.erro); return; }
      renderizar();
    });
  });
}

function htmlFormEdicao(usuario) {
  const instrCheck = i =>
    (usuario.instrumentos ?? []).includes(i) ? 'checked' : '';

  return `
    <div class="modal-overlay" id="modal-editar-perfil" role="dialog"
      aria-modal="true" aria-labelledby="modal-editar-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-editar-titulo">Editar perfil</h2>
          <button class="btn-icone" id="btn-fechar-editar"
            type="button" aria-label="Fechar">${IC.fechar}</button>
        </div>

        <form id="form-editar-perfil" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="fp-nome">Nome completo *</label>
            <input id="fp-nome" name="nome" class="campo-input"
              type="text" required value="${esc(usuario.nome ?? '')}"
              autocomplete="name" />
          </div>

          <div class="campo-grupo">
            <span class="campo-label">Instrumentos</span>
            <div class="checkbox-grupo" role="group" aria-label="Meus instrumentos">
              ${INSTRUMENTOS_LISTA.map(i => `
                <label class="checkbox-label">
                  <input type="checkbox" name="instrumento"
                    value="${i}" ${instrCheck(i)} />
                  ${i}
                </label>
              `).join('')}
            </div>
          </div>

          <div class="modal-rodape">
            <button type="button" class="btn-secundario"
              id="btn-cancelar-editar">Cancelar</button>
            <button type="submit" class="btn-primario" id="btn-salvar-perfil">
              Salvar alterações
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function htmlConfirmacaoSaida() {
  return `
    <div class="modal-overlay" id="modal-sair" role="dialog"
      aria-modal="true" aria-labelledby="modal-sair-titulo">
      <div class="modal-caixa" style="max-width:380px">
        <div class="modal-cabecalho">
          <h2 id="modal-sair-titulo">Sair do 7° Tom?</h2>
        </div>
        <p style="font-size:var(--texto-sm);color:var(--cor-texto-secundario);margin-bottom:var(--esp-4)">
          Sua sessão será encerrada. Para voltar, basta inserir seu CPF novamente.
        </p>
        <div class="modal-rodape">
          <button type="button" class="btn-secundario" id="btn-cancelar-sair">
            Cancelar
          </button>
          <button type="button" class="btn-primario btn-confirmar-sair"
            id="btn-confirmar-sair">
            ${IC.sair} Confirmar saída
          </button>
        </div>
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

  const sessao = Auth.usuario;
  if (!sessao) { Router.navegar('acesso', {}, true); return; }

  tela.innerHTML = `<div class="inner-page">
    <div class="dash-skeleton" style="height:140px"></div>
    <div class="dash-skeleton" style="height:100px"></div>
    <div class="dash-skeleton" style="height:260px"></div>
  </div>`;

  try {
    const [usuario, alocacoes] = await Promise.all([
  DB.usuarios.buscarPorCPF(sessao.cpf),
  DB.alocacoes.buscarPorUsuario(sessao.cpf),
]);

// Mescla dados do IndexedDB (se existir) com a sessão do Supabase
// garantindo que funcao_id sempre venha da sessão (fonte confiável)
const usuarioFinal = {
  ...sessao,
  ...(usuario ?? {}),
  funcao_id: sessao.funcao_id ?? usuario?.funcao_id ?? usuario?.papel,
};

    const escalas = alocacoes.length
      ? (await Promise.all(
          [...new Set(alocacoes.map(a => a.escalaId))]
            .map(id => DB.escalas.buscarPorId(id))
        )).filter(Boolean)
      : [];

    const hojeISO = Agenda.paraISO(new Date());
    const minhasIndisp = (await DB.indisponiveis.listar().catch(() => []))
      .filter(i => i.cpf === sessao.cpf && i.dataISO >= hojeISO);

    tela.innerHTML = `
      <div class="inner-page perfil-inner">
        ${htmlCabecalhoPerfil(usuarioFinal)}
        ${htmlAcoesRapidas()}
        ${htmlIndisponibilidade(minhasIndisp)}
        ${htmlHistoricoParticipacoes(alocacoes, escalas)}
      </div>
    `;

    _vincularEventos(tela, usuarioFinal);
    _vincularIndisponibilidade(tela, sessao.cpf);

  } catch (erro) {
    console.error('[TelaPerfil 7° Tom]', erro);
    tela.innerHTML = `<div class="inner-page">
      <p class="dash-erro">${esc(erro.message)}</p>
    </div>`;
  }
}

/* ═══════════════════════════════════════════════════════════════════
   ■ LISTENERS
═══════════════════════════════════════════════════════════════════ */
function _vincularEventos(tela, usuario) {
  // Navegar para escalas do histórico
  tela.querySelectorAll('[data-navegar]').forEach(btn => {
    btn.addEventListener('click', () => {
      let params = {};
      try { if (btn.dataset.params) params = JSON.parse(btn.dataset.params); } catch {}
      Router.navegar(btn.dataset.navegar, params);
    });
  });

  // Editar perfil
  tela.querySelector('#btn-editar-perfil')?.addEventListener('click', () => {
    _abrirModalEdicao(tela, usuario);
  });

  // Sair
  tela.querySelector('#btn-sair')?.addEventListener('click', () => {
    _abrirConfirmacaoSaida(tela);
  });

  // Gesto secreto — ativa apenas para root
  const ehRoot = usuario.funcao_id === 'root' || usuario.papel === 'root';
  if (ehRoot) {
    const avatar = tela.querySelector('#perfil-avatar-clicavel');
    if (avatar) _ativarGestoSecreto(avatar, usuario.cpf);
  }
}

function _abrirModalEdicao(tela, usuario) {
  document.getElementById('modal-editar-perfil')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlFormEdicao(usuario));

  const modal = document.getElementById('modal-editar-perfil');
  const form  = document.getElementById('form-editar-perfil');

  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-editar')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-editar')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  form?.addEventListener('submit', async ev => {
    ev.preventDefault();
    const fd   = new FormData(form);
    const nome = (fd.get('nome') ?? '').trim();
    if (!nome) { form.querySelector('#fp-nome')?.focus(); return; }

    const instrumentos = [...form.querySelectorAll('[name="instrumento"]:checked')]
      .map(cb => cb.value);

    const btn = document.getElementById('btn-salvar-perfil');
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }

    try {
      await DB.usuarios.salvar({ ...usuario, nome, instrumentos });
      if (btn) {
        btn.innerHTML = `${IC.check} Salvo!`;
        btn.style.background = 'var(--cor-sucesso-bg)';
        btn.style.color = 'var(--cor-sucesso)';
      }
      setTimeout(() => { fechar(); renderizar(); }, 900);
    } catch (e) {
      console.error('[TelaPerfil] Erro ao salvar:', e);
      if (btn) { btn.disabled = false; btn.textContent = 'Tentar novamente'; }
    }
  });

  requestAnimationFrame(() => form?.querySelector('#fp-nome')?.focus());
}

function _abrirConfirmacaoSaida(tela) {
  document.getElementById('modal-sair')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlConfirmacaoSaida());

  const modal  = document.getElementById('modal-sair');
  const fechar = () => modal.remove();

  document.getElementById('btn-cancelar-sair')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  document.getElementById('btn-confirmar-sair')?.addEventListener('click', () => {
    fechar();
    Auth.sair();
  });

  requestAnimationFrame(() =>
    document.getElementById('btn-cancelar-sair')?.focus()
  );
}

/* ═══════════════════════════════════════════════════════════════════
   ■ INIT
═══════════════════════════════════════════════════════════════════ */
function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', ev => {
    if (ev.detail.rota === 'perfil') renderizar();
  });
}

export const TelaPerfil = { init, renderizar };