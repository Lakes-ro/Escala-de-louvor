/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — links-musica.js
 *  Botões que levam a música para o Cifra Club (quem toca) e para o
 *  Letras (quem canta).
 *
 *  São só links de saída: abrem a busca do site com o nome da música.
 *  Nada é baixado nem copiado de lá (direitos autorais).
 *
 *  O administrador ajusta pelo painel (painel-links.js), sem mexer no código:
 *  o endereço da busca de cada site, e o texto de busca ou o link direto de
 *  uma música. achou-musica.js pergunta, na volta, se a pessoa achou.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { Auth } from './auth.js';
import { DB }   from './db.js';
import { esc }  from './seguranca.js';
import { ehVoz } from './funcoes.js';
import { EM_DEMO } from './demo-modo.js';

export const SITES = Object.freeze({
  tocar: {
    nome:  'Cifra Club',
    acao:  'Tocar no Cifra Club',
    busca: 'https://www.cifraclub.com.br/?q=',
    host:  /^([a-z0-9-]+\.)*cifraclub\.com(\.br)?$/,
    icone: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>`,
  },
  cantar: {
    nome:  'Letras',
    acao:  'Cantar no Letras',
    busca: 'https://www.letras.mus.br/?q=',
    host:  /^([a-z0-9-]+\.)*letras\.(mus\.br|com|com\.br)$/,
    icone: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><line x1="12" y1="18" x2="12" y2="22"/></svg>`,
  },
});

/* ─── Ajustes do administrador ───────────────────────────────────── */
let _ajustes = null;   // null = ainda não vieram do servidor; valem os endereços daqui

/** Lê os ajustes guardados no aparelho. As telas esperam por isto antes de desenhar os botões. */
export async function prepararLinks() {
  _ajustes = EM_DEMO ? null : await DB.linksMusicas.obter().catch(() => null);
}
/** O app pergunta se a pessoa achou? Só com os ajustes carregados, porque o aviso precisa ter para onde ir. */
export const perguntaLigada = () => !!_ajustes && _ajustes.perguntar !== false;

/** O link, se for https e do próprio site; senão ''. */
export function linkDoSite(tipo, link) {
  try {
    const url = new URL(String(link ?? '').trim());
    return url.protocol === 'https:' && !url.username && !url.port && SITES[tipo].host.test(url.hostname) ? url.href : '';
  } catch { return ''; }
}

/** "Hino 70 - Porque Ele Vive (Ao Vivo)" → "Porque Ele Vive" */
function _tituloParaBusca(titulo = '') {
  const limpo = titulo
    .replace(/^\s*hino\s+\d+\s*[-–—:.]\s*/i, '')
    .replace(/[([].*?[)\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return limpo || titulo.trim();
}

/** O autor do catálogo às vezes é o nome do álbum; aqui vira o nome que os sites usam. */
function _autorParaBusca(autor = '') {
  if (/^cd jovem\b/i.test(autor)) return 'Ministério Jovem';
  return autor.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * @param {'tocar'|'cantar'} tipo
 * @param {{id?:number, remotoId?:number, titulo?:string, autor?:string}} musica
 * @returns {string} link direto ou endereço da busca; '' se a música não tem título
 */
export function linkMusica(tipo, musica = {}) {
  const ajuste = _ajustes?.musicas?.[musica.remotoId ?? musica.id];
  return linkDoSite(tipo, ajuste?.[tipo]) || linkBusca(tipo, ajuste?.busca || textoDaBusca(musica));
}

/** O texto que o app procura nos sites quando não há ajuste. */
export const textoDaBusca = ({ titulo, autor } = {}) =>
  `${_tituloParaBusca(titulo ?? '')} ${_autorParaBusca(autor ?? '')}`.trim();

export const linkBusca = (tipo, texto) =>
  (texto ? (linkDoSite(tipo, _ajustes?.[tipo]) || SITES[tipo].busca) + encodeURIComponent(texto) : '');

/**
 * O que a pessoa logada faz: junta a função dela nesta escala com os
 * instrumentos do perfil. Quem não tem nada informado vê os dois.
 * @param {string} [funcaoNaEscala]
 * @returns {Promise<Array<'tocar'|'cantar'>>}
 */
export async function oQueFaco(funcaoNaEscala = '') {
  const eu = Auth.usuario;
  const cadastro = eu?.cpf ? await DB.usuarios.buscarPorCPF(eu.cpf).catch(() => null) : null;
  const funcoes = [
    funcaoNaEscala,
    eu?.instrumento_principal,
    cadastro?.instrumentoPrincipal,
    ...(eu?.instrumentos ?? []),
    ...(cadastro?.instrumentos ?? []),
  ].map(f => String(f ?? '').trim()).filter(Boolean);

  const tipos = [];
  if (funcoes.some(f => !ehVoz(f))) tipos.push('tocar');
  if (funcoes.some(ehVoz))          tipos.push('cantar');
  return tipos.length ? tipos : ['tocar', 'cantar'];
}

/**
 * @param {Object} musica
 * @param {Array<'tocar'|'cantar'>} tipos
 * @param {{completo?:boolean}} [opcoes] completo: "Tocar no Cifra Club" em vez de só "Cifra Club"
 */
export function htmlLinksMusica(musica, tipos, { completo = false } = {}) {
  const links = tipos.map(tipo => {
    const url = linkMusica(tipo, musica);
    if (!url) return '';
    const site = SITES[tipo];
    return `
      <a class="link-musica" href="${esc(url)}" data-tipo="${tipo}" data-musica-id="${esc(musica.id)}" target="_blank" rel="noopener noreferrer"
        aria-label="${esc(`${site.acao}: ${musica.titulo} (abre fora do app)`)}">
        ${site.icone} ${completo ? site.acao : site.nome}
      </a>`;
  }).join('');
  return links.trim() ? `<div class="links-musica">${links}</div>` : '';
}

/** Frase curta, acima da lista, que explica os botões. */
export function htmlDicaLinks(tipos) {
  const partes = [];
  if (tipos.includes('tocar'))  partes.push('<strong>Cifra Club</strong> mostra os acordes para tocar');
  if (tipos.includes('cantar')) partes.push('<strong>Letras</strong> mostra a letra para cantar');
  return `<p class="links-musica-dica">${partes.join('. ')}. Abre fora do app.</p>`;
}

// Na demonstração as músicas são inventadas: a busca viria vazia.
// Sem internet o site não abre: avisa em vez de mostrar uma página de erro.
document.addEventListener('click', (ev) => {
  if (!ev.target.closest?.('.link-musica') || (navigator.onLine && !EM_DEMO)) return;
  ev.preventDefault();
  window.__7tomToast?.exibir(EM_DEMO
    ? 'Esta música é inventada. No sistema real, o botão abre a busca do Cifra Club ou do Letras com o nome dela.'
    : 'Sem internet agora. O Cifra Club e o Letras precisam de conexão.', EM_DEMO ? 'info' : 'aviso');
});
