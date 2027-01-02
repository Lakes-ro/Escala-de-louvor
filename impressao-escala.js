/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — impressao-escala.js
 *  Folha A4 da escala (o que sai no papel ou no PDF)
 *
 *  A folha é separada da tela: fica escondida no uso normal e só ela
 *  é impressa. Foi pensada para quem não é músico também entender:
 *  data por extenso, equipe por função e o nome do tom ao lado da letra.
 *  O tamanho da letra se ajusta para caber em uma página.
 *  Estilos: style-componentes.css, seção 11.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { Agenda } from './agenda.js';
import { esc } from './seguranca.js';
import { EH_IOS } from './aparelho.js';

const ORDEM_FUNCOES = [
  'vocal', 'soprano', 'mezzo-soprano', 'contralto', 'contratenor', 'tenor', 'barítono', 'baixo (voz)',
  'teclado', 'piano', 'violão', 'guitarra', 'baixo', 'contrabaixo',
  'bateria', 'percussão', 'cajon', 'pandeiro', 'violino', 'violoncelo',
  'flauta', 'saxofone', 'trompete',
];
const SEM_FUNCAO = 'A definir';

const NOTAS = { C: 'Dó', D: 'Ré', E: 'Mi', F: 'Fá', G: 'Sol', A: 'Lá', B: 'Si' };

/* Da maior para a menor letra; a primeira que couber na página é usada. */
const ESCALAS_LETRA = [1.15, 1.05, 0.96, 0.88, 0.8];

/** "F#m" → "Fá sustenido menor". Vazio quando não reconhece. */
function nomeDoTom(tom) {
  const p = /^([A-G])([#b])?(m)?$/.exec((tom ?? '').trim());
  if (!p) return '';
  return NOTAS[p[1]]
    + (p[2] === '#' ? ' sustenido' : p[2] === 'b' ? ' bemol' : '')
    + (p[3] ? ' menor' : '');
}

/** "2027-01-01" → "Sexta-feira, 1 de janeiro de 2027". */
function dataPorExtenso(dataISO) {
  const d = new Date(`${dataISO}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const t = d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** "19:30" → "19h30"; "09:00" → "9h". */
function horaFalada(hora) {
  const p = /^(\d{1,2}):(\d{2})/.exec(hora ?? '');
  return p ? `${Number(p[1])}h${p[2] === '00' ? '' : p[2]}` : (hora ?? '');
}

/** Junta as pessoas por função, vozes primeiro. */
function _porFuncao(alocacoes, usuarios) {
  const grupos = new Map();
  for (const a of alocacoes) {
    const funcao = (a.instrumento ?? '').trim() || SEM_FUNCAO;
    const chave  = funcao.toLowerCase();
    if (!grupos.has(chave)) grupos.set(chave, { funcao, pessoas: [] });
    grupos.get(chave).pessoas.push({
      // Nunca cai para o CPF: o papel circula na igreja.
      nome: usuarios.find(u => u.cpf === a.cpf)?.nome ?? 'Membro da equipe',
      herdada: !!a.herdada,
      lider:   !!a.lider,
    });
  }
  const posicao = (chave) => {
    if (chave === SEM_FUNCAO.toLowerCase()) return 99;
    const i = ORDEM_FUNCOES.indexOf(chave);
    return i < 0 ? 98 : i;
  };
  return [...grupos.entries()].sort(([a], [b]) => posicao(a) - posicao(b)).map(([, g]) => g);
}

function _htmlMusicas(musicas, tomDe) {
  if (!musicas.length) return '<p class="folha-vazio">As músicas ainda não foram escolhidas.</p>';
  return `
    <ol class="folha-musicas">
      ${musicas.map((m, i) => {
        const tom = tomDe(m);
        const nome = nomeDoTom(tom);
        return `
        <li class="folha-musica">
          <span class="folha-num">${i + 1}</span>
          <span class="folha-musica-info">
            <span class="folha-musica-titulo">${esc(m.titulo)}</span>
            ${m.autor ? `<span class="folha-musica-autor">${esc(m.autor)}</span>` : ''}
          </span>
          ${tom ? `
          <span class="folha-tom">
            <span class="folha-tom-nome">Tom${nome ? ` ${nome}` : ''}</span>
            <span class="folha-tom-letra">${esc(tom)}</span>
          </span>` : ''}
        </li>`;
      }).join('')}
    </ol>`;
}

function _htmlEquipe(alocacoes, usuarios) {
  if (!alocacoes.length) return '<p class="folha-vazio">A equipe ainda não foi escalada.</p>';
  const herdadas = alocacoes.filter(a => a.herdada).length;
  const misto    = herdadas > 0 && herdadas < alocacoes.length;
  const sabado   = esc(Agenda.rotuloCulto('sabado-manha'));
  const nota = !herdadas ? ''
    : misto ? `* Também na escala do ${sabado}.`
    : `É a mesma equipe do ${sabado}.`;
  return `
    <ul class="folha-equipe">
      ${_porFuncao(alocacoes, usuarios).map(g => `
        <li class="folha-funcao">
          <span class="folha-funcao-nome">${esc(g.funcao)}</span>
          <span class="folha-pessoas">
            ${g.pessoas.map(p => `<span>${esc(p.nome)}${p.lider ? ' (líder da banda)' : ''}${misto && p.herdada ? ' *' : ''}</span>`).join('')}
          </span>
        </li>`).join('')}
    </ul>
    ${nota ? `<p class="folha-nota">${nota}</p>` : ''}`;
}

/**
 * @param {{ escala: Object, musicas: Object[], alocacoes: Object[],
 *           usuarios: Object[], tomDe: (m: Object) => string }} dados
 */
export function htmlFolhaEscala({ escala, musicas, alocacoes, usuarios, tomDe }) {
  const label = Agenda.rotuloCulto(escala.tipoCulto);
  const hora  = horaFalada(escala.horaInicio);
  const obs   = (escala.observacoes ?? '').trim();
  return `
    <article class="folha-escala" id="folha-escala" aria-hidden="true">
      <header class="folha-topo">
        <div class="folha-linha-marca">
          <span>${escala.titulo && escala.titulo !== label ? esc(label) : 'Escala de louvor'}</span>
          <span class="folha-marca">7° Tom</span>
        </div>
        <p class="folha-titulo">${esc(escala.titulo || label)}</p>
        <p class="folha-quando">${esc(dataPorExtenso(escala.dataISO))}${hora ? `, às <strong>${esc(hora)}</strong>` : ''}</p>
      </header>
      <section class="folha-bloco">
        <p class="folha-secao">Músicas, na ordem</p>
        ${_htmlMusicas(musicas, tomDe)}
      </section>
      <section class="folha-bloco folha-junto">
        <p class="folha-secao">Equipe</p>
        ${_htmlEquipe(alocacoes, usuarios)}
      </section>
      <section class="folha-bloco folha-junto" id="folha-obs"${obs ? '' : ' hidden'}>
        <p class="folha-secao">Observações</p>
        <p class="folha-obs-texto">${esc(obs)}</p>
      </section>
    </article>`;
}

/** Copia o que está digitado e escolhe a maior letra que cabe em uma página. */
function _ajustarFolha() {
  const folha = document.querySelector('.tela-ativa .folha-escala');
  if (!folha) return;

  const campo = document.getElementById('campo-observacoes');
  if (campo) {
    const texto = campo.value.trim();
    folha.querySelector('.folha-obs-texto').textContent = texto;
    folha.querySelector('#folha-obs').hidden = !texto;
  }

  // Na demonstração, o aviso de dados fictícios vai dentro da folha.
  if (document.getElementById('demo-faixa')) {
    folha.querySelector('.folha-marca').textContent = '7° Tom · Demonstração, dados fictícios';
  }

  folha.classList.add('folha-medindo');
  // O iPhone pode somar a própria margem à da folha: sobra uma folga para ele.
  const mm     = folha.getBoundingClientRect().width / 210;
  const limite = (EH_IOS ? 268 : 295) * mm;
  for (const escala of ESCALAS_LETRA) {
    folha.style.setProperty('--folha-letra', escala);
    if (folha.getBoundingClientRect().height <= limite) break;
  }
  folha.classList.remove('folha-medindo');
}

// Vale para o botão da tela e para o Ctrl+P / menu do navegador.
window.addEventListener('beforeprint', _ajustarFolha);
