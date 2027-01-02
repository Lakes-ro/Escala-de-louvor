/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — olho-senha.js
 *  Olhinho de mostrar/ocultar em TODO campo de senha do app.
 *
 *  As janelas são montadas na hora por várias telas. Em vez de repetir o
 *  botão em cada uma, este módulo observa a página: todo
 *  <input type="password"> que aparecer ganha o olhinho sozinho.
 *  A senha começa escondida e volta a se esconder ao enviar o formulário.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

const HTML_OLHO = `
  <svg class="olho-aberto" viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
  </svg>
  <svg class="olho-fechado" viewBox="0 0 24 24" fill="none" width="20" height="20" aria-hidden="true">
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
    <line x1="1" y1="1" x2="23" y2="23"/>
  </svg>`;

function _mostrar(input, visivel) {
  const { selectionStart, selectionEnd } = input;
  input.type = visivel ? 'text' : 'password';
  // Trocar o tipo joga o cursor para o começo em alguns navegadores.
  if (document.activeElement === input) {
    try { input.setSelectionRange(selectionStart, selectionEnd); } catch { /* sem suporte */ }
  }
  const olho = input.parentElement.querySelector('.btn-olho');
  olho?.classList.toggle('ativo', visivel);
  olho?.setAttribute('aria-label', visivel ? 'Ocultar senha' : 'Mostrar senha');
}

function _preparar(input) {
  if (input.classList.contains('campo-senha')) return;
  input.classList.add('campo-senha');
  // Com a senha visível o campo vira texto comum: sem isto o celular
  // colocaria maiúscula na primeira letra ou "corrigiria" a senha.
  input.setAttribute('autocapitalize', 'none');
  input.setAttribute('autocorrect', 'off');
  input.spellcheck = false;

  let caixa = input.parentElement;
  if (!caixa.classList.contains('campo-input-wrapper')) {
    const comFoco = document.activeElement === input;
    caixa = document.createElement('div');
    caixa.className = 'campo-input-wrapper';
    input.replaceWith(caixa);
    caixa.appendChild(input);
    if (comFoco) input.focus(); // mover o campo na página tira o foco dele
  }

  const olho = document.createElement('button');
  olho.type = 'button';
  olho.className = 'btn-olho';
  olho.setAttribute('aria-label', 'Mostrar senha');
  olho.innerHTML = HTML_OLHO;
  // Não rouba o foco do campo: o teclado do celular continua aberto.
  olho.addEventListener('mousedown', ev => ev.preventDefault());
  olho.addEventListener('click', () => _mostrar(input, input.type === 'password'));
  caixa.appendChild(olho);
}

function _procurar(raiz) {
  if (raiz.matches?.('input[type="password"]')) _preparar(raiz);
  raiz.querySelectorAll?.('input[type="password"]').forEach(_preparar);
}

export const OlhoSenha = {
  init() {
    _procurar(document);
    new MutationObserver(mudancas => {
      for (const m of mudancas) m.addedNodes.forEach(_procurar);
    }).observe(document.body, { childList: true, subtree: true });

    document.addEventListener('submit', ev => {
      ev.target.querySelectorAll('input.campo-senha[type="text"]').forEach(i => _mostrar(i, false));
    }, true);
  },
};
