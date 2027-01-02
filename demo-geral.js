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
import { VOZES, ehVoz } from './funcoes.js';
import { criarPlanilha } from './planilha.js';

const ID_TELA = 'tela-geral';
const DIAS_A_FRENTE = 21;
const DIAS_ATRAS    = 90;
const MINUTOS_DE_CULTO = 120;   // dois compromissos que começam com menos que isso de diferença se chocam

/** O mínimo para um culto: [rótulo, instrumentos que atendem]. */
const FORMACAO = [
  ['Voz',      ['Vocal', ...VOZES]],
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
  return { usuarios, pessoa, musicas, indisp, futuros, passados, semEscala, convites, compromissos: _compromissos(futuros, convites) };
}

const _liderDe = (e) => e.equipe.find(a => a.pessoa?.papel === 'lider_banda');
/** Nome escrito no título da escala; sem ele, o do líder de banda. */
const _nomeBanda = (e) => e.titulo?.match(/Banda [^·|]+/)?.[0].trim() || (_liderDe(e) ? `Banda de ${_liderDe(e).pessoa.nome}` : '');
const _falta   = (e) => FORMACAO.filter(([, serve]) => !e.equipe.some(a => serve.includes(a.instrumento))).map(([rotulo]) => rotulo);

/* ─── Conflitos e substitutos ────────────────────────────────────── */
const _minutos = (hora) => { const [h, m] = (hora || '0:0').split(':').map(Number); return h * 60 + m; };
const _chocam  = (a, b) => a.dataISO === b.dataISO && Math.abs(_minutos(a.hora) - _minutos(b.hora)) < MINUTOS_DE_CULTO;

/** Onde cada pessoa já disse que estará: escalas de culto e convites confirmados. */
function _compromissos(futuros, convites) {
  return [
    ...futuros.flatMap(e => e.equipe.map(a => ({ cpf: a.cpf, dataISO: e.dataISO, hora: e.horaInicio, onde: e.titulo }))),
    ...convites.flatMap(ev => ev.respostas.filter(r => r.status === 'confirmado')
      .map(r => ({ cpf: r.cpf, dataISO: ev.dataISO, hora: ev.horaInicio, onde: ev.titulo }))),
  ];
}
function _conflitos(d) {
  return d.compromissos.flatMap((a, i) => d.compromissos.slice(i + 1)
    .filter(b => b.cpf === a.cpf && _chocam(a, b))
    .map(b => ({ nome: d.pessoa.get(a.cpf)?.nome ?? 'Alguém', a, b })))
    .sort((x, y) => x.a.dataISO.localeCompare(y.a.dataISO) || x.nome.localeCompare(y.nome, 'pt-BR'));
}
/** Quem toca um destes instrumentos e está livre nesse dia e hora. */
function _podemCobrir(d, dataISO, hora, instrumentos) {
  const livres = d.usuarios.filter(u => !['diretor', 'associado'].includes(u.papel) && u.instrumentos?.some(i => instrumentos.includes(i))
    && !d.indisp.some(i => i.cpf === u.cpf && i.dataISO === dataISO)
    && !d.compromissos.some(c => c.cpf === u.cpf && _chocam(c, { dataISO, hora }))).map(u => u.nome);
  return livres.length ? `Livres para cobrir: ${livres.join(', ')}` : 'Ninguém livre para cobrir';
}
/** Blocos do congresso. No palco, confere se os confirmados formam uma banda completa. */
function _blocosDoCongresso(d) {
  return d.convites.filter(ev => ev.titulo.startsWith('Congresso')).map(ev => {
    const equipe = ev.respostas.filter(r => r.status === 'confirmado').map(r => d.pessoa.get(r.cpf)).filter(Boolean)
      .map(pessoa => ({ pessoa, instrumento: pessoa.instrumentoPrincipal || pessoa.instrumentos?.[0] || '' }));
    return { ...ev, equipe, falta: ev.local.startsWith('Palco') ? _falta({ equipe }) : [] };
  }).sort((a, b) => (a.dataISO + a.horaInicio).localeCompare(b.dataISO + b.horaInicio));
}

function _pendencias(d) {
  const p = [];
  d.semEscala.forEach(i => p.push({ dataISO: i.dataISO, onde: i.titulo, oque: 'Escala ainda não criada', rota: 'escalas' }));
  d.futuros.forEach(e => {
    const add = (oque, ajuda = '') => p.push({ dataISO: e.dataISO, onde: e.titulo, oque, ajuda, rota: 'escala', params: { id: String(e.id) } });
    if (!e.musicaIds?.length) add('Sem músicas definidas');
    if (!_liderDe(e)) add('Sem líder de banda');
    const falta = _falta(e);
    if (falta.length) add(`Falta ${falta.join(', ').toLowerCase()}`, _podemCobrir(d, e.dataISO, e.horaInicio, FORMACAO.filter(([r]) => falta.includes(r)).flatMap(([, serve]) => serve)));
    e.equipe.filter(a => d.indisp.some(i => i.cpf === a.cpf && i.dataISO === e.dataISO))
      .forEach(a => add(`${a.pessoa?.nome ?? 'Alguém'} avisou que não pode`, _podemCobrir(d, e.dataISO, e.horaInicio, [a.instrumento])));
  });
  return p.sort((a, b) => a.dataISO.localeCompare(b.dataISO));
}

function _bandas(d) {
  const mapa = new Map();
  [...d.passados, ...d.futuros].forEach(e => {
    const lider = _liderDe(e);
    if (!lider) return;
    const b = mapa.get(lider.cpf) ?? { lider: lider.pessoa.nome, nome: '', pessoas: new Map(), feitos: 0, proximo: null };
    b.nome = _nomeBanda(e);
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
  const conflitos = _conflitos(d), blocos = _blocosDoCongresso(d);
  const pend = _pendencias(d), bandas = _bandas(d), part = _participacao(d);
  const totalCultos = d.futuros.length + d.semEscala.length;
  const numeros = [
    [d.usuarios.length, 'pessoas ativas'], [bandas.length, 'bandas'],
    [`${d.futuros.length}/${totalCultos}`, 'cultos com escala'], [pend.length + conflitos.length, 'a resolver'],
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
          <li><div><strong>${esc(p.oque)}</strong><span>${esc(p.onde)} · ${esc(_data(p.dataISO))}</span>${p.ajuda ? `<span class="geral-ajuda">${esc(p.ajuda)}</span>` : ''}</div>
            ${_botaoVer(p.rota, p.params, `Ver ${p.onde}`)}</li>`).join('')}</ul>`
        : '<p class="escala-vazio">Nada pendente nos próximos cultos.</p>')}

      ${_secao('geral-conflitos', 'Conflitos de horário', conflitos.length ? `
        <ul class="geral-lista">${conflitos.map(c => `
          <li><div><strong>${esc(c.nome)} está em dois lugares</strong>
            <span>${esc(_data(c.a.dataISO))}</span>
            ${[c.a, c.b].map(x => `<span>${esc(x.hora)} · ${esc(x.onde)}</span>`).join('')}</div></li>`).join('')}</ul>`
        : '<p class="escala-vazio">Ninguém em dois lugares ao mesmo tempo.</p>')}

      ${blocos.length ? _secao('geral-congresso', 'Congresso de Louvor', `
        <ul class="geral-lista">${blocos.map(b => `
          <li><div><strong>${esc(b.titulo.split(' · ').slice(1).join(' · ') || b.titulo)}</strong>
            <span>${esc(_data(b.dataISO))}, ${esc(b.horaInicio)} · ${esc(b.local)}</span>
            <span>${b.equipe.map(a => esc(`${a.pessoa.nome} (${a.instrumento})`)).join(', ') || 'Ninguém confirmou ainda'}</span>
            ${b.falta.length ? `<span class="geral-aviso">Falta ${esc(b.falta.join(', ').toLowerCase())}</span>` : ''}</div>
            ${_botaoVer('eventos', {}, `Ver ${b.titulo}`)}</li>`).join('')}</ul>`) : ''}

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
/** Uma aba por pergunta, para quem não conhece planilha achar a resposta sem filtrar nada. */
function _abasDaPlanilha(d) {
  const musica  = new Map(d.musicas.map(m => [m.id, m]));
  const culto   = (e) => (e.titulo || Agenda.rotuloCulto(e.tipoCulto)).split(' · ')[0];
  const nomes   = (e, vocal) => e.equipe.filter(a => ehVoz(a.instrumento) === vocal)
    .map(a => (vocal ? a.pessoa?.nome ?? '' : `${a.instrumento || 'A definir'}: ${a.pessoa?.nome ?? ''}`)).join('\n');
  const repertorio = (e) => (e.musicaIds ?? []).map(id => musica.get(id)).filter(Boolean)
    .map((m, i) => { const tom = e.tons?.[m.id] || m.tom; return `${i + 1}. ${m.titulo}${tom ? ` (${tom})` : ''}`; }).join('\n');
  const pendencias = _pendencias(d);
  const falta = (e) => pendencias.filter(p => p.params?.id === String(e.id)).map(p => p.oque).join('\n');
  const linhaCulto = (e) => [e.dataISO, e.horaInicio, culto(e), _nomeBanda(e), repertorio(e), nomes(e, true), nomes(e, false)];
  const colunasCulto = [
    { titulo: 'Dia', largura: 17, tipo: 'data' }, { titulo: 'Hora', largura: 8, tipo: 'centro' }, { titulo: 'Culto', largura: 20 },
    { titulo: 'Banda', largura: 20, tipo: 'forte' }, { titulo: 'Músicas (tom)', largura: 30 }, { titulo: 'Quem canta', largura: 20 },
    { titulo: 'Quem toca', largura: 28 },
  ];
  const proximos = [
    ...d.futuros.map(e => [...linhaCulto(e), falta(e)]),
    ...d.semEscala.map(i => [i.dataISO, i.hora, i.titulo, '', '', '', '', 'Escala ainda não criada']),
  ].sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));

  const gente = d.usuarios.filter(u => !['diretor', 'associado'].includes(u.papel));
  const papelDe = (e, u) => e.equipe.find(a => a.cpf === u.cpf);
  const comQuem = (lista, u) => lista.filter(e => papelDe(e, u));
  const cultosDa = (lista, id) => lista.filter(e => e.musicaIds?.includes(id));

  return [
    { nome: 'Próximos cultos', cor: 'D97706', titulo: 'Próximos cultos', nota: 'Cada linha é um culto. Na última coluna, em vermelho, o que ainda falta resolver.',
      colunas: [...colunasCulto, { titulo: 'Falta resolver', largura: 30, tipo: 'alerta' }], linhas: proximos },
    { nome: 'Meus dias', cor: '3730A3', titulo: 'Meus dias', nota: 'Ache seu nome na primeira coluna e siga a linha: aparece o que você faz em cada dia.',
      colunas: [{ titulo: 'Nome', largura: 22, tipo: 'forte' }, ...d.futuros.map(e => ({ titulo: `${culto(e).replace('Culto de ', '')}\n${_curta(e.dataISO)}`, largura: 12, tipo: 'marca' }))],
      linhas: gente.map(u => [u.nome, ...d.futuros.map(e => papelDe(e, u)?.instrumento ?? '')]) },
    { nome: 'Eventos e congresso', cor: 'D97706', titulo: 'Eventos e congresso', nota: 'Ensaios extras, eventos e cada bloco do congresso, com quem já respondeu.',
      colunas: [{ titulo: 'Dia', largura: 17, tipo: 'data' }, { titulo: 'Hora', largura: 8, tipo: 'centro' }, { titulo: 'Evento', largura: 38, tipo: 'forte' }, { titulo: 'Local', largura: 18 },
        { titulo: 'Confirmaram', largura: 26 }, { titulo: 'Talvez', largura: 20 }, { titulo: 'Não podem', largura: 20 }, { titulo: 'Falta resolver', largura: 34, tipo: 'alerta' }],
      linhas: [...d.convites].sort((a, b) => (a.dataISO + a.horaInicio).localeCompare(b.dataISO + b.horaInicio)).map(ev => {
        const quem = (s) => ev.respostas.filter(r => r.status === s).map(r => d.pessoa.get(r.cpf)?.nome ?? '').join('\n');
        const falta = _blocosDoCongresso(d).find(b => b.id === ev.id)?.falta ?? [];
        return [ev.dataISO, ev.horaInicio, ev.titulo, ev.local, quem('confirmado'), quem('talvez'), quem('nao-posso'), [
          ...(falta.length ? [`Falta ${falta.join(', ').toLowerCase()}`] : []),
          ..._conflitos(d).filter(c => [c.a, c.b].some(x => x.onde === ev.titulo && x.dataISO === ev.dataISO)).map(c => `${c.nome} está em dois lugares`),
        ].join('\n')];
      }) },
    { nome: 'Músicas', cor: '166534', filtro: true, titulo: 'Músicas', nota: `Quantas vezes cada música foi usada nos últimos ${DIAS_ATRAS} dias e quando ela volta.`,
      colunas: [{ titulo: 'Música', largura: 30, tipo: 'forte' }, { titulo: 'Tom', largura: 9, tipo: 'centro' }, { titulo: 'Coleção', largura: 24 },
        { titulo: 'Vezes usada', largura: 14, tipo: 'centro' }, { titulo: 'Última vez', largura: 17, tipo: 'data' }, { titulo: 'Próxima vez', largura: 17, tipo: 'data' }, { titulo: 'Tem cifra?', largura: 13, tipo: 'centro' }],
      linhas: d.musicas.map(m => [m.titulo, m.tom, m.colecao, cultosDa(d.passados, m.id).length, cultosDa(d.passados, m.id).at(-1)?.dataISO, cultosDa(d.futuros, m.id)[0]?.dataISO, m.cifra ? 'Sim' : 'Não'])
        .sort((a, b) => b[3] - a[3] || a[0].localeCompare(b[0], 'pt-BR')) },
    { nome: 'Participação', cor: '8A8278', filtro: true, titulo: 'Participação', nota: `Quantos cultos cada pessoa fez nos últimos ${DIAS_ATRAS} dias. Quem fez menos vem primeiro.`,
      colunas: [{ titulo: 'Nome', largura: 24, tipo: 'forte' }, { titulo: 'O que faz', largura: 26 }, { titulo: 'Cultos feitos', largura: 15, tipo: 'centro' },
        { titulo: 'Último culto', largura: 17, tipo: 'data' }, { titulo: 'Próximo culto', largura: 17, tipo: 'data' }],
      linhas: gente.map(u => [u.nome, (u.instrumentos ?? []).join(', '), comQuem(d.passados, u).length, comQuem(d.passados, u).at(-1)?.dataISO, comQuem(d.futuros, u)[0]?.dataISO])
        .sort((a, b) => a[2] - b[2] || a[0].localeCompare(b[0], 'pt-BR')) },
    { nome: 'Cultos passados', cor: '8A8278', filtro: true, titulo: 'Cultos passados', nota: `Últimos ${DIAS_ATRAS} dias, do mais recente para o mais antigo.`,
      colunas: colunasCulto, linhas: d.passados.map(linhaCulto).reverse() },
  ].map(a => ({ ...a, nota: `${a.nota} Dados fictícios da demonstração.` }));
}

function _baixarPlanilha(d) {
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(criarPlanilha(_abasDaPlanilha(d))), download: 'escalas-demonstracao.xlsx' });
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
