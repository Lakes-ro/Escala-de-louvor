/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — painel-links.js
 *  Painel de gestão → "Cifra Club e Letras" (só o administrador)
 *
 *    1. músicas que alguém não achou nos sites, com quantas pessoas avisaram;
 *    2. ajuste de qualquer música: outro texto de busca ou o link direto;
 *    3. endereço da busca de cada site e a pergunta "Achou a música?".
 *  O que muda aqui vale para todas as igrejas, sem publicar versão nova.
 *  O banco confere de novo: só root, e só links https dos dois sites.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { esc } from './seguranca.js';
import { nomeIgreja } from './igreja.js';
import { DB } from './db.js';
import { carregarPainelLinks, definirLinkMusica, definirSitesMusica, faltouRede } from './db-supabase.js';
import { SITES, linkDoSite, linkBusca, textoDaBusca, prepararLinks } from './links-musica.js';

const aviso  = (texto, tipo) => window.__7tomToast?.exibir(texto, tipo);
const normal = (t) => String(t ?? '').normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function mensagemErro(error) {
  if (error.code === 'PGRST202') return 'O banco de dados ainda não tem esta parte ativada.';
  if (faltouRede(error)) return 'Sem internet. Isto precisa de conexão.';
  return /^[A-ZÀ-Ú].*\.$/.test(error.message ?? '') ? error.message : 'Não foi possível concluir agora. Tente de novo.';
}

/** Lugar da seção dentro do painel; preencherLinks() completa depois. */
export const htmlSecaoLinks = () => `
  <section class="dash-secao gestao-secao" id="gestao-links" aria-labelledby="gestao-links-titulo">
    <h2 class="dash-secao-titulo" id="gestao-links-titulo">Cifra Club e Letras</h2>
    <div id="gl-corpo"><p class="gestao-ok" role="status">Carregando…</p></div>
  </section>`;

let _d = null;

export async function preencherLinks(tela) {
  const { data, error } = await DB.comCopia('links', carregarPainelLinks);
  const corpo = tela.querySelector('#gl-corpo');
  if (!corpo) return;
  if (error) { corpo.innerHTML = `<p class="gestao-ok">${esc(mensagemErro(error))}</p>`; return; }
  _d = data;
  desenhar(tela, corpo);
}

const linha = (m, detalhe, rotulo) => `
  <li class="gestao-item">
    <span class="chamado-item-topo"><strong>${esc(m.titulo)}</strong>
      <button class="btn-acao-pequeno" type="button" data-ajustar="${m.id}" aria-label="${rotulo} ${esc(m.titulo)}">${rotulo}</button></span>
    <span class="chamado-item-meta">${esc(m.autor || 'Sem autor')}</span>
    <span class="chamado-item-meta">${detalhe}</span>
  </li>`;

function desenhar(tela, corpo) {
  const { avisos, ajustes } = _d;
  const nomes = (sites) => sites.map(s => SITES[s]?.nome).filter(Boolean).sort().join(' e ');
  corpo.innerHTML = `
    ${avisos.length ? `
      <p class="campo-dica">Não encontradas pela equipe:</p>
      <ul class="gestao-caixa" role="list">${avisos.map(m => linha(m,
        `${plural(m.pessoas, 'pessoa não achou', 'pessoas não acharam')} no ${nomes(m.sites)}. Igreja: ${m.igrejas.map(i => esc(nomeIgreja(i) || 'Sem igreja')).join('; ')}`, 'Resolver')).join('')}</ul>`
      : '<p class="gestao-ok">Ninguém avisou que não achou uma música.</p>'}
    ${ajustes.length ? `
      <details class="gestao-caixa gestao-parte gl-bloco"><summary><span class="gestao-parte-nome"><strong>Músicas já ajustadas (${ajustes.length})</strong></span></summary>
        <ul role="list">${ajustes.map(m => linha(m, [m.busca && `Busca: ${esc(m.busca)}`, m.tocar && 'Link do Cifra Club', m.cantar && 'Link do Letras'].filter(Boolean).join(' · '), 'Mudar')).join('')}</ul>
      </details>` : ''}
    <div class="gestao-falha-acoes gl-bloco">
      <button class="btn-acao-pequeno" type="button" data-procurar>Ajustar outra música</button>
      <button class="btn-acao-pequeno" type="button" data-sites>Endereço dos sites</button>
    </div>`;
  corpo.onclick = async ev => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.ajustar) {
      const id = Number(b.dataset.ajustar);
      abrirAjuste(tela, avisos.find(m => m.id === id) ?? ajustes.find(m => m.id === id));
    } else if ('procurar' in b.dataset) abrirProcura(tela);
    else if ('sites' in b.dataset) abrirSites(tela);
  };
}

/* ─── Janelas ────────────────────────────────────────────────────── */
function janela(tela, titulo, corpo) {
  document.getElementById('modal-links')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-links" role="dialog" aria-modal="true" aria-labelledby="ml-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho"><h2 id="ml-titulo">${titulo}</h2>
          <button class="btn-icone" type="button" data-fechar aria-label="Fechar">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button></div>
        ${corpo}
      </div>
    </div>`);
  const modal = document.getElementById('modal-links');
  modal.addEventListener('click', ev => { if (ev.target === modal || ev.target.closest('[data-fechar]')) modal.remove(); });
  return modal;
}

const campo = (id, rotulo, valor, dica, tipo = 'text', exemplo = '') => `
  <div class="campo-grupo">
    <label class="campo-label" for="${id}">${rotulo}</label>
    <input id="${id}" class="campo-input" type="${tipo}" autocomplete="off" autocapitalize="off" value="${esc(valor)}" placeholder="${esc(exemplo)}" />
    ${dica ? `<span class="campo-dica">${dica}</span>` : ''}
  </div>`;
const rodape = (texto) => `
  <p class="campo-erro" data-erro hidden role="alert"></p>
  <div class="modal-rodape">
    <button type="button" class="btn-secundario" data-fechar>Cancelar</button>
    <button type="submit" class="btn-primario">${texto}</button>
  </div>`;

/** Envia o formulário, mostra o erro na janela ou fecha e atualiza a seção. */
function aoSalvar(tela, modal, enviar, sucesso) {
  modal.querySelector('form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const erro = modal.querySelector('[data-erro]');
    const btn  = modal.querySelector('[type="submit"]');
    const falhou = (texto) => { erro.textContent = texto; erro.hidden = false; btn.disabled = false; };
    erro.hidden = true;
    const valor = (id) => modal.querySelector(id).value.trim();
    for (const tipo of ['tocar', 'cantar']) {
      if (valor(`#ml-${tipo}`) && !linkDoSite(tipo, valor(`#ml-${tipo}`))) {
        return falhou(`O link do ${SITES[tipo].nome} precisa começar com https:// e ser do próprio site.`);
      }
    }
    btn.disabled = true;
    const { error } = await enviar(valor);
    if (error) return falhou(mensagemErro(error));
    modal.remove();
    aviso(sucesso, 'sucesso');
    await DB.linksMusicas.sincronizarDeRemoto();
    await prepararLinks();
    preencherLinks(tela);
  });
}

function abrirAjuste(tela, musica) {
  const a = _d.ajustes.find(m => m.id === musica.id) ?? {};
  const padrao = textoDaBusca(musica);
  const modal = janela(tela, 'Ajustar música', `
    <p class="acessos-modal-texto"><strong>${esc(musica.titulo)}</strong><br>${esc(musica.autor || 'Sem autor')}</p>
    <p class="campo-dica">Se o nome ou o autor estiver digitado errado, corrija em Músicas. Aqui você muda só o que os botões abrem, para todas as igrejas.</p>
    <form novalidate>
      ${campo('ml-busca', 'Texto da busca', a.busca ?? '', 'Em branco, o app busca pelo nome e pelo autor.', 'text', padrao)}
      <div class="links-musica gl-testes">${Object.keys(SITES).map(t => `
        <button type="button" class="btn-acao-pequeno" data-testar="${t}">Testar no ${SITES[t].nome}</button>`).join('')}</div>
      ${campo('ml-tocar', 'Link da música no Cifra Club', a.tocar ?? '', '', 'url', 'https://www.cifraclub.com.br/…')}
      ${campo('ml-cantar', 'Link da música no Letras', a.cantar ?? '', 'Com o link, o botão abre direto na música. Abra a música no site, copie o endereço e cole aqui.', 'url', 'https://www.letras.mus.br/…')}
      ${_d.avisos.some(m => m.id === musica.id) ? '<p class="campo-dica">O site não tem esta música? Salve sem mudar nada, e o aviso sai da lista.</p>' : ''}
      ${rodape('Salvar')}
    </form>`);
  modal.querySelectorAll('[data-testar]').forEach(b => b.addEventListener('click', () =>
    window.open(linkBusca(b.dataset.testar, modal.querySelector('#ml-busca').value.trim() || padrao), '_blank', 'noopener,noreferrer')));
  aoSalvar(tela, modal, (v) => definirLinkMusica(musica.id, { busca: v('#ml-busca'), tocar: v('#ml-tocar'), cantar: v('#ml-cantar') }),
    'Salvo. Vale para todos quando o app de cada um se atualizar.');
}

async function abrirProcura(tela) {
  const todas = (await DB.musicas.listarTodas()).filter(m => m.remotoId);
  const modal = janela(tela, 'Ajustar outra música', `
    ${campo('ml-procura', 'Nome da música', '', '', 'search')}
    <ul class="gestao-caixa" id="ml-lista" role="list" hidden></ul>`);
  const lista = modal.querySelector('#ml-lista');
  const entrada = modal.querySelector('#ml-procura');
  entrada.addEventListener('input', () => {
    const termo = normal(entrada.value.trim());
    const achadas = termo.length < 2 ? [] : todas.filter(m => normal(`${m.titulo} ${m.autor}`).includes(termo)).slice(0, 20);
    lista.hidden = termo.length < 2;
    lista.innerHTML = achadas.map(m => linha({ ...m, id: m.remotoId }, '', 'Ajustar')).join('') || '<li class="gestao-item">Nenhuma música com esse nome.</li>';
  });
  lista.addEventListener('click', ev => {
    const id = Number(ev.target.closest('[data-ajustar]')?.dataset.ajustar);
    const m = id && todas.find(x => Number(x.remotoId) === id);
    if (m) abrirAjuste(tela, { id, titulo: m.titulo, autor: m.autor });
  });
  entrada.focus();
}

function abrirSites(tela) {
  const s = _d.sites ?? {};
  const modal = janela(tela, 'Endereço dos sites', `
    <p class="campo-dica">Só mexa aqui se o site mudar e a busca parar de funcionar para todo mundo. O nome da música entra no fim do endereço. Em branco, volta ao endereço que já vem no app.</p>
    <form novalidate>
      ${Object.keys(SITES).map(t => campo(`ml-${t}`, `Busca do ${SITES[t].nome}`, s[t] ?? '', '', 'url', SITES[t].busca)).join('')}
      <label class="checkbox-label"><input type="checkbox" id="ml-perguntar" ${s.perguntar === false ? '' : 'checked'} /> Perguntar "Achou a música?" quando a pessoa volta ao app</label>
      ${rodape('Salvar')}
    </form>`);
  aoSalvar(tela, modal, (v) => definirSitesMusica({ tocar: v('#ml-tocar'), cantar: v('#ml-cantar'), perguntar: modal.querySelector('#ml-perguntar').checked }),
    'Endereços salvos.');
}
