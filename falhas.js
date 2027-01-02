/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — falhas.js
 *  Registro de falhas para o painel de gestão do administrador
 *
 *  Guarda o que deu errado e em qual parte do app:
 *    • erro   → o servidor falhou (banco, função, tempo esgotado);
 *    • recusa → o servidor disse "não" por uma regra do sistema;
 *    • tela   → um erro de código enquanto a pessoa usava o app.
 *  Falta de internet, sessão vencida e senha digitada errada não entram:
 *  não são defeito do sistema.
 *
 *  As falhas esperam no aparelho e vão juntas alguns segundos depois. Só
 *  há registro com conta aberta; na demonstração, nada é registrado.
 *  Registrar nunca atrapalha o uso: qualquer problema aqui é ignorado.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { EM_DEMO } from './demo-modo.js';

const CHAVE     = '7tom:falhas';
const MAX_FILA  = 20;
const ESPERA_MS = 4000;

/** Partes do sistema, com o nome que aparece no painel. */
export const PARTES = Object.freeze({
  entrada: 'Entrada e senha', inicio: 'Início', escalas: 'Escalas', musicas: 'Músicas', cifra: 'Cifra',
  eventos: 'Eventos', equipe: 'Equipe e acessos', suporte: 'Chamados', perfil: 'Perfil',
  sincronizacao: 'Sincronização', copia: 'Cópia de segurança', outra: 'Outra parte',
});

const PARTE_DA_FUNCAO = [
  [/sincronizar/, 'sincronizacao'], [/sessao|definir_senha/, 'entrada'], [/copia/, 'copia'], [/chamado/, 'suporte'],
  [/perfil|indisponibilidade/, 'perfil'], [/links|sites_musica|link_musica/, 'musicas'], [/membro|acessos|igreja/, 'equipe'], [/evento|inscricoes/, 'eventos'],
  [/escala|alocacao|agenda/, 'escalas'], [/musica|mapa_acordes/, 'musicas'], [/painel|falhas/, 'inicio'],
];
const PARTE_DA_ROTA = { acesso: 'entrada', dashboard: 'inicio', escala: 'escalas', acessos: 'equipe', igrejas: 'equipe' };

const SEM_REDE  = /failed to fetch|load failed|networkerror|network request|fetch failed|importing a module|dynamically imported/i;
const ESPERADAS = /SESSAO_INVALIDA|SENHA_PROVISORIA|senha/i;

let _enviar = null;   // (falhas) => Promise<boolean>
let _uid    = () => null;
let _timer  = null;
let _versao = '';

function parteAtual() {
  const rota = location.hash.slice(1).split('?')[0];
  const parte = PARTE_DA_ROTA[rota] ?? rota;
  return parte in PARTES ? parte : 'outra';
}

function aparelho() {
  const ua = navigator.userAgent;
  const nome = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : 'Outro aparelho';
  const instalado = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  return nome + (instalado ? ' · app instalado' : ' · navegador');
}

/** A versão é a do service worker que está servindo o app (ex.: "v35"). */
async function versao() {
  if (_versao) return _versao;
  try {
    const nomes = (await caches.keys()).map(n => /^7tom-shell-(v(\d+))$/.exec(n)).filter(Boolean);
    _versao = nomes.sort((a, b) => b[2] - a[2])[0]?.[1] ?? '';
  } catch { /* sem cache */ }
  return _versao;
}

const lerFila = () => { try { return JSON.parse(localStorage.getItem(CHAVE)) ?? []; } catch { return []; } };
const gravarFila = (fila) => {
  try { fila.length ? localStorage.setItem(CHAVE, JSON.stringify(fila)) : localStorage.removeItem(CHAVE); } catch { /* sem espaço */ }
};

function registrar(tipo, parte, operacao, mensagem, codigo = '') {
  const uid = _uid();
  const texto = String(mensagem ?? '').trim().slice(0, 300);
  if (EM_DEMO || !uid || !texto || SEM_REDE.test(texto)) return;
  const fila = lerFila();
  const igual = fila.find(f => f.uid === uid && f.tipo === tipo && f.parte === parte && f.operacao === operacao && f.mensagem === texto);
  if (igual) { igual.vezes = Math.min(igual.vezes + 1, 999); igual.em = new Date().toISOString(); }
  else if (fila.length < MAX_FILA) fila.push({ uid, tipo, parte, operacao, codigo: String(codigo ?? ''), mensagem: texto, vezes: 1, em: new Date().toISOString() });
  gravarFila(fila);
  agendar();
}

function agendar() {
  if (_timer || !_enviar) return;
  _timer = setTimeout(async () => {
    _timer = null;
    const uid = _uid();
    // O que sobrou de outra conta neste aparelho é descartado: nunca vai no nome de quem entrou agora.
    const minhas = lerFila().filter(f => f.uid === uid);
    if (!uid || !minhas.length || !navigator.onLine) return;
    const extras = { versao: await versao(), aparelho: aparelho() };
    gravarFila([]);
    const foi = await _enviar(minhas.map(({ uid: _, ...f }) => ({ ...f, ...extras }))).catch(() => false);
    if (!foi) gravarFila([...minhas, ...lerFila()].slice(0, MAX_FILA));   // tenta na próxima vez
  }, ESPERA_MS);
}

/** Confere a resposta de uma função do banco e registra se ela falhou. */
export function conferirResposta(funcao, r) {
  try {
    const mensagem = r?.error?.message ?? r?.data?.erro;
    if (!mensagem || ESPERADAS.test(mensagem)) return;
    const codigo = r.error?.code ?? '';
    const recusa = !r.error || ((codigo === 'P0001' || codigo === '42501') && !/permission denied/i.test(mensagem));
    registrar(recusa ? 'recusa' : 'erro', PARTE_DA_FUNCAO.find(([re]) => re.test(funcao))?.[1] ?? 'outra', funcao, mensagem, codigo);
  } catch { /* nunca atrapalha quem chamou */ }
}

function registrarErroDeTela(erro, origem = '') {
  try {
    // Erros do banco já foram registrados em conferirResposta.
    if (!(erro instanceof Error) || erro.name === 'AbortError' || erro.name === 'PostgrestError' || 'hint' in erro) return;
    const local = /([\w-]+\.js):(\d+)/.exec(erro.stack ?? '');
    registrar('tela', parteAtual(), local ? `${local[1]}:${local[2]}` : origem, erro.message, erro.name);
  } catch { /* idem */ }
}

/**
 * Liga o registro. Chamado uma vez por db-supabase.js.
 * @param {{ enviar: (falhas: Object[]) => Promise<boolean>, uid: () => string|null }} opcoes
 */
export function ligarRegistroDeFalhas({ enviar, uid }) {
  if (EM_DEMO || _enviar) return;
  _enviar = enviar; _uid = uid;
  window.addEventListener('error', ev => registrarErroDeTela(ev.error));
  window.addEventListener('unhandledrejection', ev => registrarErroDeTela(ev.reason));
  // As telas tratam os próprios erros e avisam no console: é por ali que eles chegam aqui.
  const original = console.error.bind(console);
  console.error = (...partes) => {
    original(...partes);
    const erro = partes.find(p => p instanceof Error);
    if (erro) registrarErroDeTela(erro, typeof partes[0] === 'string' ? partes[0].slice(0, 60) : '');
  };
  window.addEventListener('online', agendar);
  if (lerFila().length) agendar();
}
