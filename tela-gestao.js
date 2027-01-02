/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-gestao.js
 *  Painel de gestão: a tela inicial do administrador (root)
 *
 *  O administrador é o suporte do sistema, não toca nem é escalado. Em vez
 *  de "Minhas escalas", ele vê:
 *    1. números do que precisa de atenção;
 *    2. chamados em aberto, com o que falhou para quem abriu;
 *    3. partes do sistema com falha: onde, o quê, com quem e em qual aparelho;
 *    4. conflitos de escala em todas as igrejas;
 *    5. entradas com problema (senha errada, conta bloqueada);
 *    6. a situação de cada igreja;
 *    7. músicas não achadas no Cifra Club ou no Letras (painel-links.js);
 *    8. ferramentas (cadastro, acessos, cópia de segurança).
 *  Dados: api_painel_gestao (só root; precisa de internet). As falhas são
 *  registradas por falhas.js. tela-dashboard.js desenha esta tela na
 *  seção dela quando quem entrou é o administrador.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { Agenda } from './agenda.js';
import { Router } from './router.js';
import { esc } from './seguranca.js';
import { comecarTela } from './desenho.js';
import { nomeIgreja } from './igreja.js';
import { PARTES } from './falhas.js';
import { carregarPainelGestao } from './db-supabase.js';
import { DB } from './db.js';
import { abrirCopiaSeguranca } from './copia-seguranca.js';
import { htmlCartaoIgrejas, preencherCartaoIgrejas } from './cartao-igrejas.js';
import { htmlSecaoLinks, preencherLinks } from './painel-links.js';

export const DIA_MS = 86400000;
const TIPO = Object.freeze({
  erro:   { rotulo: 'Erro do servidor',  cls: 'acessos-badge-off' },
  tela:   { rotulo: 'Erro na tela',      cls: 'acessos-badge-off' },
  recusa: { rotulo: 'Recusado por regra', cls: 'acessos-badge-aviso' },
});
const ENTRADA = Object.freeze({
  login_falhou: 'Senha incorreta', login_bloqueado: 'Bloqueio por muitas tentativas', login_recusado: 'Conta desativada tentou entrar',
});

let _dados = null;
let _salvoEm = null;   // preenchido quando o painel veio da cópia guardada no aparelho
const _abertas = new Set();   // partes do sistema que estão abertas na tela

/* ─── Utilitários ────────────────────────────────────────────────── */
export const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const igreja = (path) => esc(nomeIgreja(path) || 'Sem igreja');
const dia    = (iso) => esc(Agenda.formatarDataExibicao(iso));
// Escala sem título próprio vem com o código do culto (ex.: sabado-manha).
export const tituloEscala = (t) => (/^(sabado-manha|domingo-noite|quarta-noite|ensaio-sexta|ensaio-extra|evento-especial|semanal-\d+)$/.test(t) ? Agenda.rotuloCulto(t) : t);
const soma   = (lista) => lista.reduce((t, f) => t + Number(f.vezes), 0);

export function quando(iso) {
  if (!iso) return 'nunca';
  const min = Math.floor((Date.now() - new Date(iso)) / 60000);
  if (min < 2)     return 'agora há pouco';
  if (min < 60)    return `há ${min} min`;
  if (min < 1440)  return `há ${Math.floor(min / 60)} h`;
  if (min < 2880)  return 'há 1 dia';
  if (min < 43200) return `há ${Math.floor(min / 1440)} dias`;
  return new Date(iso).toLocaleDateString('pt-BR');
}

export const secao = (id, titulo, total, corpo) => `
  <section class="dash-secao gestao-secao" id="${id}" aria-labelledby="${id}-titulo">
    <h2 class="dash-secao-titulo" id="${id}-titulo">${titulo}${total ? ` <span class="escala-secao-contagem">${total}</span>` : ''}</h2>
    ${corpo}
  </section>`;
export const emOrdem = (texto) => `<p class="gestao-ok">${texto}</p>`;

/* ─── Seções ─────────────────────────────────────────────────────── */
function htmlResumo(d, totalConflitos) {
  const erros = soma(d.falhas.filter(f => f.tipo !== 'recusa'));
  const card = (alvo, valor, rotulo, ruim) => `
    <button class="acessos-resumo-card gestao-card ${valor && ruim ? `acessos-resumo-${ruim}` : ''}" type="button" data-ir="${alvo}">
      <span class="acessos-resumo-valor">${valor}</span>
      <span class="acessos-resumo-rotulo">${rotulo}</span>
    </button>`;
  return `
    <div class="acessos-resumo gestao-resumo">
      ${card('gestao-chamados', d.chamados.length, d.chamados.length === 1 ? 'Chamado em aberto' : 'Chamados em aberto', 'aviso')}
      ${card('gestao-partes', erros, erros === 1 ? 'Erro no app' : 'Erros no app', 'off')}
      ${card('gestao-conflitos', totalConflitos, totalConflitos === 1 ? 'Conflito de escala' : 'Conflitos de escala', 'aviso')}
      ${card('gestao-entradas', d.entradas.length, d.entradas.length === 1 ? 'Problema de entrada' : 'Problemas de entrada', 'aviso')}
    </div>`;
}

function htmlChamados(lista) {
  const corpo = lista.length
    ? `<ul class="chamados-lista" role="list">${lista.slice(0, 6).map(c => `
        <li><button class="chamado-item" type="button" data-chamado="${c.id}">
          <span class="chamado-item-topo">
            <strong class="chamado-item-assunto">#${c.id} · ${esc(c.assunto)}</strong>
            <span class="badge ${c.aguardando ? 'acessos-badge-aviso' : 'badge-ensaio'}">${c.aguardando ? 'Aguardando você' : 'Respondido'}</span>
          </span>
          <span class="chamado-item-meta">${esc(c.autorNome)} · ${igreja(c.igreja)} · ${quando(c.atualizadoEm)}</span>
          ${c.falhas.length ? `<span class="chamado-item-meta gestao-pista">Falhou para esta pessoa: ${c.falhas
            .map(f => `${esc(PARTES[f.parte] ?? f.parte)} (${f.vezes}×)`).join(', ')}</span>` : ''}
        </button></li>`).join('')}</ul>
      ${lista.length > 6 ? `<button class="btn-link" type="button" data-rota="suporte">Ver todos os ${lista.length}</button>` : ''}`
    : emOrdem('Nenhum chamado em aberto.');
  return secao('gestao-chamados', 'Chamados', lista.length, corpo);
}

function htmlFalha(f) {
  const t = TIPO[f.tipo];
  const ref = [f.operacao, f.codigo && `código ${f.codigo}`].filter(Boolean).join(' · ');
  return `
    <li class="gestao-falha">
      <span><span class="badge ${t.cls}">${t.rotulo}</span> <span class="chamado-item-meta">${plural(Number(f.vezes), 'vez', 'vezes')} · última ${quando(f.ultimaEm)}</span></span>
      <span class="gestao-falha-msg">${esc(f.mensagem)}</span>
      ${ref ? `<code class="gestao-falha-ref">${esc(ref)}</code>` : ''}
      <ul class="gestao-falha-pessoas">${f.pessoas.slice(0, 5).map(p => `
        <li>${esc(p.nome)} · ${igreja(p.igreja)}${p.aparelho ? ` · ${esc(p.aparelho)}` : ''}${p.versao ? ` · ${esc(p.versao)}` : ''}</li>`).join('')}
        ${f.pessoas.length > 5 ? `<li>e mais ${f.pessoas.length - 5}</li>` : ''}</ul>
      <span class="gestao-falha-acoes">
        <button class="btn-acao-pequeno" type="button" data-copiar="${f.ids[0]}">Copiar detalhes</button>
        <button class="btn-acao-pequeno" type="button" data-resolver="${f.ids[0]}">Marcar como resolvido</button>
      </span>
    </li>`;
}

function htmlPartes(d) {
  const grupos = new Map();
  d.falhas.forEach(f => grupos.set(f.parte, [...(grupos.get(f.parte) ?? []), f]));
  const ehErro = (lista) => lista.some(f => f.tipo !== 'recusa');
  const com = [...grupos].sort((a, b) => ehErro(b[1]) - ehErro(a[1]) || soma(b[1]) - soma(a[1]));
  const sem = Object.keys(PARTES).filter(p => p !== 'outra' && !grupos.has(p)).map(p => PARTES[p]);

  const linhas = com.map(([parte, lista]) => {
    const pessoas = new Set(lista.flatMap(f => f.pessoas.map(p => p.nome + p.igreja))).size;
    return `
      <details class="gestao-parte" data-parte="${esc(parte)}" ${_abertas.has(parte) ? 'open' : ''}>
        <summary>
          <span class="gestao-parte-nome"><strong>${esc(PARTES[parte] ?? parte)}</strong>
            <span class="chamado-item-meta">${plural(soma(lista), 'falha', 'falhas')} · ${plural(pessoas, 'pessoa', 'pessoas')} · última ${quando(lista[0].ultimaEm)}</span></span>
          <span class="badge ${ehErro(lista) ? 'acessos-badge-off' : 'acessos-badge-aviso'}">${ehErro(lista) ? 'Com erro' : 'Só recusas'}</span>
        </summary>
        <ul class="gestao-falhas">${lista.map(htmlFalha).join('')}</ul>
      </details>`;
  }).join('');

  const desde = new Date(Math.max(new Date(d.falhasDesde), Date.now() - 30 * DIA_MS)).toLocaleDateString('pt-BR');
  return secao('gestao-partes', 'Partes do sistema', 0, `
    ${linhas ? `<div class="gestao-caixa">${linhas}</div>` : ''}
    ${emOrdem(`${com.length ? `Sem falhas: ${esc(sem.join(', '))}.` : 'Nenhuma falha registrada em nenhuma parte.'}`)}
    <p class="campo-dica">Falhas registradas desde ${desde}. Falta de internet e senha errada não contam.</p>`);
}

export const totalConflitos = (c) => c.duplas.length + c.naoPodem.length + c.desativados.length;

export function htmlConflitos(c, total) {
  const item = (titulo, badge, linhas) => `
    <li class="gestao-item">
      <span class="chamado-item-topo"><strong>${titulo}</strong><span class="badge acessos-badge-aviso">${badge}</span></span>
      ${linhas.map(l => `<span class="chamado-item-meta">${l}</span>`).join('')}
    </li>`;
  const escala = (e) => `${igreja(e.igreja)}: ${esc(tituloEscala(e.titulo))}${e.hora ? `, ${esc(e.hora)}` : ''}`;
  const itens = [
    ...c.duplas.map(x => item(`${esc(x.pessoa)} · ${dia(x.dataISO)}`, x.mesmoHorario ? 'Duas escalas no mesmo horário' : 'Duas igrejas no mesmo dia', [escala(x.a), escala(x.b)])),
    ...c.naoPodem.map(x => item(`${esc(x.pessoa)} · ${dia(x.dataISO)}`, 'Avisou que não pode', [escala(x)])),
    ...c.desativados.map(x => item(`${esc(x.pessoa)} · ${dia(x.dataISO)}`, 'Conta desativada', [escala(x)])),
  ];
  return secao('gestao-conflitos', 'Conflitos de escala', total,
    itens.length ? `<ul class="gestao-caixa" role="list">${itens.join('')}</ul>` : emOrdem('Nenhum conflito nas próximas escalas.'));
}

function htmlEntradas(lista) {
  return secao('gestao-entradas', 'Problemas de entrada', lista.length, lista.length
    ? `<ul class="gestao-caixa" role="list">${lista.map(e => `
        <li class="gestao-item">
          <strong>${esc(e.nome)}</strong>
          <span class="chamado-item-meta">${ENTRADA[e.acao]} · ${plural(e.vezes, 'vez', 'vezes')} · última ${quando(e.em)} · ${igreja(e.igreja)}</span>
        </li>`).join('')}</ul>
      <p class="campo-dica">Últimos 7 dias. Para gerar uma senha nova, abra <button class="btn-link gestao-link" type="button" data-rota="acessos">Acessos</button>.</p>`
    : emOrdem('Ninguém teve problema para entrar nos últimos 7 dias.'));
}

function htmlIgrejas(lista) {
  return secao('gestao-igrejas', 'Igrejas em uso', lista.length, lista.length
    ? `<ul class="gestao-caixa" role="list">${lista.map(i => {
        const parada = !i.ultimoAcesso || Date.now() - new Date(i.ultimoAcesso) > 14 * DIA_MS;
        const avisos = [
          !i.lideres && 'Sem líder', parada && 'Sem uso recente', !i.proximaEscala && 'Sem próxima escala',
        ].filter(Boolean);
        return `
          <li class="gestao-item">
            <span class="chamado-item-topo"><strong>${igreja(i.path)}</strong>
              <span class="gestao-avisos">${avisos.length ? avisos.map(a => `<span class="badge acessos-badge-aviso">${a}</span>`).join('') : '<span class="badge acessos-badge-ok">Em uso</span>'}</span></span>
            <span class="chamado-item-meta">${plural(i.ativos, 'conta ativa', 'contas ativas')} · ${plural(i.lideres, 'líder', 'líderes')}${i.semPrimeiroAcesso ? ` · ${i.semPrimeiroAcesso} aguardando 1º acesso` : ''}</span>
            <span class="chamado-item-meta">Última entrada ${quando(i.ultimoAcesso)}${i.proximaEscala ? ` · próxima escala ${dia(i.proximaEscala)} (${i.escalasFuturas} no total)` : ''}</span>
          </li>`;
      }).join('')}</ul>`
    : emOrdem('Nenhuma igreja cadastrada ainda.'));
}

function htmlFerramentas(d) {
  const b = (atributo, titulo, texto) => `
    <button class="gestao-ferramenta" type="button" ${atributo}><strong>${titulo}</strong><span>${texto}</span></button>`;
  return secao('gestao-ferramentas', 'Ferramentas', 0, `
    <div class="gestao-ferramentas">
      ${b('data-rota="equipe"', 'Cadastrar e editar contas', 'Líderes e equipe de todas as igrejas')}
      ${b('data-rota="acessos"', 'Acessos', 'Quem entrou, senhas e histórico')}
      ${b('data-rota="musicas"', 'Catálogo de músicas', 'Vale para todas as igrejas')}
      ${b('id="gestao-copia"', 'Baixar cópia de segurança', `Última: ${quando(d.ultimaCopia)}`)}
    </div>`);
}

/* ─── Renderização ───────────────────────────────────────────────── */
function desenhar(tela) {
  const d = _dados;
  const total = totalConflitos(d.conflitos);
  const em   = new Date(d.servidorEm);
  const hora = em.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const quandoFoi = _salvoEm ? `guardado em ${em.toLocaleDateString('pt-BR')} às ${hora}` : `atualizado às ${hora}`;
  tela.innerHTML = `
    <div class="inner-page gestao">
      <header class="gestao-topo">
        <div><h1 id="titulo-dashboard" class="gestao-titulo">Painel de gestão</h1>
          <p class="campo-dica">Todas as igrejas · ${quandoFoi}</p></div>
        <button class="btn-acao-pequeno" type="button" id="gestao-atualizar">Atualizar</button>
      </header>
      ${htmlResumo(d, total)}
      ${htmlCartaoIgrejas()}
      <div class="gestao-colunas">
        <div>${htmlChamados(d.chamados)}${htmlSecaoLinks()}${htmlPartes(d)}</div>
        <div>${htmlConflitos(d.conflitos, total)}${htmlEntradas(d.entradas)}${htmlIgrejas(d.igrejas)}</div>
      </div>
      ${htmlFerramentas(d)}
    </div>`;
  vincular(tela);
  preencherLinks(tela);
  preencherCartaoIgrejas(tela);
}

function detalhes(f) {
  return [
    `7° Tom · ${TIPO[f.tipo].rotulo} em ${PARTES[f.parte] ?? f.parte}`,
    `Mensagem: ${f.mensagem}`,
    f.operacao && `Onde: ${f.operacao}`, f.codigo && `Código: ${f.codigo}`,
    `Vezes: ${f.vezes} (de ${new Date(f.primeiraEm).toLocaleString('pt-BR')} a ${new Date(f.ultimaEm).toLocaleString('pt-BR')})`,
    // Sem nomes: este texto costuma ser colado fora do app.
    `Quem: ${f.pessoas.map(p => [p.papel, nomeIgreja(p.igreja), p.aparelho, p.versao].filter(Boolean).join(', ')).join(' | ')}`,
  ].filter(Boolean).join('\n');
}

/** Números do resumo: levam à seção deles. */
export function irPara(tela) {
  tela.querySelectorAll('[data-ir]').forEach(b => b.addEventListener('click', () =>
    document.getElementById(b.dataset.ir)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })));
}

function vincular(tela) {
  const aviso = (texto, tipo) => window.__7tomToast?.exibir(texto, tipo);
  const falhaDe = (id) => _dados.falhas.find(f => f.ids[0] === Number(id));

  tela.querySelector('#gestao-atualizar').addEventListener('click', ev => {
    ev.target.disabled = true; ev.target.textContent = 'Atualizando…';
    renderizar(tela, { silencioso: true });
  });
  tela.querySelector('#gestao-copia').addEventListener('click', () => abrirCopiaSeguranca(tela));
  irPara(tela);
  tela.querySelectorAll('[data-rota]').forEach(b => b.addEventListener('click', () => Router.navegar(b.dataset.rota)));
  tela.querySelectorAll('[data-chamado]').forEach(b => b.addEventListener('click', () => Router.navegar('suporte', { id: b.dataset.chamado })));
  tela.querySelectorAll('.gestao-parte').forEach(el => el.addEventListener('toggle', () =>
    _abertas[el.open ? 'add' : 'delete'](el.dataset.parte)));

  tela.querySelectorAll('[data-copiar]').forEach(b => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(detalhes(falhaDe(b.dataset.copiar))); aviso('Detalhes copiados, sem nomes.', 'sucesso'); }
    catch { aviso('Este navegador não deixou copiar.', 'erro'); }
  }));
  tela.querySelectorAll('[data-resolver]').forEach(b => b.addEventListener('click', async () => {
    const f = falhaDe(b.dataset.resolver);
    b.disabled = true;
    const r = await DB.falhas.resolver(f.ids);
    if (r.recusado) { b.disabled = false; aviso(r.erro, 'erro'); return; }
    _dados.falhas = _dados.falhas.filter(x => x !== f);
    const rolagem = tela.scrollTop;
    desenhar(tela);
    tela.scrollTop = rolagem;
    aviso('Marcado como resolvido. Se acontecer de novo, volta a aparecer.', 'sucesso');
  }));
}

function mensagemErro(error) {
  const msg = error.message ?? '';
  if (error.code === 'PGRST202') return 'O banco de dados ainda não tem o painel de gestão ativado.';
  if (/fetch|network|load failed/i.test(msg) || !navigator.onLine) return 'O painel de gestão precisa de internet.';
  return 'Não foi possível carregar o painel agora.';
}

/**
 * Busca os dados e desenha o painel dentro da seção recebida.
 * @param {HTMLElement} tela
 * @param {{ silencioso?: boolean }} [opcoes]  true = mantém o painel atual enquanto busca
 */
export async function renderizar(tela, { silencioso = false } = {}) {
  if (!silencioso && !comecarTela(tela, 'gestao', `
    <div class="inner-page" role="status"><span class="sr-only">Carregando painel…</span>
      <div class="dash-skeleton dash-skeleton-saudacao"></div>
      <div class="dash-skeleton dash-skeleton-card"></div>
      <div class="dash-skeleton dash-skeleton-lista"></div></div>`)) {
    // Mostra o último painel guardado enquanto o novo não chega.
    const guardada = await DB.copiaGuardada('gestao');
    _dados   = guardada?.data ?? null;
    _salvoEm = guardada?.salvoEm ?? null;
    // Uma cópia de versão antiga do app pode não ter todos os campos: aí espera o painel novo.
    try { if (_dados) desenhar(tela); } catch { _dados = null; }
  }
  const { data, error, salvoEm } = await DB.comCopia('gestao', carregarPainelGestao);
  // Enquanto buscava, a pessoa pode ter aberto uma janela (ex.: cópia de segurança): não apaga.
  if (_dados && tela.querySelector('.modal-overlay')) return;
  if (error) {
    if (/SESSAO_INVALIDA/.test(error.message ?? '')) return;   // o app já está voltando ao login
    if (_dados) {
      window.__7tomToast?.exibir(mensagemErro(error), 'erro');
      desenhar(tela);
      return;
    }
    tela.innerHTML = `
      <div class="inner-page"><div class="dash-erro" role="alert">
        <p>${mensagemErro(error)}</p>
        <button class="btn-secundario" type="button" id="gestao-tentar">Tentar de novo</button>
      </div></div>`;
    tela.querySelector('#gestao-tentar').addEventListener('click', () => renderizar(tela));
    return;
  }
  const rolagem = tela.scrollTop;
  _dados = data;
  _salvoEm = salvoEm ?? null;
  desenhar(tela);
  tela.scrollTop = rolagem;
}
