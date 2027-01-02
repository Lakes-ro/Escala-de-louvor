/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-regiao.js
 *  Painel de gestor: a tela inicial do Departamental e do Coordenador
 *
 *  Eles cuidam de várias igrejas. Em vez da agenda de músico, veem:
 *    1. números do que precisa de atenção na região;
 *    2. os cultos dos próximos 7 dias sem escala, equipe ou músicas;
 *    3. conflitos de escala;
 *    4. a situação de cada igreja, com o caminho para resolver;
 *    5. ferramentas da igreja aberta.
 *  "Minhas escalas" só aparece para quem também toca ou canta (marcado no
 *  Perfil, api_definir_onde_toco), e mostra as dela em qualquer igreja.
 *  Dados: api_painel_regiao. tela-dashboard.js desenha esta tela na seção dela.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { Agenda } from './agenda.js';
import { Auth } from './auth.js';
import { DB } from './db.js';
import { Router } from './router.js';
import { esc } from './seguranca.js';
import { comecarTela, trocarConteudo } from './desenho.js';
import { carregarPainelRegiao, faltouRede } from './db-supabase.js';
import { nomeIgreja, textoAlcance, REGIAO } from './igreja.js';
import { trocar } from './igreja-ativa.js';
import { htmlCartaoIgrejas, preencherCartaoIgrejas } from './cartao-igrejas.js';
import { DIA_MS, plural, quando, secao, emOrdem, tituloEscala, htmlConflitos, totalConflitos, irPara } from './tela-gestao.js';

const PRIMEIRAS = 8;             // igrejas mostradas antes de "Ver todas"
let _dados = null;
let _salvoEm = null;             // preenchido quando veio da cópia guardada no aparelho
const _tudo = new Set();         // listas abertas por inteiro

/* ─── O que falta em cada culto e em cada igreja ─────────────────── */
function faltaNoCulto(c) {
  if (!c.escalaId) return 'Sem escala';
  if (!c.pessoas)  return 'Sem equipe';
  if (!c.musicas)  return 'Sem músicas';
  return '';
}
const parada = (i) => !i.ultimoAcesso || Date.now() - new Date(i.ultimoAcesso) > 14 * DIA_MS;
const avisosDaIgreja = (i) => [!i.lideres.length && 'Sem Diretor', parada(i) && 'Sem uso recente'].filter(Boolean);

/** Lista que começa curta; o resto abre com um toque. */
function listaCurta(chave, itens, html) {
  const aberta = _tudo.has(chave) || itens.length <= PRIMEIRAS;
  return `
    <ul class="gestao-caixa" role="list">${(aberta ? itens : itens.slice(0, PRIMEIRAS)).map(html).join('')}</ul>
    ${aberta ? '' : `<button class="btn-link" type="button" data-ver-tudo="${chave}">Ver todas as ${itens.length}</button>`}`;
}

/* ─── Seções ─────────────────────────────────────────────────────── */
function htmlResumo(d, pendentes, conflitos) {
  const semDiretor = d.igrejas.filter(i => !i.lideres.length).length;
  const aguardando = d.igrejas.reduce((n, i) => n + i.semPrimeiroAcesso, 0);
  const card = (alvo, valor, rotulo) => `
    <button class="acessos-resumo-card gestao-card ${valor ? 'acessos-resumo-aviso' : ''}" type="button" data-ir="${alvo}">
      <span class="acessos-resumo-valor">${valor}</span>
      <span class="acessos-resumo-rotulo">${rotulo}</span>
    </button>`;
  return `
    <div class="acessos-resumo gestao-resumo">
      ${card('regiao-cultos', pendentes, pendentes === 1 ? 'Culto incompleto em 7 dias' : 'Cultos incompletos em 7 dias')}
      ${card('regiao-igrejas', semDiretor, semDiretor === 1 ? 'Igreja sem Diretor' : 'Igrejas sem Diretor')}
      ${card('gestao-conflitos', conflitos, conflitos === 1 ? 'Conflito de escala' : 'Conflitos de escala')}
      ${card('regiao-igrejas', aguardando, aguardando === 1 ? 'Pessoa aguardando 1º acesso' : 'Pessoas aguardando 1º acesso')}
    </div>`;
}

function htmlMinhas(d) {
  if (!d.tocaEm && !d.minhas.length) return '';
  const cards = d.minhas.map(e => `
    <li class="dash-card minha-escala">
      <div class="dash-card-cabecalho">
        <span class="dash-card-rotulo">${esc(Agenda.formatarDataExibicao(e.dataISO))}${e.hora ? ` · ${esc(e.hora)}` : ''}</span>
        <span class="badge">${esc(e.instrumento || 'Equipe')}</span>
      </div>
      <p class="dash-proximo-titulo">${esc(tituloEscala(e.titulo || e.tipoCulto))}</p>
      <p class="minha-escala-vazio">${esc(nomeIgreja(e.igreja))}${e.herdada ? '. Ensaio do culto em que você está na escala.' : ''}</p>
      ${e.musicas.length ? `<ul class="minha-escala-musicas">${e.musicas.map(m => `
          <li><span>${esc(m.titulo)}</span>${m.tom ? ` <span class="badge">${esc(m.tom)}</span>` : ''}</li>`).join('')}</ul>`
        : e.herdada ? '' : '<p class="minha-escala-vazio">Repertório ainda não definido.</p>'}
      <button class="btn-link dash-proximo-acao" type="button" data-abrir="${esc(e.igreja)}" data-escala="${e.id}">Ver escala</button>
    </li>`).join('');
  return secao('regiao-minhas', 'Minhas escalas', 0, cards
    ? `<ul class="minhas-escalas-lista">${cards}</ul>`
    : emOrdem('Você não está em nenhuma escala nos próximos dias.'));
}

function htmlCultos(igrejas, pendentes) {
  const itens = igrejas
    .map(i => ({ ...i, faltam: i.cultos.map(c => ({ ...c, falta: faltaNoCulto(c) })).filter(c => c.falta) }))
    .filter(i => i.faltam.length)
    .sort((a, b) => a.faltam[0].dataISO.localeCompare(b.faltam[0].dataISO) || nomeIgreja(a.path).localeCompare(nomeIgreja(b.path), 'pt-BR'));
  const prontos = igrejas.reduce((n, i) => n + i.cultos.length, 0) - pendentes;
  return secao('regiao-cultos', 'Próximos 7 dias', pendentes, `
    ${itens.length ? listaCurta('cultos', itens, i => `
      <li class="gestao-item">
        <span class="chamado-item-topo"><strong>${esc(nomeIgreja(i.path))}</strong>
          <button class="btn-acao-pequeno" type="button" data-abrir="${esc(i.path)}" data-rota="escalas">Ver escalas</button></span>
        ${i.faltam.map(c => `<span class="regiao-culto"><span>${esc(Agenda.formatarDataExibicao(c.dataISO))}${c.hora ? ` · ${esc(c.hora)}` : ''}</span>
          <span class="badge acessos-badge-aviso">${c.falta}</span></span>`).join('')}
      </li>`) : ''}
    ${prontos || !itens.length ? emOrdem(!igrejas.length ? 'Nenhuma igreja usa o app ainda.' : !itens.length
      ? 'Todos os cultos dos próximos 7 dias têm escala, equipe e músicas.'
      : `${plural(prontos, 'culto já tem', 'cultos já têm')} escala, equipe e músicas.`) : ''}`);
}

function htmlIgrejas(d) {
  const ordem = [...d.igrejas].sort((a, b) => avisosDaIgreja(b).length - avisosDaIgreja(a).length || nomeIgreja(a.path).localeCompare(nomeIgreja(b.path), 'pt-BR'));
  const fora = d.totalIgrejas - d.igrejas.length;
  return secao('regiao-igrejas', 'Igrejas em uso', d.igrejas.length, `
    ${ordem.length ? listaCurta('igrejas', ordem, i => {
      const avisos = avisosDaIgreja(i);
      return `
      <li class="gestao-item">
        <span class="chamado-item-topo"><strong>${esc(nomeIgreja(i.path))}</strong>
          <span class="gestao-avisos">${avisos.length ? avisos.map(a => `<span class="badge acessos-badge-aviso">${a}</span>`).join('') : '<span class="badge acessos-badge-ok">Em dia</span>'}</span></span>
        <span class="chamado-item-meta">${i.lideres.length ? `Liderança: ${esc(i.lideres.join(', '))} · ` : ''}${plural(i.ativos, 'pessoa', 'pessoas')}${i.semPrimeiroAcesso ? ` · ${i.semPrimeiroAcesso} aguardando 1º acesso` : ''}</span>
        <span class="chamado-item-meta">Última entrada ${quando(i.ultimoAcesso)} · ${i.proximaEscala ? `próxima escala ${esc(Agenda.formatarDataExibicao(i.proximaEscala))}` : 'sem próxima escala'}</span>
        <span class="regiao-acoes"><button class="btn-acao-pequeno" type="button" data-abrir="${esc(i.path)}" data-rota="equipe">${i.lideres.length ? 'Ver equipe' : 'Cadastrar Diretor'}</button></span>
      </li>`; }) : emOrdem('Nenhuma igreja usa o app ainda.')}
    ${fora > 0 ? `<p class="campo-dica">${fora === 1 ? 'Mais 1 igreja da lista ainda não tem' : `Outras ${fora} igrejas da lista ainda não têm`} ninguém cadastrado.</p>` : ''}`);
}

function htmlFerramentas() {
  const aberta = /__/.test(Auth.usuario.path ?? '') ? nomeIgreja(Auth.usuario.path) : '';
  const b = (rota, titulo, texto) => `
    <button class="gestao-ferramenta" type="button" data-rota="${rota}"><strong>${titulo}</strong><span>${texto}</span></button>`;
  return secao('regiao-ferramentas', aberta ? `Gerenciar ${esc(aberta)}` : 'Gerenciar', 0, `
    <div class="gestao-ferramentas">
      ${b('equipe', 'Equipe', 'Cadastrar e editar pessoas')}
      ${b('escalas', 'Escalas', 'Criar, conferir e imprimir')}
      ${b('eventos', 'Eventos', 'Ensaios extras e convites')}
      ${b('acessos', 'Acessos', 'Quem entrou e histórico')}
      ${b('musicas', 'Músicas', 'Cifras e partituras')}
      ${b('suporte', 'Suporte', 'Abrir ou ver um chamado')}
    </div>`);
}

/* ─── Renderização ───────────────────────────────────────────────── */
function desenhar(tela, extras, seMudou) {
  const d = _dados;
  const conflitos = totalConflitos(d.conflitos);
  const pendentes = d.igrejas.reduce((n, i) => n + i.cultos.filter(faltaNoCulto).length, 0);
  const em = new Date(_salvoEm ?? d.servidorEm);
  const hora = em.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const html = `
    <div class="inner-page gestao">
      <header class="gestao-topo">
        <div><h1 id="titulo-dashboard" class="gestao-titulo">Painel de gestão</h1>
          <p class="campo-dica">${esc(extras.regiao)} · ${_salvoEm ? `guardado em ${em.toLocaleDateString('pt-BR')} às ${hora}` : `atualizado às ${hora}`}</p></div>
        <button class="btn-acao-pequeno" type="button" id="regiao-atualizar">Atualizar</button>
      </header>
      ${htmlResumo(d, pendentes, conflitos)}
      ${htmlMinhas(d)}
      <div class="gestao-colunas">
        <div>${htmlCultos(d.igrejas, pendentes)}${htmlConflitos(d.conflitos, conflitos)}${extras.alteracoes}</div>
        <div>${htmlIgrejas(d)}${htmlCartaoIgrejas()}</div>
      </div>
      ${htmlFerramentas()}
    </div>`;
  if (!trocarConteudo(tela, html, { seMudou })) return;
  vincular(tela, extras);
  preencherCartaoIgrejas(tela);
  extras.vincular(tela);
}

/** Abre a igreja (se ainda não for a aberta) e vai para a tela pedida. */
async function abrir(botao) {
  const { abrir: path, rota, escala } = botao.dataset;
  if (path !== Auth.usuario.path) {
    const texto = botao.textContent;
    botao.disabled = true; botao.textContent = 'Abrindo…';
    const motivo = await trocar(path, { ficar: true });
    if (motivo) {
      botao.disabled = false; botao.textContent = texto;
      window.__7tomToast?.exibir(motivo, 'erro');
      return;
    }
  }
  if (!escala) { Router.navegar(rota); return; }
  const todas = await DB.escalas.listarPorPeriodo('2000-01-01', '2999-12-31').catch(() => []);
  const local = todas.find(e => Number(e.remotoId) === Number(escala));
  if (local) Router.navegar('escala', { id: String(local.id) });
  else Router.navegar('escalas');
}

function vincular(tela, extras) {
  tela.querySelector('#regiao-atualizar').addEventListener('click', ev => {
    ev.target.disabled = true; ev.target.textContent = 'Atualizando…';
    renderizar(tela, extras, { silencioso: true, sempre: true });
  });
  irPara(tela);
  tela.querySelectorAll('[data-abrir]').forEach(b => b.addEventListener('click', () => abrir(b)));
  tela.querySelectorAll('[data-rota]:not([data-abrir])').forEach(b => b.addEventListener('click', () => Router.navegar(b.dataset.rota)));
  tela.querySelectorAll('[data-ver-tudo]').forEach(b => b.addEventListener('click', () => {
    _tudo.add(b.dataset.verTudo);
    desenhar(tela, extras, false);
  }));
}

/**
 * @param {HTMLElement} tela
 * @param {{ alteracoes: string, vincular: (tela: HTMLElement) => void }} extras  mudanças do líder da banda na igreja aberta
 * @param {{ silencioso?: boolean, sempre?: boolean }} [opcoes]  sempre = redesenha mesmo se nada mudou
 */
export async function renderizar(tela, extras, { silencioso = false, sempre = false } = {}) {
  const eu = await DB.usuarios.buscarPorCPF(Auth.usuario.cpf).catch(() => null);
  extras.regiao = textoAlcance(eu?.alcance) || REGIAO.nome;
  if (!silencioso && !comecarTela(tela, 'regiao', `
    <div class="inner-page" role="status"><span class="sr-only">Carregando painel…</span>
      <div class="dash-skeleton dash-skeleton-saudacao"></div>
      <div class="dash-skeleton dash-skeleton-card"></div>
      <div class="dash-skeleton dash-skeleton-lista"></div></div>`)) {
    // Mostra o último painel guardado enquanto o novo não chega.
    const guardada = await DB.copiaGuardada('regiao');
    _dados   = guardada?.data ?? null;
    _salvoEm = guardada?.salvoEm ?? null;
    try { if (_dados) desenhar(tela, extras, false); } catch { _dados = null; }   // cópia de uma versão antiga do app
  }
  const quem = Auth.usuario.uid;
  const { data, error, salvoEm } = await DB.comCopia('regiao', carregarPainelRegiao);
  if (Auth.usuario?.uid !== quem || document.querySelector('.modal-overlay')) return;
  if (!error) {
    _dados = data;
    _salvoEm = salvoEm ?? null;
    desenhar(tela, extras, !sempre);
    return;
  }
  if (/SESSAO_INVALIDA/.test(error.message ?? '')) return;   // o app já está voltando ao login
  const motivo = faltouRede(error) ? 'O painel precisa de internet na primeira vez.' : 'Não foi possível carregar o painel agora.';
  if (_dados) {
    if (sempre) window.__7tomToast?.exibir(motivo, 'erro');
    desenhar(tela, extras, !sempre);
    return;
  }
  tela.innerHTML = `
    <div class="inner-page"><div class="dash-erro" role="alert">
      <p>${motivo}</p>
      <button class="btn-secundario" type="button" id="regiao-tentar">Tentar de novo</button>
    </div>${htmlFerramentas()}</div>`;
  tela.querySelector('#regiao-tentar').addEventListener('click', () => renderizar(tela, extras));
  tela.querySelectorAll('[data-rota]').forEach(b => b.addEventListener('click', () => Router.navegar(b.dataset.rota)));
}
