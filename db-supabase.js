'use strict';

import { PostgrestClient } from './supabase-lib.js';   // guardada no app: abre sem internet
import { EM_DEMO, chaveLocal } from './demo-modo.js';
import { ehCoordenacao } from './papeis.js';
import { conferirResposta, ligarRegistroDeFalhas } from './falhas.js';

const SUPABASE_URL = 'https://cymgsrlhoymaclvnhsed.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN5bWdzcmxob3ltYWNsdm5oc2VkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njg3MjIzODAsImV4cCI6MjA4NDI5ODM4MH0.OPXpO9-LGRjaG_xWMWY744jxTjb8pShYePOlHKQEvrw';

// Singleton — uma conexão só, mesmo que o módulo seja carregado de novo
const _chave = '__7tom_supabase__';
if (!EM_DEMO && !globalThis[_chave]) {
  globalThis[_chave] = new PostgrestClient(`${SUPABASE_URL}/rest/v1`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
}

/* Modo demonstração: o cliente real nem é criado. Quem responde é o servidor
   fictício, neste aparelho; não há caminho daqui para o banco de produção. */
const _clienteDemo = {
  rpc:  async (nome, args) => (await import('./demo-servidor.js')).rpc(nome, args),
  from: () => { throw new Error('Não disponível na demonstração.'); },
};

const _cliente = EM_DEMO ? _clienteDemo : globalThis[_chave];

/* ═══════════════════════════════════════════════════════════════════
   ■ REDE
   Todo pedido ao servidor passa por _rpc(). Sem internet ele responde na
   hora; com internet ruim (Wi-Fi conectado que não navega) desiste depois
   de um tempo, e os pedidos seguintes nem tentam por alguns segundos. Assim
   nenhuma tela fica esperando: o app segue com o que está no aparelho.
═══════════════════════════════════════════════════════════════════ */
const SEM_REDE      = 'Failed to fetch (sem conexão)';
const PAUSA_MS      = 15 * 1000;
const LIMITE_MS     = 15 * 1000;
const LIMITE_LONGO  = 60 * 1000;
const LONGAS        = /sincronizar|copia_seguranca|listar_extras/;
/** A pessoa está esperando por estas e elas não têm versão offline: sempre tentam. */
const SEMPRE_TENTAR = /^sessao_|senha|membro|copia|(salvar|confirmar|remover)_igreja|onde_toco/;

let _semRedeAte = 0;      // até quando nem tentar
let _tentarAte  = 0;      // a pessoa pediu para tentar: ignora o "offline" do navegador
let _redeOk     = null;   // null = ainda não se sabe

/** O pedido não chegou ao servidor (ou a resposta não voltou)? */
export const faltouRede = (erro) =>
  /failed to fetch|load failed|networkerror|network request|network connection|fetch failed|aborted|timed? ?out/i.test(erro?.message ?? String(erro ?? ''));

/** false = o último pedido não conseguiu falar com o servidor. */
export const redeOk = () => EM_DEMO || (_redeOk !== false && navigator.onLine);

function _anotarRede(ok) {
  _semRedeAte = ok ? 0 : Date.now() + PAUSA_MS;
  if (ok === _redeOk) return;
  _redeOk = ok;
  document.dispatchEvent(new CustomEvent('7tom:rede', { detail: { ok } }));
}

const _emCurso = new Set();   // pedidos sem resposta: { corte, em, trocado }

/**
 * Esquece a falha anterior: o próximo pedido tenta de verdade. Pedidos presos
 * há alguns segundos na conexão antiga são soltos (quem os fez tenta de novo).
 */
export function tentarRedeDeNovo() {
  _semRedeAte = 0;
  _tentarAte  = Date.now() + 5000;
  for (const p of _emCurso) {
    p.trocado = true;   // se falhar, a culpa é da conexão antiga
    if (Date.now() - p.em > 3000) p.corte.abort();
  }
}

async function _rpc(nome, args) {
  if (EM_DEMO) return _cliente.rpc(nome, args);
  const agora = Date.now();
  const semSinal = !navigator.onLine && agora > _tentarAte;
  if (semSinal || (agora < _semRedeAte && !SEMPRE_TENTAR.test(nome))) {
    if (semSinal) _anotarRede(false);
    return { data: null, error: { message: SEM_REDE } };
  }
  const corte  = new AbortController();
  const pedido = { corte, em: agora, trocado: false };
  _emCurso.add(pedido);
  const relogio = setTimeout(() => corte.abort(), LONGAS.test(nome) ? LIMITE_LONGO : LIMITE_MS);
  let r;
  try { r = await _cliente.rpc(nome, args).abortSignal(corte.signal); }
  catch (e) { r = { data: null, error: { message: e?.message ?? String(e) } }; }
  finally { clearTimeout(relogio); _emCurso.delete(pedido); }
  // Um código (ex.: 57014, consulta cancelada no banco) só existe se o servidor respondeu.
  const faltou = !!r.error && (corte.signal.aborted || (!r.status && faltouRede(r.error)));
  if (!faltou || !pedido.trocado) _anotarRede(!faltou);
  return faltou ? { data: null, error: { message: SEM_REDE } } : r;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ PONTE PARA A API v2 DO BANCO (out/2026)
   O banco passou a aceitar só as funções com sessão (sessao_entrar +
   api_*). As antigas (autenticar_usuario, listar_*_por_path, salvar_*…)
   foram bloqueadas porque deixavam qualquer um com a chave pública ler
   a equipe. Esta ponte mantém o resto do app chamando os nomes antigos
   e traduz cada chamada para a função nova, devolvendo os dados no
   formato antigo.

   Identificação dos membros: a API nova só devolve o CPF da própria
   pessoa; os demais vêm com `uid`. No aparelho, a chave local (`cpf`)
   de cada membro é o CPF real para quem está logado e o `uid` para os
   outros. `_uidDe()` / `_chaveDe()` fazem a conversão.
═══════════════════════════════════════════════════════════════════ */

const CHAVE_TOKEN = chaveLocal('7tom:token');
const CHAVE_EU    = chaveLocal('7tom:eu');

/* A sessão fica no aparelho (localStorage) para o app abrir offline no culto
   mesmo depois de o celular fechar o app. O servidor continua decidindo se
   o token vale (expira após 60 dias sem uso ou ao desconectar o aparelho).
   Sessões antigas guardadas em sessionStorage são migradas na primeira leitura. */
const _ss = {
  get(k) {
    try {
      const v = localStorage.getItem(k);
      if (v != null) return v;
      const antigo = sessionStorage.getItem(k);
      if (antigo != null) { localStorage.setItem(k, antigo); sessionStorage.removeItem(k); }
      return antigo;
    } catch { return null; }
  },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* sem storage */ } },
  del(k)    { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch { /* sem storage */ } },
};

let _token = _ss.get(CHAVE_TOKEN);
let _eu    = (() => { try { return JSON.parse(_ss.get(CHAVE_EU) || 'null'); } catch { return null; } })();
/** uid -> membro (último retrato vindo do servidor), usado para completar edições parciais. */
const _membros = new Map();

function _guardarSessao(token, usuario) {
  _token = token;
  _eu    = { uid: usuario.uid, cpf: usuario.cpf, path: usuario.path };
  _ss.set(CHAVE_TOKEN, token);
  _ss.set(CHAVE_EU, JSON.stringify(_eu));
}

function _esquecerSessao() {
  _token = null; _eu = null; _membros.clear(); _sinc = null;
  _ss.del(CHAVE_TOKEN); _ss.del(CHAVE_EU);
}

const _chaveDe = (uid) => (uid && _eu && uid === _eu.uid ? _eu.cpf : uid);
const _uidDe   = (chave) => (chave && _eu && chave === _eu.cpf ? _eu.uid : chave);

const _ok   = (data) => ({ data, error: null });
const _erro = (message, extra = {}) => ({ data: null, error: { message, ...extra } });

/** Chama uma função nova do banco; avisa o app se a sessão expirou. */
async function _api(nome, args) {
  if (!_token && nome !== 'sessao_entrar') return _erro('SESSAO_INVALIDA', { code: '28000' });
  const r = await _rpc(nome, args);
  if (r.error && /SESSAO_INVALIDA/.test(r.error.message ?? '')) {
    _esquecerSessao();
    try { document.dispatchEvent(new CustomEvent('7tom:sessao-expirada')); } catch { /* fora do navegador */ }
  }
  conferirResposta(nome, r);
  return r;
}

/* ── Leitura: api_sincronizar devolve tudo de uma vez ─────────────── */
let _sinc = null;   // { em: ms, promessa }
function _sincronizar() {
  if (_sinc && Date.now() - _sinc.em < 4000) return _sinc.promessa;
  const geracao  = _geracao;
  const token    = _token;
  const promessa = _api('api_sincronizar', { token_input: _token }).then(r => {
    if (r.error) { _sinc = null; return r; }
    // A conta saiu enquanto a resposta vinha: nada dela volta para o aparelho.
    if (token !== _token) return { data: null, error: { message: 'SESSAO_INVALIDA' } };
    // Algo foi salvo enquanto a resposta vinha: ela já nasceu velha e desfaria a mudança na tela.
    if (geracao !== _geracao) return _sincronizar();
    for (const m of r.data?.equipe ?? []) _membros.set(m.uid, m);
    _avisarUsuarioAtual(r.data?.usuario);
    return r;
  });
  _sinc = { em: Date.now(), promessa };
  return promessa;
}
/** Papel ou igreja podem ter mudado no servidor desde o login: auth.js atualiza a sessão. */
function _avisarUsuarioAtual(u) {
  if (!u || !_eu || u.uid !== _eu.uid) return;
  if (u.path && u.path !== _eu.path) {
    _eu.path = u.path;
    _ss.set(CHAVE_EU, JSON.stringify(_eu));
  }
  document.dispatchEvent(new CustomEvent('7tom:usuario-atual', { detail: u }));
}
/** A próxima leitura busca de novo no servidor (para comparar antes de enviar o que esperava). */
export const lerDeNovo = () => { _sinc = null; };
let _geracao = 0;
const _invalidarLeitura = () => { _sinc = null; _geracao++; };

const _linhaMembro = (m) => ({
  uid: m.uid, cpf: _chaveDe(m.uid) ?? m.cpf, nome: m.nome, funcao_id: m.papel,
  instrumento_principal: m.instrumentoPrincipal ?? '', instrumentos: m.instrumentos ?? [],
  path: m.path ?? _eu?.path ?? '', ativo: m.ativo !== false, senha_provisoria: !!m.senhaProvisoria,
  cpf_mascarado: m.cpfMascarado ?? null,   // só vem para Diretor(a)/root, já mascarado pelo servidor
  alcance: m.alcance ?? null,               // igrejas de quem é Departamental ou Coordenador (só vem para quem está acima)
  toca: !!m.toca,                           // Departamental ou Coordenador que também toca ou canta nesta igreja
  escalavel: m.escalavel !== false,         // false = conta de gestão de quem tem conta de músico no mesmo CPF
});
const _linhaMusica = (m) => ({
  id: m.id, titulo: m.titulo, autor: m.autor, tom: m.tom, cifra: m.cifra,
  url_partitura: m.urlPartitura, tags: m.tags ?? [], colecao: m.colecao ?? '',
  path: m.path, origem_id: m.origemId ?? null, atualizado_em: m.atualizadoEm, criado_em: m.atualizadoEm,
});
const _linhaEscala = (e) => ({
  id: e.id, tipo: e.tipo, tipo_culto: e.tipoCulto, titulo: e.titulo, data_iso: e.dataISO,
  hora_inicio: e.horaInicio, musica_ids: e.musicaIds ?? [], observacoes: e.observacoes, tons: e.tons ?? {},
  path: _eu?.path, atualizado_em: e.atualizadoEm, criado_em: e.atualizadoEm,
  alocacoes: (e.alocacoes ?? []).map(a => ({ cpf: _chaveDe(a.uid), instrumento: a.instrumento ?? '', observacoes: '', lider: !!a.lider })),
});
const _linhaEvento = (e) => ({
  id: e.id, tipo: e.tipo, titulo: e.titulo, data_iso: e.dataISO, hora_inicio: e.horaInicio,
  local: e.local, descricao: e.descricao, aberto: e.aberto, criador_cpf: _chaveDe(e.criadorUid),
  path: _eu?.path,
  respostas: (e.respostas ?? []).map(r => ({ cpf: _chaveDe(r.uid), status: r.status, mensagem: r.mensagem ?? '' })),
});

async function _listar(parte, mapear) {
  const r = await _sincronizar();
  if (r.error) return r;
  return _ok((r.data?.[parte] ?? []).map(mapear));
}

/** Resultado no formato antigo das funções de gestão: [{ ok, mensagem }]. */
function _resultadoGestao(r, extra = () => ({})) {
  if (r.error) return r;
  if (r.data?.erro) return _ok([{ ok: false, mensagem: r.data.erro }]);
  _invalidarLeitura();
  return _ok([{ ok: true, ...extra(r.data) }]);
}

/** A edição nova exige todos os campos: completa com o último retrato do membro. */
async function _membroCompleto(uid) {
  if (!_membros.has(uid)) await _sincronizar();
  return _membros.get(uid) ?? null;
}

const _traducoes = {
  async autenticar_usuario({ cpf_input, senha_input }) {
    const r = await _api('sessao_entrar', { cpf_input, senha_input });
    if (r.error) return r;
    const d = r.data ?? {};
    if (!d.ok) {
      if (/incorretos/i.test(d.erro ?? '')) return _ok([]);
      if (/desativada/i.test(d.erro ?? '')) return _ok([{ ativo: false }]);
      return _erro(d.erro ?? 'Não foi possível entrar.', { amigavel: true });
    }
    _guardarSessao(d.token, d.usuario);
    _invalidarLeitura();
    const u = d.usuario;
    return _ok([{
      uid: u.uid, cpf: u.cpf ?? cpf_input, nome: u.nome, email: null, funcao_id: u.papel,
      path: u.path, igrejas: u.igrejas ?? null, toca_em: u.tocaEm ?? null, instrumento_principal: u.instrumentoPrincipal ?? null,
      senha_provisoria: !!u.senhaProvisoria, ativo: u.ativo !== false,
    }]);
  },

  async concluir_onboarding({ senha_atual_input, senha_nova_input, instrumento_input }) {
    const r = await _api('api_definir_senha', {
      token_input: _token, senha_atual_input, senha_nova_input, instrumento_input: instrumento_input || null,
    });
    return _resultadoGestao(r);
  },

  listar_usuarios_por_path: () => _listar('equipe',  _linhaMembro),
  listar_musicas_por_path:  () => _listar('musicas', _linhaMusica),
  listar_escalas_por_path:  () => _listar('escalas', _linhaEscala),
  listar_eventos_por_path:  () => _listar('eventos', _linhaEvento),

  async salvar_musica(a) {
    const r = await _api('api_salvar_musica', {
      token_input: _token, musica_id_input: a.musica_id_input ?? null, titulo_input: a.titulo_input,
      autor_input: a.autor_input ?? '', tom_input: a.tom_input ?? '', cifra_input: a.cifra_input ?? '',
      url_partitura_input: a.url_partitura_input ?? '', tags_input: a.tags_input ?? [],
      colecao_input: a.colecao_input ?? '',
    });
    if (r.error) return r;
    _invalidarLeitura();
    return _ok(_linhaMusica(r.data));
  },
  async deletar_musica({ musica_id_input }) {
    const r = await _api('api_excluir_musica', { token_input: _token, musica_id_input });
    if (!r.error) _invalidarLeitura();
    return r;
  },

  async salvar_escala(a) {
    const r = await _api('api_salvar_escala', {
      token_input: _token, escala_id_input: a.escala_id_input ?? null,
      tipo_culto_input: a.tipo_culto_input ?? null, data_iso_input: a.data_iso_input,
      titulo_input: a.titulo_input ?? '', hora_inicio_input: a.hora_inicio_input ?? '',
      musica_ids_input: a.musica_ids_input ?? [], observacoes_input: a.observacoes_input ?? '',
    });
    if (r.error) return r;
    _invalidarLeitura();
    return _ok(_linhaEscala(r.data));
  },
  async deletar_escala({ escala_id_input }) {
    const r = await _api('api_excluir_escala', { token_input: _token, escala_id_input });
    if (!r.error) _invalidarLeitura();
    return r;
  },
  async salvar_alocacao(a) {
    const r = await _api('api_salvar_alocacao', {
      token_input: _token, escala_id_input: a.escala_id_input,
      membro_uid_input: _uidDe(a.usuario_cpf_input), instrumento_input: a.instrumento_input ?? '',
      // Sem isto, o servidor deixa o líder da banda como está.
      ...(typeof a.lider_input === 'boolean' && { lider_input: a.lider_input }),
    });
    if (!r.error) _invalidarLeitura();
    return r;
  },
  async remover_alocacao(a) {
    const r = await _api('api_remover_alocacao', {
      token_input: _token, escala_id_input: a.escala_id_input, membro_uid_input: _uidDe(a.usuario_cpf_input),
    });
    if (!r.error) _invalidarLeitura();
    return r;
  },

  async salvar_evento(a) {
    const r = await _api('api_salvar_evento', {
      token_input: _token, evento_id_input: null, tipo_input: a.tipo_input, titulo_input: a.titulo_input,
      data_iso_input: a.data_iso_input, hora_inicio_input: a.hora_inicio_input ?? '',
      local_input: a.local_input ?? '', descricao_input: a.descricao_input ?? '',
    });
    if (r.error) return r;
    _invalidarLeitura();
    return _ok(_linhaEvento(r.data));
  },
  async encerrar_evento({ evento_id_input }) {
    const r = await _api('api_definir_inscricoes', { token_input: _token, evento_id_input, aberto_input: false });
    if (!r.error) _invalidarLeitura();
    return r;
  },
  async salvar_resposta(a) {
    const r = await _api('api_responder_evento', {
      token_input: _token, evento_id_input: a.evento_id_input,
      status_input: a.status_input, mensagem_input: a.mensagem_input ?? '',
    });
    if (!r.error) _invalidarLeitura();
    return r;
  },
  async remover_resposta(a) {
    const r = await _api('api_responder_evento', {
      token_input: _token, evento_id_input: a.evento_id_input, status_input: null, mensagem_input: '',
    });
    if (!r.error) _invalidarLeitura();
    return r;
  },

  async criar_usuario(a) {
    const r = await _api('api_criar_membro', {
      token_input: _token, senha_confirmacao_input: a.senha_admin_input, cpf_input: a.cpf_novo_input,
      nome_input: a.nome_novo_input, papel_input: a.papel_novo_input || 'musico', instrumentos_input: a.instrumentos_input ?? [],
      senha_inicial_input: a.senha_inicial_input ?? null, path_input: a.path_override_input ?? null,
    });
    return _resultadoGestao(r, d => ({ senha_temporaria: d.senhaTemporaria, uid: d.membro?.uid }));
  },
  async editar_usuario(a) {
    const uid = _uidDe(a.cpf_alvo_input);
    const m = await _membroCompleto(uid);
    if (!m) return _ok([{ ok: false, mensagem: 'Membro não encontrado. Atualize a lista da equipe.' }]);
    const r = await _api('api_editar_membro', {
      token_input: _token, senha_confirmacao_input: a.senha_admin_input, membro_uid_input: uid,
      nome_input: a.nome_input ?? m.nome, papel_input: a.papel_input ?? m.papel,
      instrumentos_input: a.instrumentos_input ?? m.instrumentos ?? [],
      ativo_input: a.ativo_input ?? (m.ativo !== false), path_input: a.path_override_input ?? null,
    });
    return _resultadoGestao(r);
  },
  async editar_perfil({ nome_input, instrumentos_input }) {
    const r = await _api('api_editar_perfil', {
      token_input: _token, nome_input, instrumentos_input: instrumentos_input ?? [],
    });
    if (r.error) return r;
    _invalidarLeitura();
    return _ok(r.data);
  },
  async definir_status_membro(a) {
    return _traducoes.editar_usuario({
      senha_admin_input: a.senha_admin_input, cpf_alvo_input: a.cpf_alvo_input, ativo_input: a.ativo_input,
    });
  },
  async deletar_usuario(a) {
    const r = await _api('api_excluir_membro', {
      token_input: _token, senha_confirmacao_input: a.senha_admin_input, membro_uid_input: _uidDe(a.cpf_alvo_input),
    });
    return _resultadoGestao(r);
  },

  /* Extras da música (coleção + mapa de acordes do áudio): agora com sessão. */
  async salvar_extras_musica(a) {
    const r = await _api('api_salvar_extras_musica', {
      token_input: _token, musica_id_input: a.musica_id_input,
      colecao_input: a.colecao_input ?? '', mapa_acordes_input: a.mapa_acordes_input ?? null,
    });
    return r.error ? r : _ok(null);
  },
  async listar_extras_musicas_por_path() {
    const r = await _api('api_listar_extras_musicas', { token_input: _token });
    return r.error ? r : _ok(r.data ?? []);
  },
  async buscar_mapa_acordes({ musica_id_input }) {
    return _api('api_buscar_mapa_acordes', { token_input: _token, musica_id_input });
  },

  async sugerir_musica() {
    return _erro('Sugestão de música não está disponível nesta versão.');
  },
};

/**
 * Cliente usado pelo app. `rpc()` traduz os nomes antigos; funções que
 * já existem com o mesmo nome no banco (extras de música) passam direto.
 */
export const supabase = {
  rpc(nome, args = {}) {
    const traduzir = _traducoes[nome];
    return traduzir ? traduzir(args) : _rpc(nome, args);
  },
  from(...a) { return _cliente.from(...a); },
};

/** Encerra a sessão no servidor (melhor esforço) e no aparelho. */
export async function encerrarSessaoRemota() {
  const token = _token;
  _esquecerSessao();
  if (token) { try { await _rpc('sessao_sair', { token_input: token }); } catch { /* offline */ } }
}

export const temSessaoRemota = () => !!_token;

/**
 * Pergunta ao servidor se a sessão guardada no aparelho ainda vale.
 * Usa a função mais leve que passa pela conferência do token (a música 0
 * não existe, então a resposta vem vazia). Só o servidor pode dizer que a
 * sessão acabou: qualquer outra falha conta como falta de conexão.
 * @returns {Promise<'valida'|'expirada'|'provisoria'|'sem-conexao'>}
 */
export async function conferirSessaoRemota() {
  try {
    const { error } = await _api('api_buscar_mapa_acordes', { token_input: _token, musica_id_input: 0 });
    if (!error) return 'valida';
    if (/SESSAO_INVALIDA/.test(error.message ?? ''))  return 'expirada';
    if (/SENHA_PROVISORIA/.test(error.message ?? '')) return 'provisoria';
    console.warn('[7° Tom] Sessão não conferida:', error.message);
  } catch (e) {
    console.warn('[7° Tom] Sessão não conferida:', e?.message ?? e);
  }
  return 'sem-conexao';
}

/**
 * Painel de acessos (Diretor/Associado/root): membros com último acesso e
 * quem cadastrou quem, mais o histórico de acessos. Precisa de internet.
 * @param {number} limite  quantos registros do histórico trazer (máx. 1000)
 */
export function carregarAcessos(limite = 300) {
  return _api('api_acessos', { token_input: _token, limite_input: limite });
}

/** Gera uma nova senha provisória para um membro (pede a senha de quem gerencia). */
export function redefinirSenhaMembro(uid, senhaConfirmacao) {
  return _api('api_redefinir_senha_membro', {
    token_input: _token, senha_confirmacao_input: senhaConfirmacao, membro_uid_input: uid,
  });
}

/** Desconecta todos os aparelhos de um membro (pede a senha de quem gerencia). */
export function encerrarSessoesMembro(uid, senhaConfirmacao) {
  return _api('api_encerrar_sessoes_membro', {
    token_input: _token, senha_confirmacao_input: senhaConfirmacao, membro_uid_input: uid,
  });
}

/** Ativa ou desativa a conta de um membro (pede a senha de quem gerencia). */
export function definirAtivoMembro(uid, ativo, senhaConfirmacao) {
  const m = _membros.get(uid);
  if (ehCoordenacao(m?.papel)) {
    return salvarCoordenacao({ uid, nome: m.nome, papel: m.papel, igrejas: m.alcance ?? [], ativo }, senhaConfirmacao);
  }
  return _traducoes.editar_usuario({ cpf_alvo_input: uid, ativo_input: ativo, senha_admin_input: senhaConfirmacao });
}

/** Exclui definitivamente a conta de um membro (pede a senha de quem gerencia). */
export function excluirMembro(uid, senhaConfirmacao) {
  return _api('api_excluir_membro', {
    token_input: _token, senha_confirmacao_input: senhaConfirmacao, membro_uid_input: uid,
  });
}

/** Cópia de segurança completa. Só o administrador; o banco confere papel e senha. */
export function baixarCopiaSeguranca(senhaConfirmacao) {
  return _api('api_copia_seguranca', { token_input: _token, senha_confirmacao_input: senhaConfirmacao });
}

/* ── Tom por escala e indisponibilidade ───────────────────────────── */
/** Define o tom de uma música numa escala ('' volta ao tom da música). */
export async function definirTomEscala(escalaId, musicaId, tom) {
  const r = await _api('api_definir_tom_escala', {
    token_input: _token, escala_id_input: escalaId, musica_id_input: musicaId, tom_input: tom ?? '',
  });
  if (!r.error) _invalidarLeitura();
  return r;
}

/** Marca (ou desmarca) uma data em que a pessoa não pode tocar. */
export async function definirIndisponibilidade(dataISO, indisponivel, motivo = '') {
  const r = await _api('api_definir_indisponibilidade', {
    token_input: _token, data_iso_input: dataISO, indisponivel_input: !!indisponivel, motivo_input: motivo ?? '',
  });
  if (!r.error) _invalidarLeitura();
  return r;
}

/** Indisponibilidades da equipe de hoje em diante: [{ cpf (chave local), dataISO, motivo }]. */
export async function listarIndisponiveis() {
  const r = await _sincronizar();
  if (r.error) return r;
  return _ok((r.data?.indisponiveis ?? []).map(i => ({ cpf: _chaveDe(i.uid), dataISO: i.dataISO, motivo: i.motivo ?? '' })));
}

/** Mudanças que o líder da banda fez nas escalas (só Diretor/Associado recebem). */
export async function listarAlteracoesBanda() {
  const r = await _sincronizar();
  if (r.error) return r;
  return _ok(r.data?.alteracoesBanda ?? []);
}

/** Agenda de cultos da igreja de quem entrou (dias, horários, nomes). */
export async function obterAgendaIgreja() {
  const r = await _sincronizar();
  if (r.error) return r;
  return _ok(Array.isArray(r.data?.agenda) ? r.data.agenda : null);
}

/** Salva a agenda de cultos da igreja (Diretor/Associado). */
export async function salvarAgendaIgreja(cultos) {
  const r = await _api('api_definir_agenda', { token_input: _token, cultos_input: cultos });
  if (!r.error) _invalidarLeitura();
  return r;
}

/* ── Departamental e Coordenador de música ────────────────────────── */
/** Passa a trabalhar em outra igreja, só neste aparelho. */
export async function escolherIgreja(path) {
  const r = await _api('api_escolher_igreja', { token_input: _token, igreja_input: path });
  if (r.error) return r;
  _invalidarLeitura();
  _membros.clear();
  _avisarUsuarioAtual(r.data);
  return r;
}

/**
 * Cria ou altera uma conta de Departamental ou Coordenador.
 * @param {{ uid?: string, cpf?: string, nome: string, papel: string, igrejas: string[], ativo?: boolean, senhaInicial?: string }} conta
 */
export async function salvarCoordenacao(conta, senhaConfirmacao) {
  const r = await _api('api_salvar_coordenacao', {
    token_input: _token, senha_confirmacao_input: senhaConfirmacao, membro_uid_input: conta.uid ?? null,
    cpf_input: conta.cpf ?? null, nome_input: conta.nome, papel_input: conta.papel, igrejas_input: conta.igrejas,
    ativo_input: conta.ativo !== false, senha_inicial_input: conta.senhaInicial || null,
  });
  if (!r.error && !r.data?.erro) _invalidarLeitura();
  return r;
}

/** Painel de gestor: todas as igrejas que a pessoa acompanha. */
export const carregarPainelRegiao = () => _api('api_painel_regiao', { token_input: _token });

/** Igreja em que também toca ou canta (null = só coordena). */
export async function definirOndeToco(igreja, instrumentos) {
  const r = await _api('api_definir_onde_toco', { token_input: _token, igreja_input: igreja, instrumentos_input: instrumentos });
  if (!r.error) { _invalidarLeitura(); _avisarUsuarioAtual(r.data); }
  return r;
}

/* ── Lista de igrejas (administrador, Departamental e Coordenador) ── */
export const carregarIgrejas = () => _api('api_igrejas', { token_input: _token });
async function _mudarIgreja(nome, args) {
  const r = await _api(nome, { token_input: _token, ...args });
  if (!r.error) _invalidarLeitura();
  return r;
}
/** path nulo = igreja nova. cidade: brasil.rj.<cidade> */
export const salvarIgreja = ({ path, cidade, nome, tipo }) => _mudarIgreja('api_salvar_igreja', {
  igreja_input: path, cidade_input: cidade, nome_input: nome, tipo_input: tipo,
});
export const confirmarIgreja = (path) => _mudarIgreja('api_confirmar_igreja', { igreja_input: path });
export const removerIgreja = (path) => _mudarIgreja('api_remover_igreja', { igreja_input: path });

/* ── Painel de gestão (só administrador) e registro de falhas ─────── */
export const carregarPainelGestao = () => _api('api_painel_gestao', { token_input: _token });
export const resolverFalhas = (ids) => _api('api_resolver_falhas', { token_input: _token, ids_input: ids });

ligarRegistroDeFalhas({
  uid: () => (_token ? _eu?.uid ?? null : null),
  // Direto no cliente, e não por _api(): uma falha ao registrar não pode virar outra falha.
  enviar: async (falhas) => !(await _rpc('api_registrar_falhas', { token_input: _token, falhas_input: falhas })).error,
});

/* ── Cifra Club e Letras: ajustes do administrador e "não achei" ───── */
// A leitura vai direto no cliente: num banco sem esta parte, não conta como falha do app.
export const obterLinksMusica = () => (_token ? _rpc('api_links_musica', { token_input: _token }) : Promise.resolve(_erro('SESSAO_INVALIDA')));
export const avisarMusicaNaoAchada = (musicaId, site) => _api('api_musica_nao_achada', {
  token_input: _token, musica_id_input: musicaId, site_input: site,
});
export const carregarPainelLinks = () => _api('api_links_painel', { token_input: _token });
export const definirLinkMusica = (musicaId, { busca = '', tocar = '', cantar = '' }) => _api('api_definir_link_musica', {
  token_input: _token, musica_id_input: musicaId, busca_input: busca, tocar_input: tocar, cantar_input: cantar,
});
export const definirSitesMusica = ({ tocar = '', cantar = '', perguntar = true }) => _api('api_definir_sites_musica', {
  token_input: _token, tocar_input: tocar, cantar_input: cantar, perguntar_input: perguntar,
});

/* ── Chamados de suporte (líderes abrem, administrador responde) ───── */
export const listarChamados = () => _api('api_chamados', { token_input: _token });
export const abrirChamado = (categoria, assunto, texto) => _api('api_chamado_abrir', {
  token_input: _token, categoria_input: categoria, assunto_input: assunto, texto_input: texto,
});
export const responderChamado = (id, texto) => _api('api_chamado_responder', {
  token_input: _token, chamado_id_input: id, texto_input: texto,
});
export const mudarStatusChamado = (id, status) => _api('api_chamado_status', {
  token_input: _token, chamado_id_input: id, status_input: status,
});
