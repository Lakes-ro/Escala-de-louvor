/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — aparelho.js
 *  Ajustes que dependem do aparelho, com foco no iPhone (iOS):
 *    • saber se é iPhone/iPad e se o app já está na Tela de Início;
 *    • manter as janelas acima do teclado (o iOS não encolhe a página);
 *    • não fechar janelas quando a pessoa só arrastou para fora delas;
 *    • ensinar a instalar (o iPhone não tem botão de instalar automático);
 *    • pedir ao aparelho para não apagar os dados offline.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

/** iPhone, iPod ou iPad (o iPad novo se apresenta como Mac com tela de toque). */
export const EH_IOS =
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Verdadeiro quando o app foi aberto pelo ícone da Tela de Início. */
export function estaInstalado() {
  return navigator.standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches;
}

/** Verdadeiro para campos que abrem o teclado. */
export function ehCampoDeTexto(el) {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || el.isContentEditable) return true;
  return el.tagName === 'INPUT' &&
    !['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'hidden'].includes(el.type);
}


/* ═══════════════════════════════════════════════════════════════════
   ■ TECLADO
   No iPhone o teclado cobre a página sem mudar a altura dela: o botão
   "Salvar" das janelas ficava escondido atrás. Aqui medimos a área que
   sobrou e o CSS (.teclado-aberto) encaixa a janela nela.
═══════════════════════════════════════════════════════════════════ */
const ALTURA_MIN_TECLADO = 120; // px

function iniciarTeclado() {
  const visor = window.visualViewport;
  if (!visor) return;
  const raiz = document.documentElement;
  let aberto = false;

  function medir() {
    const coberto = window.innerHeight - visor.height;
    const agora = visor.scale < 1.05 &&
      coberto > ALTURA_MIN_TECLADO &&
      ehCampoDeTexto(document.activeElement);

    if (agora) {
      raiz.style.setProperty('--visor-altura', `${Math.round(visor.height)}px`);
      raiz.style.setProperty('--visor-topo', `${Math.round(Math.max(0, visor.offsetTop))}px`);
    }
    if (agora === aberto) return;
    aberto = agora;
    raiz.classList.toggle('teclado-aberto', agora);

    if (agora) {
      const campo = document.activeElement;
      requestAnimationFrame(() => {
        if (campo.closest('.modal-caixa')) campo.scrollIntoView({ block: 'center' });
      });
    }
  }

  visor.addEventListener('resize', medir);
  visor.addEventListener('scroll', medir);

  // Ao fechar o teclado, o iOS às vezes deixa a página deslocada para cima.
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      if (ehCampoDeTexto(document.activeElement)) return;
      medir();
      window.scrollTo(0, 0);
    }, 120);
  });
}


/* ═══════════════════════════════════════════════════════════════════
   ■ ARRASTAR NÃO É CLICAR FORA
   Ao selecionar um texto e soltar o botão fora da janela, o navegador
   dispara um clique no fundo dela, e a janela fechava. Este é o único
   lugar que trata isso, para todas as janelas do app: o clique só chega
   ao fundo se o toque começou E terminou nele. Do mesmo jeito, arrastar
   a partir de um campo de texto não fecha listas nem sugestões.
═══════════════════════════════════════════════════════════════════ */
function iniciarProtecaoDeArraste() {
  let inicio = null;
  let fim = null;

  window.addEventListener('pointerdown', ev => { inicio = ev.target; fim = null; }, { capture: true, passive: true });
  window.addEventListener('pointerup',   ev => { fim = ev.target; }, { capture: true, passive: true });

  window.addEventListener('click', ev => {
    // detail 0: clique do teclado, do leitor de tela ou do próprio código
    if (!ev.isTrusted || ev.detail === 0 || !inicio || !fim) return;
    const arrastouNoFundo = ev.target.classList?.contains('modal-overlay') &&
      (inicio !== ev.target || fim !== ev.target);
    const arrastouDoCampo = ehCampoDeTexto(inicio) && !inicio.contains(fim);
    if (arrastouNoFundo || arrastouDoCampo) ev.stopImmediatePropagation();
  }, { capture: true });
}


/* ═══════════════════════════════════════════════════════════════════
   ■ GUIA DE INSTALAÇÃO NO IPHONE
═══════════════════════════════════════════════════════════════════ */
const CHAVE_DISPENSOU  = '7tom:instalar-dispensado';
const DIAS_SEM_LEMBRAR = 14;
const ROTAS_DO_AVISO   = new Set(['acesso', 'dashboard']);

const IC_COMPARTILHAR = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2"/><polyline points="8.5 6.5 12 3 15.5 6.5"/><line x1="12" y1="3" x2="12" y2="14"/></svg>`;
const IC_FECHAR = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;

function _dispensadoHaPouco() {
  const em = Number(localStorage.getItem(CHAVE_DISPENSOU) || 0);
  return Date.now() - em < DIAS_SEM_LEMBRAR * 24 * 60 * 60 * 1000;
}

function _abrirPassoAPasso() {
  document.getElementById('modal-instalar')?.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-instalar" role="dialog" aria-modal="true" aria-labelledby="modal-instalar-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="modal-instalar-titulo">Instalar no iPhone</h2>
          <button class="btn-icone" type="button" data-fechar aria-label="Fechar">${IC_FECHAR}</button>
        </div>
        <ol class="instalar-passos">
          <li>Abra esta página no <strong>Safari</strong> e toque em <strong>Compartilhar</strong>
            <span class="instalar-icone">${IC_COMPARTILHAR}</span>.
            Se o botão não estiver à vista, toque no menu da barra de endereço e depois em Compartilhar.</li>
          <li>Role a lista e toque em <strong>Adicionar à Tela de Início</strong>.</li>
          <li>Se aparecer a opção de abrir como app, deixe <strong>ligada</strong>. Toque em <strong>Adicionar</strong>.</li>
          <li>Abra o <strong>7° Tom</strong> pelo ícone novo, com internet, e entre com seu CPF e senha.
            Depois disso, suas escalas e cifras abrem mesmo sem sinal.</li>
        </ol>
        <div class="modal-rodape">
          <button class="btn-primario" type="button" data-fechar>Entendi</button>
        </div>
      </div>
    </div>`);
  const modal = document.getElementById('modal-instalar');
  modal.addEventListener('click', ev => {
    if (ev.target === modal || ev.target.closest('[data-fechar]')) modal.remove();
  });
}

function iniciarGuiaInstalacao() {
  if (!EH_IOS || estaInstalado() || _dispensadoHaPouco()) return;

  const aviso = document.createElement('aside');
  aviso.className = 'instalar-aviso';
  aviso.setAttribute('aria-label', 'Instalar o app no iPhone');
  aviso.hidden = true;
  aviso.innerHTML = `
    <p class="instalar-aviso-texto"><strong>Use como app no iPhone</strong> Tela cheia e escalas sem internet.</p>
    <button class="btn-acao-pequeno" type="button" data-ver>Ver como</button>
    <button class="btn-icone" type="button" data-dispensar aria-label="Agora não">${IC_FECHAR}</button>`;
  document.getElementById('container-app')?.before(aviso);

  aviso.querySelector('[data-ver]').addEventListener('click', _abrirPassoAPasso);
  aviso.querySelector('[data-dispensar]').addEventListener('click', () => {
    localStorage.setItem(CHAVE_DISPENSOU, String(Date.now()));
    aviso.remove();
  });
  document.addEventListener('7tom:rota-entrada', ev => {
    aviso.hidden = !ROTAS_DO_AVISO.has(ev.detail.rota);
  });
}


/* ═══════════════════════════════════════════════════════════════════
   ■ INIT
═══════════════════════════════════════════════════════════════════ */
function init() {
  document.documentElement.classList.toggle('ios', EH_IOS);

  // Sem um ouvinte de toque, o iOS não mostra o estado "apertado" dos botões.
  document.addEventListener('touchstart', () => {}, { passive: true });

  iniciarTeclado();
  iniciarProtecaoDeArraste();
  iniciarGuiaInstalacao();

  // Pede para o aparelho não apagar escalas e cifras guardadas offline.
  navigator.storage?.persist?.().catch(() => { /* navegador decide */ });
}

export const Aparelho = { init };
