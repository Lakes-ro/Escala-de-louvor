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
 *    #perfil          → perfil do usuário logado
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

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
    papeis:  ['lider', 'diretor', 'associado', 'root'],
    publica: false,
  }],

  ['acessos', {
    tela:    'tela-acessos',
    titulo:  '7° Tom — Acessos',
    papeis:  ['lider', 'diretor', 'associado', 'root'],
    publica: false,
  }],

  ['suporte', {
    tela:    'tela-chamados',
    titulo:  '7° Tom — Suporte',
    papeis:  ['lider', 'diretor', 'associado', 'root'],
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
  historico:  [],
  usuario:    null,
};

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

      requestAnimationFrame(() => {
        const focavel = tela.querySelector(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        focavel?.focus({ preventScroll: true });
      });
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
    navegar(ROTA_PADRAO, {}, true);
    return;
  }

  if (!temAcesso(rota)) {
    console.info(`[Router 7° Tom] Acesso negado à rota "${nome}". Redirecionando.`);
    navegar(ROTA_SEM_ACESSO, {}, true);
    return;
  }

  const queryString = Object.keys(params).length
    ? '?' + Object.entries(params)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        .join('&')
    : '';

  const novoHash = `#${nome}${queryString}`;

  if (replace) {
    window.history.replaceState(null, '', novoHash);
  } else {
    window.history.pushState(null, '', novoHash);
  }

  _ativarRota(nome, params);
}

function _ativarRota(nome, params) {
  const rota = ROTAS.get(nome);
  if (!rota) return;

  const rotaAnterior = _estado.rotaAtual;

  if (rotaAnterior && rotaAnterior !== nome) {
    emitir('7tom:rota-saida', { rota: rotaAnterior, params: _estado.parametros });
  }

  _estado.rotaAtual  = nome;
  _estado.parametros = params;
  _estado.historico.push(nome);

  document.title = rota.titulo;
  comutar(rota.tela);

  emitir('7tom:rota-entrada', { rota: nome, params, anterior: rotaAnterior });

  console.info(`[Router 7° Tom] → ${nome}`, params);
}

function voltar() {
  if (_estado.historico.length > 1) {
    _estado.historico.pop();
    const anterior = _estado.historico[_estado.historico.length - 1];
    navegar(anterior, {}, true);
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
  if (!temAcesso(rota)) { navegar(ROTA_SEM_ACESSO, {}, true); return; }
  _ativarRota(nome, params);
});

/* ═══════════════════════════════════════════════════════════════════
   ■ INICIALIZAÇÃO
═══════════════════════════════════════════════════════════════════ */
function init(usuarioLogado = null) {
  _estado.usuario = usuarioLogado;

  const { nome, params } = parsearHash();
  const rota = ROTAS.get(nome);

  if (!rota || !temAcesso(rota)) {
    navegar(usuarioLogado ? ROTA_POS_LOGIN : ROTA_PADRAO, {}, true);
    return;
  }

  _ativarRota(nome, params);
}

function definirUsuario(usuario) {
  _estado.usuario = usuario;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ EXPORTAÇÃO
═══════════════════════════════════════════════════════════════════ */
export const Router = {
  init,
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