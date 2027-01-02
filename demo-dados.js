/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — demo-dados.js
 *  Base fictícia da demonstração. Pessoas, bandas, músicas e letras são
 *  inventadas. As datas são calculadas a partir de hoje, para a
 *  apresentação sempre ter cultos passados e futuros.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

/** No padrão das igrejas reais (igreja.js), com uma cidade que não existe. */
export const IGREJA = 'brasil.rj.cidade_exemplo__central';
/** Aumentar ao mudar os dados: quem já abriu a demonstração recebe a base nova. */
export const VERSAO_BASE = 5;

/** Visões do seletor. O CPF é só a chave local: nenhum deles é um CPF válido. */
export const PERFIS = Object.freeze({
  lider:  { uid: 'demo-helena', cpf: '00000000001', rotulo: 'Líder geral',    papel: 'Líder Geral de Música', rota: 'geral' },
  banda:  { uid: 'demo-marcos', cpf: '00000000002', rotulo: 'Líder da banda', papel: 'Líder da banda',        rota: 'dashboard' },
  musico: { uid: 'demo-julia',  cpf: '00000000003', rotulo: 'Instrumentista e vocal', papel: 'Instrumentista e vocal',  rota: 'dashboard' },
});

/* [id, nome, papel, instrumentos, opções] */
const PESSOAS = [
  ['helena',   'Helena Duarte',    'diretor',     ['Mezzo-soprano', 'Piano'],     { cpf: '00000000001' }],
  ['renato',   'Renato Prado',     'associado',   ['Barítono']],
  // Banda Maranata
  ['marcos',   'Marcos Oliveira',  'musico',      ['Violão', 'Tenor'],    { cpf: '00000000002' }],
  ['julia',    'Júlia Martins',    'musico',      ['Teclado', 'Contralto'],   { cpf: '00000000003' }],
  ['paulo',    'Paulo Nogueira',   'musico',      ['Baixo']],
  ['tiago',    'Tiago Reis',       'musico',      ['Bateria', 'Cajon']],
  ['sara',     'Sara Lopes',       'musico',      ['Soprano']],
  ['daniel',   'Daniel Freitas',   'musico',      ['Tenor', 'Violão']],
  // Banda Nova Canção
  ['priscila', 'Priscila Ramos',   'musico',      ['Teclado', 'Contralto']],
  ['lucas',    'Lucas Teixeira',   'musico',      ['Guitarra']],
  ['andre',    'André Vilela',     'musico',      ['Baixo']],
  ['felipe',   'Felipe Moura',     'musico',      ['Bateria']],
  ['camila',   'Camila Rocha',     'musico',      ['Soprano']],
  ['bianca',   'Bianca Alves',     'musico',      ['Violino']],
  // Banda Alvorada
  ['gustavo',  'Gustavo Pires',    'musico',      ['Violão', 'Barítono']],
  ['rute',     'Rute Cardoso',     'musico',      ['Piano']],
  ['esther',   'Esther Lima',      'musico',      ['Flauta']],
  ['mateus',   'Mateus Cunha',     'musico',      ['Cajon', 'Percussão']],
  ['debora',   'Débora Nunes',     'musico',      ['Contralto']],
  // Ainda fora das escalas
  ['otavio',   'Otávio Brandão',   'musico',      ['Guitarra', 'Baixo']],
  ['larissa',  'Larissa Melo',     'convidado',   ['Soprano'],              { senhaProvisoria: true }],
  ['vitor',    'Vítor Sales',      'musico',      ['Bateria'],            { ativo: false }],
];

const BANDAS = [
  { nome: 'Banda Maranata',    formacao: { marcos: 'Violão', julia: 'Teclado', paulo: 'Baixo', tiago: 'Bateria', sara: 'Soprano', daniel: 'Tenor' } },
  { nome: 'Banda Nova Canção', formacao: { priscila: 'Teclado', lucas: 'Guitarra', andre: 'Baixo', felipe: 'Bateria', camila: 'Soprano', bianca: 'Violino' } },
  { nome: 'Banda Alvorada',    formacao: { gustavo: 'Violão', rute: 'Piano', esther: 'Flauta', mateus: 'Cajon', debora: 'Contralto' } },
];

/* [título, tom, coleção, cifra] */
const MUSICAS = [
  ['Manhã de Esperança', 'G', 'Louvor Contemporâneo', `[Intro] G  D  Em  C

[G]Quando o sol [D]nasce sobre a cidade
[Em]Lembro que a [C]graça me acordou
[G]Trago nas [D]mãos a minha vontade
[Am]De servir a [D]quem me amou

(Refrão)
[C]Manhã de espe[G]rança
[D]Canta, cora[Em]ção
[C]Deus renova a [G]força
[D]Em cada can[G]ção`],
  ['Firme na Promessa', 'D', 'Louvor Contemporâneo', `[Intro] D  A  Bm  G

[D]Mesmo que o [A]vento mude de lado
[Bm]Sei em quem [G]pus a minha fé
[D]Nunca es[A]tive abandonado
[G]Sua pa[A]lavra está de [D]pé

(Refrão)
[G]Firme na pro[D]messa
[A]Vou continu[Bm]ar
[G]Ele vem de[D]pressa
[A]Para nos bus[D]car`],
  ['Vozes do Sábado', 'C', 'CD Jovem', `[Intro] C  G/B  Am  F

[C]Chegou o [G/B]dia de descansar
[Am]Deixo lá [F]fora a correria
[C]Juntos vie[G]mos para cantar
[F]Com grati[G]dão e ale[C]gria

(Refrão)
[F]Vozes do [C]sábado
[G]Sobem ao [Am]céu
[F]Santo des[C]canso
[G]Dia de [C]Deus`],
  ['Porto Seguro', 'E', 'CD Jovem', `[E]Tu és o [B]porto
[C#m]No meio do [A]mar
[E]Luz que me [B]guia
[A]Pra eu não nau[E]fragar

(Refrão)
[A]Seguro em Tuas [E]mãos
[B]Posso descan[C#m]sar
[A]Teu amor me [E]chama
[B]De volta pro [E]lar`],
  ['Caminho de Volta', 'Am', 'Louvor Contemporâneo', `[Am]Andei por es[F]tradas sem direção
[C]Longe do a[G]braço do Pai
[Am]Ele correu [F]na minha direção
[G]E disse: filho, não [Am]vais

(Refrão)
[F]Há um cam[C]inho de volta
[G]Uma mesa [Am]posta
[F]Há um Pai na [C]porta
[G]A me espe[Am]rar`],
  ['Um Só Coração', 'A', 'CD Jovem', `[A]Cada voz tem [E]seu lugar
[F#m]Cada mão tem [D]seu tocar
[A]Muitos dons, um [E]só altar
[D]Um só cora[A]ção

(Refrão)
[D]Somos um só cora[A]ção
[E]Uma só ora[F#m]ção
[D]Instrumentos em Tuas [A]mãos
[E]Para a Tua [A]missão`],
  ['Perto do Rio', 'F', 'Louvor Contemporâneo', `[F]Perto do [C]rio que nunca seca
[Dm]Vou me sen[Bb]tar
[F]Água da [C]vida que me refresca
[Bb]Me faz can[F]tar`],
  ['Até Ele Voltar', 'D', 'CD Jovem', `[D]Enquanto o [A]dia não chegar
[Bm]Vou anunci[G]ar
[D]A mesma his[A]tória de amor
[G]Até Ele vol[D]tar

(Refrão)
[G]Até Ele vol[D]tar
[A]Não vou me ca[Bm]lar
[G]Há um novo [D]dia
[A]Prestes a raiar[D]`],
  ['Silêncio e Oração', 'Em', 'Outro', `[Em]Faz silêncio, [C]alma minha
[G]Deus está a[D]qui
[Em]Nesta hora [C]tão sozinha
[D]Ele fala a [Em]ti`],
  ['Gratidão', 'G', 'Louvor Contemporâneo', `[G]Pelo pão, [C]pelo abrigo
[G]Pela mão de [D]cada amigo
[G]Pelo sol e [C]pela chuva
[D]Gratid[G]ão`],
  ['Noite de Quarta', 'C', 'Outro', `[C]No meio da semana eu [F]paro
[C]Pra Te ouvir fa[G]lar
[Am]O que era peso fica [F]raro
[G]Quando venho o[C]rar`],
  ['Coral da Alvorada', 'Bb', 'Outro', ''],
  ['Eu Irei Contigo', 'E', 'CD Jovem', ''],
  ['Bênção Final', 'G', 'Outro', `[G]Vai em [D]paz, Deus vai con[Em]tigo
[C]Leva a [G]luz por onde [D]for
[G]Cada [D]rosto é um a[Em]migo
[C]Espe[D]rando Seu a[G]mor`],
];

/* ─── Datas ──────────────────────────────────────────────────────── */
const _iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const hojeISO = () => _iso(new Date());
function _dia(base, dias) { const d = new Date(base); d.setDate(d.getDate() + dias); return d; }
const _haHoras = (h) => new Date(Date.now() - h * 3600e3).toISOString();

export const AGENDA = [
  { tipoCulto: 'sabado-manha',  tipo: 'culto',          titulo: 'Culto de Sábado de manhã', diaSemana: 6, hora: '09:00', ativo: true },
  { tipoCulto: 'ensaio-sexta',  tipo: 'ensaio-oficial', titulo: 'Ensaio Oficial',           diaSemana: 5, hora: '19:30', ativo: true },
  { tipoCulto: 'domingo-noite', tipo: 'culto',          titulo: 'Culto de Domingo à noite', diaSemana: 0, hora: '19:00', ativo: true },
  { tipoCulto: 'quarta-noite',  tipo: 'culto',          titulo: 'Culto de Quarta à noite',  diaSemana: 3, hora: '19:30', ativo: true },
];

/** Monta uma base nova e completa. */
export function criarBase() {
  const uid = (id) => `demo-${id}`;
  const usuarios = PESSOAS.map(([id, nome, papel, instrumentos, op = {}], i) => ({
    uid: uid(id), cpf: op.cpf ?? `000000001${String(i).padStart(2, '0')}`, nome, papel, instrumentos,
    instrumentoPrincipal: instrumentos[0], ativo: op.ativo !== false, senhaProvisoria: !!op.senhaProvisoria,
    path: IGREJA, criadoPor: id === 'helena' ? null : uid('helena'),
    criadoEm: _haHoras(24 * (200 - i)), ultimoAcesso: op.senhaProvisoria ? null : _haHoras(3 + i * 7),
    sessoes: op.senhaProvisoria || op.ativo === false ? 0 : 1,
  }));

  const musicas = MUSICAS.map(([titulo, tom, colecao, cifra], i) => ({
    id: i + 1, titulo, autor: 'Repertório fictício', tom, cifra, colecao, tags: [],
    urlPartitura: titulo === 'Manhã de Esperança' ? new URL('demo-partitura.pdf', document.baseURI).href : '',
    path: IGREJA, atualizadoEm: _haHoras(500 - i),
  }));

  /* Uma banda por culto, em rodízio. Semana 0 = a do próximo sábado. */
  const hoje   = new Date(); hoje.setHours(12, 0, 0, 0);
  const sabado = _dia(hoje, (6 - hoje.getDay() + 7) % 7);
  const escalas = [];
  const indisponiveis = [];
  let id = 1;
  const mod = (n, m) => ((n % m) + m) % m;
  const repertorio = (n, qtd) => Array.from({ length: qtd }, (_, i) => mod(n * 3 + i * 2, musicas.length) + 1)
    .filter((x, i, l) => l.indexOf(x) === i);
  const nova = (tipoCulto, titulo, data, hora, musicaIds, formacao, extra = {}) => {
    const e = {
      id: id++, tipo: tipoCulto === 'ensaio-sexta' ? 'ensaio-oficial' : 'culto', tipoCulto, titulo,
      dataISO: _iso(data), horaInicio: hora, musicaIds, tons: {}, observacoes: '', atualizadoEm: _haHoras(30),
      // A primeira pessoa da formação é quem lidera aquela escala.
      alocacoes: Object.entries(formacao).map(([p, instrumento], i) => ({ uid: uid(p), instrumento, lider: i === 0 })), ...extra,
    };
    escalas.push(e);
    return e;
  };

  for (let s = -12; s <= 3; s++) {
    const base = _dia(sabado, 7 * s);
    const [bS, bD, bQ] = [0, 1, 2].map(k => BANDAS[mod(s + k, 3)]);
    const proxima = s === 0;
    const formS = s === 3 ? { marcos: 'Violão', sara: 'Soprano' } : bS.formacao;   // escala começada, ainda incompleta
    nova('sabado-manha', `Culto de Sábado · ${bS.nome}`, base, '09:00',
      proxima ? [1, 3, 6, 14] : s === 3 ? [] : repertorio(s + 20, 4), formS, proxima ? {
        tons: { 1: 'A' },
        observacoes: 'Entrada com todos no palco. "Bênção Final" só com teclado e voz. Chegar 40 minutos antes para passar o som.',
      } : {});
    if (s === 3) continue;
    nova('ensaio-sexta', `Ensaio · ${bS.nome}`, _dia(base, -1), '19:30', escalas.at(-1).musicaIds, {},
      proxima ? { observacoes: 'Ensaiar duas vezes a passagem de "Vozes do Sábado" para "Um Só Coração".' } : {});
    const dom = nova('domingo-noite', `Culto de Domingo · ${bD.nome}`, _dia(base, 1), '19:00', repertorio(s + 33, 3), bD.formacao);
    // Situações para mostrar nas pendências
    if (s === 1) indisponiveis.push({ uid: uid('mateus'), dataISO: dom.dataISO, motivo: 'Plantão no trabalho' });
    if (s === 0) dom.alocacoes = dom.alocacoes.filter(a => a.uid !== uid('felipe'));   // falta bateria
    if (s === 2) continue;                                                             // quarta ainda sem escala
    nova('quarta-noite', `Culto de Quarta · ${bQ.nome}`, _dia(base, 4), '19:30', s === 1 ? [] : repertorio(s + 41, 3), bQ.formacao);
  }
  const diaDe = (n) => _iso(_dia(sabado, n));
  indisponiveis.push(
    { uid: uid('julia'),  dataISO: diaDe(21), motivo: 'Viagem em família' },
    { uid: uid('camila'), dataISO: diaDe(21), motivo: 'Prova da faculdade' },
  );

  const resp = (lista) => lista.map(([p, status, mensagem = '']) => ({ uid: uid(p), status, mensagem }));
  /* Datas contadas do próximo sábado, para os conflitos caírem sempre no mesmo lugar. */
  const evento = (id, tipo, titulo, dias, horaInicio, local, descricao, respostas, extra = {}) =>
    ({ id, tipo, titulo, dataISO: diaDe(dias), horaInicio, local, descricao, aberto: true, criadorUid: uid('helena'), respostas: resp(respostas), ...extra });
  const sim = (...pessoas) => pessoas.map(p => [p, 'confirmado']);
  const eventos = [
    evento(1, 'ensaio-extra', 'Ensaio geral de vozes', 3, '19:30', 'Sala de música',
      'Ensaio das três bandas juntas, só vozes. Trazer a letra de "Um Só Coração".',
      [...sim('marcos', 'sara', 'camila'), ['debora', 'talvez', 'Saio do trabalho às 19h'], ['daniel', 'nao-posso', 'Estarei viajando']]),
    evento(3, 'ensaio-extra', 'Ensaio do grupo jovem', 7, '16:00', 'Auditório', '', sim('julia', 'tiago', 'paulo'), { aberto: false, criadorUid: uid('renato') }),
    // Congresso: cada bloco é um evento. Lucas confirmou dois blocos juntos; Paulo e Sara têm culto na hora do encerramento.
    evento(4, 'evento-especial', 'Congresso de Louvor · Abertura', 14, '15:00', 'Palco principal',
      'Chegar às 14h para passar o som. Músicas: "Firme na Promessa", "Um Só Coração".', sim('priscila', 'lucas', 'andre', 'felipe', 'camila')),
    evento(5, 'evento-especial', 'Congresso de Louvor · Oficina de instrumentos', 14, '15:30', 'Sala 2',
      'Cada um traz seu instrumento. Cordas e sopros começam juntos.', [...sim('lucas', 'otavio', 'bianca'), ['esther', 'talvez']]),
    evento(6, 'evento-especial', 'Congresso de Louvor · Noite de louvor', 14, '19:00', 'Palco principal',
      'Chegar às 18h. As três bandas cantam juntas a última música.', sim('gustavo', 'rute', 'esther', 'mateus', 'debora')),
    evento(7, 'evento-especial', 'Congresso de Louvor · Encerramento', 15, '18:30', 'Palco principal',
      'Chegar às 17h30.', [...sim('priscila', 'felipe', 'camila', 'paulo', 'sara'), ['daniel', 'nao-posso', 'Estou no culto de domingo']]),
  ];

  const proxSabado = escalas.find(e => e.dataISO === _iso(sabado) && e.tipoCulto === 'sabado-manha');
  const alteracoesBanda = [
    { id: 2, escalaId: proxSabado.id, autor: 'Marcos Oliveira', detalhe: 'Tom de Manhã de Esperança mudou para A', criadoEm: _haHoras(5) },
    { id: 1, escalaId: proxSabado.id, autor: 'Marcos Oliveira', detalhe: 'Observações: Entrada com todos no palco.', criadoEm: _haHoras(6) },
  ];

  const registro = [
    ['entrou', 'marcos', 'marcos', 5], ['entrou', 'julia', 'julia', 9], ['criou', 'helena', 'larissa', 26, 'Papel: convidado'],
    ['desativou', 'helena', 'vitor', 50], ['entrou', 'priscila', 'priscila', 53], ['papel', 'helena', 'gustavo', 120, 'convidado → musico'],
  ].map(([acao, ator, alvo, h, detalhe = ''], i) => ({ id: 100 - i, em: _haHoras(h), acao, atorUid: uid(ator), alvoUid: uid(alvo), detalhe }));

  const chamados = [{
    id: 1, criadoEm: _haHoras(70), atualizadoEm: _haHoras(46), autorUid: uid('helena'), autorNome: 'Helena Duarte',
    categoria: 'duvida', assunto: 'Como cadastrar um culto semanal extra?', status: 'resolvido',
    mensagens: [
      { id: 1, em: _haHoras(70), texto: 'Vamos ter culto jovem aos sábados à tarde. Onde eu cadastro?', doSuporte: false, autorNome: 'Helena Duarte' },
      { id: 2, em: _haHoras(46), texto: 'Em Escalas, toque em "Dias e horários" e depois em "Culto semanal".', doSuporte: true, autorNome: 'Suporte' },
    ],
  }];

  return { criadaEm: hojeISO(), versao: VERSAO_BASE, proximoId: 1000, agenda: AGENDA, usuarios, musicas, escalas, eventos, indisponiveis, alteracoesBanda, registro, chamados, mapas: {} };
}
