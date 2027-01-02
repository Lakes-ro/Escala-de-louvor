/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — router.js
 *  Roteador de tela para a SPA (Single Page Application)
 *
 *  Funcionamento:
 *    • Hash-based routing (#acesso, #dashboard, #escala, etc.)
 *    • Cada "tela" é um <section data-tela="nome"> no index.html
 *    • O router ativa/desativa telas via classe CSS .tela-ativa
 *    • Guards por papel (diretor, musico, root, etc.)
 *    • Emite eventos customizados para que módulos reajam
 *      à entrada/saída de cada tela sem acoplamento direto
 *
 *  Rotas registradas:
 *    #acesso          → tela de login por CPF
 *    #dashboard       → painel principal do usuário logado
 *    #escala          → visualização de escala específica
 *    #escalas         → lista de escalas (baú)
 *    #musicas         → catálogo de músicas
 *    #cifra           → leitura de cifra individual
 *    #eventos         → ensaios extras e eventos especiais
 *    #equipe          → gestão da equipe (lider/diretor/associado/root)
 *    #acessos         → acessos em cascata e histórico (diretor/associado/root)
 *    #suporte         → chamados: líderes abrem, administrador responde
 *    #igrejas         → lista de igrejas (departamental/coordenador/root)
 *    #perfil          → perfil do usuário logado
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { PAPEIS_GESTAO } from './papeis.js';

/* ═══════════════════════════════════════════════════════════════════
   ■ DEFINIÇÃO DAS ROTAS
═══════════════════════════════════════════════════════════════════ */

/** @type {Map<string, Rota>} */
const ROTAS = new Map([

  ['acesso', {
    tela:    'tela-acesso',
    titulo:  '7° Tom — Acesso',
    papeis:  [],
    publica: true,
  }],

  ['dashboard', {
    tela:    'tela-dashboard',
    titulo:  '7° Tom — Painel',
    papeis:  ['*'],
    publica: false,
  }],

  ['escalas', {
    tela:    'tela-escalas',
    titulo:  '7° Tom — Escalas',
    papeis:  ['*'],
    publica: false,
  }],

  ['escala', {
    tela:    'tela-escala',
    titulo:  '7° Tom — Escala',
    papeis:  ['*'],
    publica: false,
  }],

  ['musicas', {
    tela:    'tela-musicas',
    titulo:  '7° Tom — Músicas',
    papeis:  ['*'],
    publica: false,
  }],

  ['cifra', {
    tela:    'tela-cifra',
    titulo:  '7° Tom — Cifra',
    papeis:  ['*'],
    publica: false,
  }],

  ['eventos', {
    tela:    'tela-eventos',
    titulo:  '7° Tom — Eventos',
    papeis:  ['*'],
    publica: false,
  }],

  ['equipe', {
    tela:    'tela-equipe',
    titulo:  '7° Tom — Equipe',
    papeis:  [...PAPEIS_GESTAO],
    publica: false,
  }],

  ['acessos', {
    tela:    'tela-acessos',
    titulo:  '7° Tom — Acessos',
    papeis:  [...PAPEIS_GESTAO],
    publica: false,
  }],

  ['suporte', {
    tela:    'tela-chamados',
    titulo:  '7° Tom — Suporte',
    papeis:  [...PAPEIS_GESTAO],
    publica: false,
  }],

  ['igrejas', {
    tela:    'tela-igrejas',
    titulo:  '7° Tom — Igrejas',
    papeis:  ['departamental', 'coordenador'],
    publica: false,
  }],

  ['perfil', {
    tela:    'tela-perfil',
    titulo:  '7° Tom — Perfil',
    papeis:  ['*'],
    publica: false,
  }],

]);

const ROTA_PADRAO     = 'acesso';
const ROTA_POS_LOGIN  = 'dashboard';
const ROTA_SEM_ACESSO = 'acesso';

/* ═══════════════════════════════════════════════════════════════════
   ■ ESTADO INTERNO
═══════════════════════════════════════════════════════════════════ */
const _estado = {
  rotaAtual:  null,
  parametros: {},
  historico:  [],   // [{ nome, params, rolagem }]
  usuario:    null,
};

/* O app.js carrega o código de cada tela sob demanda. `_preparar(nome)` devolve
   uma promessa enquanto a tela ainda não chegou, ou null se ela já está pronta. */
let _preparar  = null;
let _ativacoes = 0;

/* ═══════════════════════════════════════════════════════════════════
   ■ UTILITÁRIOS
═══════════════════════════════════════════════════════════════════ */
function parsearHash() {
  const hash = window.location.hash.slice(1) || ROTA_PADRAO;
  const [nome, queryString = ''] = hash.split('?');
  const params = {};
  if (queryString) {
    queryString.split('&').forEach(par => {
      const [chave, valor] = par.split('=').map(decodeURIComponent);
      if (chave) params[chave] = valor ?? true;
    });
  }
  return { nome: nome || ROTA_PADRAO, params };
}

function emitir(tipo, detalhe = {}) {
  document.dispatchEvent(new CustomEvent(tipo, { detail: detalhe, bubbles: false }));
}

function comutar(idTelaAtiva) {
  const todasTelas = document.querySelectorAll('[data-tela]');

  todasTelas.forEach(tela => {
    const ativa = tela.id === idTelaAtiva;

    // Remove foco antes de esconder
    if (!ativa && tela.contains(document.activeElement)) {
      document.activeElement.blur();
    }

    // Classe CSS
    tela.classList.toggle('tela-ativa', ativa);
    tela.setAttribute('aria-hidden', String(!ativa));

    // ─── INLINE STYLE: sobrepõe qualquer CSS em cache ───────────
    // Garante que telas inativas ficam invisíveis independente
    // do Service Worker servir CSS antigo.
    if (ativa) {
      tela.style.display        = 'flex';
      tela.style.flex           = '1';
      tela.style.flexDirection  = 'column';
      tela.style.overflowY      = 'auto';
      tela.style.overflowX      = 'hidden';
      tela.style.minHeight      = '0';
      tela.scrollTop            = 0;

      // Leva o leitor de tela para a tela nova sem focar um botão ou campo
      // (no celular isso desenhava um contorno e podia abrir o teclado).
      tela.setAttribute('tabindex', '-1');
      requestAnimationFrame(() => tela.focus({ preventScroll: true }));
    } else {
      tela.style.display = 'none';
    }
    // ─────────────────────────────────────────────────────────────
  });

  // Nav inferior
  const navInferior = document.getElementById('nav-inferior');
  if (navInferior) {
    const rotaAtual = [...ROTAS.entries()].find(([, r]) => r.tela === idTelaAtiva)?.[0];
    const rota      = ROTAS.get(rotaAtual ?? '');
    const exibirNav = rota && !rota.publica && _estado.usuario;
    navInferior.hidden = !exibirNav;
  }
}

function temAcesso(rota) {
  if (rota.publica) return true;
  if (!_estado.usuario) return false;
  const funcao = _estado.usuario.funcao_id ?? _estado.usuario.papel;
  if (funcao === 'root') return true;
  if (rota.papeis.includes('*')) return true;
  return rota.papeis.includes(funcao);
}

/* ═══════════════════════════════════════════════════════════════════
   ■ NÚCLEO DE NAVEGAÇÃO
═══════════════════════════════════════════════════════════════════ */
function navegar(nome, params = {}, replace = false) {
  const rota = ROTAS.get(nome);

  if (!rota) {
    console.warn(`[Router 7° Tom] Rota desconhecida: "${nome}"`);
    return navegar(ROTA_PADRAO, {}, true);
  }

  if (!temAcesso(rota)) {
    console.info(`[Router 7° Tom] Acesso negado à rota "${nome}". Redirecionando.`);
    // Quem já entrou e abriu uma tela que não é do seu papel volta ao início, não ao login
    return navegar(_estado.usuario ? ROTA_POS_LOGIN : ROTA_SEM_ACESSO, {}, true);
  }

  const queryString = Object.keys(params).length
    ? '?' + Object.entries(params)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&')
    : '';

  const novoHash = `#${nome}${queryString}`;

  _guardarRolagem();
  const entrada = { nome, params: { ...params }, rolagem: 0 };

  // Tocar de novo na tela em que já se está não cria um passo a mais no "voltar".
  if (replace || (_estado.historico.length && window.location.hash === novoHash)) {
    window.history.replaceState(null, '', novoHash);
    _estado.historico.pop();
  } else {
    window.history.pushState(null, '', novoHash);
  }
  _estado.historico.push(entrada);

  return _ativarRota(nome, params);
}

/** Lembra até onde a pessoa rolou a tela que está deixando. */
function _guardarRolagem() {
  const atual = _estado.historico[_estado.historico.length - 1];
  const tela  = document.querySelector('.tela.tela-ativa');
  if (atual && tela) atual.rolagem = tela.scrollTop;
}

/** Volta para onde a pessoa estava, assim que a lista terminar de carregar. */
function _restaurarRolagem(entrada) {
  const alvo = entrada.rolagem;
  const tela = document.getElementById(ROTAS.get(entrada.nome)?.tela);
  if (!alvo || !tela) return;
  const limite = Date.now() + 2000;
  let tocou = false;
  tela.addEventListener('touchstart', () => { tocou = true; }, { once: true, passive: true });
  const tentar = () => {
    if (tocou || Date.now() > limite || _estado.historico.at(-1) !== entrada) return;
    if (tela.scrollHeight - tela.clientHeight >= alvo) tela.scrollTop = alvo;
    if (Math.abs(tela.scrollTop - alvo) > 2) requestAnimationFrame(tentar);
  };
  requestAnimationFrame(tentar);
}

/**
 * Abre a tela da rota. A promessa devolvida termina quando o conteúdo
 * local da tela está pronto (só a abertura do app precisa esperar por ela).
 */
function _ativarRota(nome, params) {
  const vez    = ++_ativacoes;
  const espera = _preparar?.(nome);
  if (!espera) return _mostrarRota(nome, params);
  return espera.then(
    () => (vez === _ativacoes ? _mostrarRota(nome, params) : undefined),
    (erro) => {
      if (vez !== _ativacoes) return;
      if (!_estado.rotaAtual) throw erro;   // abertura do app: quem chamou mostra o aviso
      console.warn(`[Router 7° Tom] Tela "${nome}" não carregou:`, erro);
      emitir('7tom:tela-indisponivel', { rota: nome });
      if (_estado.historico.length > 1) window.history.back();
    }
  );
}

async function _mostrarRota(nome, params) {
  const rota = ROTAS.get(nome);
  if (!rota) return;

  const rotaAnterior = _estado.rotaAtual;

  if (rotaAnterior && rotaAnterior !== nome) {
    emitir('7tom:rota-saida', { rota: rotaAnterior, params: _estado.parametros });
  }

  _estado.rotaAtual  = nome;
  _estado.parametros = params;

  // Janela que ficou aberta na tela anterior (ex.: gesto de voltar do iPhone).
  document.querySelectorAll('.tela .modal-overlay').forEach(modal => modal.remove());

  document.title = rota.titulo;
  comutar(rota.tela);

  // A tela que quiser ser esperada na abertura chama ev.detail.esperar(promessa).
  const esperas = [];
  emitir('7tom:rota-entrada', { rota: nome, params, anterior: rotaAnterior, esperar: p => esperas.push(p) });

  console.info(`[Router 7° Tom] → ${nome}`, params);
  await Promise.allSettled(esperas);
}

function voltar() {
  if (_estado.historico.length > 1) {
    // O popstate abaixo reabre a tela anterior com os mesmos parâmetros.
    window.history.back();
  } else {
    navegar(_estado.usuario ? ROTA_POS_LOGIN : ROTA_PADRAO, {}, true);
  }
}

/* ═══════════════════════════════════════════════════════════════════
   ■ BOTÃO VOLTAR DO BROWSER
═══════════════════════════════════════════════════════════════════ */
window.addEventListener('popstate', () => {
  const { nome, params } = parsearHash();
  const rota = ROTAS.get(nome);
  if (!rota) { navegar(ROTA_PADRAO, {}, true); return; }
  if (!temAcesso(rota)) { navegar(_estado.usuario ? ROTA_POS_LOGIN : ROTA_SEM_ACESSO, {}, true); return; }
  // Tocar na marca "7° Tom" (link "#") leva ao início; quem já entrou não vê o login.
  if (rota.publica && _estado.usuario && !_estado.usuario.senhaProvisoria) { navegar(ROTA_POS_LOGIN, {}, true); return; }

  _guardarRolagem();
  const pilha    = _estado.historico;
  const mesma    = (e) => e && e.nome === nome && JSON.stringify(e.params) === JSON.stringify(params);
  const voltando = mesma(pilha[pilha.length - 2]);
  if (voltando) pilha.pop();
  else pilha.push({ nome, params, rolagem: 0 });

  _ativarRota(nome, params);
  if (voltando) _restaurarRolagem(pilha[pilha.length - 1]);
});

/* ═══════════════════════════════════════════════════════════════════
   ■ INICIALIZAÇÃO
═══════════════════════════════════════════════════════════════════ */
function init(usuarioLogado = null) {
  _estado.usuario = usuarioLogado;

  const { nome, params } = parsearHash();
  const rota = ROTAS.get(nome);

  // O ícone da Tela de Início abre o app sem rota: quem já entrou vai direto
  // para o início em vez de ver o login de novo (menos quem ainda está com a
  // senha provisória, que é trocada na tela de login).
  if (!rota || !temAcesso(rota) || (rota.publica && usuarioLogado && !usuarioLogado.senhaProvisoria)) {
    return navegar(usuarioLogado ? ROTA_POS_LOGIN : ROTA_PADRAO, {}, true);
  }

  _estado.historico.push({ nome, params, rolagem: 0 });
  return _ativarRota(nome, params);
}

/** Rota que init() vai abrir para este usuário (para já ir carregando a tela). */
function rotaInicial(usuarioLogado) {
  const anterior = _estado.usuario;
  _estado.usuario = usuarioLogado;
  const { nome } = parsearHash();
  const rota = ROTAS.get(nome);
  const serve = rota && !rota.publica && temAcesso(rota);
  _estado.usuario = anterior;
  if (serve) return nome;
  return usuarioLogado ? ROTA_POS_LOGIN : ROTA_PADRAO;
}

function aoPreparar(fn) { _preparar = fn; }

function definirUsuario(usuario) {
  _estado.usuario = usuario;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ EXPORTAÇÃO
═══════════════════════════════════════════════════════════════════ */
export const Router = {
  init,
  rotaInicial,
  aoPreparar,
  navegar,
  voltar,
  definirUsuario,
  get rotaAtual()  { return _estado.rotaAtual; },
  get parametros() { return { ..._estado.parametros }; },
  get usuario()    { return _estado.usuario; },
  ROTAS,
  ROTA_POS_LOGIN,
  ROTA_PADRAO,
};