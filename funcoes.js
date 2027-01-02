/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — funcoes.js
 *  O que cada pessoa toca ou canta (listas e campo de marcar)
 *
 *  O papel "musico" continua com esse valor no banco; na tela ele se
 *  chama NOME_MUSICO.
 *  A voz grave é "Baixo (voz)" para não se confundir com o instrumento.
 *  "Vocal" saiu da lista, mas quem já tem continua com ele até alguém
 *  escolher a voz certa.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { esc } from './seguranca.js';

export const NOME_MUSICO = 'Instrumentista e vocal';

export const INSTRUMENTOS = Object.freeze([
  'Violão', 'Guitarra', 'Baixo', 'Teclado', 'Piano',
  'Bateria', 'Percussão', 'Violino', 'Violoncelo', 'Flauta',
  'Trompete', 'Saxofone', 'Contrabaixo', 'Cajon', 'Pandeiro',
]);

export const VOZES = Object.freeze([
  'Soprano', 'Mezzo-soprano', 'Contralto', 'Contratenor', 'Tenor', 'Barítono', 'Baixo (voz)',
]);

const VOZ_ANTIGA = 'Vocal';
const _vozes = new Set(VOZES.map(v => v.toLowerCase()));

/** A função é de canto? Reconhece também os nomes antigos ("Vocal", "Voz"). */
export function ehVoz(funcao) {
  const f = String(funcao ?? '').trim();
  return _vozes.has(f.toLowerCase()) || /voca|voz|cant/i.test(f);
}

const _vozesPara = (atuais) => (atuais.includes(VOZ_ANTIGA) ? [...VOZES, VOZ_ANTIGA] : VOZES);

/** Caixas de marcar do cadastro e do perfil, com name="instrumento". */
export function htmlCamposFuncoes(atuais) {
  const marcadas = atuais ?? [];
  const grupo = (titulo, lista) => `
    <div class="campo-grupo">
      <span class="campo-label">${titulo}</span>
      <div class="checkbox-grupo" role="group" aria-label="${titulo}">
        ${lista.map(f => `
          <label class="checkbox-label">
            <input type="checkbox" name="instrumento" value="${f}" ${marcadas.includes(f) ? 'checked' : ''} />
            ${f === VOZ_ANTIGA ? 'Vocal (voz não informada)' : f}
          </label>
        `).join('')}
      </div>
    </div>`;
  return grupo('Instrumentos', INSTRUMENTOS) + grupo('Vozes', _vozesPara(marcadas));
}

/** Lê as caixas marcadas. Mantém a ordem que a pessoa já tinha: a primeira é a função principal. */
export function lerFuncoes(form, atuais) {
  const marcadas = [...form.querySelectorAll('[name="instrumento"]:checked')].map(cb => cb.value);
  const antes = (atuais ?? []).filter(f => marcadas.includes(f));
  return [...antes, ...marcadas.filter(f => !antes.includes(f))];
}

/** Opções para escalar a pessoa, já com a função principal dela escolhida. */
export function htmlOpcoesFuncoes(atuais) {
  const principal = atuais?.[0] ?? '';
  const grupo = (titulo, lista) => `<optgroup label="${titulo}">${lista.map(f =>
    `<option value="${esc(f)}"${f === principal ? ' selected' : ''}>${esc(f)}</option>`).join('')}</optgroup>`;
  return grupo('Instrumentos', INSTRUMENTOS) + grupo('Vozes', _vozesPara(atuais ?? []));
}
