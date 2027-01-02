/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — papeis.js
 *  Hierarquia de contas, num lugar só
 *
 *  Administrador (suporte) > Departamental de música > Coordenador de
 *  música > Diretor e Associado > instrumentistas, vocais e convidados.
 *  Cada nível cuida dos que estão abaixo, só nas igrejas dele. O banco
 *  aplica a mesma regra (_pode_gerir); aqui é só para a tela não oferecer
 *  o que seria recusado.
 *
 *  "Líder da banda" não é papel: é escolhido em cada escala (lider-banda.js).
 *  O nome antigo fica na lista porque aparece no histórico de acessos.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { NOME_MUSICO } from './funcoes.js';

const NIVEL = Object.freeze({
  root: 0, departamental: 1, coordenador: 2, diretor: 3, associado: 3, lider_banda: 4, musico: 4, convidado: 5,
});

export const NOME_PAPEL = Object.freeze({
  root:          'Administrador',
  departamental: 'Departamental de música',
  coordenador:   'Coordenador(a) de música',
  diretor:       'Diretor de Louvor',
  associado:     'Associado',
  lider_banda:   'Líder de banda',
  musico:        NOME_MUSICO,
  convidado:     'Convidado',
});

export const COR_PAPEL = Object.freeze({
  root: 'badge-evento', departamental: 'badge-evento', coordenador: 'badge-evento', diretor: 'badge-evento',
  associado: 'badge-ensaio', lider_banda: 'badge-ensaio', musico: 'badge-culto', convidado: '',
});

/** Papéis que gerenciam escalas e equipe. */
export const PAPEIS_GESTAO = Object.freeze(['root', 'departamental', 'coordenador', 'diretor', 'associado']);

/** Departamental e Coordenador: cuidam de várias igrejas e trabalham em uma por vez. */
export const ehCoordenacao = (papel) => papel === 'departamental' || papel === 'coordenador';

/** Quem vê e cuida da lista de igrejas. */
export const cuidaDeIgrejas = (papel) => papel === 'root' || ehCoordenacao(papel);

/** Pode entrar em uma escala da igreja aberta? Quem coordena, só se também toca ou canta nela (Perfil). */
export const podeSerEscalado = (u) => u.ativo !== false && u.escalavel !== false && u.papel !== 'root' && (!ehCoordenacao(u.papel) || !!u.toca);

export const ordemPapel = (papel) => (NIVEL[papel] ?? 9) + (papel === 'associado' ? 0.5 : 0);

/** Quem tem o papel `meu` pode cadastrar e alterar quem tem o papel `dele`? */
export function podeGerir(meu, dele) {
  if (meu === 'root') return true;
  return PAPEIS_GESTAO.includes(meu) && (NIVEL[dele] ?? 0) > NIVEL[meu];
}
