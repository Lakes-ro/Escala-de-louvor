/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — lider-banda.js
 *  Líder da banda de cada escala
 *
 *  Quem monta a escala escolhe o líder, e pode trocar quando quiser. O
 *  líder ajusta tom, músicas, ordem e observações só naquela escala. No
 *  ensaio oficial sem líder próprio vale o do culto principal da semana.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { DB } from './db.js';
import { Agenda } from './agenda.js';
import { esc } from './seguranca.js';
import { ehCoordenacao } from './papeis.js';

/**
 * Opções do campo "Líder da banda": quem está na escala, depois quem já
 * liderou, depois o resto da equipe.
 * @param {{ tipoCulto: string, dataISO: string, alocacoes?: Object[] }} dados
 */
export async function htmlOpcoesLider({ tipoCulto, dataISO, alocacoes = [] }) {
  const [usuarios, todas, indisp] = await Promise.all([
    DB.usuarios.listarTodos(), DB.alocacoes.listarLideres(), DB.indisponiveis.listar().catch(() => []),
  ]);
  const naoPode    = new Set(indisp.filter(i => i.dataISO === dataISO).map(i => i.cpf));
  const naEscala   = new Set(alocacoes.map(a => a.cpf));
  const jaLiderou  = new Set(todas);
  const atual      = alocacoes.find(a => a.lider && !a.liderHerdado)?.cpf ?? '';
  const pessoas    = usuarios
    .filter(u => u.cpf === atual || (u.ativo !== false && u.escalavel !== false && u.papel !== 'root' && !ehCoordenacao(u.papel)))
    .sort((a, b) => (a.nome ?? '').localeCompare(b.nome ?? '', 'pt-BR'));
  const grupos = [
    ['Na escala',    pessoas.filter(u => naEscala.has(u.cpf))],
    ['Já lideraram', pessoas.filter(u => !naEscala.has(u.cpf) && jaLiderou.has(u.cpf))],
    ['Equipe',       pessoas.filter(u => !naEscala.has(u.cpf) && !jaLiderou.has(u.cpf))],
  ];
  const vazio = tipoCulto === 'ensaio-sexta' ? `O mesmo do ${Agenda.rotuloCulto('sabado-manha')}` : 'Escolher depois';
  return `<option value="">${esc(vazio)}</option>` + grupos.filter(([, l]) => l.length).map(([titulo, lista]) => `
    <optgroup label="${titulo}">${lista.map(u =>
      `<option value="${esc(u.cpf)}"${u.cpf === atual ? ' selected' : ''}>${esc(u.nome)}${naoPode.has(u.cpf) ? ' (não pode nesta data)' : ''}</option>`).join('')}
    </optgroup>`).join('');
}

/**
 * Troca o líder da escala ('' = sem líder). Quem ainda não está nela entra
 * com a função principal do cadastro.
 * @returns {Promise<{ ok: boolean, recusado?: boolean, erro?: string }>}
 */
export async function definirLider(escalaId, cpf) {
  const escala = await DB.escalas.buscarPorId(escalaId);
  const proprias = (await DB.alocacoes.buscarPorEscala(escalaId)).filter(a => !a.herdada);
  const atual = proprias.find(a => a.lider && !a.liderHerdado);
  if (!cpf) {
    return atual ? DB.alocacoes.salvarRemoto({ ...atual, lider: false }, escala?.remotoId) : { ok: true };
  }
  const pessoa = await DB.usuarios.buscarPorCPF(cpf);
  const daqui  = proprias.find(a => a.cpf === cpf);
  // No ensaio, quem vem do culto principal mantém a função que tem nele.
  const herdada = daqui ? null : (await DB.alocacoes.buscarPorEscala(escalaId)).find(a => a.cpf === cpf);
  return DB.alocacoes.salvarRemoto({
    ...(daqui ?? { cpf, instrumento: herdada?.instrumento || pessoa?.instrumentoPrincipal || pessoa?.instrumentos?.[0] || '' }),
    escalaId, lider: true,
  }, escala?.remotoId);
}
