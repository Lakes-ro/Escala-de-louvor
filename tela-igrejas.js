/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — tela-igrejas.js
 *  Lista de igrejas (#igrejas): administrador, Departamental e Coordenador
 *
 *  Aqui eles veem todas as igrejas que acompanham, adicionam as novas,
 *  corrigem nome, cidade e tipo, e resolvem as dúvidas que ficaram do
 *  levantamento (nome a confirmar, "são duas ou a mesma?").
 *  Igreja que já tem pessoas ou escalas só muda os acentos do nome: o
 *  endereço dela no banco está em tudo o que foi feito lá.
 *  Dados: DB.igrejas (api_igrejas). Ver funciona sem internet; mudar, não.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { Auth } from './auth.js';
import { DB } from './db.js';
import { Router } from './router.js';
import { esc } from './seguranca.js';
import { htmlNavEquipe, vincularNavEquipe } from './tela-acessos.js';
import { lerIgreja, limparNome, nomeLimpo, chave, montarPath, parecidas, cidadesDe } from './igreja.js';
import { ehCoordenacao } from './papeis.js';
import { trocar } from './igreja-ativa.js';

const ID_TELA = 'tela-igrejas';
const _estado = { igrejas: [], cidades: [], filtro: 'todas', busca: '', salvoEm: null };

const semAcento = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
const aviso = (texto, tipo = 'sucesso') => window.__7tomToast?.exibir(texto, tipo);
const cidadeDe = (path) => lerIgreja(path)?.cidade ?? '';
const pathCidade = (path) => path.split('__')[0];
const completo = (i) => `${cidadeDe(i.path)} · ${i.nome}`;

const FILTROS = Object.freeze({
  todas:     { rotulo: 'Todas',     passa: () => true },
  duvidas:   { rotulo: 'Dúvidas',   passa: (i) => !!i.duvida },
  semLider:  { rotulo: 'Sem líder', passa: (i) => !i.lideres.length },
});

function garantirTelaNoDom() {
  if (document.getElementById(ID_TELA)) return;
  const s = document.createElement('section');
  s.id = ID_TELA;
  s.className = 'tela';
  s.setAttribute('data-tela', 'igrejas');
  s.setAttribute('aria-hidden', 'true');
  document.getElementById('container-app')?.appendChild(s);
}

/* ─── Lista ──────────────────────────────────────────────────────── */
function htmlItem(i) {
  const pessoas = i.lideres.length ? `Líder: ${esc(i.lideres.join(', '))}` : 'Sem líder cadastrado';
  return `
    <li><button class="chamado-item" type="button" data-igreja="${esc(i.path)}">
      <span class="chamado-item-topo">
        <strong class="chamado-item-assunto">${esc(i.nome)}</strong>
        <span class="gestao-avisos">
          ${i.tipo === 'grupo' ? '<span class="badge">Grupo</span>' : ''}
          ${i.duvida ? '<span class="badge acessos-badge-aviso">Dúvida</span>' : ''}
        </span>
      </span>
      <span class="chamado-item-meta">${pessoas}${i.contas ? ` · ${i.contas} ${i.contas === 1 ? 'conta' : 'contas'}` : ''}</span>
      ${i.duvida && _estado.filtro === 'duvidas' ? `<span class="chamado-item-meta">${esc(i.duvida)}</span>` : ''}
    </button></li>`;
}

function atualizarLista() {
  const partes = semAcento(_estado.busca).split(/\s+/).filter(Boolean);
  const lista = _estado.igrejas.filter(FILTROS[_estado.filtro].passa)
    .filter(i => { const t = semAcento(completo(i)); return partes.every(p => t.includes(p)); });
  const cidades = new Map();
  lista.forEach(i => { const c = cidadeDe(i.path); cidades.set(c, [...(cidades.get(c) ?? []), i]); });
  const ordem = (a, b) => a.localeCompare(b, 'pt-BR');
  document.getElementById('igrejas-lista').innerHTML = lista.length
    ? [...cidades].sort((a, b) => ordem(a[0], b[0])).map(([cidade, itens]) => `
        <section class="igrejas-cidade">
          <h2 class="acessos-dia">${esc(cidade)} (${itens.length})</h2>
          <ul class="chamados-lista" role="list">${itens.sort((a, b) => ordem(a.nome, b.nome)).map(htmlItem).join('')}</ul>
        </section>`).join('')
    : `<p class="escala-vazio">${_estado.filtro === 'duvidas' && !partes.length ? 'Nenhuma dúvida para resolver.' : 'Nenhuma igreja encontrada.'}</p>`;
  document.querySelectorAll('[data-filtro-igreja]').forEach(b => {
    const ativo = b.dataset.filtroIgreja === _estado.filtro;
    b.classList.toggle('filtro-btn-ativo', ativo);
    b.setAttribute('aria-pressed', String(ativo));
    b.querySelector('span').textContent = _estado.igrejas.filter(FILTROS[b.dataset.filtroIgreja].passa).length;
  });
}

/* ─── Janela: adicionar ou ver uma igreja ────────────────────────── */
function abrirJanela(i = null) {
  document.getElementById('modal-igreja')?.remove();
  const fixa = !!i?.emUso;   // só os acentos podem mudar
  const cidades = cidadesDe([...new Set([..._estado.cidades, ...(i ? [pathCidade(i.path)] : [])])]);
  const outra = i?.par && _estado.igrejas.find(x => x.path === i.par);
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-igreja" role="dialog" aria-modal="true" aria-labelledby="mig-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="mig-titulo">${i ? esc(completo(i)) : 'Adicionar igreja'}</h2>
          <button class="btn-acao-pequeno" type="button" data-fechar>Fechar</button>
        </div>
        ${i?.duvida ? `
          <div class="igreja-aviso igrejas-duvida">
            <p><strong>Dúvida:</strong> ${esc(i.duvida)}</p>
            <div class="igreja-aviso-acoes">
              <button type="button" class="btn-primario" id="mig-certo">${outra ? 'São duas' : 'Está certo'}</button>
            </div>
            <p class="campo-dica">${outra ? 'Se for a mesma, tire uma das duas da lista.' : 'Se não estiver, corrija abaixo e salve.'}</p>
          </div>` : ''}
        <form id="mig-form" novalidate>
          <div class="campo-grupo">
            <label class="campo-label" for="mig-cidade">Cidade *</label>
            <select id="mig-cidade" class="cifra-tom-select acessos-igreja" ${fixa ? 'disabled' : ''}>
              ${i ? '' : '<option value="">Escolha a cidade</option>'}
              ${cidades.map(c => `<option value="${esc(c.path)}" ${i && pathCidade(i.path) === c.path ? 'selected' : ''}>${esc(c.nome)}</option>`).join('')}
            </select>
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="mig-nome">Nome, sem a cidade *</label>
            <input id="mig-nome" class="campo-input" type="text" maxlength="60" autocomplete="off"
              placeholder="ex.: Nova Cidade" value="${esc(i?.nome ?? '')}" />
            ${fixa ? '<span class="campo-dica">Esta igreja já tem pessoas ou escalas: aqui dá para acertar os acentos. Para mudar o nome ou a cidade, fale com o suporte.</span>' : ''}
          </div>
          <div class="campo-grupo">
            <label class="campo-label" for="mig-tipo">Tipo</label>
            <select id="mig-tipo" class="cifra-tom-select acessos-igreja">
              <option value="igreja">Igreja</option>
              <option value="grupo" ${i?.tipo === 'grupo' ? 'selected' : ''}>Grupo</option>
            </select>
          </div>
          <div id="mig-parecida" class="igreja-aviso" role="alert" hidden></div>
          <p id="mig-erro" class="campo-erro" hidden role="alert"></p>
          <div class="modal-rodape">
            <button type="button" class="btn-secundario" data-fechar>Cancelar</button>
            <button type="submit" class="btn-primario" id="mig-ok">${i ? 'Salvar' : 'Adicionar'}</button>
          </div>
        </form>
        ${i ? `
          <div class="igrejas-acoes">
            ${ehCoordenacao(Auth.usuario.papel) ? '<button type="button" class="btn-acao-pequeno" id="mig-abrir">Abrir esta igreja</button>' : ''}
            ${fixa ? '' : '<button type="button" class="btn-acao-pequeno btn-acao-perigoso" id="mig-tirar">Tirar da lista</button>'}
          </div>` : ''}
      </div>
    </div>`);

  const modal = document.getElementById('modal-igreja');
  const q = (s) => modal.querySelector(s);
  const erro = q('#mig-erro'), parecida = q('#mig-parecida');
  let ocupada = false, confirmada = '';
  const fechar = () => { if (!ocupada) modal.remove(); };
  const mostrarErro = (texto) => { erro.textContent = texto; erro.hidden = !texto; };
  modal.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', fechar));
  modal.addEventListener('click', ev => { if (ev.target === modal) fechar(); });

  /** Trava a janela enquanto o servidor responde. `fazer` devolve { erro } ou { ok }. */
  async function executar(botao, rotulo, fazer, pronto) {
    if (ocupada) return;
    ocupada = true;
    mostrarErro('');
    const antes = botao.textContent;
    botao.disabled = true; botao.textContent = rotulo;
    const r = await fazer();
    ocupada = false;
    if (r.erro) { botao.disabled = false; botao.textContent = antes; mostrarErro(r.erro); return; }
    fechar();
    aviso(pronto);
    await renderizar({ silencioso: true });
    DB.sincronizarTudo(Auth.usuario?.path);   // as igrejas do botão "Trocar"
  }

  q('#mig-certo')?.addEventListener('click', ev =>
    executar(ev.target, 'Salvando…', () => DB.igrejas.confirmar(i.path), 'Dúvida resolvida.'));

  q('#mig-abrir')?.addEventListener('click', async ev => {
    if (ocupada) return;
    if (i.path === Auth.usuario.path) { fechar(); Router.navegar('dashboard'); return; }
    ocupada = true; mostrarErro('');
    ev.target.disabled = true; ev.target.textContent = 'Abrindo…';
    const motivo = await trocar(i.path);
    ocupada = false;
    if (!motivo) { fechar(); return; }
    ev.target.disabled = false; ev.target.textContent = 'Abrir esta igreja';
    mostrarErro(motivo);
  });

  q('#mig-tirar')?.addEventListener('click', ev => {
    const b = ev.target;
    if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Toque de novo para tirar'; return; }
    executar(b, 'Tirando…', () => DB.igrejas.remover(i.path), `${completo(i)} saiu da lista.`);
  });

  ['#mig-nome', '#mig-cidade'].forEach(s => q(s).addEventListener('input', () => { parecida.hidden = true; mostrarErro(''); }));

  q('#mig-form').addEventListener('submit', ev => {
    ev.preventDefault();
    const cidade = q('#mig-cidade').value, tipo = q('#mig-tipo').value;
    if (!cidade) { mostrarErro('Escolha a cidade da igreja.'); q('#mig-cidade').focus(); return; }
    const nomeCidade = cidades.find(c => c.path === cidade).nome;
    const digitado = q('#mig-nome').value.trim();
    // "IASD Nova Cidade" vira "Nova Cidade". Quem já está na lista com esse nome não é mexido.
    const nome = i && chave(digitado) === chave(i.nome) ? digitado : nomeLimpo(digitado, nomeCidade);
    if (!/[a-z]/.test(chave(nome))) {
      mostrarErro(limparNome(digitado, nomeCidade) || !digitado ? 'Escreva o nome da igreja.' : 'Falta o nome da igreja. Escreva o bairro ou o nome dela, por exemplo Central.');
      q('#mig-nome').focus();
      return;
    }
    const novo = montarPath('rj', nomeCidade, nome);
    const igual = novo !== i?.path && confirmada !== novo && _estado.igrejas.find(x =>
      x.path !== i?.path && x.path !== i?.par && pathCidade(x.path) === cidade && parecidas(chave(x.nome), chave(nome)));
    if (igual && igual.path === novo) { mostrarErro(`${completo(igual)} já está na lista.`); return; }
    if (igual) {
      parecida.innerHTML = `
        <p>Já existe <strong>${esc(completo(igual))}</strong>. É a mesma igreja?</p>
        <div class="igreja-aviso-acoes">
          <button type="button" class="btn-primario" data-r="mesma">Sim, é a mesma</button>
          <button type="button" class="btn-secundario" data-r="outra">Não, é outra</button>
        </div>`;
      parecida.hidden = false;
      parecida.querySelector('[data-r="mesma"]').onclick = () => abrirJanela(igual);
      parecida.querySelector('[data-r="outra"]').onclick = () => { confirmada = novo; parecida.hidden = true; q('#mig-form').requestSubmit(); };
      return;
    }
    executar(q('#mig-ok'), 'Salvando…', () => DB.igrejas.salvar({ path: i?.path ?? null, cidade, nome, tipo }),
      i ? 'Igreja salva.' : `${nomeCidade} · ${nome} entrou na lista.`);
  });

  if (!i) requestAnimationFrame(() => q('#mig-cidade').focus());
}

/* ─── Tela ───────────────────────────────────────────────────────── */
async function renderizar({ silencioso = false } = {}) {
  const tela = document.getElementById(ID_TELA);
  if (!tela) return;
  if (!silencioso) tela.innerHTML = `
    <div class="inner-page" role="status"><span class="sr-only">Carregando igrejas…</span>
      <div class="dash-skeleton" style="height:52px"></div>
      <div class="dash-skeleton" style="height:320px"></div></div>`;
  const { data, error, salvoEm } = await DB.igrejas.listar();
  if (error) {
    if (/SESSAO_INVALIDA/.test(error.message ?? '') || silencioso) return;
    tela.innerHTML = `
      <div class="inner-page">${htmlNavEquipe('igrejas')}
        <div class="dash-erro" role="alert"><p>${error.code === 'PGRST202' ? 'A lista de igrejas ainda não foi ativada no banco.' : 'Não foi possível carregar as igrejas. Verifique a internet.'}</p>
          <button class="btn-secundario" type="button" id="igrejas-tentar">Tentar de novo</button></div></div>`;
    vincularNavEquipe(tela);
    tela.querySelector('#igrejas-tentar').addEventListener('click', () => renderizar());
    return;
  }
  const rolagem = tela.scrollTop;
  Object.assign(_estado, { igrejas: data.igrejas, cidades: data.cidades, salvoEm });
  tela.innerHTML = `
    <div class="inner-page">
      ${htmlNavEquipe('igrejas')}
      <p class="campo-dica acessos-regra">As igrejas que você acompanha. Toque em uma para corrigir ou resolver a dúvida dela.${salvoEm
        ? ' Sem internet: esta é a última lista guardada, e mudanças só com internet.' : ''}</p>
      <div class="chamados-barra">
        <input id="igrejas-busca" class="campo-input igrejas-busca" type="search" placeholder="Buscar por cidade ou igreja…"
          value="${esc(_estado.busca)}" aria-label="Buscar igreja" autocomplete="off" />
        ${data.cidades.length ? '<button class="btn-primario" type="button" id="igrejas-nova">Adicionar igreja</button>' : ''}
      </div>
      <div class="filtro-grupo igrejas-filtros" role="group" aria-label="Filtrar igrejas">
        ${Object.entries(FILTROS).map(([id, f]) => `<button class="filtro-btn" type="button" data-filtro-igreja="${id}">${f.rotulo} (<span></span>)</button>`).join('')}
      </div>
      <div id="igrejas-lista"></div>
    </div>`;
  vincularNavEquipe(tela);
  atualizarLista();
  if (silencioso) tela.scrollTop = rolagem;

  tela.querySelector('#igrejas-busca').addEventListener('input', ev => { _estado.busca = ev.target.value; atualizarLista(); });
  tela.querySelector('#igrejas-nova')?.addEventListener('click', () => abrirJanela());
  tela.querySelectorAll('[data-filtro-igreja]').forEach(b => b.addEventListener('click', () => {
    _estado.filtro = b.dataset.filtroIgreja;
    atualizarLista();
  }));
  tela.querySelector('#igrejas-lista').addEventListener('click', ev => {
    const b = ev.target.closest('[data-igreja]');
    if (b) abrirJanela(_estado.igrejas.find(i => i.path === b.dataset.igreja));
  });
}

function init() {
  garantirTelaNoDom();
  document.addEventListener('7tom:rota-entrada', ev => {
    if (ev.detail.rota !== 'igrejas') return;
    const { filtro } = Router.parametros;
    _estado.filtro = filtro in FILTROS ? filtro : 'todas';
    _estado.busca = '';
    ev.detail.esperar?.(renderizar());
  });
}

export const TelaIgrejas = { init, renderizar };
