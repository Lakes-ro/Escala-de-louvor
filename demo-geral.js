/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — demo-geral.js
 *  Visão geral do líder de música (só na demonstração)
 *
 *  Painel de leitura: bandas, cobertura de instrumentos, pendências,
 *  convites e participação, com impressão e planilha. Tudo é calculado
 *  dos mesmos dados que as outras telas usam (DB.*); nada é gravado.
 *  Banda = as escalas conduzidas por um mesmo Líder de banda.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { DB }     from './db.js';
import { Router } from './router.js';
import { Agenda } from './agenda.js';
import { esc }    from './seguranca.js';

const ID_TELA = 'tela-geral';
const DIAS_A_FRENTE = 21;
const DIAS_ATRAS    = 90;

/** O mínimo para um culto: [rótulo, instrumentos que atendem]. */
const FORMACAO = [
  ['Voz',      ['Vocal']],
  ['Harmonia', ['Violão', 'Guitarra', 'Teclado', 'Piano']],
  ['Baixo',    ['Baixo', 'Contrabaixo']],
  ['Ritmo',    ['Bateria', 'Percussão', 'Cajon', 'Pandeiro']],
];

const _somar = (dias) => { const d = new Date(); d.setDate(d.getDate() + dias); return Agenda.paraISO(d); };
const _data  = (iso) => Agenda.formatarDataExibicao(iso);
const _curta = (iso) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const _qtd   = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

async function _carregar() {
  const hoje = _somar(0), fim = _somar(DIAS_A_FRENTE), inicio = _somar(-DIAS_ATRAS);
  const [usuarios, escalas, eventos, musicas, indisp] = await Promise.all([
    DB.usuarios.listarTodos(), DB.escalas.listarPorPeriodo(inicio, fim), DB.eventos.listarFuturos(),
    DB.musicas.listarTodas(), DB.indisponiveis.listar(),
  ]);
  const pessoa = new Map(usuarios.map(u => [u.cpf, u]));
  const cultos = (await Promise.all(escalas.filter(e => e.tipoCulto !== 'ensaio-sexta').map(async e => ({
    ...e, equipe: (await DB.alocacoes.buscarPorEscala(e.id)).map(a => ({ ...a, pessoa: pessoa.get(a.cpf) })),
  })))).sort((a, b) => (a.dataISO + a.horaInicio).localeCompare(b.dataISO + b.horaInicio));
  const futuros  = cultos.filter(e => e.dataISO >= hoje);
  const passados = cultos.filter(e => e.dataISO < hoje);
  const semEscala = Agenda.gerarAgendaFixa(hoje, fim)
    .filter(i => i.tipoCulto !== 'ensaio-sexta' && !futuros.some(e => e.tipoCulto === i.tipoCulto && e.dataISO === i.dataISO));
  const convites = await Promise.all(eventos.map(async ev => ({ ...ev, respostas: await DB.respostas.buscarPorEvento(ev.id) })));
  return { usuarios, pessoa, musicas, indisp, futuros, passados, semEscala, convites };
}

const _liderDe = (e) => e.equipe.find(a => a.pessoa?.papel === 'lider_banda');
const _falta   = (e) => FORMACAO.filter(([, serve]) => !e.equipe.some(a => serve.includes(a.instrumento))).map(([rotulo]) => rotulo);

function _pendencias(d) {
  const p = [];
  d.semEscala.forEach(i => p.push({ dataISO: i.dataISO, onde: i.titulo, oque: 'Escala ainda não criada', rota: 'escalas' }));
  d.futuros.forEach(e => {
    const add = (oque) => p.push({ dataISO: e.dataISO, onde: e.titulo, oque, rota: 'escala', params: { id: String(e.id) } });
    if (!e.musicaIds?.length) add('Sem músicas definidas');
    if (!_liderDe(e)) add('Sem líder de banda');
    const falta = _falta(e);
    if (falta.length) add(`Falta ${falta.join(', ').toLowerCase()}`);
    e.equipe.filter(a => d.indisp.some(i => i.cpf === a.cpf && i.dataISO === e.dataISO))
      .forEach(a => add(`${a.pessoa?.nome ?? 'Alguém'} avisou que não pode`));
  });
  return p.sort((a, b) => a.dataISO.localeCompare(b.dataISO));
}

function _bandas(d) {
  const mapa = new Map();
  [...d.passados, ...d.futuros].forEach(e => {
    const lider = _liderDe(e);
    if (!lider) return;
    const b = mapa.get(lider.cpf) ?? { lider: lider.pessoa.nome, nome: '', pessoas: new Map(), feitos: 0, proximo: null };
    b.nome = e.titulo?.match(/Banda [^·|]+/)?.[0].trim() || b.nome || `Banda de ${lider.pessoa.nome}`;
    e.equipe.forEach(a => a.pessoa && b.pessoas.set(a.pessoa.nome, a.instrumento));
    if (d.passados.includes(e)) b.feitos++; else b.proximo ??= e;
    mapa.set(lider.cpf, b);
  });
  return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function _participacao(d) {
  const vezes = new Map(d.usuarios.map(u => [u.cpf, 0]));
  d.passados.forEach(e => e.equipe.forEach(a => vezes.has(a.cpf) && vezes.set(a.cpf, vezes.get(a.cpf) + 1)));
  return d.usuarios.filter(u => !['diretor', 'associado'].includes(u.papel))
    .map(u => ({ nome: u.nome, instrumentos: (u.instrumentos ?? []).join(', '), vezes: vezes.get(u.cpf) }))
    .sort((a, b) => b.vezes - a.vezes || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/* ─── HTML ───────────────────────────────────────────────────────── */
const _secao = (id, titulo, corpo) => `
  <section class="dash-secao" id="${id}" aria-labelledby="${id}-t">
    <h2 class="dash-secao-titulo" id="${id}-t">${titulo}</h2>${corpo}
  </section>`;
const _botaoVer = (rota, params, rotulo) =>
  `<button class="btn-link geral-nao-imprime" type="button" data-rota="${rota}" data-params='${esc(JSON.stringify(params ?? {}))}' aria-label="${esc(rotulo)}">Ver</button>`;

function _html(d) {
  const pend = _pendencias(d), bandas = _bandas(d), part = _participacao(d);
  const totalCultos = d.futuros.length + d.semEscala.length;
  const numeros = [
    [d.usuarios.length, 'pessoas ativas'], [bandas.length, 'bandas'],
    [`${d.futuros.length}/${totalCultos}`, 'cultos com escala'], [pend.length, pend.length === 1 ? 'pendência' : 'pendências'],
  ];
  const semCifra = d.musicas.filter(m => !m.cifra).length;
  const nuncaTocou = part.filter(p => !p.vezes);
  const maximo = Math.max(1, ...part.map(p => p.vezes));
  return `
    <div class="inner-page geral">
      <div class="geral-topo">
        <div><h1 class="geral-titulo">Visão geral</h1>
          <p class="campo-dica">Próximos ${DIAS_A_FRENTE} dias e últimos ${DIAS_ATRAS} dias</p></div>
        <div class="geral-acoes geral-nao-imprime" id="geral-relatorios">
          <button class="btn-acao-pequeno" id="geral-imprimir" type="button">Imprimir</button>
          <button class="btn-acao-pequeno" id="geral-planilha" type="button">Baixar planilha</button>
        </div>
      </div>
      <dl class="geral-numeros">${numeros.map(([n, r]) => `<div><dd>${n}</dd><dt>${r}</dt></div>`).join('')}</dl>

      ${_secao('geral-pendencias', 'O que precisa de atenção', pend.length ? `
        <ul class="geral-lista">${pend.map(p => `
          <li><div><strong>${esc(p.oque)}</strong><span>${esc(p.onde)} · ${esc(_data(p.dataISO))}</span></div>
            ${_botaoVer(p.rota, p.params, `Ver ${p.onde}`)}</li>`).join('')}</ul>`
        : '<p class="escala-vazio">Nada pendente nos próximos cultos.</p>')}

      ${_secao('geral-cobertura', 'Cobertura de instrumentos', `
        <div class="geral-tabela"><table>
          <thead><tr><th scope="col">Culto</th>${FORMACAO.map(([r]) => `<th scope="col">${r}</th>`).join('')}</tr></thead>
          <tbody>${d.futuros.map(e => {
            const falta = _falta(e);
            return `<tr><th scope="row">${_curta(e.dataISO)} <span>${esc(e.titulo.replace(/^Culto de /, ''))}</span></th>${FORMACAO.map(([r]) =>
              falta.includes(r) ? '<td class="geral-falta">Falta</td>' : '<td class="geral-ok">Ok</td>').join('')}</tr>`;
          }).join('')}</tbody></table></div>`)}

      ${_secao('geral-bandas', 'Bandas', `
        <div class="geral-bandas">${bandas.map(b => `
          <article class="dash-card">
            <h3>${esc(b.nome)}</h3>
            <p class="campo-dica">Líder: ${esc(b.lider)} · ${_qtd(b.feitos, 'culto', 'cultos')} em ${DIAS_ATRAS} dias</p>
            <ul class="geral-formacao">${[...b.pessoas].map(([n, i]) => `<li>${esc(n)} <span>${esc(i)}</span></li>`).join('')}</ul>
            ${b.proximo ? `<p class="geral-proximo">Próximo: ${esc(_data(b.proximo.dataISO))} ${_botaoVer('escala', { id: String(b.proximo.id) }, `Ver próxima escala da ${b.nome}`)}</p>` : ''}
          </article>`).join('')}</div>`)}

      ${_secao('geral-convites', 'Respostas aos convites', d.convites.length ? `
        <ul class="geral-lista">${d.convites.map(ev => {
          const n = (s) => ev.respostas.filter(r => r.status === s).length;
          return `<li><div><strong>${esc(ev.titulo)}</strong><span>${esc(_data(ev.dataISO))} · ${_qtd(n('confirmado'), 'confirmado', 'confirmados')}, ${n('talvez')} talvez, ${_qtd(n('nao-posso'), 'não pode', 'não podem')}, ${d.usuarios.length - ev.respostas.length} sem resposta</span></div>
            ${_botaoVer('eventos', {}, `Ver ${ev.titulo}`)}</li>`;
        }).join('')}</ul>` : '<p class="escala-vazio">Nenhum evento aberto.</p>')}

      ${_secao('geral-participacao', 'Participação', `
        <p class="campo-dica">Cultos em que cada pessoa esteve escalada nos últimos ${DIAS_ATRAS} dias.${nuncaTocou.length ? ` Ainda sem nenhum: ${nuncaTocou.map(p => esc(p.nome)).join(', ')}.` : ''}</p>
        <ul class="geral-barras">${part.filter(p => p.vezes).map(p => `
          <li><span>${esc(p.nome)}</span><i style="--parte:${Math.round(p.vezes / maximo * 100)}%"></i><b>${p.vezes}</b></li>`).join('')}</ul>
        ${semCifra ? `<p class="campo-dica">${_qtd(semCifra, 'música ainda está', 'músicas ainda estão')} sem cifra no catálogo.</p>` : ''}`)}
    </div>`;
}

/* ─── Planilha ───────────────────────────────────────────────────── */
function _baixarPlanilha(d) {
  const titulo = new Map(d.musicas.map(m => [m.id, m.titulo]));
  // Aspas em tudo; texto que começa com = + - @ não pode virar fórmula no Excel.
  const celula = (v) => `"${String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
  const linhas = [['Data', 'Hora', 'Culto', 'Pessoa', 'Instrumento', 'Músicas', 'Observação: dados fictícios da demonstração']];
  [...d.passados, ...d.futuros].forEach(e => {
    const musicas = (e.musicaIds ?? []).map(id => titulo.get(id)).filter(Boolean).join(', ');
    (e.equipe.length ? e.equipe : [{}]).forEach(a => linhas.push([
      e.dataISO.split('-').reverse().join('/'), e.horaInicio, e.titulo, a.pessoa?.nome, a.instrumento, musicas]));
  });
  const arquivo = new Blob(['\ufeff' + linhas.map(l => l.map(celula).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(arquivo), download: 'escalas-demonstracao.csv' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

async function renderizar() {
  const tela = document.getElementById(ID_TELA);
  try {
    const d = await _carregar();
    tela.innerHTML = _html(d);
    tela.querySelector('#geral-imprimir').addEventListener('click', () => window.print());
    tela.querySelector('#geral-planilha').addEventListener('click', () => _baixarPlanilha(d));
    tela.querySelectorAll('[data-rota]').forEach(b =>
      b.addEventListener('click', () => Router.navegar(b.dataset.rota, JSON.parse(b.dataset.params))));
  } catch (e) {
    console.error('[Visão geral]', e);
    tela.innerHTML = '<div class="inner-page"><p class="dash-erro">Não foi possível montar a visão geral.</p></div>';
  }
}

export const TelaGeral = {
  init() {
    if (document.getElementById(ID_TELA)) return;
    const s = Object.assign(document.createElement('section'), { id: ID_TELA, className: 'tela' });
    s.dataset.tela = 'geral';
    s.setAttribute('aria-hidden', 'true');
    document.getElementById('container-app').appendChild(s);
    document.addEventListener('7tom:rota-entrada', ev => { if (ev.detail.rota === 'geral') ev.detail.esperar?.(renderizar()); });
    document.addEventListener('7tom:dados-atualizados', () => { if (Router.rotaAtual === 'geral') renderizar(); });
  },
};
