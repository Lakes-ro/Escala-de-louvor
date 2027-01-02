/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-acessos.js
 *  Gestão de acessos em cascata (#acessos)
 *
 *  Como funciona a cascata:
 *    • O administrador (root) cadastra os líderes (Diretor/Associado)
 *      e define a igreja (path) de cada um.
 *    • Cada líder cadastra os Músicos e Convidados da sua igreja.
 *    • Quem cadastrou quem fica gravado no banco (criado_por), e a
 *      aba "Cascata" mostra essa árvore.
 *
 *  O que dá para acompanhar:
 *    • Último acesso de cada pessoa, aparelhos conectados, quem ainda
 *      não fez o primeiro acesso, contas desativadas.
 *    • Histórico: entradas, saídas, senhas erradas, bloqueios,
 *      cadastros, exclusões, mudanças de papel, senhas redefinidas.
 *
 *  Quem vê: root vê tudo; Diretor/Associado veem só a sua igreja.
 *  O CPF aparece só para Diretor e root, sempre mascarado pelo servidor.
 *  Os dados vêm da função api_acessos do banco (precisa de internet).
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { nomeIgreja as formatarPath, textoAlcance } from './igreja.js';
import { Auth }   from './auth.js';
import { comecarTela, trocarConteudo } from './desenho.js';
import { DB }     from './db.js';
import { Router } from './router.js';
import { carregarAcessos, redefinirSenhaMembro, encerrarSessoesMembro, definirAtivoMembro, excluirMembro } from './db-supabase.js';
import { nomeMusico } from './funcoes.js';
import { NOME_PAPEL, COR_PAPEL, ordemPapel, podeGerir, ehCoordenacao, cuidaDeIgrejas } from './papeis.js';

const ID_TELA = 'tela-acessos';

/** Grupos do filtro do histórico. */
const GRUPOS = Object.freeze({
  entradas:   new Set(['entrou', 'saiu', 'primeiro_acesso']),
  alertas:    new Set(['login_falhou', 'login_bloqueado', 'login_recusado']),
  alteracoes: new Set(['criou', 'excluiu', 'papel', 'desativou', 'reativou', 'redefiniu_senha', 'trocou_senha', 'mudou_local', 'editou', 'desconectou', 'copia_seguranca']),
});

const _estado = {
  aba: 'cascata',          // 'cascata' | 'historico'
  filtro: 'todos',         // 'todos' | 'entradas' | 'alertas' | 'alteracoes'
  busca: '',
  igreja: '',              // filtro por igreja (só root): path ou ''
  dados: null,             // { membros, registro, servidorEm }
  abertos: new Set(),      // uids recolhidos/expandidos na árvore
  funcoes: new Map(),      // uid → o que a pessoa toca ou canta
};

/* ═══════════════════════════════════════════════════════════════════
   ■ UTILITÁRIOS
═══════════════════════════════════════════════════════════════════ */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const normalizar = (s) => (s ?? '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');

const iniciais = (nome = '') =>
  nome.trim().split(/\s+/).slice(0, 2).map(p => p[0] ?? '').join('').toUpperCase();

const meuPapel = () => Auth.usuario?.funcao_id ?? Auth.usuario?.papel;
const ehRoot = () => meuPapel() === 'root';

function dataCurta(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function hora(iso) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

/** "agora há pouco", "há 3 h", "ontem", "há 5 dias", "12/10/2026". */
function relativo(iso) {
  if (!iso) return '';
  const ms  = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60000);
  if (min < 2)   return 'agora há pouco';
  if (min < 60)  return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24)    return `há ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1)   return 'ontem';
  if (d < 30)    return `há ${d} dias`;
  return dataCurta(iso);
}

function rotuloDia(iso) {
  const d = new Date(iso);
  const hoje  = new Date(); hoje.setHours(0, 0, 0, 0);
  const dia   = new Date(d); dia.setHours(0, 0, 0, 0);
  const diff  = Math.round((hoje - dia) / 86400000);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
}

const DIAS_7 = 7 * 86400000;

/** Mesma regra do banco: cada nível gerencia os que estão abaixo. */
function podeGerenciar(m) {
  if (m.uid === Auth.usuario?.uid) return false;
  return podeGerir(meuPapel(), m.papel);
}

/** Igrejas (paths) presentes na lista, para o filtro do administrador. */
const igrejas = (membros) => [...new Set(membros.filter(m => !ehCoordenacao(m.papel)).map(m => m.path).filter(Boolean))].sort();

function membrosFiltrados() {
  const { membros } = _estado.dados;
  if (!_estado.igreja) return membros;
  return membros.filter(m => m.path === _estado.igreja || m.path?.startsWith(_estado.igreja + '.'));
}

/* ═══════════════════════════════════════════════════════════════════
   ■ DOM
═══════════════════════════════════════════════════════════════════ */
function garantirTelaNoDom() {
  if (document.getElementById(ID_TELA)) return;
  const c = document.getElementById('container-app');
  if (!c) return;
  const s = document.createElement('section');
  s.id = ID_TELA;
  s.className = 'tela';
  s.setAttribute('data-tela', 'acessos');
  s.setAttribute('aria-hidden', 'true');
  c.appendChild(s);
}

/* ═══════════════════════════════════════════════════════════════════
   ■ NAVEGAÇÃO "USUÁRIOS | ACESSOS" (compartilhada com tela-equipe.js)
═══════════════════════════════════════════════════════════════════ */
/**
 * Cabeçalho com as duas abas da gestão de equipe.
 * @param {'equipe'|'acessos'} ativa
 * @param {string} [extra]  HTML opcional ao lado do título (ex.: contagem)
 */
export function htmlNavEquipe(ativa, extra = '') {
  const aba = (rota, rotulo) => `
    <button class="acessos-aba ${ativa === rota ? 'acessos-aba-ativa' : ''}" type="button"
      data-ir-rota="${rota}" ${ativa === rota ? 'aria-current="page"' : ''}>${rotulo}</button>`;
  return `
    <div class="acessos-cabecalho">
      <h1 class="dash-secao-titulo">Equipe ${extra}</h1>
      <nav class="acessos-abas" aria-label="Gestão da equipe">
        ${aba('equipe', 'Usuários')}${cuidaDeIgrejas(meuPapel()) ? aba('igrejas', 'Igrejas') : ''}${aba('acessos', 'Acessos')}${aba('suporte', ehRoot() ? 'Chamados' : 'Suporte')}
      </nav>
    </div>`;
}

export function vincularNavEquipe(raiz) {
  raiz.querySelectorAll('[data-ir-rota]').forEach(btn => btn.addEventListener('click', () => {
    if (!btn.hasAttribute('aria-current')) Router.navegar(btn.dataset.irRota);
  }));
}

/* ═══════════════════════════════════════════════════════════════════
   ■ RESUMO
═══════════════════════════════════════════════════════════════════ */
function htmlResumo(membros) {
  const agora = Date.now();
  const ativos      = membros.filter(m => m.ativo !== false);
  const recentes    = ativos.filter(m => m.ultimoAcesso && agora - new Date(m.ultimoAcesso) < DIAS_7);
  const pendentes   = ativos.filter(m => m.senhaProvisoria);
  const semAcesso   = ativos.filter(m => !m.ultimoAcesso && !m.senhaProvisoria);
  const inativos    = membros.length - ativos.length;

  const card = (valor, rotulo, mod = '') => `
    <div class="acessos-resumo-card ${mod}">
      <span class="acessos-resumo-valor">${valor}</span>
      <span class="acessos-resumo-rotulo">${rotulo}</span>
    </div>`;

  return `
    <div class="acessos-resumo" role="list">
      ${card(ativos.length, 'Contas ativas')}
      ${card(recentes.length, 'Entraram nos últimos 7 dias', 'acessos-resumo-ok')}
      ${card(pendentes.length, 'Aguardando 1º acesso', pendentes.length ? 'acessos-resumo-aviso' : '')}
      ${card(semAcesso.length, 'Sem entrada registrada')}
      ${card(inativos, 'Desativadas', inativos ? 'acessos-resumo-off' : '')}
    </div>`;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ CASCATA (árvore de quem cadastrou quem)
═══════════════════════════════════════════════════════════════════ */
function montarArvore(membros) {
  const porUid = new Map(membros.map(m => [m.uid, { ...m, filhos: [] }]));
  const raizes = [];
  for (const no of porUid.values()) {
    const pai = no.criadoPor && no.criadoPor !== no.uid ? porUid.get(no.criadoPor) : null;
    (pai ? pai.filhos : raizes).push(no);
  }
  const ordenar = (lista) => {
    lista.sort((a, b) =>
      ordemPapel(a.papel) - ordemPapel(b.papel) || a.nome.localeCompare(b.nome, 'pt-BR'));
    lista.forEach(n => ordenar(n.filhos));
    return lista;
  };
  return ordenar(raizes);
}

const contarDescendentes = (no) => no.filhos.reduce((t, f) => t + 1 + contarDescendentes(f), 0);

function correspondeBusca(no, termo) {
  if (!termo) return true;
  if (normalizar(no.nome).includes(termo)) return true;
  return no.filhos.some(f => correspondeBusca(f, termo));
}

function htmlNo(no, termo) {
  if (!correspondeBusca(no, termo)) return '';
  const total   = contarDescendentes(no);
  const aberto  = termo || !_estado.abertos.has(`fechado:${no.uid}`);
  const euMesmo = no.uid === Auth.usuario?.uid;

  const status = [];
  if (no.ativo === false)       status.push('<span class="badge acessos-badge-off">Desativada</span>');
  else if (no.senhaProvisoria)  status.push('<span class="badge acessos-badge-aviso">Aguardando 1º acesso</span>');
  if (no.sessoes > 0 && no.ativo !== false) {
    status.push(`<span class="badge acessos-badge-ok">${no.sessoes} ${no.sessoes === 1 ? 'aparelho conectado' : 'aparelhos conectados'}</span>`);
  }

  const ultimo = no.ultimoAcesso
    ? `Último acesso ${relativo(no.ultimoAcesso)}`
    : 'Nenhuma entrada registrada';

  const meta = [
    ultimo,
    no.criadoEm ? `cadastro em ${dataCurta(no.criadoEm)}` : '',
    no.cpfMascarado ? `CPF ${esc(no.cpfMascarado)}` : '',
  ].filter(Boolean).join(' · ');

  const onde  = ehCoordenacao(no.papel) ? textoAlcance(no.alcance) : no.path ? formatarPath(no.path) : '';
  const local = onde ? `<span class="acessos-no-local">${esc(onde)}</span>` : '';

  const linha = `
    <div class="acessos-no-linha ${no.ativo === false ? 'acessos-no-inativo' : ''}">
      ${total ? `
        <button class="acessos-no-toggle" type="button" data-alternar="${esc(no.uid)}"
          aria-expanded="${aberto}" aria-label="${aberto ? 'Recolher' : 'Expandir'} pessoas cadastradas por ${esc(no.nome)}">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>
        </button>` : '<span class="acessos-no-toggle-vazio" aria-hidden="true"></span>'}
      <span class="membro-avatar" aria-hidden="true">${esc(iniciais(no.nome))}</span>
      <div class="acessos-no-info">
        <span class="acessos-no-nome">${esc(no.nome)}${euMesmo ? ' <span class="acessos-voce">(você)</span>' : ''}</span>
        <span class="acessos-no-meta">${meta}</span>
        ${local}
        <div class="membro-card-badges">
          <span class="badge ${COR_PAPEL[no.papel] ?? ''}">${no.papel === 'musico' ? nomeMusico(_estado.funcoes.get(no.uid)) : NOME_PAPEL[no.papel] ?? esc(no.papel)}</span>
          ${status.join('')}
          ${no.contaDupla ? '<span class="badge acessos-badge-aviso" title="Este CPF tem duas contas">2 contas neste CPF</span>' : ''}
          ${total ? `<span class="badge">${total} ${total === 1 ? 'cadastrado' : 'cadastrados'}</span>` : ''}
        </div>
        ${podeGerenciar(no) ? `
        <div class="acessos-no-acoes">
          <button class="btn-acao-pequeno" type="button" data-acao="editar" data-uid="${esc(no.uid)}">Editar</button>
          <button class="btn-acao-pequeno" type="button" data-acao="senha" data-uid="${esc(no.uid)}">Nova senha</button>
          <button class="btn-acao-pequeno" type="button" data-acao="desconectar" data-uid="${esc(no.uid)}">Desconectar</button>
          <button class="btn-acao-pequeno" type="button" data-acao="${no.ativo === false ? 'reativar' : 'desativar'}" data-uid="${esc(no.uid)}">${no.ativo === false ? 'Reativar' : 'Desativar'}</button>
          <button class="btn-acao-pequeno btn-acao-perigoso" type="button" data-acao="excluir" data-uid="${esc(no.uid)}">Excluir</button>
        </div>` : ''}
      </div>
    </div>`;

  const filhos = total && aberto
    ? `<ul class="acessos-arvore-filhos" role="group">${no.filhos.map(f => htmlNo(f, termo)).join('')}</ul>`
    : '';

  return `<li class="acessos-no" role="treeitem" aria-expanded="${total ? aberto : 'false'}">${linha}${filhos}</li>`;
}

function htmlCascata(membros) {
  const termo = normalizar(_estado.busca);
  const raizes = montarArvore(membros);
  const corpo = raizes.map(n => htmlNo(n, termo)).join('');
  if (!corpo) return '<p class="escala-vazio">Ninguém encontrado.</p>';

  const semOrigem = ehRoot() && raizes.some(r => !r.criadoPor && r.papel !== 'root');
  return `
    <ul class="acessos-arvore" role="tree" aria-label="Quem cadastrou quem">${corpo}</ul>
    ${semOrigem ? `<p class="campo-dica acessos-dica">Pessoas no primeiro nível sem um líder acima foram cadastradas antes de o sistema começar a registrar quem cadastra quem.</p>` : ''}`;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ HISTÓRICO
═══════════════════════════════════════════════════════════════════ */
const papelTexto = (p) => NOME_PAPEL[p] ?? p;

function descreverEvento(r) {
  const ator = `<strong>${esc(r.atorNome ?? (r.atorUid ? 'Conta removida' : 'Sistema'))}</strong>`;
  const alvo = `<strong>${esc(r.alvoNome || 'Conta removida')}</strong>`;
  const detalhePapel = () => {
    const [de, para] = String(r.detalhe ?? '').split(' → ');
    return para ? `${papelTexto(de)} → ${papelTexto(para)}` : '';
  };
  switch (r.acao) {
    case 'entrou':          return { tipo: 'ok',     texto: `${alvo} entrou no app` };
    case 'saiu':            return { tipo: 'neutro', texto: `${alvo} saiu do app` };
    case 'primeiro_acesso': return { tipo: 'ok',     texto: `${alvo} concluiu o primeiro acesso e criou a própria senha` };
    case 'trocou_senha':    return { tipo: 'neutro', texto: `${alvo} trocou a própria senha` };
    case 'login_falhou':    return { tipo: 'alerta', texto: `Senha errada ao tentar entrar na conta de ${alvo}` };
    case 'login_bloqueado': return { tipo: 'alerta', texto: `Conta de ${alvo} bloqueada por 15 minutos (muitas tentativas)` };
    case 'login_recusado':  return { tipo: 'alerta', texto: `${alvo} tentou entrar, mas a conta está desativada` };
    case 'criou': {
      const papel = String(r.detalhe ?? '').replace('Papel: ', '');
      return { tipo: 'acao', texto: `${ator} cadastrou ${alvo} como ${esc(papelTexto(papel))}` };
    }
    case 'excluiu':         return { tipo: 'alerta', texto: `${ator} excluiu a conta de ${alvo}` };
    case 'papel':           return { tipo: 'acao',   texto: `${ator} mudou o papel de ${alvo}`, extra: detalhePapel() };
    case 'desativou':       return { tipo: 'alerta', texto: `${ator} desativou a conta de ${alvo}` };
    case 'reativou':        return { tipo: 'acao',   texto: `${ator} reativou a conta de ${alvo}` };
    case 'redefiniu_senha': return { tipo: 'acao',   texto: `${ator} gerou uma nova senha provisória para ${alvo}` };
    case 'mudou_local':     return { tipo: 'acao',   texto: `${ator} mudou a igreja de ${alvo}`,
                                     extra: ehRoot() ? String(r.detalhe ?? '').split(' → ').map(formatarPath).join('  ⟶  ') : '' };
    case 'editou':          return { tipo: 'acao',   texto: `${ator} editou os dados de ${alvo}`, extra: r.detalhe ?? '' };
    case 'copia_seguranca': return { tipo: 'neutro', texto: `${alvo} baixou uma cópia de segurança` };
    case 'desconectou':     return { tipo: 'alerta', texto: `${ator} desconectou os aparelhos de ${alvo}`, extra: r.detalhe ?? '' };
    default:                return { tipo: 'neutro', texto: `${esc(r.acao)} — ${alvo}` };
  }
}

function filtrarRegistro(registro) {
  const termo = normalizar(_estado.busca);
  const grupo = GRUPOS[_estado.filtro];
  const daIgreja = _estado.igreja ? new Set(membrosFiltrados().map(m => m.uid)) : null;
  return registro.filter(r =>
    (!grupo || grupo.has(r.acao)) &&
    (!daIgreja || daIgreja.has(r.alvoUid)) &&
    (!termo || normalizar(r.alvoNome).includes(termo) || normalizar(r.atorNome).includes(termo)));
}

function htmlHistorico(registro) {
  const filtros = [
    ['todos', 'Tudo'], ['entradas', 'Entradas'], ['alertas', 'Alertas'], ['alteracoes', 'Alterações'],
  ].map(([v, l]) => `
    <button class="filtro-btn ${_estado.filtro === v ? 'filtro-btn-ativo' : ''}" type="button"
      data-filtro="${v}" aria-pressed="${_estado.filtro === v}">${l}</button>`).join('');

  const itens = filtrarRegistro(registro);
  let corpo = '';
  if (!registro.length) {
    corpo = '<p class="escala-vazio">Nenhum acesso registrado ainda. As próximas entradas e alterações vão aparecer aqui.</p>';
  } else if (!itens.length) {
    corpo = '<p class="escala-vazio">Nada encontrado com esse filtro.</p>';
  } else {
    let diaAtual = '';
    const partes = [];
    for (const r of itens) {
      const dia = rotuloDia(r.em);
      if (dia !== diaAtual) {
        if (diaAtual) partes.push('</ul>');
        partes.push(`<h3 class="acessos-dia">${esc(dia)}</h3><ul class="acessos-registro" role="list">`);
        diaAtual = dia;
      }
      const d = descreverEvento(r);
      partes.push(`
        <li class="acessos-evento acessos-evento-${d.tipo}">
          <span class="acessos-evento-ponto" aria-hidden="true"></span>
          <div class="acessos-evento-corpo">
            <span class="acessos-evento-texto">${d.texto}</span>
            ${d.extra ? `<span class="acessos-evento-extra">${esc(d.extra)}</span>` : ''}
          </div>
          <time class="acessos-evento-hora" datetime="${esc(r.em)}">${hora(r.em)}</time>
        </li>`);
    }
    partes.push('</ul>');
    corpo = partes.join('');
  }

  return `
    <div class="filtro-grupo acessos-filtros" role="group" aria-label="Filtrar histórico">${filtros}</div>
    ${corpo}
    ${registro.length >= 300 ? '<p class="campo-dica acessos-dica">Mostrando os 300 registros mais recentes.</p>' : ''}`;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ RENDERIZAÇÃO
═══════════════════════════════════════════════════════════════════ */
function htmlConteudo() {
  return _estado.aba === 'cascata' ? htmlCascata(membrosFiltrados()) : htmlHistorico(_estado.dados.registro);
}

function htmlFiltroIgreja() {
  if (!ehRoot()) return '';
  const lista = igrejas(_estado.dados.membros);
  if (lista.length < 2) return '';
  return `
    <label class="campo-label" for="acessos-igreja">Igreja</label>
    <select id="acessos-igreja" class="cifra-tom-select acessos-igreja">
      <option value="">Todas as igrejas</option>
      ${lista.map(p => `<option value="${esc(p)}" ${p === _estado.igreja ? 'selected' : ''}>${esc(formatarPath(p))}</option>`).join('')}
    </select>`;
}

function atualizarTudo() {
  const resumo = document.getElementById('acessos-resumo');
  if (resumo) resumo.innerHTML = htmlResumo(membrosFiltrados());
  atualizarConteudo();
}

function atualizarConteudo() {
  const el = document.getElementById('acessos-conteudo');
  if (el) el.innerHTML = htmlConteudo();
}

let _vez = 0;

async function renderizar() {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;
  const vez = ++_vez;

  if (!Auth.podeGerenciar()) {
    Router.navegar('dashboard', {}, true);
    return;
  }

  const jaTinha = comecarTela(tela, 'acessos', `<div class="inner-page">
    <div class="dash-skeleton" style="height:52px"></div>
    <div class="dash-skeleton" style="height:120px"></div>
    <div class="dash-skeleton" style="height:320px"></div>
  </div>`);

  // api_acessos não traz o que cada um toca ou canta: vem do cadastro deste aparelho.
  const [guardada, equipe] = await Promise.all([DB.copiaGuardada('acessos'), DB.usuarios.listarPorPapel('musico').catch(() => [])]);
  _estado.funcoes = new Map(equipe.map(u => [u.uid, u.instrumentos]));

  // Mostra a última resposta guardada enquanto a nova não chega.
  let mostrando = jaTinha;
  if (!jaTinha && guardada) {
    try { desenhar(tela, { ...guardada, salvoEm: null }); mostrando = true; } catch { /* cópia de versão antiga do app: espera a nova */ }
  }

  const r = await DB.comCopia('acessos', () => carregarAcessos(300));
  if (vez !== _vez || Router.rotaAtual !== 'acessos') return;
  if (mostrando && !r.error && !r.salvoEm && !tela.querySelector('#acessos-guardado')) {
    // Só o conteúdo muda: filtro e busca ficam como a pessoa deixou.
    _estado.dados = { membros: r.data?.membros ?? [], registro: r.data?.registro ?? [] };
    atualizarTudo();
    return;
  }
  // Não troca a tela debaixo de uma janela aberta ou de quem está digitando.
  if (mostrando && (tela.querySelector('.modal-overlay') || tela.contains(document.activeElement) && document.activeElement.tagName === 'INPUT')) return;
  desenhar(tela, r);
}

function desenhar(tela, r) {

  if (r.error) {
    const msg = /api_acessos|function|404|PGRST202/i.test(r.error.message ?? '') ? 'O banco de dados ainda não tem o registro de acessos ativado.'
      : !navigator.onLine ? 'Sem internet. O painel de acessos precisa de conexão para mostrar dados atualizados.'
      : 'Não foi possível carregar os acessos agora. Tente de novo em instantes.';
    tela.innerHTML = `<div class="inner-page">
      ${htmlNavEquipe('acessos')}
      <p class="dash-erro">${esc(msg)}</p>
      <button class="btn-secundario" type="button" id="btn-acessos-tentar">Tentar de novo</button>
    </div>`;
    tela.querySelector('#btn-acessos-tentar')?.addEventListener('click', renderizar);
    vincularNavEquipe(tela);
    return;
  }

  _estado.dados = {
    membros:  r.data?.membros ?? [],
    registro: r.data?.registro ?? [],
  };

  const regraCascata = ehRoot()
    ? 'Como administrador você vê e controla todas as igrejas. Você cadastra o Departamental, o Coordenador, o Diretor e o Associado e escolhe as igrejas de cada um. Cada nível cuida dos que estão abaixo dele.'
    : ehCoordenacao(meuPapel()) ? 'Você cadastra e gerencia quem está abaixo de você nesta igreja, inclusive o Diretor e o Associado. Para ver outra igreja, troque no alto da tela.'
    : 'Você cadastra e gerencia os instrumentistas, vocais e convidados da sua igreja. Para novos líderes ou mudanças de líder, abra um chamado na aba Suporte.';

  trocarConteudo(tela, `
    <div class="inner-page acessos-inner">
      ${htmlNavEquipe('acessos')}
      <p class="campo-dica acessos-regra">${regraCascata}</p>
      ${r.salvoEm ? `<p class="campo-dica" role="status" id="acessos-guardado">Sem internet: mostrando o que foi guardado em ${new Date(r.salvoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Para mudar contas e senhas é preciso conexão.</p>` : ''}

      ${htmlFiltroIgreja()}
      <div id="acessos-resumo">${htmlResumo(membrosFiltrados())}</div>

      <div class="filtro-grupo acessos-visoes" role="tablist" aria-label="Visões de acesso">
        <button class="filtro-btn ${_estado.aba === 'cascata' ? 'filtro-btn-ativo' : ''}" role="tab"
          type="button" data-aba="cascata" aria-selected="${_estado.aba === 'cascata'}">Cascata</button>
        <button class="filtro-btn ${_estado.aba === 'historico' ? 'filtro-btn-ativo' : ''}" role="tab"
          type="button" data-aba="historico" aria-selected="${_estado.aba === 'historico'}">Histórico</button>
      </div>

      <div class="campo-input-wrapper acessos-busca">
        <input id="input-busca-acessos" class="campo-input" type="search"
          placeholder="Buscar por nome…" value="${esc(_estado.busca)}"
          aria-label="Buscar por nome" autocomplete="off" />
      </div>

      <div id="acessos-conteudo" role="tabpanel">${htmlConteudo()}</div>
    </div>`);

  vincularEventos(tela);
}

function vincularEventos(tela) {
  vincularNavEquipe(tela);

  tela.querySelectorAll('[data-aba]').forEach(btn => btn.addEventListener('click', () => {
    _estado.aba = btn.dataset.aba;
    tela.querySelectorAll('[data-aba]').forEach(b => {
      const ativa = b === btn;
      b.classList.toggle('filtro-btn-ativo', ativa);
      b.setAttribute('aria-selected', String(ativa));
    });
    atualizarConteudo();
  }));

  tela.querySelector('#acessos-igreja')?.addEventListener('change', ev => {
    _estado.igreja = ev.target.value;
    atualizarTudo();
  });

  let timer;
  tela.querySelector('#input-busca-acessos')?.addEventListener('input', ev => {
    clearTimeout(timer);
    timer = setTimeout(() => { _estado.busca = ev.target.value; atualizarConteudo(); }, 220);
  });

  // Delegação: filtros do histórico e expandir/recolher a árvore.
  tela.querySelector('#acessos-conteudo')?.addEventListener('click', ev => {
    const filtro = ev.target.closest('[data-filtro]');
    if (filtro) { _estado.filtro = filtro.dataset.filtro; atualizarConteudo(); return; }
    const acao = ev.target.closest('[data-acao]');
    if (acao) {
      const membro = _estado.dados.membros.find(m => m.uid === acao.dataset.uid);
      if (!membro) return;
      if (acao.dataset.acao === 'editar') Router.navegar('equipe', { busca: membro.nome });
      else abrirModalAcao(tela, acao.dataset.acao, membro);
      return;
    }
    const alternar = ev.target.closest('[data-alternar]');
    if (alternar) {
      const chave = `fechado:${alternar.dataset.alternar}`;
      if (_estado.abertos.has(chave)) _estado.abertos.delete(chave); else _estado.abertos.add(chave);
      atualizarConteudo();
    }
  });
}

/* ═══════════════════════════════════════════════════════════════════
   ■ AÇÕES DO ADMINISTRADOR / LÍDER (nova senha, desconectar)
═══════════════════════════════════════════════════════════════════ */
const ACOES = {
  senha: {
    titulo: 'Gerar nova senha',
    texto: (m) => `Uma senha provisória nova será criada para <strong>${esc(m.nome)}</strong>. A senha atual deixa de funcionar, os aparelhos dela são desconectados e no próximo acesso ela cria uma senha própria.`,
    botao: 'Gerar nova senha',
    executar: (m, senha) => redefinirSenhaMembro(m.uid, senha),
    sucesso: (m, d) => `Nova senha provisória de ${esc(m.nome)}: <strong class="acessos-senha">${esc(d.senhaTemporaria)}</strong><br>Passe para a pessoa pessoalmente ou por mensagem privada.`,
  },
  desconectar: {
    titulo: 'Desconectar aparelhos',
    texto: (m) => `Todos os aparelhos conectados na conta de <strong>${esc(m.nome)}</strong> serão desconectados. A pessoa continua com a mesma senha e pode entrar de novo.`,
    botao: 'Desconectar',
    executar: (m, senha) => encerrarSessoesMembro(m.uid, senha),
    sucesso: (m, d) => `${esc(m.nome)} foi desconectada de ${d.aparelhos ?? 0} aparelho(s).`,
  },
  desativar: {
    titulo: 'Desativar conta',
    texto: (m) => `<strong>${esc(m.nome)}</strong> não vai conseguir entrar até você reativar a conta. Os aparelhos dela são desconectados agora. Escalas e histórico ficam guardados.`,
    botao: 'Desativar',
    executar: (m, senha) => definirAtivoMembro(m.uid, false, senha),
    sucesso: (m) => `A conta de ${esc(m.nome)} foi desativada.`,
  },
  reativar: {
    titulo: 'Reativar conta',
    texto: (m) => `<strong>${esc(m.nome)}</strong> volta a poder entrar com a senha que já tinha.`,
    botao: 'Reativar',
    executar: (m, senha) => definirAtivoMembro(m.uid, true, senha),
    sucesso: (m) => `A conta de ${esc(m.nome)} foi reativada.`,
  },
  excluir: {
    titulo: 'Excluir conta',
    texto: (m) => `Tem certeza que deseja excluir <strong>${esc(m.nome)}</strong>? É permanente: a conta some junto com as escalas e respostas de eventos dela. Para só bloquear o acesso, use Desativar.`,
    botao: 'Excluir definitivamente',
    perigoso: true,
    executar: (m, senha) => excluirMembro(m.uid, senha),
    sucesso: (m) => `A conta de ${esc(m.nome)} foi excluída.`,
  },
};

/** Junta os formatos de erro das chamadas ({error}, {data:{erro}}, {data:[{ok:false}]}). */
function erroDe(r) {
  if (r?.error) return r.error.message || 'Erro ao falar com o servidor.';
  if (r?.data?.erro) return r.data.erro;
  if (Array.isArray(r?.data) && r.data[0]?.ok === false) return r.data[0].mensagem || 'Não foi possível concluir.';
  return '';
}

function abrirModalAcao(tela, tipo, membro) {
  const cfg = ACOES[tipo];
  if (!cfg) return;
  document.getElementById('modal-acesso-acao')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-acesso-acao" role="dialog" aria-modal="true" aria-labelledby="maa-titulo">
      <div class="modal-caixa" style="max-width:420px">
        <div class="modal-cabecalho">
          <h2 id="maa-titulo">${cfg.titulo}</h2>
          <button class="btn-icone" type="button" data-fechar aria-label="Fechar">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div id="maa-corpo">
          <p class="acessos-modal-texto">${cfg.texto(membro)}</p>
          <form id="maa-form" novalidate>
            <div class="campo-grupo">
              <label class="campo-label" for="maa-senha">Confirme sua senha *</label>
              <input id="maa-senha" class="campo-input" type="password" required
                autocomplete="current-password" placeholder="Sua própria senha de acesso" />
            </div>
            <p id="maa-erro" class="campo-erro" hidden role="alert"></p>
            <div class="modal-rodape">
              <button type="button" class="btn-secundario" data-fechar>Cancelar</button>
              <button type="submit" class="btn-primario" id="maa-ok" ${cfg.perigoso ? 'style="background-color:var(--cor-erro)"' : ''}>${cfg.botao}</button>
            </div>
          </form>
        </div>
      </div>
    </div>`);

  const modal = document.getElementById('modal-acesso-acao');
  let mudou = false;
  const fechar = () => { modal.remove(); if (mudou) renderizar(); };
  modal.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', fechar));
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  modal.querySelector('#maa-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const senha = modal.querySelector('#maa-senha').value;
    const erro  = modal.querySelector('#maa-erro');
    const btn   = modal.querySelector('#maa-ok');
    erro.hidden = true;
    if (!senha.trim()) { erro.textContent = 'Digite sua senha.'; erro.hidden = false; return; }

    btn.disabled = true; btn.textContent = 'Aguarde…';
    const r = await cfg.executar(membro, senha);
    const msg = erroDe(r);
    if (msg) {
      erro.textContent = /fetch|network/i.test(msg) ? 'Sem internet. Isto precisa de conexão, porque sua senha é conferida no servidor.' : msg;
      erro.hidden = false;
      btn.disabled = false; btn.textContent = cfg.botao;
      return;
    }
    mudou = true;
    modal.querySelector('#maa-corpo').innerHTML = `
      <p class="acessos-modal-texto">${cfg.sucesso(membro, (Array.isArray(r.data) ? r.data[0] : r.data) ?? {})}</p>
      <div class="modal-rodape"><button type="button" class="btn-primario" data-fechar>Fechar</button></div>`;
    modal.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', fechar));
  });

  requestAnimationFrame(() => modal.querySelector('#maa-senha')?.focus());
}

function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', ev => {
    if (ev.detail.rota === 'acessos') renderizar();
  });
}

export const TelaAcessos = { init, renderizar };
