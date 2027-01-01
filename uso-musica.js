/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — uso-musica.js
 *  Quando cada música foi usada nos cultos, para ajudar a não repetir.
 *
 *  Lê só as escalas guardadas no aparelho (últimos 6 meses), então
 *  funciona sem internet. Ensaio não conta como uso. Vale o que está na
 *  escala: troca feita na hora do culto e não anotada não aparece.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { DB }     from './db.js';
import { Agenda } from './agenda.js';

const _ehEnsaio = (e) => [e.tipo, e.tipoCulto].some(t => String(t ?? '').startsWith('ensaio'));

/**
 * O servidor só manda a cada pessoa as escalas da igreja dela.
 * @returns {Promise<Map<number, {ultima: string, proxima: string}>|null>}
 *          datas ISO ('' = nenhuma) por id de música; null = nenhum culto guardado no aparelho
 */
export async function usoDasMusicas() {
  const hoje   = Agenda.paraISO(new Date());
  const cultos = (await DB.escalas.listarPorPeriodo('2000-01-01', '2999-12-31'))
    .filter(e => !_ehEnsaio(e));
  if (!cultos.length) return null;

  const uso = new Map();
  for (const { dataISO, musicaIds } of cultos) {
    for (const id of musicaIds ?? []) {
      const u = uso.get(id) ?? { ultima: '', proxima: '' };
      if (dataISO < hoje) { if (dataISO > u.ultima) u.ultima = dataISO; }
      else if (!u.proxima || dataISO < u.proxima) u.proxima = dataISO;
      uso.set(id, u);
    }
  }
  return uso;
}

const _dia = (iso) => Agenda.formatarDataExibicao(iso).toLowerCase();   // "sábado, 26 dez"

function _haQuanto(iso) {
  const dias = Math.round((Agenda.deISO(Agenda.paraISO(new Date())) - Agenda.deISO(iso)) / 86400000);
  return dias === 1 ? 'ontem' : `há ${dias} dias`;
}

/**
 * Frase pronta, ou '' quando a música não está em nenhum culto.
 * A versão da igreja soma o uso da música do catálogo de onde ela veio.
 */
export function textoUso(uso, musica) {
  const usos    = [musica.id, musica.origemId].map(id => uso?.get(id)).filter(Boolean);
  const ultima  = usos.map(u => u.ultima).sort().at(-1);
  const proxima = usos.map(u => u.proxima).filter(Boolean).sort()[0];
  return [
    ultima  ? `Última vez: ${_dia(ultima)} (${_haQuanto(ultima)})` : '',
    proxima ? `Já marcada para ${proxima === Agenda.paraISO(new Date()) ? 'hoje' : _dia(proxima)}` : '',
  ].filter(Boolean).join(' · ');
}
