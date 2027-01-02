/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-chamados.js
 *  Suporte por chamados (#suporte)
 *
 *  • Líderes (Diretor/Associado) abrem chamados para o suporte, no
 *    estilo de TI: pedido de conta, problema no app, dúvida, sugestão.
 *    Veem os chamados da própria igreja, conversam e marcam como
 *    resolvido (ou reabrem).
 *  • O administrador (root) recebe os chamados de todas as igrejas,
 *    filtra por situação, responde e muda a situação
 *    (aberto → em andamento → resolvido).
 *  • A conta de administrador não aparece para ninguém: nas respostas,
 *    os líderes veem só "Suporte".
 *  • Cada chamado chega ao administrador com a ficha de quem abriu, tirada
 *    do cadastro pelo banco (CPF mascarado). Os líderes não recebem a ficha.
 *  Dados: DB.chamados (funções api_chamado* do banco). Sem internet mostra a
 *  última cópia, e o que for escrito fica guardado para enviar depois.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { nomeIgreja as formatarPath } from './igreja.js';
import { Auth }   from './auth.js';
import { comecarTela, trocarConteudo } from './desenho.js';
import { Router } from './router.js';
import { htmlNavEquipe, vincularNavEquipe } from './tela-acessos.js';
import { DB } from './db.js';
import { nomeMusico } from './funcoes.js';
import { NOME_PAPEL as PAPEL } from './papeis.js';

const ID_TELA = 'tela-chamados';

const CATEGORIAS = Object.freeze({
  conta:    'Contas e acessos',
  problema: 'Problema no app',
  duvida:   'Dúvida',
  sugestao: 'Sugestão',
  outro:    'Outro',
});


const STATUS = Object.freeze({
  aberto:       { rotulo: 'Aberto',       cls: 'acessos-badge-aviso' },
  em_andamento: { rotulo: 'Em andamento', cls: 'badge-ensaio' },
  resolvido:    { rotulo: 'Resolvido',    cls: 'acessos-badge-ok' },
});

const _estado = {
  filtro: 'pendentes',   // 'pendentes' | 'resolvidos' | 'todos'
  chamados: [],
};

/* ═══════════════════════════════════════════════════════════════════
   ■ UTILITÁRIOS
═══════════════════════════════════════════════════════════════════ */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const ehRoot = () => (Auth.usuario?.funcao_id ?? Auth.usuario?.papel) === 'root';

function quando(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const min = Math.floor((Date.now() - d.getTime()) / 60000);
  if (min < 2)  return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24)   return `há ${h} h`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' +
         d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** O número só existe depois que o chamado chega ao banco. */
const numero = (c) => (c.naoEnviado ? '' : `#${c.id} · `);

const badgeStatus = (s) => `<span class="badge ${STATUS[s]?.cls ?? ''}">${STATUS[s]?.rotulo ?? esc(s)}</span>`;

function erroDe(r) {
  if (r?.recusado) return r.erro;
  if (r?.error) {
    const m = r.error.message ?? '';
    return /fetch|network/i.test(m) ? 'Sem conexão. Tente de novo.' : m;
  }
  return '';
}

function garantirTelaNoDom() {
  if (document.getElementById(ID_TELA)) return;
  const c = document.getElementById('container-app');
  if (!c) return;
  const s = document.createElement('section');
  s.id = ID_TELA;
  s.className = 'tela';
  s.setAttribute('data-tela', 'suporte');
  s.setAttribute('aria-hidden', 'true');
  c.appendChild(s);
}

/* ═══════════════════════════════════════════════════════════════════
   ■ LISTA
═══════════════════════════════════════════════════════════════════ */
function filtrados() {
  const f = _estado.filtro;
  return _estado.chamados.filter(c =>
    f === 'todos' ? true : f === 'resolvidos' ? c.status === 'resolvido' : c.status !== 'resolvido');
}

function htmlItem(c) {
  const ultima = c.mensagens?.[c.mensagens.length - 1];
  const aguardandoSuporte = ultima && !ultima.doSuporte && c.status !== 'resolvido';
  const quem = ehRoot()
    ? `${esc(c.autorNome)}${c.ficha ? ` · ${esc(PAPEL[c.ficha.papel] ?? c.ficha.papel)}` : ''}${c.igreja ? ` · ${esc(formatarPath(c.igreja))}` : ''}`
    : `Aberto por ${esc(c.autorNome)}`;
  return `
    <li>
      <button class="chamado-item" type="button" data-chamado="${c.id}">
        <span class="chamado-item-topo">
          <strong class="chamado-item-assunto">${numero(c)}${esc(c.assunto)}</strong>
          ${c.naoEnviado ? '<span class="badge acessos-badge-aviso">Esperando a internet</span>' : badgeStatus(c.status)}
        </span>
        <span class="chamado-item-meta">${quem}</span>
        <span class="chamado-item-meta">
          ${esc(CATEGORIAS[c.categoria] ?? c.categoria)} · ${c.mensagens?.length ?? 0} mensage${(c.mensagens?.length ?? 0) === 1 ? 'm' : 'ns'} · atualizado ${quando(c.atualizadoEm)}
          ${ehRoot() && aguardandoSuporte ? ' · <strong class="chamado-aguardando">aguardando resposta</strong>' : ''}
          ${!ehRoot() && ultima?.doSuporte && c.status !== 'resolvido' ? ' · <strong class="chamado-aguardando">o suporte respondeu</strong>' : ''}
        </span>
      </button>
    </li>`;
}

function htmlLista() {
  const lista = filtrados();
  if (!_estado.chamados.length) {
    return `<p class="escala-vazio">${ehRoot()
      ? 'Nenhum chamado recebido ainda.'
      : 'Você ainda não abriu nenhum chamado. Precisa de algo? Toque em "Abrir chamado".'}</p>`;
  }
  if (!lista.length) return '<p class="escala-vazio">Nenhum chamado nesse filtro.</p>';
  return `<ul class="chamados-lista" role="list">${lista.map(htmlItem).join('')}</ul>`;
}

function atualizarLista() {
  const el = document.getElementById('chamados-lista');
  if (el) el.innerHTML = htmlLista();
  const pend = _estado.chamados.filter(c => c.status !== 'resolvido').length;
  document.querySelectorAll('[data-filtro-chamado]').forEach(b => {
    const ativo = b.dataset.filtroChamado === _estado.filtro;
    b.classList.toggle('filtro-btn-ativo', ativo);
    b.setAttribute('aria-pressed', String(ativo));
  });
  const cont = document.getElementById('chamados-pendentes');
  if (cont) cont.textContent = pend;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ RENDERIZAÇÃO
═══════════════════════════════════════════════════════════════════ */
let _mudancas = 0;   // respostas e chamados enviados daqui: uma lista pedida antes deles já nasceu velha

/** @returns {Promise<boolean>} false = não há cópia guardada (só com soGuardados) */
async function carregar(opcoes) {
  const antes = _mudancas;
  const r = await DB.chamados.listar(ehRoot() ? 'Suporte' : Auth.usuario?.nome ?? '', opcoes);
  if (!r) return false;
  if (antes !== _mudancas) return carregar(opcoes);
  if (r.error) throw new Error(erroDe(r) || 'Não foi possível carregar os chamados.');
  _estado.chamados = Array.isArray(r.data) ? r.data : [];
  return true;
}

async function renderizar() {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;
  if (!Auth.podeGerenciar()) { Router.navegar('dashboard', {}, true); return; }

  const jaTinha = comecarTela(tela, 'suporte', `<div class="inner-page">
    <div class="dash-skeleton" style="height:52px"></div>
    <div class="dash-skeleton" style="height:240px"></div>
  </div>`);

  // Veio do painel de gestão tocando num chamado: já abre a conversa. Quando as
  // mensagens novas chegam, ela é refeita, a não ser que a pessoa tenha começado a escrever.
  const pedido = Number(Router.parametros.id) || 0;
  let visto = '';
  const abrirPedido = () => {
    const c = pedido && _estado.chamados.find(x => x.id === pedido);
    if (!c || JSON.stringify(c) === visto) return;
    const aberta = tela.querySelector('.modal-overlay');
    if (visto && (aberta?.id !== 'modal-chamado' || aberta.querySelector('#mc-texto')?.value)) return;
    visto = JSON.stringify(c);
    abrirModalChamado(tela, pedido);
  };

  // Mostra a última resposta guardada enquanto a nova não chega.
  let mostrando = false;
  try {
    if (await carregar({ soGuardados: true })) {
      if (jaTinha) atualizarLista(); else desenhar(tela);
      mostrando = true;
      abrirPedido();
    }
  } catch { /* sem cópia: espera o servidor */ }

  let falha = null;
  try { await carregar(); } catch (e) { falha = e; }
  if (Router.rotaAtual !== 'suporte') return;
  if (!falha && mostrando) { atualizarLista(); abrirPedido(); return; }
  if (falha) {
    if (mostrando) { window.__7tomToast?.exibir(falha.message, 'aviso'); abrirPedido(); return; }
    tela.innerHTML = `<div class="inner-page">
      ${htmlNavEquipe('suporte')}
      <p class="dash-erro">${esc(falha.message)}</p>
      <button class="btn-secundario" type="button" id="btn-chamados-tentar">Tentar de novo</button>
    </div>`;
    vincularNavEquipe(tela);
    tela.querySelector('#btn-chamados-tentar')?.addEventListener('click', renderizar);
    return;
  }
  desenhar(tela);
  abrirPedido();
}

function desenhar(tela) {
  const pend = _estado.chamados.filter(c => c.status !== 'resolvido').length;
  const intro = ehRoot()
    ? 'Chamados enviados pelos líderes de todas as igrejas. Responda, acompanhe e marque como resolvido.'
    : 'Precisa de uma conta nova, mudar o papel de um líder, relatar um problema ou tirar uma dúvida? Abra um chamado para o suporte.';

  trocarConteudo(tela, `
    <div class="inner-page chamados-inner">
      ${htmlNavEquipe('suporte')}
      <p class="campo-dica acessos-regra">${intro}</p>
      <div class="chamados-barra">
        <div class="filtro-grupo" role="group" aria-label="Filtrar chamados">
          <button class="filtro-btn" type="button" data-filtro-chamado="pendentes">Em aberto (<span id="chamados-pendentes">${pend}</span>)</button>
          <button class="filtro-btn" type="button" data-filtro-chamado="resolvidos">Resolvidos</button>
          <button class="filtro-btn" type="button" data-filtro-chamado="todos">Todos</button>
        </div>
        ${ehRoot() ? '' : '<button class="btn-primario" type="button" id="btn-abrir-chamado">Abrir chamado</button>'}
      </div>
      <div id="chamados-lista">${htmlLista()}</div>
    </div>`);

  vincularNavEquipe(tela);
  atualizarLista();

  tela.querySelectorAll('[data-filtro-chamado]').forEach(b => b.addEventListener('click', () => {
    _estado.filtro = b.dataset.filtroChamado;
    atualizarLista();
  }));
  tela.querySelector('#btn-abrir-chamado')?.addEventListener('click', () => abrirModalNovo(tela));
  tela.querySelector('#chamados-lista')?.addEventListener('click', ev => {
    const item = ev.target.closest('[data-chamado]');
    if (item) abrirModalChamado(tela, Number(item.dataset.chamado));
  });
}

/* ═══════════════════════════════════════════════════════════════════
   ■ NOVO CHAMADO (líderes)
═══════════════════════════════════════════════════════════════════ */
function abrirModalNovo(tela) {
  document.getElementById('modal-chamado-novo')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-chamado-novo" role="dialog" aria-modal="true" aria-labelledby="mcn-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="mcn-titulo">Abrir chamado</h2>
          <button class="btn-acao-pequeno" type="button" data-fechar>Fechar</button>
        </div>
        <form id="mcn-form" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="mcn-categoria">Tipo</label>
            <select id="mcn-categoria" class="cifra-tom-select">
              ${Object.entries(CATEGORIAS).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
            </select>
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="mcn-assunto">Assunto *</label>
            <input id="mcn-assunto" class="campo-input" type="text" maxlength="120" required
              placeholder="Ex.: Criar conta para o novo associado" />
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="mcn-texto">Descreva o que você precisa *</label>
            <textarea id="mcn-texto" class="campo-input chamado-textarea" rows="5" maxlength="4000" required
              placeholder="Conte os detalhes. Nunca escreva senhas aqui."></textarea>
          </div>
          <p class="campo-dica">Não precisa se apresentar: seu nome, igreja, CPF (mascarado), papel, instrumentos, última entrada e a equipe que você gerencia vão junto, só para o suporte.</p>
          <p id="mcn-erro" class="campo-erro" hidden role="alert"></p>
          <div class="modal-rodape">
            <button type="button" class="btn-secundario" data-fechar>Cancelar</button>
            <button type="submit" class="btn-primario" id="mcn-ok">Enviar chamado</button>
          </div>
        </form>
      </div>
    </div>`);

  const modal = document.getElementById('modal-chamado-novo');
  const fechar = () => modal.remove();
  modal.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', fechar));
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  modal.querySelector('#mcn-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const erro = modal.querySelector('#mcn-erro');
    const btn  = modal.querySelector('#mcn-ok');
    const assunto = modal.querySelector('#mcn-assunto').value.trim();
    const texto   = modal.querySelector('#mcn-texto').value.trim();
    erro.hidden = true;
    if (!assunto || !texto) { erro.textContent = 'Preencha o assunto e a descrição.'; erro.hidden = false; return; }

    btn.disabled = true; btn.textContent = 'Enviando…';
    const r = await DB.chamados.abrir(modal.querySelector('#mcn-categoria').value, assunto, texto);
    const msg = erroDe(r);
    if (msg) { erro.textContent = msg; erro.hidden = false; btn.disabled = false; btn.textContent = 'Enviar chamado'; return; }

    _mudancas++;
    fechar();
    window.__7tomToast?.exibir(r.ok ? `Chamado #${r.data?.id ?? ''} enviado ao suporte.` : 'Chamado guardado. Será enviado quando a internet voltar.', r.ok ? 'sucesso' : 'aviso');
    _estado.filtro = 'pendentes';
    renderizar();
  });

  requestAnimationFrame(() => modal.querySelector('#mcn-assunto')?.focus());
}

/* ═══════════════════════════════════════════════════════════════════
   ■ CONVERSA DO CHAMADO
═══════════════════════════════════════════════════════════════════ */
function htmlMensagens(c) {
  return (c.mensagens ?? []).map(m => `
    <li class="chamado-msg ${m.doSuporte ? 'chamado-msg-suporte' : ''}">
      <span class="chamado-msg-autor">${esc(m.autorNome)} · ${m.naoEnviada ? 'esperando a internet' : quando(m.em)}</span>
      <span class="chamado-msg-texto">${esc(m.texto)}</span>
    </li>`).join('');
}

/** Ficha de quem abriu (só o administrador recebe do banco). */
function htmlFicha(c) {
  if (!ehRoot()) return '';
  const f = c.ficha;
  if (!f) return `<p class="chamado-item-meta">A conta de ${esc(c.autorNome)} não existe mais no cadastro.</p>`;
  const papel = (p) => esc(PAPEL[p] ?? p);
  const g = f.gerencia;
  const n = (v, um, varios) => `${v} ${v === 1 ? um : varios}`;
  const linhas = [
    ['Nome', esc(f.nome)],
    ['Papel', (f.papel === 'musico' ? nomeMusico(f.instrumentos) : papel(f.papel)) + (f.outroPapel ? ` (também tem conta de ${papel(f.outroPapel)})` : '') + (f.ativo ? '' : ' · conta desativada')],
    ['Igreja', esc(formatarPath(f.igreja))],
    ['CPF', esc(f.cpfMascarado)],
    ['Toca ou canta', f.instrumentos.length ? esc(f.instrumentos.join(', ')) : 'Nada informado no cadastro'],
    g && ['Gerencia', `${n(g.equipe.length, 'pessoa', 'pessoas')}, ${n(g.escalas, 'escala futura', 'escalas futuras')} e ${n(g.eventos, 'evento futuro', 'eventos futuros')}`],
    g?.equipe.length && ['Equipe', `<details><summary>Ver ${n(g.equipe.length, 'nome', 'nomes')}</summary>${g.equipe.map(p => `${esc(p.nome)} (${papel(p.papel)})`).join('<br>')}</details>`],
    ['Última entrada', f.ultimoAcesso ? quando(f.ultimoAcesso) : 'nunca'],
  ].filter(Boolean);
  return `
    <section class="chamado-ficha" aria-label="Quem abriu o chamado">
      <h3>Quem abriu</h3>
      <dl>${linhas.map(([t, v]) => `<div><dt>${t}</dt><dd>${v}</dd></div>`).join('')}</dl>
    </section>`;
}

function htmlAcoesStatus(c) {
  const b = (status, rotulo) =>
    `<button class="btn-acao-pequeno" type="button" data-status="${status}">${rotulo}</button>`;
  if (ehRoot()) {
    return [
      c.status !== 'em_andamento' && c.status !== 'resolvido' ? b('em_andamento', 'Marcar em andamento') : '',
      c.status !== 'resolvido' ? b('resolvido', 'Marcar como resolvido') : b('aberto', 'Reabrir'),
    ].join('');
  }
  return c.status !== 'resolvido' ? b('resolvido', 'Já resolveu, encerrar') : b('aberto', 'Reabrir');
}

function abrirModalChamado(tela, id) {
  const c = _estado.chamados.find(x => x.id === id);
  if (!c) return;
  document.getElementById('modal-chamado')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-chamado" role="dialog" aria-modal="true" aria-labelledby="mc-titulo">
      <div class="modal-caixa chamado-modal">
        <div class="modal-cabecalho">
          <h2 id="mc-titulo">${numero(c)}${esc(c.assunto)}</h2>
          <button class="btn-acao-pequeno" type="button" data-fechar>Fechar</button>
        </div>
        <div id="mc-conteudo"></div>
      </div>
    </div>`);

  const modal = document.getElementById('modal-chamado');
  let mudou = false;
  const fechar = () => { modal.remove(); if (mudou) atualizarLista(); };
  modal.querySelector('[data-fechar]').addEventListener('click', fechar);
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  const pintar = (ch) => {
    modal.querySelector('#mc-conteudo').innerHTML = `
      <p class="chamado-item-meta">
        ${badgeStatus(ch.status)} ${esc(CATEGORIAS[ch.categoria] ?? ch.categoria)} ·
        aberto por ${esc(ch.autorNome)}${ch.igreja ? ` · ${esc(formatarPath(ch.igreja))}` : ''}
      </p>
      ${htmlFicha(ch)}
      <ul class="chamado-conversa" role="list">${htmlMensagens(ch)}</ul>
      <form id="mc-form" novalidate>
        <label class="campo-label" for="mc-texto">${ehRoot() ? 'Responder como suporte' : 'Escrever ao suporte'}</label>
        <textarea id="mc-texto" class="campo-input chamado-textarea" rows="3" maxlength="4000"
          placeholder="Nunca escreva senhas aqui."></textarea>
        <p id="mc-erro" class="campo-erro" hidden role="alert"></p>
        <div class="chamado-acoes">
          <div class="chamado-acoes-status">${ch.naoEnviado ? '' : htmlAcoesStatus(ch)}</div>
          <button type="submit" class="btn-primario" id="mc-enviar">Enviar</button>
        </div>
      </form>`;
    const conversa = modal.querySelector('.chamado-conversa');
    conversa.scrollTop = conversa.scrollHeight;

    const erro = modal.querySelector('#mc-erro');
    const aplicar = async (r) => {
      const msg = erroDe(r);
      if (msg) { erro.textContent = msg; erro.hidden = false; return false; }
      const idx = _estado.chamados.findIndex(x => x.id === ch.id);
      let novo = r.data ?? null;
      _mudancas++;
      if (!novo) {   // ficou na fila: a lista do aparelho já inclui o que foi escrito agora
        await carregar().catch(() => { /* fica como está */ });
        novo = _estado.chamados.find(x => x.id === ch.id) ?? null;
      } else if (idx >= 0) _estado.chamados[idx] = novo;
      mudou = true;
      pintar(novo ?? ch);
      return true;
    };

    modal.querySelector('#mc-form').addEventListener('submit', async ev => {
      ev.preventDefault();
      const texto = modal.querySelector('#mc-texto').value.trim();
      erro.hidden = true;
      if (!texto) { erro.textContent = 'Escreva a mensagem.'; erro.hidden = false; return; }
      const btn = modal.querySelector('#mc-enviar');
      btn.disabled = true; btn.textContent = 'Enviando…';
      if (!await aplicar(await DB.chamados.responder(ch.id, texto, ehRoot()))) { btn.disabled = false; btn.textContent = 'Enviar'; }
    });

    modal.querySelectorAll('[data-status]').forEach(b => b.addEventListener('click', async () => {
      b.disabled = true;
      erro.hidden = true;
      if (!await aplicar(await DB.chamados.mudarStatus(ch.id, b.dataset.status))) b.disabled = false;
    }));
  };

  pintar(c);
}

function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', ev => {
    if (ev.detail.rota === 'suporte') renderizar();
  });
}

export const TelaChamados = { init, renderizar };
