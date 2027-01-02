/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — igreja.js
 *  O padrão único do nome das igrejas: "Cidade · Igreja"
 *
 *  No banco:  brasil.<uf>.<cidade>__<igreja>
 *             ex.: brasil.rj.rio_das_ostras__nova_cidade
 *  Na tela:   Rio das Ostras · Nova Cidade
 *
 *  Os dois "_" separam a cidade da igreja sem criar mais um nível: uma
 *  igreja nunca pode ficar "abaixo" de outra, senão as escalas se misturam.
 *  O banco aplica a mesma regra (gatilho trg_usuarios_igreja_padrao).
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { ESTADOS, CIDADES } from './cidades.js';
import { esc } from './seguranca.js';
import { chaveLocal } from './demo-modo.js';

const UF_INICIAL = 'RJ';
const NOVA = '__nova__';
const RE_PADRAO = /^brasil\.([a-z]{2})\.([a-z0-9]+(?:_[a-z0-9]+)*)__([a-z0-9]+(?:_[a-z0-9]+)*)$/;
const MENORES = new Set(['a', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'na', 'no']);

/** "Parque Aeroporto" → "parque_aeroporto" */
export const chave = (s) => String(s ?? '').toLowerCase()
  .normalize('NFD').replace(/\p{Mn}/gu, '')
  .replace(/['’`]/g, '')
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/* Palavras acentuadas dos nomes das igrejas da região que não aparecem em nome de cidade. */
const PALAVRAS = ('âncora água balneário basílio boaçu califórnia canaã carioca colubandê cônego custodópolis fé farol florestinha grussaí '
  + 'imbé inoã itaipuaçu jaconé japuíba mariléia metrópole mutuá nancilândia óleo osório peró piracema preventório sambaetiba '
  + 'tribobó ururaí várzea açu andréia angélica bárbara búzios jóquei').split(' ');

/* O banco guarda sem acento. Os acentos voltam pelas palavras que as
   cidades do Brasil sempre escrevem acentuadas (São, José, Conceição…). */
let _acentos = null;
function acentos() {
  if (_acentos) return _acentos;
  const vistos = new Map();
  for (const lista of Object.values(CIDADES)) for (const nome of lista) {
    for (const p of nome.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      if (!p) continue;
      const k = chave(p);
      if (!vistos.has(k)) vistos.set(k, new Set());
      vistos.get(k).add(p);
    }
  }
  _acentos = new Map(PALAVRAS.map(p => [chave(p), p]));
  for (const [k, formas] of vistos) {
    const [forma] = formas;
    if (formas.size === 1 && forma !== k) _acentos.set(k, forma);
  }
  return _acentos;
}

function titulo(segmento) {
  return segmento.split('_').filter(Boolean).map((p, i) => {
    if (i && MENORES.has(p)) return p;
    if (/^(ii|iii|iv|vi|vii|viii|iasd)$/.test(p)) return p.toUpperCase();
    const c = acentos().get(p) ?? p;
    return c[0].toUpperCase() + c.slice(1);
  }).join(' ');
}

const nomeCidade = (uf, k) =>
  (CIDADES[uf.toUpperCase()] ?? []).find(c => chave(c) === k) ?? titulo(k);

/* Quem cuida da lista (tela-igrejas.js) tem nela o nome como foi escrito, com os acentos. */
const CHAVE_NOMES = chaveLocal('7tom:nomes-igrejas');
let _nomes = null;
function nomesGuardados() {
  try { _nomes ??= JSON.parse(localStorage.getItem(CHAVE_NOMES) || '{}'); } catch { _nomes = {}; }
  return _nomes;
}
/** @param {Array<{ path: string, nome: string }>} lista */
export function guardarNomes(lista) {
  _nomes = Object.fromEntries(lista.map(i => [i.path, i.nome]));
  try { localStorage.setItem(CHAVE_NOMES, JSON.stringify(_nomes)); } catch { /* fica só na memória */ }
}
/** Endereços de toda a lista, se este aparelho já a recebeu. */
export const igrejasDaLista = () => Object.keys(nomesGuardados());

/** 'brasil.rj.macae' → { path, nome: 'Macaé' }, em ordem alfabética. */
export const cidadesDe = (paths) => paths
  .map(path => { const [, uf, k] = path.split('.'); return { path, nome: nomeCidade(uf, k) }; })
  .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

/** Separa um local no padrão, ou null se ele for antigo/fora do padrão. */
export function lerIgreja(path) {
  const m = RE_PADRAO.exec(path ?? '');
  return m && { uf: m[1].toUpperCase(), cidade: nomeCidade(m[1], m[2]), igreja: nomesGuardados()[path] ?? titulo(m[3]), chaveIgreja: m[3] };
}

/** Nome da igreja para mostrar na tela. */
export function nomeIgreja(path) {
  if (!path?.trim()) return '';
  const i = lerIgreja(path);
  if (i) return `${i.cidade} · ${i.igreja}${i.uf === UF_INICIAL ? '' : ` (${i.uf})`}`;
  return titulo(path.split('.').pop());
}

/** Associação que o sistema atende. As cidades dela ficam no banco (tabela regioes). */
export const REGIAO = Object.freeze({ id: 'regiao.rio_fluminense', nome: 'Associação Rio Fluminense' });

/** Igrejas de quem é Departamental ou Coordenador, por extenso. */
export function textoAlcance(alcance) {
  if (!alcance?.length) return '';
  return alcance.includes(REGIAO.id) ? REGIAO.nome : alcance.length > 3 ? `${alcance.length} igrejas` : alcance.map(nomeIgreja).join(', ');
}

export const montarPath = (uf, cidade, igreja) =>
  `brasil.${uf.toLowerCase()}.${chave(cidade)}__${chave(igreja)}`;

/**
 * Tira do nome o que não faz parte dele: "IASD", "Igreja Adventista" e a
 * própria cidade. "Rio das Ostras Nova Cidade", em Rio das Ostras, vira
 * "nova_cidade". Devolve a chave; vazia quando não sobra nome nenhum.
 */
export function limparNome(texto, cidade) {
  let k = chave(texto);
  const c = chave(cidade);
  k = k.replace(/^(iasd|igreja_adventista_do_setimo_dia|igreja_adventista|igreja)(_|$)/, '')
       .replace(/(^|_)iasd(?=_|$)/g, '').replace(/^_*((de|do|da|em)_)?/, '');
  if (k === c) return '';
  if (k.startsWith(c + '_')) k = k.slice(c.length + 1);
  else if (k.endsWith('_' + c)) {
    const resto = k.slice(0, -c.length - 1).replace(/_(de|do|da|em)$/, '');
    // "Jardim Macaé" e "Santa Cruz" são nomes inteiros: aí a cidade fica.
    if (!/(^|_)(santa|santo|sao|nova|novo|vila|jardim|bairro|alto|de|do|da|dos|das)$/.test(resto)) k = resto;
  }
  return k.replace(/^(de|do|da|em)_/, '').replace(/^_+|_+$/g, '');
}

/** O mesmo que limparNome, mas devolve o nome como a pessoa escreveu: "IASD Praia Âncora" → "Praia Âncora". */
export function nomeLimpo(texto, cidade) {
  const k = limparNome(texto, cidade);
  const palavras = texto.trim().split(/\s+/);
  for (let i = 0; i < palavras.length; i++) for (let j = palavras.length; j > i; j--) {
    const parte = palavras.slice(i, j).join(' ');
    if (chave(parte) === k) return parte;
  }
  return titulo(k);
}

function distancia(a, b) {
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

/** "pq_aeroporto"/"parque_aeroporto", "ancora"/"ancoras", "central"/"central_2". */
export function parecidas(a, b) {
  const limpa = (s) => s.replace(/(^|_)pq(?=_|$)/g, '$1parque').replace(/(^|_)jd(?=_|$)/g, '$1jardim')
    .split('_').filter(p => !MENORES.has(p));
  const pa = limpa(a), pb = limpa(b);
  const ja = pa.join(''), jb = pb.join('');
  const numeros = (s) => s.replace(/\D/g, '');
  if (numeros(ja) === numeros(jb) && distancia(ja, jb) <= (Math.min(ja.length, jb.length) > 5 ? 2 : 1)) return true;
  const [menor, maior] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  return menor.length > 0 && menor.every(p => maior.includes(p));
}

/* ═══════════════════════════════════════════════════════════════════
   ■ CAMPO DO FORMULÁRIO: Estado → Cidade → Igreja
═══════════════════════════════════════════════════════════════════ */
const opcao = (v, t, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(t)}</option>`;

/** @param {string} atual  igreja de hoje (edição); vazio em pessoa nova */
export function htmlCampoIgreja(atual = '') {
  return `
    <fieldset class="igreja-campo" data-igreja-campo data-atual="${esc(atual)}">
      <legend class="campo-label">Igreja *</legend>
      ${atual ? `
        <div class="igreja-atual">
          <strong>${esc(nomeIgreja(atual))}</strong>
          <button type="button" class="btn-acao-pequeno" data-ig="trocar">Trocar igreja</button>
        </div>` : ''}
      <div class="igreja-escolha" data-ig="escolha"${atual ? ' hidden' : ''}>
        <label class="campo-dica" for="ig-uf">1. Estado</label>
        <select id="ig-uf" class="cifra-tom-select">
          ${Object.entries(ESTADOS).map(([uf, n]) => opcao(uf, n, uf === UF_INICIAL)).join('')}
        </select>
        <label class="campo-dica" for="ig-cidade">2. Cidade</label>
        <select id="ig-cidade" class="cifra-tom-select"></select>
        <div class="igreja-passo" data-ig="passo-igreja" hidden>
          <label class="campo-dica" for="ig-igreja">3. Igreja</label>
          <select id="ig-igreja" class="cifra-tom-select"></select>
        </div>
        <div class="igreja-passo" data-ig="passo-nova" hidden>
          <label class="campo-dica" for="ig-nova">Nome da igreja nova, sem a cidade</label>
          <input id="ig-nova" class="campo-input" type="text" maxlength="60"
            placeholder="ex.: Nova Cidade" autocomplete="off" />
        </div>
        <div class="igreja-aviso" data-ig="aviso" role="alert" hidden></div>
        <p class="igreja-previa" data-ig="previa" aria-live="polite" hidden></p>
      </div>
    </fieldset>`;
}

/**
 * Liga o campo e devolve `ler()`, que dá { path } quando está tudo certo ou
 * { erro, foco } quando falta algo. Nunca devolve um nome fora do padrão.
 * @param {HTMLElement} raiz
 * @param {string[]} conhecidas  locais já usados pela equipe
 */
export function vincularCampoIgreja(raiz, conhecidas = []) {
  const campo = raiz.querySelector('[data-igreja-campo]');
  const parte = (n) => campo.querySelector(`[data-ig="${n}"]`);
  const uf = campo.querySelector('#ig-uf'), cidade = campo.querySelector('#ig-cidade');
  const igreja = campo.querySelector('#ig-igreja'), nova = campo.querySelector('#ig-nova');
  const aviso = parte('aviso'), previa = parte('previa');
  const atual = campo.dataset.atual;
  let trocando = !atual;
  let confirmada = '';   // igreja nova que a pessoa disse não ser a parecida

  const daCidade = () => conhecidas.map(p => ({ path: p, ...lerIgreja(p) }))
    .filter(i => i.chaveIgreja && i.uf === uf.value && i.cidade === cidade.value)
    .sort((a, b) => a.igreja.localeCompare(b.igreja, 'pt-BR'));

  // Igrejas de antes do padrão continuam escolhíveis até serem renomeadas,
  // para ninguém cadastrar a mesma igreja de novo com outro nome.
  const antigas = () => conhecidas.filter(p => !lerIgreja(p) && p.startsWith(`brasil.${uf.value.toLowerCase()}.`));

  function ler() {
    if (!trocando) return { path: atual };
    if (!cidade.value) return { erro: 'Escolha a cidade da igreja.', foco: cidade };
    if (!igreja.value) return { erro: 'Escolha a igreja.', foco: igreja };
    if (igreja.value !== NOVA) return { path: igreja.value };
    if (!nova.value.trim()) return { erro: 'Escreva o nome da igreja nova.', foco: nova };
    const k = limparNome(nova.value, cidade.value);
    if (!/[a-z]/.test(k)) {
      return { erro: 'Falta o nome da igreja. Escreva o bairro ou o nome dela, por exemplo Central.', foco: nova };
    }
    const path = montarPath(uf.value, cidade.value, k);
    const lista = daCidade();
    if (lista.some(i => i.path === path)) return { path, existente: true };
    const igual = lista.find(i => parecidas(i.chaveIgreja, k))
      ?? antigas().map(p => ({ path: p, chaveIgreja: limparNome(p.split('.').pop(), cidade.value) }))
        .find(i => i.chaveIgreja && parecidas(i.chaveIgreja, k));
    if (igual && confirmada !== path) {
      return { erro: `Já existe ${nomeIgreja(igual.path)}. Diga se é a mesma igreja.`, foco: nova, parecida: igual.path, path: null, novo: path };
    }
    return { path, nova: true };
  }

  function mostrar() {
    const r = ler();
    previa.hidden = !r.path;
    if (r.path) {
      previa.innerHTML = `${r.existente ? 'Essa igreja já está cadastrada:' : 'Vai ficar:'} <strong>${esc(nomeIgreja(r.path))}</strong>`;
    }
    aviso.hidden = !r.parecida;
    if (r.parecida) {
      aviso.innerHTML = `
        <p>Já existe <strong>${esc(nomeIgreja(r.parecida))}</strong>. É a mesma igreja?</p>
        <div class="igreja-aviso-acoes">
          <button type="button" class="btn-primario" data-resposta="mesma">Sim, usar essa</button>
          <button type="button" class="btn-secundario" data-resposta="outra">Não, é outra</button>
        </div>`;
      aviso.querySelector('[data-resposta="mesma"]').onclick = () => {
        igreja.value = r.parecida; nova.value = ''; aoEscolherIgreja();
      };
      aviso.querySelector('[data-resposta="outra"]').onclick = () => { confirmada = r.novo; mostrar(); };
    }
  }

  function aoEscolherIgreja() {
    parte('passo-nova').hidden = igreja.value !== NOVA;
    mostrar();
  }

  function aoEscolherCidade() {
    const lista = daCidade(), velhas = antigas();
    parte('passo-igreja').hidden = !cidade.value;
    igreja.innerHTML = opcao('', 'Escolha a igreja')
      + lista.map(i => opcao(i.path, i.igreja)).join('')
      + (velhas.length ? `<optgroup label="Nome antigo, fora do padrão">${velhas.map(p => opcao(p, nomeIgreja(p))).join('')}</optgroup>` : '')
      + opcao(NOVA, '+ Cadastrar igreja nova');
    if (cidade.value && !lista.length && !velhas.length) igreja.value = NOVA;
    nova.value = '';
    aoEscolherIgreja();
  }

  function aoEscolherUf() {
    cidade.innerHTML = opcao('', 'Escolha a cidade') + CIDADES[uf.value].map(c => opcao(c, c)).join('');
    aoEscolherCidade();
  }

  uf.addEventListener('change', aoEscolherUf);
  cidade.addEventListener('change', aoEscolherCidade);
  igreja.addEventListener('change', () => {
    aoEscolherIgreja();
    if (igreja.value === NOVA) nova.focus();
  });
  nova.addEventListener('input', mostrar);
  parte('trocar')?.addEventListener('click', () => abrirTroca());

  function abrirTroca() {
    trocando = true;
    parte('escolha').hidden = false;
    if (parte('trocar')) parte('trocar').hidden = true;
    const i = lerIgreja(atual);
    if (i) { uf.value = i.uf; aoEscolherUf(); cidade.value = i.cidade; aoEscolherCidade(); }
    mostrar();
  }

  aoEscolherUf();
  return { ler, abrirTroca };
}

/* ═══════════════════════════════════════════════════════════════════
   ■ CAMPO "IGREJAS QUE ACOMPANHA" (Departamental e Coordenador)
═══════════════════════════════════════════════════════════════════ */
/**
 * @param {string[]} igrejas   as que quem cadastra pode dar
 * @param {string[]} marcadas
 * @param {boolean} podeTodas  quem cadastra também cuida da região inteira?
 */
export function htmlCampoAlcance(igrejas, marcadas, podeTodas) {
  const lista = [...new Set([...igrejas, ...marcadas])].filter(p => p !== REGIAO.id)
    .sort((a, b) => nomeIgreja(a).localeCompare(nomeIgreja(b), 'pt-BR'));
  const todas = marcadas.includes(REGIAO.id);
  const caixa = (valor, rotulo, marcada) => `
    <label class="checkbox-label">
      <input type="checkbox" name="alcance" value="${esc(valor)}" ${marcada ? 'checked' : ''} /> ${esc(rotulo)}
    </label>`;
  return `
    <div class="campo-grupo" data-alcance hidden>
      <span class="campo-label">Igrejas que acompanha *</span>
      ${podeTodas ? `<div class="checkbox-grupo">${caixa(REGIAO.id, `${REGIAO.nome} inteira, inclusive as igrejas que entrarem depois`, todas)}</div>` : ''}
      <details class="alcance-lista"${!podeTodas || (marcadas.length && !todas) ? ' open' : ''}>
        <summary>${podeTodas ? 'Ou escolher só algumas igrejas' : 'Escolher as igrejas'}</summary>
        <div class="checkbox-grupo" role="group" aria-label="Igrejas que acompanha">
          ${lista.map(p => caixa(p, nomeIgreja(p), !todas && marcadas.includes(p))).join('')}
        </div>
      </details>
      <span class="campo-dica">A pessoa abre uma igreja por vez e troca no alto da tela.</span>
    </div>`;
}

/** Marcar a região inteira dispensa as outras, e marcar uma desfaz isso. */
export function vincularCampoAlcance(form) {
  const caixas = [...form.querySelectorAll('[name="alcance"]')];
  caixas.forEach(c => c.addEventListener('change', () => {
    if (c.checked) caixas.forEach(o => { if (o !== c && (c.value === REGIAO.id || o.value === REGIAO.id)) o.checked = false; });
  }));
}
