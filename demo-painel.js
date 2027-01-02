/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — demo-painel.js
 *  Faixa da demonstração, seletor de visão e guia "Como usar o sistema"
 *  Só é carregado quando EM_DEMO é verdadeiro (ver demo-modo.js).
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { Auth }   from './auth.js';
import { DB }     from './db.js';
import { Router } from './router.js';
import { Agenda } from './agenda.js';
import { esc }    from './seguranca.js';
import { sairDaDemo, chaveLocal }  from './demo-modo.js';
import { resetarBase } from './demo-servidor.js';
import { PERFIS, IGREJA } from './demo-dados.js';
import { TelaGeral }   from './demo-geral.js';

const avisar = (msg, tipo = 'info') => window.__7tomToast?.exibir(msg, tipo);
const perfilAtual = () => Object.keys(PERFIS).find(p => PERFIS[p].uid === Auth.usuario?.uid);

/* ═══════════════════════════════════════════════════════════════════
   ■ TROCA DE VISÃO
═══════════════════════════════════════════════════════════════════ */
async function entrarComo(perfil) {
  // Espera o que estiver sincronizando, para não misturar os dados de duas visões.
  await DB.sincronizarTudo(IGREJA);
  const r = await Auth.entrar(PERFIS[perfil].cpf, 'demonstracao');
  if (!r.ok) throw new Error(r.erro);
  await DB.sincronizarTudo(IGREJA);
  await Agenda.carregarAgenda();
}

let trocando = false;
async function trocarPerfil(perfil, rota = PERFIS[perfil].rota, params = {}) {
  if (trocando) return false;
  trocando = true;
  faixa.classList.add('demo-ocupada');
  try {
    if (perfil !== perfilAtual()) await entrarComo(perfil);
    pintarFaixa();
    await Router.navegar(rota, params, true);
    return true;
  } catch (e) {
    console.error('[Demonstração] Troca de visão falhou:', e);
    avisar('Não foi possível trocar a visão. Toque em "Resetar dados da demo".', 'erro');
    return false;
  } finally {
    trocando = false;
    faixa.classList.remove('demo-ocupada');
  }
}

async function resetar() {
  if (trocando) return;
  encerrarTour();
  const perfil = perfilAtual() ?? 'lider';
  await DB.sincronizarTudo(IGREJA);
  resetarBase();
  await DB.apagarDadosLocais();
  await entrarComo(perfil);
  await trocarPerfil(perfil);
  avisar('Demonstração de volta ao começo.', 'sucesso');
}

/* ═══════════════════════════════════════════════════════════════════
   ■ FAIXA FIXA
═══════════════════════════════════════════════════════════════════ */
let faixa = null;

function criarFaixa() {
  faixa = document.createElement('aside');
  faixa.id = 'demo-faixa';
  faixa.setAttribute('aria-label', 'Modo demonstração');
  faixa.innerHTML = `
    <div class="demo-linha">
      <strong class="demo-aviso">MODO DEMONSTRAÇÃO — Dados fictícios</strong>
      <button type="button" id="demo-recolher" class="demo-btn" aria-expanded="true" aria-controls="demo-controles">Recolher</button>
      <button type="button" id="demo-sair" class="demo-btn">Sair da demo</button>
    </div>
    <div id="demo-controles">
      <div class="demo-visoes" role="group" aria-label="Ver o sistema como">
        ${Object.entries(PERFIS).map(([p, v]) => `<button type="button" data-perfil="${p}" title="${esc(v.papel)}">${esc(v.rotulo)}</button>`).join('')}
      </div>
      <div class="demo-linha demo-extras">
        <button type="button" id="demo-guia-abrir" class="demo-btn">Como usar o sistema</button>
        <button type="button" id="demo-resetar" class="demo-btn">Resetar dados da demo</button>
      </div>
    </div>`;
  document.getElementById('container-app').before(faixa);

  faixa.querySelectorAll('[data-perfil]').forEach(b => b.addEventListener('click', () => trocarPerfil(b.dataset.perfil)));
  faixa.querySelector('#demo-sair').addEventListener('click', sairDaDemo);
  faixa.querySelector('#demo-resetar').addEventListener('click', resetar);
  faixa.querySelector('#demo-guia-abrir').addEventListener('click', () => alternarGuia());
  faixa.querySelector('#demo-recolher').addEventListener('click', ev => {
    const fechada = faixa.classList.toggle('demo-recolhida');
    ev.currentTarget.textContent = fechada ? 'Mostrar' : 'Recolher';
    ev.currentTarget.setAttribute('aria-expanded', String(!fechada));
  });
}

function pintarFaixa() {
  const atual = perfilAtual();
  faixa.querySelectorAll('[data-perfil]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.perfil === atual)));
}

/* ═══════════════════════════════════════════════════════════════════
   ■ GUIA "COMO USAR O SISTEMA"
═══════════════════════════════════════════════════════════════════ */

/** Próximo culto de sábado: a escala da Banda Maranata, onde estão o líder da banda e a musicista da demo. */
async function escalaDaVez() {
  const hoje = Agenda.paraISO(new Date());
  const minhas = (await DB.escalas.listarFuturas()).filter(e => e.tipoCulto === 'sabado-manha' && e.dataISO >= hoje);
  return minhas[0] ?? null;
}
const naEscala = async () => { const e = await escalaDaVez(); return e && { id: String(e.id) }; };
const naCifra  = async () => {
  const e = await escalaDaVez(), m = e?.musicaIds?.[0];
  return m && { id: String(m), escalaId: String(e.id), tom: e.tons?.[m] ?? '' };
};

/** Cada passo diz em que visão e tela acontece e o que destacar. */
const PASSOS = [
  { perfil: 'lider', rota: 'equipe', alvo: '#btn-novo-membro', titulo: 'Cadastro e papéis',
    texto: 'O líder cadastra cada pessoa com CPF, papel e o que toca ou canta. Ela recebe uma senha provisória e cria a própria no primeiro acesso.' },
  { perfil: 'lider', rota: 'escalas', alvo: '#tela-escalas .escala-lista-item', titulo: 'Agenda pronta',
    texto: 'Os cultos e o ensaio da semana já aparecem sozinhos, conforme os dias e horários da igreja. Falta só criar a escala de cada um.' },
  { perfil: 'lider', rota: 'escala', params: naEscala, alvo: '[aria-labelledby="titulo-musicas"]', titulo: 'Músicas e tom',
    texto: 'Na escala, o líder escolhe as músicas, a ordem e o tom daquele culto. O tom vale só para essa escala.' },
  { perfil: 'lider', rota: 'escala', params: naEscala, alvo: '[aria-labelledby="titulo-equipe"]', titulo: 'Quem toca o quê',
    texto: 'Em "Alocar", cada pessoa entra com seu instrumento ou sua voz. Quem marcou que não pode naquela data aparece com aviso, no fim da lista.' },
  { perfil: 'musico', rota: 'dashboard', alvo: '[aria-labelledby="titulo-minhas"]', titulo: 'Quem toca ou canta abre o app',
    texto: 'A primeira coisa que a pessoa vê é quando participa, com que instrumento ou voz e quais músicas. O ensaio de sexta entra sozinho para quem está no sábado.' },
  { perfil: 'musico', rota: 'cifra', params: naCifra, alvo: '#tela-cifra .cifra-controles', titulo: 'Cifra e partitura',
    texto: 'A cifra já abre no tom da escala. Dá para mudar o tom, aumentar a letra, ver só a letra, abrir a partitura em PDF e ir para o Cifra Club ou o Letras.' },
  { perfil: 'musico', rota: 'eventos', alvo: '.evento-respostas-btns', titulo: 'Confirmação de presença',
    texto: 'Em ensaios extras e eventos especiais, cada um responde se vai, talvez ou não pode. Toque em uma resposta: depois ela aparece para o líder.' },
  { perfil: 'musico', rota: 'perfil', alvo: '[aria-labelledby="titulo-indisp"]', titulo: 'Avisar que não pode',
    texto: 'Nos cultos, quem está escalado já conta com presença. Se não puder, a pessoa marca a data aqui e a liderança vê o aviso.' },
  { perfil: 'banda', rota: 'escala', params: naEscala, alvo: '[aria-labelledby="titulo-obs"]', titulo: 'O líder da banda conduz',
    texto: 'Quem monta a escala escolhe o líder, e pode mudar a cada culto. Só naquela escala, ele ajusta tom, ordem, músicas e observações. Não escala pessoas nem vê dados de cadastro.' },
  { perfil: 'lider', rota: 'dashboard', alvo: '[aria-labelledby="titulo-alteracoes-banda"]', titulo: 'O líder geral fica sabendo',
    texto: 'O que o líder da banda mudou aparece no início do líder geral, com data e hora.' },
  { perfil: 'lider', rota: 'geral', alvo: '#geral-pendencias', titulo: 'O que precisa de atenção',
    texto: 'A visão geral reúne as pendências: culto sem escala, sem música, instrumento faltando ou alguém escalado que avisou que não pode. Ela já mostra quem está livre para cobrir.' },
  { perfil: 'lider', rota: 'geral', alvo: '#geral-conflitos', titulo: 'Conflitos de horário',
    texto: 'Quem está escalado em um culto e confirmou outro compromisso na mesma hora aparece aqui. Conta como conflito começar com menos de duas horas de diferença.' },
  { perfil: 'lider', rota: 'geral', alvo: '#geral-congresso', titulo: 'Congresso',
    texto: 'Cada bloco do congresso tem hora, palco e quem confirmou. O que falta para a banda do palco ficar completa aparece em vermelho.' },
  { perfil: 'lider', rota: 'geral', alvo: '#geral-relatorios', titulo: 'Relatórios',
    texto: 'Imprima a visão geral ou baixe a planilha, com uma aba para cada assunto: cultos, os dias de cada pessoa, eventos e congresso, músicas e participação. Cada escala também pode ser impressa ou enviada pelo WhatsApp.' },
];

/** O id é o que fica guardado: o texto pode mudar sem desmarcar o item. */
const CHECKLIST = {
  'Antes da reunião': [
    ['aberto', 'Abri a demonstração com internet no aparelho que vou usar'], ['reset', 'Resetei os dados da demo'],
    ['tour', 'Fiz o tour inteiro uma vez'], ['tela', 'Testei o aparelho na TV ou no projetor'], ['bateria', 'Aparelho carregado e notificações silenciadas'],
  ],
  'Durante a reunião': [
    ['visoes', 'Mostrei as três visões: líder geral, líder da banda e instrumentista e vocal'], ['cifra', 'Abri a cifra no tom da escala'],
    ['resposta', 'Respondi a um convite como instrumentista e vocal e mostrei no líder geral'], ['conflito', 'Mostrei os conflitos e quem pode cobrir'],
    ['congresso', 'Mostrei o congresso'], ['planilha', 'Baixei a planilha'], ['opiniao', 'Perguntei o que falta para a realidade dele'],
  ],
};
const CHAVE_CHECKLIST = chaveLocal('checklist');
const lerChecklist = () => { try { return JSON.parse(localStorage.getItem(CHAVE_CHECKLIST)) ?? []; } catch { return []; } };

let guia = null;

function criarGuia() {
  guia = document.createElement('aside');
  guia.id = 'demo-guia';
  guia.hidden = true;
  guia.setAttribute('aria-labelledby', 'demo-guia-titulo');
  const lista = (itens) => `<ul>${itens.map(i => `<li>${i}</li>`).join('')}</ul>`;
  guia.innerHTML = `
    <header>
      <h2 id="demo-guia-titulo">Como usar o sistema</h2>
      <button type="button" class="demo-btn" id="demo-guia-fechar">Ocultar</button>
    </header>
    <div class="demo-guia-corpo">
      <button type="button" class="btn-primario" id="demo-tour-iniciar">Começar o tour guiado</button>
      <p>São ${PASSOS.length} passos. O tour troca de visão e de tela sozinho.</p>
      <h3>Do cadastro ao culto</h3>
      <ol>${PASSOS.map((p, i) => `<li><button type="button" data-passo="${i}">${esc(p.titulo)}<span>${esc(PERFIS[p.perfil].rotulo)}</span></button></li>`).join('')}</ol>
      <h3>O sistema faz sozinho</h3>
      ${lista(['Monta a agenda de cultos e ensaio de cada semana', 'Põe no ensaio de sexta quem toca no sábado', 'Abre a cifra no tom escolhido para o culto',
        'Avisa quando a pessoa não pode na data, falta escala ou uma música se repete no mesmo dia', 'Conta ao líder geral o que o líder da banda mudou',
        'Guarda tudo no aparelho para abrir sem internet'])}
      <h3>Alguém precisa fazer</h3>
      ${lista(['Cadastrar as pessoas e definir o papel de cada uma', 'Criar a escala, escolher músicas e escalar a equipe', 'Cadastrar cifras e links de partitura',
        'Marcar as datas em que não pode tocar', 'Responder aos convites de ensaio extra e evento', 'Avisar a equipe no grupo, pelo botão do WhatsApp'])}
      <h3>Checklist da apresentação</h3>
      ${Object.entries(CHECKLIST).map(([grupo, itens]) => `<p>${grupo}</p>
        <ul class="demo-checklist">${itens.map(([id, texto]) => `<li><label><input type="checkbox" data-item="${id}"><span>${texto}</span></label></li>`).join('')}</ul>`).join('')}
      <h3>Bom saber antes</h3>
      ${lista(['O Líder geral desta demonstração usa o papel Diretor de Louvor do sistema.',
        'A tela Visão geral, com conflitos, substitutos, congresso e planilha, existe só nesta demonstração, por enquanto.',
        'O sistema ainda não tem chamada de presença no dia, histórico de faltas e atrasos, hospedagem, transporte nem credenciamento.',
        'Quando o sistema pedir sua senha para confirmar, digite qualquer coisa.', 'Para cadastrar alguém, use o CPF de teste 111.444.777-35.',
        'Tudo o que você mudar fica neste aparelho. Ao sair da demo, é apagado.'])}
    </div>`;
  document.body.appendChild(guia);
  const caixas = [...guia.querySelectorAll('[data-item]')];
  const feitos = lerChecklist();
  caixas.forEach(c => {
    c.checked = feitos.includes(c.dataset.item);
    c.addEventListener('change', () => {
      try { localStorage.setItem(CHAVE_CHECKLIST, JSON.stringify(caixas.filter(x => x.checked).map(x => x.dataset.item))); } catch { /* vale só até recarregar */ }
    });
  });
  guia.querySelector('#demo-guia-fechar').addEventListener('click', () => alternarGuia(false));
  guia.querySelector('#demo-tour-iniciar').addEventListener('click', () => irPara(0));
  guia.querySelectorAll('[data-passo]').forEach(b => b.addEventListener('click', () => irPara(Number(b.dataset.passo))));
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !guia.hidden) alternarGuia(false); });
}

function alternarGuia(abrir = guia.hidden) {
  guia.hidden = !abrir;
  document.body.classList.toggle('demo-guia-aberto', abrir);
  if (abrir) guia.querySelector('#demo-guia-fechar').focus({ preventScroll: true });
  else faixa.querySelector('#demo-guia-abrir').focus({ preventScroll: true });
}

/* ─── Tour ───────────────────────────────────────────────────────── */
let caixa   = null;
let passo   = -1;
let vigia   = null;   // as telas se redesenham: o destaque é recolocado enquanto o passo está aberto

function criarCaixa() {
  caixa = document.createElement('section');
  caixa.id = 'demo-tour';
  caixa.hidden = true;
  caixa.setAttribute('aria-live', 'polite');
  caixa.setAttribute('aria-label', 'Tour guiado');
  caixa.innerHTML = `
    <div class="demo-linha"><span id="demo-tour-conta"></span>
      <button type="button" class="demo-btn" id="demo-tour-minimizar">Minimizar</button>
      <button type="button" class="demo-btn" id="demo-tour-fim">Encerrar</button></div>
    <div id="demo-tour-corpo"><h2></h2><p></p>
      <div class="demo-tour-acoes">
        <button type="button" class="btn-secundario" id="demo-tour-antes">Anterior</button>
        <button type="button" class="btn-primario" id="demo-tour-depois">Próximo</button></div></div>`;
  document.body.appendChild(caixa);
  caixa.querySelector('#demo-tour-antes').addEventListener('click', () => irPara(passo - 1));
  caixa.querySelector('#demo-tour-depois').addEventListener('click', () => (passo + 1 < PASSOS.length ? irPara(passo + 1) : encerrarTour()));
  caixa.querySelector('#demo-tour-fim').addEventListener('click', encerrarTour);
  caixa.querySelector('#demo-tour-minimizar').addEventListener('click', ev => {
    const menor = caixa.classList.toggle('demo-tour-menor');
    ev.currentTarget.textContent = menor ? 'Mostrar' : 'Minimizar';
  });
}

function tirarDestaque() {
  clearInterval(vigia);
  document.querySelectorAll('.demo-destaque').forEach(el => el.classList.remove('demo-destaque'));
}

function destacar(seletor) {
  let rolou = false;
  const aplicar = () => {
    const el = [...document.querySelectorAll(seletor)].find(x => x.offsetParent);
    if (!el || el.classList.contains('demo-destaque')) return;
    el.classList.add('demo-destaque');
    if (!rolou) { el.scrollIntoView({ block: 'start' }); rolou = true; }
  };
  aplicar();
  vigia = setInterval(aplicar, 300);
}

async function irPara(n) {
  const p = PASSOS[n];
  if (!p || trocando) return;
  tirarDestaque();
  document.querySelectorAll('.modal-overlay').forEach(m => m.remove());
  if (p.perfil !== perfilAtual()) await trocarPerfil(p.perfil);
  const params = p.params ? await p.params() : {};
  if (params) await trocarPerfil(p.perfil, p.rota, params);
  else avisar('A escala deste passo foi apagada. Use "Resetar dados da demo" para trazê-la de volta.', 'aviso');

  passo = n;
  guia.hidden = true;
  document.body.classList.remove('demo-guia-aberto');
  document.body.classList.add('demo-em-tour');
  caixa.hidden = false;
  caixa.querySelector('#demo-tour-conta').textContent = `Passo ${n + 1} de ${PASSOS.length} · ${PERFIS[p.perfil].rotulo}`;
  caixa.querySelector('h2').textContent = p.titulo;
  caixa.querySelector('p').textContent = p.texto;
  caixa.querySelector('#demo-tour-antes').disabled = n === 0;
  caixa.querySelector('#demo-tour-depois').textContent = n + 1 === PASSOS.length ? 'Concluir' : 'Próximo';
  destacar(p.alvo);
}

function encerrarTour() {
  tirarDestaque();
  passo = -1;
  if (caixa) caixa.hidden = true;
  document.body.classList.remove('demo-em-tour');
}

/* ═══════════════════════════════════════════════════════════════════
   ■ ABERTURA
═══════════════════════════════════════════════════════════════════ */
/** Monta a demonstração e devolve o usuário fictício com que o app abre. */
export async function iniciarDemo() {
  Router.ROTAS.set('geral', { tela: 'tela-geral', titulo: '7° Tom — Visão geral', papeis: ['diretor', 'associado'], publica: false });
  TelaGeral.init();
  document.body.classList.add('em-demo');
  await new Promise((pronto, falha) => {
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'demo.css', onload: pronto, onerror: falha });
    document.head.appendChild(css);
  });
  criarFaixa();
  criarGuia();
  criarCaixa();
  // Abriu agora (e não uma recarga no meio da apresentação): começa na visão do líder geral.
  if (!perfilAtual()) {
    await entrarComo('lider');
    history.replaceState(null, '', '#geral');
  }
  pintarFaixa();
  return Auth.usuario;
}
