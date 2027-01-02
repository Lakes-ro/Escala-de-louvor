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
 *    • Trocar senha (pede a senha atual)
 *    • Instalar o app (só no celular, enquanto aberto pelo navegador)
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Auth }     from './auth.js';
import { Router }   from './router.js';
import { DB }       from './db.js';
import { Agenda }   from './agenda.js';
import { esc } from './seguranca.js';
import { comecarTela, trocarConteudo } from './desenho.js';
import { podeInstalar, instalarApp } from './aparelho.js';
import { abrirCopiaSeguranca } from './copia-seguranca.js';
import { NOME_PAPEL, ehCoordenacao } from './papeis.js';
import { nomeMusico, htmlCamposFuncoes, lerFuncoes } from './funcoes.js';
import { nomeIgreja } from './igreja.js';
import { definirOndeToco, faltouRede } from './db-supabase.js';

const ID_TELA = 'tela-perfil';

const IC = Object.freeze({
  cadeado:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  celular:   `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><line x1="11" y1="18" x2="13" y2="18"/></svg>`,
  baixar:    `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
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
   ■ CONSTRUTORES HTML
═══════════════════════════════════════════════════════════════════ */
function htmlCabecalhoPerfil(usuario) {
  const papel = (usuario.funcao_id ?? usuario.papel) === 'musico' ? nomeMusico(usuario.instrumentos)
    : NOME_PAPEL[usuario.funcao_id ?? usuario.papel] ?? usuario.funcao_id ?? usuario.papel ?? '';
  const instrs = (usuario.instrumentos ?? []).join(' · ') || 'Nenhum cadastrado';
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

    ${ehRoot || ehCoordenacao(usuario.papel) ? '' : `
    <div class="perfil-card">
      <div class="perfil-card-linha">
        <span class="perfil-card-rotulo">Toca ou canta</span>
        <span class="perfil-card-valor">${instrs}</span>
      </div>
      <div class="perfil-card-linha">
        <span class="perfil-card-rotulo">Papel</span>
        <span class="perfil-card-valor">${papel}</span>
      </div>
    </div>`}
  `;
}

function htmlAcoesRapidas(ehRoot, coordena) {
  return `
    <div class="perfil-acoes">
      <button class="perfil-acao-btn" id="btn-editar-perfil" type="button"
        aria-label="Editar meu perfil">
        <span class="perfil-acao-icone">${IC.editar}</span>
        <span class="perfil-acao-texto">
          <strong>Editar perfil</strong>
          <span>${ehRoot || coordena ? 'Alterar nome' : 'Alterar nome, instrumentos e vozes'}</span>
        </span>
        ${IC.seta}
      </button>

      <button class="perfil-acao-btn" id="btn-trocar-senha" type="button"
        aria-label="Trocar minha senha">
        <span class="perfil-acao-icone">${IC.cadeado}</span>
        <span class="perfil-acao-texto">
          <strong>Trocar senha</strong>
          <span>Pede a senha atual</span>
        </span>
        ${IC.seta}
      </button>

      ${podeInstalar() ? `
      <button class="perfil-acao-btn" id="btn-instalar-app" type="button"
        aria-label="Instalar o app no celular">
        <span class="perfil-acao-icone">${IC.celular}</span>
        <span class="perfil-acao-texto">
          <strong>Instalar o app</strong>
          <span>Abre pelo ícone, em tela cheia</span>
        </span>
        ${IC.seta}
      </button>` : ''}

      ${ehRoot ? `
      <button class="perfil-acao-btn" id="btn-copia-seguranca" type="button"
        aria-label="Baixar cópia de segurança">
        <span class="perfil-acao-icone">${IC.baixar}</span>
        <span class="perfil-acao-texto">
          <strong>Baixar cópia de segurança</strong>
          <span>Todos os dados num arquivo só</span>
        </span>
        ${IC.seta}
      </button>` : ''}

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
        <label class="indisp-campo">Data em que não posso
          <input id="indisp-data" class="campo-input" type="date" min="${hoje}" required />
        </label>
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
    window.__7tomToast?.exibir(r.pendente ? 'Data marcada. A equipe fica sabendo quando a internet voltar.' : 'Data marcada. Obrigado por avisar!', r.pendente ? 'aviso' : 'sucesso');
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

/* ═══════════════════════════════════════════════════════════════════
   ■ COORDENAÇÃO QUE TAMBÉM TOCA OU CANTA
   O painel dela é de gestor; aqui ela diz em qual igreja também é da
   equipe. Aí pode ser escalada lá e ganha "Minhas escalas" no início.
═══════════════════════════════════════════════════════════════════ */
function htmlTambemToco(usuario) {
  const onde = Auth.usuario.tocaEm;
  const funcoes = (usuario.instrumentos ?? []).join(' · ');
  return `
    <section class="escala-secao" aria-labelledby="titulo-tambem-toco">
      <h2 id="titulo-tambem-toco" class="escala-secao-titulo">Também toco ou canto</h2>
      <p class="campo-dica">${onde
        ? `Você faz parte da equipe de <strong>${esc(nomeIgreja(onde))}</strong>${funcoes ? ` (${esc(funcoes)})` : ''} e pode entrar nas escalas de lá.`
        : 'Hoje sua conta é só de gestão. Se você também toca ou canta, diga em qual igreja para poder entrar nas escalas.'}</p>
      <button type="button" class="btn-acao-pequeno" id="btn-tambem-toco">${onde ? 'Alterar' : 'Também toco ou canto'}</button>
    </section>`;
}

function _abrirOndeToco(usuario) {
  document.getElementById('modal-onde-toco')?.remove();
  const onde = Auth.usuario.tocaEm ?? '';
  const igrejas = [...new Set([...(Auth.usuario.igrejas ?? []), onde])].filter(p => /__/.test(p))
    .map(path => ({ path, nome: nomeIgreja(path) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const sugerida = onde || Auth.usuario.path;
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-onde-toco" role="dialog" aria-modal="true" aria-labelledby="mot-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="mot-titulo">Também toco ou canto</h2>
          <button class="btn-icone" type="button" data-fechar aria-label="Fechar">${IC.fechar}</button>
        </div>
        <form id="mot-form" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="mot-igreja">Em qual igreja *</label>
            <select id="mot-igreja" class="cifra-tom-select acessos-igreja">
              ${igrejas.map(i => `<option value="${esc(i.path)}" ${i.path === sugerida ? 'selected' : ''}>${esc(i.nome)}</option>`).join('')}
            </select>
          </div>
          ${htmlCamposFuncoes(usuario.instrumentos)}
          <p id="mot-erro" class="campo-erro" hidden role="alert"></p>
          <div class="modal-rodape">
            <button type="button" class="btn-secundario" ${onde ? 'id="mot-parar"' : 'data-fechar'}>${onde ? 'Não toco mais' : 'Cancelar'}</button>
            <button type="submit" class="btn-primario">Salvar</button>
          </div>
        </form>
      </div>
    </div>`);
  const modal = document.getElementById('modal-onde-toco');
  const erro  = modal.querySelector('#mot-erro');
  const mostrar = (msg) => { erro.textContent = msg; erro.hidden = false; };
  modal.addEventListener('click', ev => { if (ev.target === modal || ev.target.closest('[data-fechar]')) modal.remove(); });
  const enviar = async (igreja, instrumentos) => {
    erro.hidden = true;
    const botoes = modal.querySelectorAll('.modal-rodape button');
    botoes.forEach(b => { b.disabled = true; });
    const { error } = await definirOndeToco(igreja, instrumentos);
    if (error) {
      botoes.forEach(b => { b.disabled = false; });
      mostrar(faltouRede(error) ? 'Isto precisa de internet. Conecte e tente de novo.' : error.code === '42501' || error.code === 'P0001' ? error.message : 'Não foi possível salvar agora. Tente de novo.');
      return;
    }
    await DB.usuarios.sincronizarDeRemoto(Auth.usuario.path).catch(() => {});
    modal.remove();
    window.__7tomToast?.exibir(igreja ? 'Salvo. Agora você pode entrar nas escalas dessa igreja.' : 'Salvo. Sua conta ficou só de gestão.', 'sucesso');
    renderizar();
  };
  modal.querySelector('#mot-form').addEventListener('submit', ev => {
    ev.preventDefault();
    const igreja = modal.querySelector('#mot-igreja').value;
    const instrumentos = lerFuncoes(ev.target, usuario.instrumentos);
    if (!igreja) return mostrar('Escolha a igreja.');
    if (!instrumentos.length) return mostrar('Marque pelo menos um instrumento ou uma voz.');
    enviar(igreja, instrumentos);
  });
  modal.querySelector('#mot-parar')?.addEventListener('click', () => enviar(null, []));
}

function htmlFormEdicao(usuario) {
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

          ${usuario.funcao_id === 'root' || ehCoordenacao(usuario.papel) ? '' : `
          ${htmlCamposFuncoes(usuario.instrumentos)}`}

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

function htmlConfirmacaoSaida(pendentes) {
  return `
    <div class="modal-overlay" id="modal-sair" role="dialog"
      aria-modal="true" aria-labelledby="modal-sair-titulo">
      <div class="modal-caixa" style="max-width:380px">
        <div class="modal-cabecalho">
          <h2 id="modal-sair-titulo">Sair do 7° Tom?</h2>
        </div>
        <p style="font-size:var(--texto-sm);color:var(--cor-texto-secundario);margin-bottom:var(--esp-4)">
          Sua sessão será encerrada. Para voltar, entre com seu CPF e senha. Entrar precisa de internet.
        </p>
        ${pendentes ? `<p class="campo-erro" role="alert">${pendentes === 1 ? 'Uma mudança sua ainda não foi enviada e será perdida' : `${pendentes} mudanças suas ainda não foram enviadas e serão perdidas`} se você sair agora. Conecte-se à internet antes.</p>` : ''}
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

  comecarTela(tela, 'perfil', `<div class="inner-page">
    <div class="dash-skeleton" style="height:140px"></div>
    <div class="dash-skeleton" style="height:100px"></div>
    <div class="dash-skeleton" style="height:260px"></div>
  </div>`);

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

    // O administrador é o suporte, não toca: sem datas em que não pode nem histórico de escalas.
    const ehRoot = usuarioFinal.funcao_id === 'root';
    // Departamental e Coordenador: só se também tocam ou cantam.
    const soGestor = ehRoot || (ehCoordenacao(usuarioFinal.papel) && !sessao.tocaEm && !alocacoes.length);

    trocarConteudo(tela, `
      <div class="inner-page perfil-inner">
        ${htmlCabecalhoPerfil(usuarioFinal)}
        ${htmlAcoesRapidas(ehRoot, ehCoordenacao(usuarioFinal.papel))}
        ${ehCoordenacao(usuarioFinal.papel) ? htmlTambemToco(usuarioFinal) : ''}
        ${soGestor ? '' : htmlIndisponibilidade(minhasIndisp) + htmlHistoricoParticipacoes(alocacoes, escalas)}
      </div>
    `);

    _vincularEventos(tela, usuarioFinal);
    _vincularIndisponibilidade(tela, sessao.cpf);
    tela.querySelector('#btn-tambem-toco')?.addEventListener('click', () => _abrirOndeToco(usuarioFinal));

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

  // Trocar senha
  tela.querySelector('#btn-trocar-senha')?.addEventListener('click', () => {
    _abrirModalSenha(tela);
  });

  tela.querySelector('#btn-instalar-app')?.addEventListener('click', instalarApp);

  // Cópia de segurança (só administrador)
  tela.querySelector('#btn-copia-seguranca')?.addEventListener('click', () => {
    abrirCopiaSeguranca(tela);
  });
}

function _abrirModalSenha(tela) {
  document.getElementById('modal-trocar-senha')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-trocar-senha" role="dialog" aria-modal="true" aria-labelledby="modal-senha-titulo">
      <div class="modal-caixa" style="max-width:380px">
        <div class="modal-cabecalho">
          <h2 id="modal-senha-titulo">Trocar senha</h2>
          <button class="btn-icone" id="btn-fechar-senha" type="button" aria-label="Fechar">${IC.fechar ?? '×'}</button>
        </div>
        <form id="form-trocar-senha" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="ts-atual">Senha atual</label>
            <input id="ts-atual" class="campo-input" type="password" autocomplete="current-password" required />
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="ts-nova">Nova senha</label>
            <input id="ts-nova" class="campo-input" type="password" autocomplete="new-password" minlength="6" required />
            <span class="campo-dica">Pelo menos 6 caracteres. Os outros aparelhos em que você entrou vão pedir a senha nova.</span>
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="ts-confirma">Repita a nova senha</label>
            <input id="ts-confirma" class="campo-input" type="password" autocomplete="new-password" required />
          </div>
          <p id="ts-erro" class="campo-erro" hidden role="alert"></p>
          <div class="modal-rodape">
            <button type="button" class="btn-secundario" id="btn-cancelar-senha">Cancelar</button>
            <button type="submit" class="btn-primario" id="btn-salvar-senha">Trocar senha</button>
          </div>
        </form>
      </div>
    </div>`);
  const modal = document.getElementById('modal-trocar-senha');
  const form  = document.getElementById('form-trocar-senha');
  const erro  = document.getElementById('ts-erro');
  const fechar = () => modal.remove();
  document.getElementById('btn-fechar-senha')?.addEventListener('click', fechar);
  document.getElementById('btn-cancelar-senha')?.addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });
  document.getElementById('ts-atual')?.focus();

  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const atual    = document.getElementById('ts-atual').value;
    const nova     = document.getElementById('ts-nova').value;
    const confirma = document.getElementById('ts-confirma').value;
    const mostrar  = msg => { erro.textContent = msg; erro.hidden = false; };
    if (!atual) return mostrar('Digite a senha atual.');
    if (nova.length < 6) return mostrar('A nova senha precisa ter pelo menos 6 caracteres.');
    if (nova !== confirma) return mostrar('As duas senhas novas não são iguais.');
    if (!navigator.onLine) return mostrar('Sem internet. Trocar a senha precisa de conexão.');
    erro.hidden = true;
    const btn = document.getElementById('btn-salvar-senha');
    btn.disabled = true; btn.textContent = 'Trocando…';
    const r = await Auth.trocarSenha(atual, nova);
    btn.disabled = false; btn.textContent = 'Trocar senha';
    if (!r.ok) return mostrar(r.erro);
    fechar();
    window.__7tomToast?.exibir('Senha trocada.', 'sucesso');
  });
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

    const instrumentos = usuario.funcao_id === 'root' || ehCoordenacao(usuario.papel) ? (usuario.instrumentos ?? [])
      : lerFuncoes(form, usuario.instrumentos);

    const btn = document.getElementById('btn-salvar-perfil');
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }

    try {
      const r = await Auth.editarPerfil(nome, instrumentos);
      if (!r.ok) {
        window.__7tomToast?.exibir(r.erro, 'erro');
        if (btn) { btn.disabled = false; btn.textContent = 'Tentar novamente'; }
        return;
      }
      await DB.usuarios.salvar({ ...usuario, nome, instrumentos });
      if (r.pendente) window.__7tomToast?.exibir('Salvo neste aparelho. Será enviado quando a internet voltar.', 'aviso');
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

async function _abrirConfirmacaoSaida(tela) {
  const pendentes = await DB.contarPendentes().catch(() => 0);
  document.getElementById('modal-sair')?.remove();
  tela.insertAdjacentHTML('beforeend', htmlConfirmacaoSaida(pendentes));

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
    if (ev.detail.rota === 'perfil') ev.detail.esperar?.(renderizar());
  });
}

export const TelaPerfil = { init, renderizar };