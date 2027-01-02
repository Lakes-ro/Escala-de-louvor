/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — cartao-igrejas.js
 *  "Igrejas" na tela inicial do administrador, do Departamental e do
 *  Coordenador: quantas são, quantas têm dúvida, e o caminho para a lista.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { DB } from './db.js';
import { Router } from './router.js';

export const htmlCartaoIgrejas = () => `
  <section class="dash-secao gestao-secao" aria-labelledby="titulo-cartao-igrejas">
    <h2 id="titulo-cartao-igrejas" class="dash-secao-titulo">Igrejas</h2>
    <button class="gestao-ferramenta cartao-igrejas" type="button" data-cartao-igrejas>
      <strong>Ver todas as igrejas</strong><span>Adicionar, corrigir e resolver dúvidas</span>
    </button>
    <button class="btn-link" type="button" data-cartao-duvidas hidden></button>
  </section>`;

/** Os números chegam depois, sem segurar a tela inicial. */
export async function preencherCartaoIgrejas(tela) {
  const todas = tela.querySelector('[data-cartao-igrejas]'), duvidas = tela.querySelector('[data-cartao-duvidas]');
  if (!todas) return;
  todas.addEventListener('click', () => Router.navegar('igrejas'));
  duvidas.addEventListener('click', () => Router.navegar('igrejas', { filtro: 'duvidas' }));
  const { data } = await DB.igrejas.listar().catch(() => ({}));
  if (!data || !todas.isConnected) return;
  const n = data.igrejas.filter(i => i.duvida).length;
  todas.querySelector('strong').textContent = data.igrejas.length === 1 ? '1 igreja' : `${data.igrejas.length} igrejas`;
  duvidas.textContent = n === 1 ? '1 dúvida para resolver' : `${n} dúvidas para resolver`;
  duvidas.hidden = !n;
}
