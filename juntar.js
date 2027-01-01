/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — juntar.js
 *  Junta o que duas pessoas mudaram na mesma escala ou música quando uma
 *  delas estava sem internet.
 *
 *  Compara três versões: a BASE (como estava no servidor antes da mudança
 *  offline), a MINHA (deste aparelho) e a da EQUIPE (servidor agora).
 *    • só um lado mexeu no campo → vale o lado que mexeu;
 *    • listas de músicas → ficam as que cada um acrescentou e saem as que
 *      cada um tirou;
 *    • textos livres (observações) → ficam os dois textos;
 *    • os dois mudaram o mesmo campo → vale a minha, e o campo volta em
 *      `conflitos` para quem chamou decidir o que fazer.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

export const CAMPOS_ESCALA = Object.freeze({
  tipoCulto:   { vazio: null },
  titulo:      { vazio: '' },
  dataISO:     { vazio: '' },
  horaInicio:  { vazio: '' },
  musicaIds:   { vazio: [], junta: 'lista' },
  observacoes: { vazio: '', junta: 'texto' },
});

export const CAMPOS_MUSICA = Object.freeze({
  titulo:       { vazio: '' },
  autor:        { vazio: '' },
  tom:          { vazio: '' },
  cifra:        { vazio: '' },
  colecao:      { vazio: '' },
  urlPartitura: { vazio: '' },
  tags:         { vazio: [], junta: 'lista' },
});

export const mudou = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);

const JUNTAR = {
  lista(minha, equipe, base) {
    const eram = new Set(base), deles = new Set(equipe);
    const ficam = minha.filter(x => !eram.has(x) || deles.has(x));         // sai o que a equipe tirou
    return [...ficam, ...equipe.filter(x => !eram.has(x) && !minha.includes(x))];   // entra o que ela pôs
  },
  texto(minha, equipe) {
    const [m, e] = [minha.trim(), equipe.trim()];
    if (!m || e.includes(m)) return equipe;
    if (!e || m.includes(e)) return minha;
    return `${equipe}\n\n${minha}`;
  },
};

/**
 * @returns {{ valor: Object, conflitos: string[], juntou: boolean }}
 *   juntou = a equipe também tinha mexido, e o resultado não é só a minha versão.
 */
export function juntarCampos(minha, equipe, base, campos) {
  const valor = {}, conflitos = [];
  let juntou = false;
  for (const [campo, { vazio, junta }] of Object.entries(campos)) {
    const m = minha[campo] ?? vazio, e = equipe[campo] ?? vazio, b = base[campo] ?? vazio;
    if (!mudou(m, e) || !mudou(e, b)) { valor[campo] = m; continue; }   // iguais, ou só eu mexi
    juntou = true;
    if (!mudou(m, b))  valor[campo] = e;                                // só a equipe mexeu
    else if (junta)    valor[campo] = JUNTAR[junta](m, e, b);
    else             { valor[campo] = m; conflitos.push(campo); }
  }
  return { valor, conflitos, juntou };
}
