/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — funcoes.js
 *  O que cada pessoa toca ou canta (listas e campo de marcar)
 *
 *  O papel "musico" continua com esse valor no banco; na tela ele se
 *  chama "Instrumentista", "Vocal" ou "Instrumentista e vocal", conforme
 *  o que está marcado. Os três têm as mesmas permissões.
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

/** Opções do cadastro para o papel "musico": o que cada uma deixa marcar. */
export const OPCOES_MUSICO = Object.freeze([
  { valor: 'musico',            label: NOME_MUSICO,      tocar: true,  cantar: true },
  { valor: 'musico:instrumento', label: 'Instrumentista', tocar: true,  cantar: false },
  { valor: 'musico:voz',         label: 'Vocal',          tocar: false, cantar: true },
]);

const VOZ_ANTIGA = 'Vocal';
const _vozes = new Set(VOZES.map(v => v.toLowerCase()));

/** A função é de canto? Reconhece também os nomes antigos ("Vocal", "Voz"). */
export function ehVoz(funcao) {
  const f = String(funcao ?? '').trim();
  return _vozes.has(f.toLowerCase()) || /voca|voz|cant/i.test(f);
}

/** Opção que corresponde ao que a pessoa já tem marcado. Nada marcado = a opção geral. */
export function opcaoDoMusico(funcoes) {
  const f = (funcoes ?? []).filter(Boolean);
  const canta = f.some(ehVoz), toca = f.some(x => !ehVoz(x));
  return OPCOES_MUSICO[canta === toca ? 0 : toca ? 1 : 2];
}

/** Nome do papel na tela; só o "musico" depende do que a pessoa faz. */
export const nomeMusico = (funcoes) => opcaoDoMusico(funcoes).label;

const _vozesPara = (atuais) => (atuais.includes(VOZ_ANTIGA) ? [...VOZES, VOZ_ANTIGA] : VOZES);

/** Caixas de marcar do cadastro e do perfil, com name="instrumento". */
export function htmlCamposFuncoes(atuais) {
  const marcadas = atuais ?? [];
  const grupo = (titulo, lista, tipo) => `
    <div class="campo-grupo" data-funcoes="${tipo}">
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
  return grupo('Instrumentos', INSTRUMENTOS, 'tocar') + grupo('Vozes', _vozesPara(marcadas), 'cantar');
}

/**
 * Mostra só as caixas que combinam com o papel escolhido. O que já estava
 * marcado e ficou escondido não é salvo, e a pessoa é avisada disso; se ela
 * voltar a opção, as marcas voltam.
 * @param {HTMLFormElement} form
 * @param {HTMLSelectElement} select — papel na equipe
 * @param {HTMLElement} aviso
 */
export function filtrarFuncoesPeloPapel(form, select, aviso) {
  const aplicar = () => {
    const opcao = OPCOES_MUSICO.find(o => o.valor === select.value) ?? OPCOES_MUSICO[0];
    const escondidas = [];
    form.querySelectorAll('[data-funcoes]').forEach(g => {
      g.hidden = !opcao[g.dataset.funcoes];
      if (g.hidden) g.querySelectorAll(':checked').forEach(cb => escondidas.push(cb.value));
    });
    aviso.hidden = !escondidas.length;
    aviso.textContent = escondidas.length
      ? `Ao salvar, sai do cadastro: ${escondidas.join(', ')}. Para manter, escolha "${NOME_MUSICO}".` : '';
  };
  select.addEventListener('change', aplicar);
  aplicar();
}

/** Confere se o marcado combina com a opção escolhida. @returns {string} mensagem de erro, ou '' */
export function conferirFuncoes(valorPapel, funcoes) {
  const opcao = OPCOES_MUSICO.find(o => o.valor === valorPapel);
  if (!opcao) return '';
  const canta = funcoes.some(ehVoz), toca = funcoes.some(f => !ehVoz(f));
  if (opcao.tocar && opcao.cantar) {
    if (canta === toca) return '';   // os dois, ou nada informado ainda
    return toca ? `Marque também uma voz, ou escolha "Instrumentista" no papel.`
                : `Marque também um instrumento, ou escolha "Vocal" no papel.`;
  }
  if (opcao.tocar && !toca)   return 'Marque pelo menos um instrumento.';
  if (opcao.cantar && !canta) return 'Marque pelo menos uma voz.';
  return '';
}

/** Lê as caixas marcadas que estão à vista. Mantém a ordem que a pessoa já tinha: a primeira é a função principal. */
export function lerFuncoes(form, atuais) {
  const marcadas = [...form.querySelectorAll('[data-funcoes]:not([hidden]) [name="instrumento"]:checked')].map(cb => cb.value);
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
