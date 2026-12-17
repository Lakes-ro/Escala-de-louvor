/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — seguranca.js
 *  Utilitários para montar HTML com texto vindo de pessoas
 *  (nomes, títulos, letras, mensagens, links).
 *
 *  Regra do projeto: todo valor que não foi escrito no próprio código
 *  passa por esc() antes de entrar num innerHTML ou atributo.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

const _MAPA = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapa texto para uso seguro dentro de HTML e de atributos. */
export function esc(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, c => _MAPA[c]);
}

/**
 * Devolve o link só se ele for http(s); qualquer outra coisa
 * (javascript:, data:, texto solto) vira string vazia.
 */
export function urlSegura(valor) {
  const texto = String(valor ?? '').trim();
  if (!texto) return '';
  try {
    const url = new URL(texto);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}
