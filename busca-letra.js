/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — busca-letra.js
 *  Procura a letra no LRCLIB (gratuito, aberto, sem chave).
 *
 *  Nunca escolhe sozinho: devolve as opções para a pessoa conferir
 *  título, autor e primeiros versos. Uma letra de outra música
 *  preenchida sem aviso é pior do que nenhuma.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

const API_LETRAS = 'https://lrclib.net/api/search';
const MAXIMO     = 5;

/** O número final separa músicas diferentes: "Brilha Em Mim" não é "Brilha Em Mim II". */
const ROMANOS = Object.freeze({ ii: '2', iii: '3', iv: '4' });
const TEM_NUMERO = /^\s*(?:(?:parte|pt|vol)\.?\s*)?(?:\d+|ii|iii|iv)\s*$/i;

/** Minúsculas, sem acentos nem pontuação. */
function _normalizar(t = '') {
  return String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Tira "Hino 70 -", "(Ao Vivo)", "- Playback". Mantém "(II)" e "(Parte 2)". */
function _limparTitulo(titulo = '') {
  const limpo = titulo
    .replace(/^\s*hino\s+\d+\s*[-–—:.]\s*/i, '')
    .replace(/[([](.*?)[)\]]/g, (_, dentro) => (TEM_NUMERO.test(dentro) ? ` ${dentro} ` : ' '))
    .replace(/\s+[-–—]\s+(ao vivo|playback|ac[uú]stico|remaster\w*|live)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return limpo || titulo.trim();
}

/** Título pronto para comparar: "Brilha em Mim (Parte 2)" e "Brilha Em Mim II" ficam iguais. */
function _chaveTitulo(titulo) {
  return _normalizar(_limparTitulo(titulo))
    .replace(/ (?:(?:parte|pt|vol) )?(\d+|ii|iii|iv)$/, (_, n) => ` ${ROMANOS[n] ?? n}`);
}

/** No catálogo, o autor do CD Jovem é o nome do álbum. */
function _chaveAutor(autor = '') {
  return /^cd jovem\b/i.test(autor.trim())
    ? 'ministerio jovem'
    : _normalizar(autor.replace(/\(.*?\)/g, ' '));
}

function _mesmoAutor(a, b) {
  return !!a && !!b && (` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `));
}

/** Quantas letras é preciso trocar para um texto virar o outro (erros de digitação). */
function _distancia(a, b) {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) {
      nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    linha = nova;
  }
  return linha[b.length];
}

function _tituloParecido(a, b) {
  const [menor, maior] = a.length <= b.length ? [a, b] : [b, a];
  if (menor.length < 4) return false;
  if (` ${maior} `.includes(` ${menor} `) && menor.length / maior.length >= 0.5) return true;
  return menor.length >= 8 && _distancia(a, b) <= 2;
}

/**
 * Separa o que serve do que é de outra música. Se houver título igual,
 * os parecidos nem aparecem.
 * @returns {Array<{titulo:string, artista:string, album:string, letra:string,
 *                  tituloIgual:boolean, autorIgual:boolean}>}
 */
export function escolherOpcoes(lista, autor, titulo) {
  const t = _chaveTitulo(titulo);
  const a = _chaveAutor(autor);
  const vistas = new Set();
  const opcoes = [];

  for (const r of lista) {
    const letra = r.plainLyrics?.trim();
    if (r.instrumental || !letra) continue;
    const rt = _chaveTitulo(r.trackName ?? r.name ?? '');
    const tituloIgual = rt === t;
    if (!tituloIgual && !_tituloParecido(rt, t)) continue;
    opcoes.push({
      titulo:  r.trackName ?? r.name ?? '',
      artista: r.artistName ?? '',
      album:   r.albumName ?? '',
      letra,
      tituloIgual,
      autorIgual: _mesmoAutor(a, _chaveAutor(r.artistName ?? '')),
    });
  }

  const iguais = opcoes.filter(o => o.tituloIgual);
  return (iguais.length ? iguais : opcoes)
    .sort((x, y) => y.autorIgual - x.autorIgual)
    .filter(o => {
      // A mesma gravação costuma estar repetida no acervo.
      const chave = `${_chaveTitulo(o.titulo)}|${_normalizar(o.artista)}|${_normalizar(o.letra).slice(0, 80)}`;
      return !vistas.has(chave) && vistas.add(chave);
    })
    .slice(0, MAXIMO);
}

async function _consultar(params) {
  const res = await fetch(`${API_LETRAS}?${new URLSearchParams(params)}`);
  if (!res.ok) throw new Error(`LRCLIB respondeu ${res.status}`);
  const lista = await res.json();
  return Array.isArray(lista) ? lista : [];
}

/**
 * @param {string} autor
 * @param {string} titulo
 * @returns {Promise<{opcoes:Array, falhou:boolean}>} falhou: o serviço não
 *   respondeu, o que é diferente de a letra não existir lá.
 */
export async function buscarLetras(autor, titulo) {
  const limpo   = _limparTitulo(titulo);
  const artista = /^cd jovem\b/i.test(autor.trim()) ? 'Ministério Jovem' : autor.replace(/\(.*?\)/g, ' ').trim();
  const consultas = [{ q: limpo }];
  if (artista) consultas.push({ track_name: limpo, artist_name: artista });
  // "II" pode estar gravado lá como "2": procura também pelo nome sem o número.
  const semNumero = limpo.replace(/\s+(?:(?:parte|pt|vol)\.?\s*)?(?:\d+|ii|iii|iv)$/i, '');
  if (semNumero !== limpo) consultas.push({ q: artista ? `${semNumero} ${artista}` : semNumero });

  const respostas = await Promise.allSettled(consultas.map(_consultar));
  const lista = respostas.flatMap(r => (r.status === 'fulfilled' ? r.value : []));
  const opcoes = escolherOpcoes(lista, autor, titulo);
  return { opcoes, falhou: !opcoes.length && respostas.some(r => r.status === 'rejected') };
}
