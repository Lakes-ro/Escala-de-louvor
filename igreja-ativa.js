/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — igreja-ativa.js
 *  Em qual igreja o Departamental ou o Coordenador está trabalhando
 *
 *  Quem cuida de várias igrejas abre uma por vez: escalas, equipe e
 *  músicas na tela são sempre de uma igreja só. Trocar precisa de
 *  internet, e só acontece depois que tudo daqui foi enviado.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { Auth } from './auth.js';
import { DB } from './db.js';
import { Agenda } from './agenda.js';
import { Router } from './router.js';
import { TelaDashboard } from './tela-dashboard.js';
import { esc } from './seguranca.js';
import { nomeIgreja } from './igreja.js';
import { ehCoordenacao } from './papeis.js';

const ID = 'barra-igreja';
const SEM_IGREJA = 'brasil.sem_igreja';   // o banco devolve quando nenhuma igreja do alcance está no app
let trocando = false;

const avisar = (texto, tipo = 'aviso') => window.__7tomToast?.exibir(texto, tipo);

function pintar() {
  if (trocando) return;
  const u = Auth.usuario;
  const mostrar = u && !u.senhaProvisoria && ehCoordenacao(u.papel);
  let barra = document.getElementById(ID);
  if (!mostrar) { barra?.remove(); return; }
  if (!barra) {
    barra = document.createElement('div');
    barra.id = ID;
    barra.className = 'barra-igreja';
    document.getElementById('cabecalho')?.after(barra);
  }
  const lista = [...new Set([...(u.igrejas ?? []), u.path])].filter(p => p && p !== SEM_IGREJA);
  const assinatura = `${u.path}|${lista}`;
  if (barra.dataset.assinatura === assinatura) return;
  barra.dataset.assinatura = assinatura;
  const atual = nomeIgreja(u.path === SEM_IGREJA ? '' : u.path);
  barra.innerHTML = lista.length > 1
    ? `<span>Igreja: <strong>${esc(atual || 'escolha uma')}</strong></span>
       <button type="button" class="btn-acao-pequeno" id="btn-trocar-igreja">Trocar</button>`
    : `<span>${atual ? `Igreja: <strong>${esc(atual)}</strong>` : 'Nenhuma igreja cadastrada ainda'}</span>`;
  barra.querySelector('button')?.addEventListener('click', () => abrirEscolha(lista));
}

const semAcento = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');

/** São centenas de igrejas: a pessoa escreve parte do nome ou da cidade. */
function abrirEscolha(lista) {
  document.getElementById('modal-igreja-ativa')?.remove();
  const igrejas = lista.map(path => ({ path, nome: nomeIgreja(path) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const atual = Auth.usuario.path;
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-igreja-ativa" role="dialog" aria-modal="true" aria-labelledby="mia-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="mia-titulo">Trocar de igreja</h2>
          <button class="btn-icone" type="button" data-fechar aria-label="Fechar">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="campo-grupo">
          <input id="mia-busca" class="campo-input" type="search" placeholder="Buscar por cidade ou igreja…" aria-label="Buscar igreja" autocomplete="off" />
          <span class="campo-dica" id="mia-contagem" role="status"></span>
        </div>
        <p id="mia-erro" class="campo-erro" hidden role="alert"></p>
        <ul class="lista-igrejas" id="mia-lista"></ul>
      </div>
    </div>`);
  const modal = document.getElementById('modal-igreja-ativa');
  const ul = modal.querySelector('#mia-lista'), busca = modal.querySelector('#mia-busca'), erro = modal.querySelector('#mia-erro');
  const fechar = () => { if (!trocando) modal.remove(); };
  modal.addEventListener('click', ev => { if (ev.target === modal || ev.target.closest('[data-fechar]')) fechar(); });
  const listar = () => {
    const partes = semAcento(busca.value).split(/\s+/).filter(Boolean);
    const achadas = igrejas.filter(i => partes.every(p => semAcento(i.nome).includes(p)));
    modal.querySelector('#mia-contagem').textContent = achadas.length === 1 ? '1 igreja' : `${achadas.length} igrejas`;
    ul.innerHTML = achadas.map(i => `<li><button type="button" data-path="${esc(i.path)}"${i.path === atual ? ' aria-current="true"' : ''}>${esc(i.nome)}${i.path === atual ? ' <span class="badge">aberta agora</span>' : ''}</button></li>`).join('');
  };
  busca.addEventListener('input', listar);
  ul.addEventListener('click', async ev => {
    const botao = ev.target.closest('button');
    if (!botao || trocando) return;
    if (botao.dataset.path === Auth.usuario.path) { fechar(); return; }
    erro.hidden = true;
    botao.append(' Abrindo…');
    const motivo = await trocar(botao.dataset.path);
    if (!motivo) { fechar(); return; }
    listar();
    erro.textContent = motivo; erro.hidden = false;
  });
  listar();
  busca.focus();
}

/**
 * @param {{ ficar?: boolean }} [opcoes]  true = quem chamou escolhe a tela seguinte
 * @returns {Promise<string>} motivo de não ter trocado, ou ''
 */
export async function trocar(novo, { ficar = false } = {}) {
  trocando = true;
  const r = await DB.trocarIgreja(Auth.usuario.path, novo).catch(e => { console.error('[IgrejaAtiva]', e); return { ok: false }; });
  trocando = false;
  pintar();
  if (!r.ok) return r.erro || 'Não foi possível trocar de igreja agora. Tente de novo.';
  await Agenda.carregarAgenda();
  avisar(`Agora você está em ${nomeIgreja(novo)}.`, 'sucesso');
  if (ficar) return '';
  // Uma escala ou cifra aberta era da outra igreja.
  if (Router.rotaAtual === 'dashboard') TelaDashboard.renderizar();
  else Router.navegar('dashboard', {}, true);
  return '';
}

export function init() {
  ['7tom:rota-entrada', '7tom:sessao-mudou', '7tom:logout'].forEach(ev => document.addEventListener(ev, pintar));
  pintar();
}
