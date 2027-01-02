/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — desenho.js
 *  Para nenhuma tela fazer a pessoa esperar.
 *
 *  Regra das telas: mostrar na hora o que está no aparelho, buscar o
 *  servidor por trás e só redesenhar se algo mudou. O bloco cinza de
 *  carregamento fica para quando não há mesmo nada para mostrar.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { Auth } from './auth.js';

const _conteudo = new WeakMap();   // tela → { chave, html }

/**
 * Começa a desenhar uma tela. Se ela já mostra este mesmo conteúdo (voltou de
 * outra tela, ou a pessoa mudou algo nela), ele fica até o novo estar pronto.
 * @param {HTMLElement} tela
 * @param {string} chave       o que a tela mostra (ex.: id da escala)
 * @param {string} carregando  HTML para quando não há nada na tela
 * @returns {boolean} true = o conteúdo anterior continua na tela
 */
export function comecarTela(tela, chave, carregando) {
  const u = Auth.usuario;
  // Outra pessoa, papel ou igreja: nada do que estava ali serve.
  const completa = [u?.uid ?? u?.cpf, u?.funcao_id ?? u?.papel, u?.path, chave].join('|');
  if (_conteudo.get(tela)?.chave === completa && !tela.querySelector('.dash-skeleton, .dash-erro')) return true;
  _conteudo.set(tela, { chave: completa, html: null });
  tela.innerHTML = carregando;
  return false;
}

/**
 * Troca o conteúdo da tela, sem perder a rolagem.
 * @param {{ seMudou?: boolean }} [opcoes]  true = se o HTML é o mesmo que já está lá, não mexe
 * @returns {boolean} false = nada mudou; os botões que já estavam ligados continuam valendo
 */
export function trocarConteudo(tela, html, { seMudou = false } = {}) {
  const atual = _conteudo.get(tela);
  if (seMudou && atual?.html === html && !tela.querySelector('.dash-erro')) return false;
  if (atual) atual.html = html;
  const rolagem = tela.scrollTop;
  tela.innerHTML = html;
  tela.scrollTop = rolagem;
  return true;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ LISTAS LONGAS
   O catálogo tem mais de 1.500 músicas. Desenhar todas a cada toque trava
   um celular simples; aqui saem as primeiras e as outras chegam antes de a
   rolagem alcançar o fim.
═══════════════════════════════════════════════════════════════════ */
const PASSO = 40;
const _listas = new WeakMap();   // alvo → { vigia, mostrados }

function _quemRola(el) {
  for (let p = el; p && p !== document.body; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/**
 * @param {HTMLElement} alvo
 * @param {{ antes?: string, abre: string, itens: Array }[]} grupos
 *        antes = título do grupo; abre = a tag <ul …> que recebe os itens
 * @param {(item: any) => string} htmlItem
 * @param {{ manter?: boolean }} [opcoes]  true = desenha ao menos tantos quantos já estavam na tela
 */
export function desenharLista(alvo, grupos, htmlItem, { manter = false } = {}) {
  const anterior = _listas.get(alvo);
  anterior?.vigia?.disconnect();
  const estado = { vigia: null, mostrados: 0 };
  _listas.set(alvo, estado);

  let g = 0, i = 0, ul = null;
  alvo.innerHTML = '';
  const fim = document.createElement('div');   // ao chegar perto dele, vem o próximo pedaço
  alvo.append(fim);

  const mais = (quantos) => {
    while (quantos > 0 && g < grupos.length) {
      const { antes = '', abre, itens } = grupos[g];
      if (!i) {
        fim.insertAdjacentHTML('beforebegin', `${antes}${abre}</ul>`);
        ul = fim.previousElementSibling;
      }
      const parte = itens.slice(i, i + quantos);
      ul.insertAdjacentHTML('beforeend', parte.map(htmlItem).join(''));
      i += parte.length; quantos -= parte.length; estado.mostrados += parte.length;
      if (i >= itens.length) { g++; i = 0; }
    }
    if (g >= grupos.length) { estado.vigia?.disconnect(); fim.remove(); }
  };

  mais(Math.max(PASSO, manter ? anterior?.mostrados ?? 0 : 0));
  if (g >= grupos.length) return;
  estado.vigia = new IntersectionObserver((avisos) => {
    if (!avisos.at(-1).isIntersecting) return;
    mais(PASSO);
    // Observar de novo: se o fim continua perto, o aviso se repete.
    if (fim.isConnected) { estado.vigia.unobserve(fim); estado.vigia.observe(fim); }
  }, { root: _quemRola(alvo), rootMargin: '1500px 0px' });
  estado.vigia.observe(fim);
}

/** Para comparar textos sem ligar para acento e maiúscula. */
export const semAcento = (texto) =>
  String(texto ?? '').toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
