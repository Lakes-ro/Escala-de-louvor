/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — db.js
 *  Camada de abstração do IndexedDB (Offline-First) + sincronização
 *
 *  Stores (tabelas):
 *    usuarios    → membros da equipe (CPF como keyPath)
 *    musicas     → catálogo de músicas com cifra e tom
 *    escalas     → cada culto/ensaio com sua lista de músicas
 *    alocacoes   → quem está em qual escala (N:N)
 *    eventos     → ensaios extras e eventos especiais
 *    respostas   → confirmações voluntárias de presença em eventos extras
 *    config      → configurações locais do app (chave-valor)
 *
 *  SINCRONIZAÇÃO:
 *    O Supabase (RPCs com escopo por path) é a FONTE DE VERDADE
 *    compartilhada entre aparelhos; o IndexedDB é o cache offline.
 *    Tudo que é gravado sem internet fica com `pendenteSync: true` e é
 *    reenviado por `sincronizarPendentes`. Todas as stores seguem o
 *    mesmo padrão: sincronizarDeRemoto / salvarRemoto / removerRemoto /
 *    sincronizarPendentes.
 *
 *  VERSÃO UNIFICADA (auditoria GitHub × arquivos soltos):
 *    Une as duas linhagens do projeto, preservando TODA a API pública
 *    que as telas de ambas já chamam:
 *
 *    • Da linhagem GitHub: sincronização de usuarios, escalas,
 *      alocacoes, eventos e respostas; removerRemoto (musicas,
 *      alocacoes, respostas); encerrarRemoto (eventos).
 *    • Da linhagem solta: IDs temporários NEGATIVOS; `colecao` e mapa de
 *      acordes (RPCs de extras — migracao-extras-musicas.sql);
 *      retenção de 180 dias; herança Sexta↔Sábado (`herdada: true`);
 *      `musicas.ehTemporaria`.
 *
 *  CORREÇÕES FEITAS NESTA VERSÃO:
 *    1. Garbage Collector: o GitHub usava _dataLimite(2) (2 dias!), o que
 *       apagava o histórico do Baú de Escalas (que promete 180 dias).
 *       Agora usa DIAS_RETENCAO = 180 e também remove alocações/respostas
 *       órfãs.
 *    2. sincronizarDeRemoto() de TODAS as stores deixou de sobrescrever
 *       registros com pendenteSync (edição offline não é mais perdida) e
 *       passou a remover do cache o que foi apagado em outro aparelho
 *       (antes escalas/músicas/eventos excluídos "ressuscitavam").
 *    3. salvarRemoto() das stores devolve sempre { ok, <objeto> }. No
 *       GitHub, offline, devolvia a CHAVE numérica no lugar do objeto.
 *    4. Escala/evento criado offline (ID negativo) que ganha ID
 *       definitivo agora leva junto suas alocações/respostas; antes elas
 *       ficavam órfãs apontando para o ID temporário.
 *    5. Alocações e respostas gravadas offline ganharam `pendenteSync` e
 *       são reenviadas em sincronizarPendentes (antes ficavam só locais
 *       para sempre).
 *    6. escalas.remover / eventos.remover apagam também as alocações /
 *       respostas filhas.
 *    7. salvar_musica: tenta primeiro com `colecao_input` e, se o
 *       servidor não tiver essa assinatura, repete sem ele (cobre os dois
 *       formatos possíveis da RPC); a coleção segue por salvar_extras_musica.
 *    8. usuarios.sincronizarDeRemoto: espelha também as exclusões e
 *       preserva campos locais que a RPC não devolve.
 *
 *  CORREÇÃO ANTERIOR MANTIDA (bug "DataError: Failed to execute 'only'
 *  on 'IDBKeyRange'"): `usuarios.listarTodos()` varre a store via cursor
 *  e filtra `ativo !== false` em JS (boolean não é chave válida).
 *
 *  API exportada (todas as funções retornam Promises):
 *    DB.abrirConexao()
 *    DB.limparDadosAntigos()
 *    DB.usuarios.{buscarPorCPF, salvar, listarTodos, listarPorPapel,
 *                 remover, sincronizarDeRemoto}
 *    DB.musicas.{buscarPorId, salvar, listarTodas, buscarPorTitulo,
 *                remover, removerRemoto, sincronizarDeRemoto, salvarRemoto,
 *                sincronizarPendentes, ehTemporaria}
 *    DB.escalas.{buscarPorId, salvar, listarPorPeriodo, listarFuturas,
 *                remover, removerRemoto, sincronizarDeRemoto, salvarRemoto,
 *                sincronizarPendentes}
 *    DB.alocacoes.{salvar, buscarPorEscala, buscarPorUsuario, remover,
 *                  salvarRemoto, removerRemoto, sincronizarPendentes}
 *    DB.eventos.{salvar, buscarPorId, listarFuturos, remover,
 *                sincronizarDeRemoto, salvarRemoto, encerrarRemoto,
 *                sincronizarPendentes}
 *    DB.respostas.{salvar, buscarPorEvento, buscarPorUsuario, remover,
 *                  salvarRemoto, removerRemoto, sincronizarPendentes}
 *    DB.config.{get, set, remover}
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { supabase, listarIndisponiveis, definirIndisponibilidade, definirTomEscala, listarAlteracoesBanda,
         obterAgendaIgreja, salvarAgendaIgreja } from './db-supabase.js';
import { EM_DEMO, NOME_BANCO_DEMO } from './demo-modo.js';

/* ═══════════════════════════════════════════════════════════════════
   ■ CONFIGURAÇÃO DO BANCO
═══════════════════════════════════════════════════════════════════ */
/** Hoje no relógio do aparelho. Em UTC, depois das 21h de Brasília já seria amanhã. */
const _hojeLocal = () => new Date().toLocaleDateString('sv-SE');

const NOME_BANCO   = EM_DEMO ? NOME_BANCO_DEMO : '7tom-db';
const VERSAO_BANCO = 1;

/** Dias que escalas/eventos passados ficam no aparelho (mesmo prazo do "Histórico" do Baú). */
const DIAS_RETENCAO = 180;

let _db = null;

/* ═══════════════════════════════════════════════════════════════════
   ■ SCHEMAS DAS STORES
═══════════════════════════════════════════════════════════════════ */
const SCHEMA = [
  {
    nome: 'usuarios',
    opcoes: { keyPath: 'cpf' },
    indices: [
      { nome: 'por_nome',  campo: 'nome',  unico: false },
      { nome: 'por_papel', campo: 'papel', unico: false },
      { nome: 'por_ativo', campo: 'ativo', unico: false },
    ],
  },
  {
    nome: 'musicas',
    opcoes: { keyPath: 'id', autoIncrement: true },
    indices: [
      { nome: 'por_titulo', campo: 'titulo', unico: false },
      { nome: 'por_tom',    campo: 'tom',    unico: false },
      { nome: 'por_autor',  campo: 'autor',  unico: false },
      { nome: 'por_tag',    campo: 'tags',   unico: false, multiEntry: true },
    ],
  },
  {
    nome: 'escalas',
    opcoes: { keyPath: 'id', autoIncrement: true },
    indices: [
      { nome: 'por_tipo',  campo: 'tipo',      unico: false },
      { nome: 'por_data',  campo: 'dataISO',   unico: false },
      { nome: 'por_culto', campo: 'tipoCulto', unico: false },
    ],
  },
  {
    nome: 'alocacoes',
    opcoes: { keyPath: ['escalaId', 'cpf'] },
    indices: [
      { nome: 'por_escala',      campo: 'escalaId',    unico: false },
      { nome: 'por_usuario',     campo: 'cpf',         unico: false },
      { nome: 'por_instrumento', campo: 'instrumento', unico: false },
    ],
  },
  {
    nome: 'eventos',
    opcoes: { keyPath: 'id', autoIncrement: true },
    indices: [
      { nome: 'por_tipo',    campo: 'tipo',       unico: false },
      { nome: 'por_data',    campo: 'dataISO',    unico: false },
      { nome: 'por_criador', campo: 'criadorCPF', unico: false },
    ],
  },
  {
    nome: 'respostas',
    opcoes: { keyPath: ['eventoId', 'cpf'] },
    indices: [
      { nome: 'por_evento',  campo: 'eventoId', unico: false },
      { nome: 'por_usuario', campo: 'cpf',      unico: false },
      { nome: 'por_status',  campo: 'status',   unico: false },
    ],
  },
  {
    nome: 'config',
    opcoes: { keyPath: 'chave' },
    indices: [],
  },
];

/* ═══════════════════════════════════════════════════════════════════
   ■ NÚCLEO: ABERTURA E MIGRAÇÃO
═══════════════════════════════════════════════════════════════════ */
/* O iOS derruba a conexão quando o app fica muito tempo em segundo plano,
   sem avisar por onclose. Testa antes de usar e reabre se precisar. */
function _conexaoViva() {
  if (!_db) return false;
  try {
    _db.transaction('config', 'readonly');
    return true;
  } catch {
    try { _db.close(); } catch { /* já estava fechada */ }
    _db = null;
    return false;
  }
}

function abrirConexao() {
  if (_conexaoViva()) return Promise.resolve(_db);

  return new Promise((resolve, reject) => {
    const requisicao = indexedDB.open(NOME_BANCO, VERSAO_BANCO);

    requisicao.onupgradeneeded = (evento) => {
      const db           = evento.target.result;
      const tx           = evento.target.transaction;
      const versaoAntiga = evento.oldVersion;

      console.info(`[DB 7° Tom] Migrando do v${versaoAntiga} para v${VERSAO_BANCO}…`);

      SCHEMA.forEach(({ nome, opcoes, indices }) => {
        let store;
        if (!db.objectStoreNames.contains(nome)) {
          store = db.createObjectStore(nome, opcoes);
          console.info(`[DB 7° Tom] Store criada: ${nome}`);
        } else {
          store = tx.objectStore(nome);
        }
        indices.forEach(({ nome: nomeIdx, campo, unico, multiEntry }) => {
          if (!store.indexNames.contains(nomeIdx)) {
            store.createIndex(nomeIdx, campo, {
              unique:     unico      ?? false,
              multiEntry: multiEntry ?? false,
            });
          }
        });
      });
    };

    requisicao.onsuccess = (evento) => {
      _db = evento.target.result;
      _db.onversionchange = () => {
        _db.close();
        _db = null;
        console.warn('[DB 7° Tom] Banco fechado por atualização de versão.');
      };
      _db.onclose = () => {
        _db = null;
        console.info('[DB 7° Tom] Conexão encerrada.');
      };
      console.info(`[DB 7° Tom] Conectado — v${VERSAO_BANCO}`);
      resolve(_db);
    };

    requisicao.onerror   = (ev) => {
      console.error('[DB 7° Tom] Falha ao abrir banco:', ev.target.error);
      reject(ev.target.error);
    };

    requisicao.onblocked = () => {
      console.warn('[DB 7° Tom] Abertura bloqueada por outra aba. Feche e reabra o app.');
    };
  });
}

/* ═══════════════════════════════════════════════════════════════════
   ■ UTILITÁRIOS
═══════════════════════════════════════════════════════════════════ */
async function executar(stores, modo, operacao) {
  const db = await abrirConexao();
  return new Promise((resolve, reject) => {
    const tx        = db.transaction(stores, modo);
    const resultado = operacao(tx);
    if (resultado && typeof resultado.onsuccess !== 'undefined') {
      resultado.onsuccess = () => resolve(resultado.result);
      resultado.onerror   = () => reject(resultado.error);
    } else {
      tx.oncomplete = () => resolve(resultado);
      tx.onerror    = () => reject(tx.error);
      tx.onabort    = () => reject(new Error('Transação abortada.'));
    }
  });
}

async function listarViaCursor(nomeStore, nomeIndice = null, range = null) {
  const db = await abrirConexao();
  return new Promise((resolve, reject) => {
    const tx    = db.transaction(nomeStore, 'readonly');
    const store = tx.objectStore(nomeStore);
    const fonte = nomeIndice ? store.index(nomeIndice) : store;
    const req   = fonte.openCursor(range);
    const itens = [];
    req.onsuccess = (ev) => {
      const cursor = ev.target.result;
      if (cursor) { itens.push(cursor.value); cursor.continue(); }
      else resolve(itens);
    };
    req.onerror = () => reject(req.error);
  });
}

/** IDs temporários são NEGATIVOS: nunca colidem com os IDs (positivos) do Supabase. */
let _seqTemp = 0;
function _novoIdTemporario() {
  return -(Date.now() * 10 + (_seqTemp++ % 10));
}

/** Verdadeiro quando a RPC não existe, não tem essa assinatura ou foi fechada ao público. */
function _erroFuncaoInexistente(erro) {
  const msg = `${erro?.code ?? ''} ${erro?.message ?? ''}`;
  return /PGRST202|42883|Could not find the function|does not exist|permission denied/i.test(msg);
}

/**
 * O servidor recebeu o pedido e disse não (regra, permissão ou dado inválido)?
 * Devolve o motivo para mostrar à pessoa; null = falta de conexão ou sessão
 * vencida, casos em que vale guardar no aparelho e tentar de novo depois.
 */
function _motivoRecusa(erro) {
  const msg = erro?.message ?? '';
  if (/SESSAO_INVALIDA|SENHA_PROVISORIA/.test(msg)) return null;
  if (!/^(P0001|42501|22...|23...)$/.test(erro?.code ?? '')) return null;
  return /^[A-ZÀ-Ú]/.test(msg) && /[.!?]$|https:\/\/$/.test(msg) ? msg : 'O servidor não aceitou esta mudança.';
}

/** Avisa o app que algo feito sem internet não foi aceito pelo servidor. */
function _avisarRecusa(oque, motivo) {
  document.dispatchEvent(new CustomEvent('7tom:envio-recusado', { detail: { mensagem: `${oque} não foi aceita: ${motivo}` } }));
}

/* ═══════════════════════════════════════════════════════════════════
   ■ REMOÇÕES FEITAS SEM INTERNET
   Ficam numa fila em config('remocoesPendentes') até o servidor confirmar.
   Enquanto estão na fila, o que vem do servidor não traz o item de volta.
   Cada item: { chave, tipo: 'alocacao'|'resposta'|'musica'|'encerrar', id, cpf? }
   (`id` é sempre o do servidor).
═══════════════════════════════════════════════════════════════════ */
const CHAVE_REMOCOES = 'remocoesPendentes';

const _REMOCOES = {
  alocacao: { oque: 'A retirada da escala',       rpc: (r) => supabase.rpc('remover_alocacao', { escala_id_input: r.id, usuario_cpf_input: r.cpf }) },
  resposta: { oque: 'A mudança da sua resposta',  rpc: (r) => supabase.rpc('remover_resposta', { evento_id_input: r.id, usuario_cpf_input: r.cpf }) },
  musica:   { oque: 'A exclusão da música',       rpc: (r) => supabase.rpc('deletar_musica',   { musica_id_input: r.id }) },
  encerrar: { oque: 'O fim das inscrições',       rpc: (r) => supabase.rpc('encerrar_evento',  { evento_id_input: r.id }) },
};

const _chaveRemocao = (tipo, id, cpf) => [tipo, id, cpf].filter(v => v != null).join(':');

/** Lê e regrava a fila numa transação só, para duas telas não se atropelarem. */
function _mudarRemocoes(mudar) {
  return executar('config', 'readwrite', (tx) => {
    const store = tx.objectStore('config');
    const req   = store.get(CHAVE_REMOCOES);
    req.onsuccess = () => store.put({
      chave: CHAVE_REMOCOES, valor: mudar(req.result?.valor ?? []), atualizadoEm: new Date().toISOString(),
    });
    return true;   // resolve no fim da transação
  });
}
const _enfileirarRemocao = (r) => {
  const chave = _chaveRemocao(r.tipo, r.id, r.cpf);
  return _mudarRemocoes(fila => [...fila.filter(x => x.chave !== chave), { ...r, chave }]);
};
const _esquecerRemocao = (chave) => _mudarRemocoes(fila => fila.filter(x => x.chave !== chave));

/** Chaves que ainda esperam envio (para não trazer de volta o que foi removido). */
async function _remocoesNaFila() {
  return new Set(((await config.get(CHAVE_REMOCOES)) ?? []).map(r => r.chave));
}

/**
 * Remove no servidor; sem internet, põe na fila.
 * @returns {Promise<{ok: boolean, recusado?: boolean, erro?: string}>}
 */
async function _removerOuEnfileirar(r) {
  let error;
  try { ({ error } = await _REMOCOES[r.tipo].rpc(r)); } catch (e) { error = e; }
  if (!error) return { ok: true };
  const erro = _motivoRecusa(error);
  if (erro) return { ok: false, recusado: true, erro };
  console.warn('[DB 7° Tom] Sem conexão — remoção guardada para enviar depois:', error.message);
  await _enfileirarRemocao(r);
  return { ok: false };
}

/** Envia as remoções guardadas. Recusada pelo servidor: sai da fila e o item volta. */
async function _enviarRemocoes() {
  for (const r of (await config.get(CHAVE_REMOCOES)) ?? []) {
    let error;
    try { ({ error } = await _REMOCOES[r.tipo].rpc(r)); } catch (e) { error = e; }
    const motivo = error ? _motivoRecusa(error) : null;
    if (error && !motivo) return;              // ainda sem conexão
    await _esquecerRemocao(r.chave);
    if (motivo) _avisarRecusa(_REMOCOES[r.tipo].oque, motivo);
  }
}

/** O Supabase pode devolver a linha direto ou dentro de um array. */
function _unico(data) {
  return Array.isArray(data) ? data[0] : data;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ GARBAGE COLLECTOR LOCAL
   Remove escalas e eventos mais antigos que DIAS_RETENCAO (e as
   alocações/respostas que ficaram sem pai). Mantém o "Histórico" do
   Baú de Escalas funcionando offline. Erros são logados, nunca
   propagados.
═══════════════════════════════════════════════════════════════════ */
function _dataLimite(dias) {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  return d.toISOString().slice(0, 10);
}

async function _limparStore(nomeStore, nomeIndice, limite) {
  const db = await abrirConexao();
  return new Promise((resolve, reject) => {
    const tx     = db.transaction(nomeStore, 'readwrite');
    const store  = tx.objectStore(nomeStore);
    const indice = store.index(nomeIndice);
    const range  = IDBKeyRange.upperBound(limite, true); // exclusivo
    const req    = indice.openCursor(range);
    let removidos = 0;
    req.onsuccess = (ev) => {
      const cursor = ev.target.result;
      if (cursor) {
        // Nunca descarta o que ainda não foi enviado ao servidor.
        if (!cursor.value.pendenteSync) { cursor.delete(); removidos++; }
        cursor.continue();
      } else resolve(removidos);
    };
    req.onerror = () => reject(req.error);
  });
}

/** Remove alocações/respostas cujo pai (escala/evento) já não existe localmente. */
async function _limparOrfas(storeFilha, campoPai, storePai) {
  const pais = new Set((await listarViaCursor(storePai)).map(p => p.id));
  const db = await abrirConexao();
  return new Promise((resolve, reject) => {
    const tx  = db.transaction(storeFilha, 'readwrite');
    const req = tx.objectStore(storeFilha).openCursor();
    let removidos = 0;
    req.onsuccess = (ev) => {
      const c = ev.target.result;
      if (!c) return;
      if (!pais.has(c.value[campoPai])) { c.delete(); removidos++; }
      c.continue();
    };
    tx.oncomplete = () => resolve(removidos);
    tx.onerror    = () => reject(tx.error);
  });
}

async function limparDadosAntigos() {
  const limite = _dataLimite(DIAS_RETENCAO);
  try {
    const [escalasRemovidas, eventosRemovidos] = await Promise.all([
      _limparStore('escalas', 'por_data', limite),
      _limparStore('eventos', 'por_data', limite),
    ]);
    const orfas =
      (await _limparOrfas('alocacoes', 'escalaId', 'escalas')) +
      (await _limparOrfas('respostas', 'eventoId', 'eventos'));
    const total = escalasRemovidas + eventosRemovidos + orfas;
    if (total > 0) {
      console.info(`[DB 7° Tom] Garbage Collector: ${total} registro(s) antigo(s) removido(s).`);
    }
  } catch (e) {
    console.warn('[DB 7° Tom] Garbage Collector falhou (não crítico):', e);
  }
}

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: USUÁRIOS
═══════════════════════════════════════════════════════════════════ */
const usuarios = {
  buscarPorCPF(cpf) {
    return executar('usuarios', 'readonly', (tx) =>
      tx.objectStore('usuarios').get(cpf)
    );
  },
  salvar(usuario) {
    const agora = new Date().toISOString();
    return executar('usuarios', 'readwrite', (tx) =>
      tx.objectStore('usuarios').put({
        ativo: true, instrumentos: [],
        ...usuario,
        atualizadoEm: agora,
        criadoEm: usuario.criadoEm || agora,
      })
    );
  },
  /**
   * Lista todos os usuários ativos, ordenados por nome.
   * Varre a store via cursor e filtra em JavaScript: o IndexedDB não
   * aceita boolean como chave de KeyRange (DataError).
   */
  async listarTodos() {
    const todos = await listarViaCursor('usuarios');
    return todos
      .filter(u => u.ativo !== false)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  },
  listarPorPapel(papel) {
    return listarViaCursor('usuarios', 'por_papel', IDBKeyRange.only(papel));
  },
  remover(cpf) {
    return executar('usuarios', 'readwrite', (tx) =>
      tx.objectStore('usuarios').delete(cpf)
    );
  },

  /**
   * Baixa a equipe do path (RPC listar_usuarios_por_path) e espelha no
   * IndexedDB local. Sem isso, a tela de Equipe e o modal "Alocar
   * Membro" só enxergam o que já existe no próprio aparelho. Não grava
   * `senha`/`email` (a RPC nem os devolve). Usuários que deixaram de
   * existir no servidor saem do cache (só quando o servidor devolveu ao
   * menos um usuário, para nunca esvaziar o cache por engano).
   * @param {string} path
   * @returns {Promise<Array|null>}
   */
  async sincronizarDeRemoto(path) {
    if (!path) return null;

    let data, error;
    try {
      ({ data, error } = await supabase.rpc('listar_usuarios_por_path', {
        path_usuario: path,
      }));
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — usando cache local de equipe.', e.message);
      return null;
    }

    if (error) {
      console.warn('[DB 7° Tom] Erro ao buscar equipe do Supabase:', error.message);
      return null;
    }

    const lista = data ?? [];
    const cpfs  = new Set(lista.map(r => r.cpf));
    const db    = await abrirConexao();

    await new Promise((resolve, reject) => {
      const tx    = db.transaction('usuarios', 'readwrite');
      const store = tx.objectStore('usuarios');

      if (cpfs.size) {
        store.openCursor().onsuccess = (ev) => {
          const c = ev.target.result;
          if (!c) return;
          if (!cpfs.has(c.value.cpf)) c.delete();
          c.continue();
        };
      }

      lista.forEach(remoto => {
        store.get(remoto.cpf).onsuccess = (ev) => {
          const local = ev.target.result;
          store.put({
            ...(local ?? {}),
            cpf:                   remoto.cpf,
            nome:                  remoto.nome,
            papel:                 remoto.funcao_id,
            instrumentoPrincipal:  remoto.instrumento_principal ?? '',
            instrumentos:          remoto.instrumentos ?? [],
            path:                  remoto.path,
            ativo:                 remoto.ativo,
            senhaProvisoria:       remoto.senha_provisoria,
            uid:                   remoto.uid ?? local?.uid ?? null,
            cpfMascarado:          remoto.cpf_mascarado ?? null,
            escalavel:             remoto.escalavel !== false,
            atualizadoEm:          new Date().toISOString(),
          });
        };
      });

      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
      tx.onabort    = () => reject(tx.error ?? new Error('Transação abortada.'));
    });

    return lista;
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: MÚSICAS
═══════════════════════════════════════════════════════════════════ */

/** Chave em `config` onde fica o mapa de acordes (analise-audio.js) de uma música. */
const _chaveMapa = (id) => `mapa-acordes:${id}`;

/** Verdadeiro quando o RPC de extras ainda não existe no Supabase (migração não aplicada). */
let _extrasIndisponivel = false;

/**
 * `null` = ainda não sabemos se salvar_musica aceita `colecao_input`;
 * true/false = descoberto na primeira chamada.
 */
let _salvarMusicaAceitaColecao = null;

/** Compara dois mapas de acordes e devolve o mais completo/recente. */
function _mapaMaisNovo(a, b) {
  if (!a) return b ?? null;
  if (!b) return a;
  const edA = a.revisao?.acordes_editados ?? 0;
  const edB = b.revisao?.acordes_editados ?? 0;
  if (edA !== edB) return edA > edB ? a : b;
  const tA = Date.parse(a.analise?.gerado_em ?? '') || 0;
  const tB = Date.parse(b.analise?.gerado_em ?? '') || 0;
  return tB > tA ? b : a;
}

/** Grava o registro exatamente como está (sem mexer em atualizadoEm). */
function _putMusica(registro) {
  return executar('musicas', 'readwrite', (tx) =>
    tx.objectStore('musicas').put(registro)
  );
}

/**
 * Chama salvar_musica. Tenta com `colecao_input`; se o servidor não tiver
 * essa assinatura, repete sem ele e lembra da descoberta.
 */
async function _rpcSalvarMusica(musica, path) {
  const args = {
    titulo_input:        musica.titulo,
    path_input:          path,
    musica_id_input:     musica.remotoId ?? null,
    autor_input:         musica.autor ?? '',
    tom_input:           musica.tom ?? '',
    cifra_input:         musica.cifra ?? '',
    url_partitura_input: musica.urlPartitura ?? '',
    tags_input:          musica.tags ?? [],
  };

  if (_salvarMusicaAceitaColecao !== false) {
    const r = await supabase.rpc('salvar_musica', { ...args, colecao_input: musica.colecao ?? '' });
    if (!(r.error && _erroFuncaoInexistente(r.error))) {
      if (!r.error) _salvarMusicaAceitaColecao = true;
      return r;
    }
    _salvarMusicaAceitaColecao = false;
  }
  return supabase.rpc('salvar_musica', args);
}

/**
 * Troca o ID de uma música nas escalas do aparelho (com o tom escolhido).
 * @param {boolean} reenviar  as escalas ainda precisam ir ao servidor?
 */
async function _trocarMusicaNasEscalas(idTemp, idFinal, reenviar) {
  const todas = await listarViaCursor('escalas');
  for (const e of todas) {
    if (!(e.musicaIds ?? []).includes(idTemp)) continue;
    const novos = [...new Set(e.musicaIds.map(id => (id === idTemp ? idFinal : id)))];
    const tons  = { ...(e.tons ?? {}) };
    if (idTemp in tons) { tons[idFinal] ??= tons[idTemp]; delete tons[idTemp]; }
    await executar('escalas', 'readwrite', (tx) =>
      tx.objectStore('escalas').put({ ...e, musicaIds: novos, tons, pendenteSync: reenviar || !!e.pendenteSync })
    );
  }
}

const musicas = {
  buscarPorId(id) {
    return executar('musicas', 'readonly', (tx) =>
      tx.objectStore('musicas').get(id)
    );
  },
  salvar(musica) {
    const agora = new Date().toISOString();
    return executar('musicas', 'readwrite', (tx) =>
      tx.objectStore('musicas').put({
        autor: '', tom: '', cifra: '', urlPartitura: '', tags: [], colecao: '',
        pendenteSync: false, remotoId: null,
        ...musica,
        atualizadoEm: agora,
        criadoEm: musica.criadoEm || agora,
      })
    );
  },
  async listarTodas() {
    const todas = await listarViaCursor('musicas');
    // numeric: "Hino 2" vem antes de "Hino 10" (hinários na ordem do número).
    return todas.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true }));
  },
  async buscarPorTitulo(termo) {
    const todas = await this.listarTodas();
    const t = termo.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
    return todas.filter(m =>
      m.titulo.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '').includes(t)
    );
  },
  remover(id) {
    return executar('musicas', 'readwrite', (tx) =>
      tx.objectStore('musicas').delete(id)
    );
  },

  /** Música criada offline e ainda não enviada ao servidor (ID negativo). */
  ehTemporaria(musica) {
    return Number(musica?.id) < 0;
  },

  /**
   * Remove uma música do catálogo compartilhado (RPC deletar_musica,
   * escopada por path) e localmente (inclui o mapa de acordes).
   * @param {number} id         — id local
   * @param {string} path
   * @param {number} [remotoId] — id remoto, se já sincronizada
   * @returns {Promise<{ok: boolean, recusado?: boolean, erro?: string}>}
   */
  async removerRemoto(id, path, remotoId) {
    const r = remotoId ? await _removerOuEnfileirar({ tipo: 'musica', id: Number(remotoId) }) : { ok: true };
    if (r.recusado) return r;                  // o servidor não deixou: a música fica
    const musica = await this.buscarPorId(id);
    await this.remover(id);
    await config.remover(_chaveMapa(id)).catch(() => {});
    // Era a versão da igreja: as escalas voltam para a música do catálogo comum.
    if (musica?.origemId) await _trocarMusicaNasEscalas(id, Number(musica.origemId), false);
    return r;
  },

  /**
   * Busca a lista de músicas do path no Supabase e espelha no cache
   * local. Não sobrescreve registros com pendenteSync (edição offline
   * não é perdida) e remove do cache o que foi apagado em outro
   * aparelho. Sem rede, retorna null (cache local segue valendo).
   * @param {string} path
   * @returns {Promise<Array|null>}
   */
  async sincronizarDeRemoto(path) {
    if (!path) return null;

    let data, error;
    try {
      ({ data, error } = await supabase.rpc('listar_musicas_por_path', {
        path_usuario: path,
      }));
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — usando cache local de músicas.', e.message);
      return null;
    }

    if (error) {
      console.warn('[DB 7° Tom] Erro ao buscar músicas do Supabase:', error.message);
      return null;
    }

    const naFila     = await _remocoesNaFila();
    const lista      = (data ?? []).filter(r => !naFila.has(_chaveRemocao('musica', r.id)));
    const idsRemotos = new Set(lista.map(r => Number(r.id)));
    const apagadas   = [];
    const db         = await abrirConexao();

    await new Promise((resolve, reject) => {
      const tx    = db.transaction('musicas', 'readwrite');
      const store = tx.objectStore('musicas');

      if (idsRemotos.size) {
        store.openCursor().onsuccess = (ev) => {
          const c = ev.target.result;
          if (!c) return;
          const l = c.value;
          if (l.remotoId != null && !l.pendenteSync && !idsRemotos.has(Number(l.remotoId))) {
            apagadas.push(l.id);
            c.delete();
          }
          c.continue();
        };
      }

      lista.forEach(remota => {
        const id = Number(remota.id);
        store.get(id).onsuccess = (ev) => {
          const local = ev.target.result;
          if (local?.pendenteSync) return;       // edição offline ainda não enviada

          store.put({
            id,
            titulo:       remota.titulo,
            autor:        remota.autor ?? '',
            tom:          remota.tom ?? '',
            cifra:        remota.cifra ?? '',
            urlPartitura: remota.url_partitura ?? '',
            tags:         remota.tags ?? [],
            // `colecao` pode não vir da RPC: preserva o valor local
            // (a RPC de extras, se existir, atualiza logo em seguida).
            colecao:         remota.colecao ?? local?.colecao ?? '',
            extrasPendentes: local?.extrasPendentes ?? false,
            path:         remota.path,
            origemId:     remota.origem_id ?? null,
            remotoId:     id,
            pendenteSync: false,
            criadoEm:     remota.criado_em,
            atualizadoEm: remota.atualizado_em,
          });
        };
      });

      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
      tx.onabort    = () => reject(tx.error ?? new Error('Transação abortada.'));
    });

    for (const id of apagadas) await config.remover(_chaveMapa(id)).catch(() => {});

    await _sincronizarExtras(path);

    return lista;
  },

  /**
   * Salva uma música no Supabase (criação ou edição) e espelha no
   * IndexedDB. Sem internet, salva só localmente com pendenteSync=true
   * — com ID NEGATIVO temporário quando a música é nova (evita colisão
   * com os IDs do servidor).
   *
   * @param {Object} musica
   * @param {string} path
   * @param {Object|null} [mapa] — mapa de acordes (analise-audio.js). Se
   *        omitido, usa o já salvo localmente para esta música.
   * @returns {Promise<{ ok: boolean, musica: Object, recusado?: boolean, erro?: string }>}
   *          recusado = o servidor disse não; nada foi gravado no aparelho.
   */
  async salvarRemoto(musica, path, mapa) {
    const mapaFinal = mapa !== undefined
      ? mapa
      : (musica.id != null ? await config.get(_chaveMapa(musica.id)) : null);

    const salvarOffline = async () => {
      const idLocal = musica.id ?? _novoIdTemporario();
      await musicas.salvar({ ...musica, id: idLocal, path, pendenteSync: true });
      if (mapaFinal) await config.set(_chaveMapa(idLocal), mapaFinal);
      return { ok: false, musica: await musicas.buscarPorId(idLocal) };
    };

    if (!path) return salvarOffline();

    try {
      const { data, error } = await _rpcSalvarMusica(musica, path);
      if (error) throw error;
      const linha = _unico(data);
      if (!linha?.id) throw new Error('Resposta vazia do servidor.');

      const idFinal = Number(linha.id);
      const salva = {
        ...musica,
        id:           idFinal,
        remotoId:     idFinal,
        pendenteSync: false,
        colecao:      linha.colecao ?? musica.colecao ?? '',
        path:         linha.path ?? path,
        origemId:     linha.origem_id ?? null,
        recusa:       null,
        atualizadoEm: linha.atualizado_em,
        criadoEm:     linha.criado_em ?? musica.criadoEm,
      };
      await _putMusica({
        autor: '', tom: '', cifra: '', urlPartitura: '', tags: [],
        ...salva,
      });

      // O ID muda em dois casos: a música criada offline ganha o definitivo, ou a
      // música do catálogo comum vira a versão da igreja (aí o servidor já trocou
      // as escalas). Remove o registro antigo e leva mapa e escalas para o ID novo.
      if (musica.id != null && Number(musica.id) !== idFinal) {
        await musicas.remover(musica.id);
        await config.remover(_chaveMapa(musica.id));
        await _trocarMusicaNasEscalas(Number(musica.id), idFinal, Number(musica.id) < 0);
      }
      if (mapaFinal) await config.set(_chaveMapa(idFinal), mapaFinal);

      await _enviarExtras(salva, mapaFinal);

      return { ok: true, musica: await musicas.buscarPorId(idFinal) };

    } catch (e) {
      const erro = _motivoRecusa(e);
      if (erro) return { ok: false, recusado: true, erro, musica };
      console.warn('[DB 7° Tom] Sem conexão — música salva só localmente, será sincronizada depois:', e.message);
      return salvarOffline();
    }
  },

  /**
   * Reenvia ao Supabase as músicas pendentes e os extras (coleção e
   * mapa de acordes) que ficaram para trás.
   * @param {string} path
   */
  async sincronizarPendentes(path) {
    if (!path) return;
    const todas     = await this.listarTodas();
    const pendentes = todas.filter(m => m.pendenteSync);
    for (const musica of pendentes) {
      const r = await this.salvarRemoto(musica, path);
      // Recusada: fica no aparelho (pode ter uma cifra inteira digitada), com o
      // motivo no cartão da música, até a pessoa corrigir. Avisa uma vez só.
      if (r.recusado && musica.recusa !== r.erro) {
        await _putMusica({ ...musica, recusa: r.erro });
        _avisarRecusa(`A música "${musica.titulo}"`, r.erro);
      }
    }

    const extras = (await this.listarTodas()).filter(m => m.extrasPendentes && m.remotoId != null);
    for (const musica of extras) {
      await _enviarExtras(musica, await config.get(_chaveMapa(musica.id)));
    }
  },
};

/**
 * Envia coleção + mapa de acordes ao Supabase (RPC salvar_extras_musica).
 * Melhor esforço: sem a migração ou sem rede, mantém local e tenta depois.
 */
async function _enviarExtras(musica, mapa) {
  if (_extrasIndisponivel || !musica?.path || musica.remotoId == null) return;

  // A grade de batidas (centenas de números) só serve para o cálculo: não vai ao servidor.
  const mapaLeve = mapa
    ? { ...mapa, grade: { batidas_ms: [], primeiro_tempo_forte_idx: mapa.grade?.primeiro_tempo_forte_idx ?? 0 } }
    : null;

  try {
    const { error } = await supabase.rpc('salvar_extras_musica', {
      musica_id_input:      Number(musica.remotoId),
      path_input:           musica.path,
      colecao_input:        musica.colecao ?? '',
      mapa_acordes_input:   mapaLeve,
    });
    if (error) throw error;

    if (musica.extrasPendentes) await _putMusica({ ...musica, extrasPendentes: false });
  } catch (e) {
    if (_erroFuncaoInexistente(e)) {
      _extrasIndisponivel = true;
      console.info('[DB 7° Tom] RPC de extras ainda não instalada no Supabase — coleção e mapa ficam só neste aparelho.');
      return;
    }
    if (_motivoRecusa(e)) {                    // tentar de novo não adianta
      console.warn('[DB 7° Tom] Extras da música recusados:', e.message);
      if (musica.extrasPendentes) await _putMusica({ ...musica, extrasPendentes: false });
      return;
    }
    console.warn('[DB 7° Tom] Extras da música não enviados (será tentado de novo):', e.message);
    await _putMusica({ ...musica, extrasPendentes: true });
  }
}

/** Baixa coleção + mapa de acordes do path e mescla no cache local. Silencioso. */
async function _sincronizarExtras(path) {
  if (_extrasIndisponivel) return;

  let data, error;
  try {
    ({ data, error } = await supabase.rpc('listar_extras_musicas_por_path', {
      path_usuario: path,
    }));
  } catch { return; }

  if (error) {
    if (_erroFuncaoInexistente(error)) _extrasIndisponivel = true;
    return;
  }

  for (const extra of (data ?? [])) {
    const id    = Number(extra.id);
    const local = await musicas.buscarPorId(id);
    if (!local || local.pendenteSync || local.extrasPendentes) continue;

    if (extra.colecao != null && extra.colecao !== (local.colecao ?? '')) {
      await _putMusica({ ...local, colecao: extra.colecao });
    }
    // O mapa completo só é baixado quando o do servidor é mais novo/mais
    // revisado que o local (a lista traz apenas a "versão" de cada mapa).
    if (extra.mapa_gerado_em) {
      const atual = await config.get(_chaveMapa(id));
      const versaoRemota = {
        analise: { gerado_em: extra.mapa_gerado_em },
        revisao: { acordes_editados: Number(extra.mapa_editados ?? 0) },
      };
      if (_mapaMaisNovo(atual, versaoRemota) === versaoRemota) {
        try {
          const { data: mapa, error: erroMapa } = await supabase.rpc('buscar_mapa_acordes', {
            musica_id_input: id,
            path_input:      path,
          });
          if (!erroMapa && mapa) await config.set(_chaveMapa(id), mapa);
        } catch { /* sem rede: tenta na próxima sincronização */ }
      }
    }
  }
}

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: ESCALAS
═══════════════════════════════════════════════════════════════════ */

/** Apaga (dentro de uma transação já aberta) todas as alocações de uma escala. */
function _apagarAlocacoesDaEscala(storeAloc, escalaId) {
  storeAloc.index('por_escala').openCursor(IDBKeyRange.only(escalaId)).onsuccess = (ev) => {
    const c = ev.target.result;
    if (!c) return;
    c.delete();
    c.continue();
  };
}

const escalas = {
  buscarPorId(id) {
    return executar('escalas', 'readonly', (tx) =>
      tx.objectStore('escalas').get(id)
    );
  },
  salvar(escala) {
    const agora = new Date().toISOString();
    return executar('escalas', 'readwrite', (tx) =>
      tx.objectStore('escalas').put({
        tipoCulto: null, titulo: '', musicaIds: [], observacoes: '',
        pendenteSync: false, remotoId: null,
        ...escala,
        atualizadoEm: agora,
        criadoEm: escala.criadoEm || agora,
      })
    );
  },
  listarPorPeriodo(dataInicio, dataFim) {
    return listarViaCursor('escalas', 'por_data',
      IDBKeyRange.bound(dataInicio, dataFim + '￿'));
  },
  listarFuturas() {
    const hoje = _hojeLocal();
    return listarViaCursor('escalas', 'por_data', IDBKeyRange.lowerBound(hoje));
  },
  /** Remove a escala e as alocações dela (somente local). */
  async remover(id) {
    await executar(['escalas', 'alocacoes'], 'readwrite', (tx) => {
      tx.objectStore('escalas').delete(id);
      _apagarAlocacoesDaEscala(tx.objectStore('alocacoes'), id);
      return true;
    });
  },

  /**
   * Remove uma escala do Supabase (RPC deletar_escala, escopada por
   * path) e localmente (junto com as alocações).
   * @returns {Promise<{ok: boolean}>}
   */
  async removerRemoto(id, path, remotoId) {
    // Escala que nunca chegou ao servidor: basta apagar no aparelho.
    if (remotoId == null) { await this.remover(id); return { ok: true }; }
    // Primeiro o servidor: se apagar só no aparelho, ela voltaria na próxima sincronização.
    try {
      const { error } = await supabase.rpc('deletar_escala', {
        escala_id_input: remotoId,
        path_usuario:    path,
      });
      if (error) {
        const msg = error.message ?? '';
        return { ok: false, erro: /^[A-ZÀ-Ú].*\.$/.test(msg) ? msg : 'Não foi possível excluir. Verifique a internet.' };
      }
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão ao remover escala remota:', e.message);
      return { ok: false, erro: 'Sem conexão. Para excluir é preciso internet.' };
    }
    await this.remover(id);
    return { ok: true };
  },

  /**
   * Baixa as escalas (com alocações embutidas) do Supabase e espelha em
   * `escalas` + `alocacoes`. Preserva o que está pendente de envio,
   * respeita a retenção local e remove do cache o que foi excluído em
   * outro aparelho.
   * @param {string} path
   * @returns {Promise<Array|null>}
   */
  async sincronizarDeRemoto(path) {
    if (!path) return null;

    let data, error;
    try {
      ({ data, error } = await supabase.rpc('listar_escalas_por_path', {
        path_usuario: path,
      }));
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — usando cache local de escalas.', e.message);
      return null;
    }

    if (error) {
      console.warn('[DB 7° Tom] Erro ao buscar escalas do Supabase:', error.message);
      return null;
    }

    const naFila     = await _remocoesNaFila();
    const lista      = data ?? [];
    const limite     = _dataLimite(DIAS_RETENCAO);
    const idsRemotos = new Set(lista.map(r => Number(r.id)));
    const db         = await abrirConexao();

    await new Promise((resolve, reject) => {
      const tx = db.transaction(['escalas', 'alocacoes'], 'readwrite');
      const sE = tx.objectStore('escalas');
      const sA = tx.objectStore('alocacoes');

      // Lista vazia também vale: era a última e foi excluída no servidor.
      if (Array.isArray(data)) {
        sE.openCursor().onsuccess = (ev) => {
          const c = ev.target.result;
          if (!c) return;
          const l = c.value;
          if (l.remotoId != null && !l.pendenteSync && !idsRemotos.has(Number(l.remotoId))) {
            _apagarAlocacoesDaEscala(sA, l.id);
            c.delete();
          }
          c.continue();
        };
      }

      lista.forEach(remota => {
        if ((remota.data_iso ?? '') < limite) return;     // fora da retenção local
        const idNum       = Number(remota.id);
        const alocsRemotas = (remota.alocacoes ?? []).filter(a => !naFila.has(_chaveRemocao('alocacao', idNum, a.cpf)));
        const cpfsRemotos  = new Set(alocsRemotas.map(a => a.cpf));

        sE.get(idNum).onsuccess = (ev) => {
          const local = ev.target.result;
          if (local?.pendenteSync) return;                // edição offline ainda não enviada

          sE.put({
            id:           idNum,
            remotoId:     idNum,
            tipo:         remota.tipo,
            tipoCulto:    remota.tipo_culto,
            titulo:       remota.titulo,
            dataISO:      remota.data_iso,
            horaInicio:   remota.hora_inicio ?? '',
            musicaIds:    (remota.musica_ids ?? []).map(Number),
            tons:         remota.tons ?? {},
            observacoes:  remota.observacoes ?? '',
            path:         remota.path,
            pendenteSync: false,
            criadoEm:     remota.criado_em,
            atualizadoEm: remota.atualizado_em,
          });

          alocsRemotas.forEach(a => {
            sA.get([idNum, a.cpf]).onsuccess = (evA) => {
              if (evA.target.result?.pendenteSync) return; // alocação offline ainda não enviada
              sA.put({
                escalaId:     idNum,
                cpf:          a.cpf,
                instrumento:  a.instrumento ?? '',
                observacoes:  a.observacoes ?? '',
                pendenteSync: false,
              });
            };
          });

          // Alocações removidas em outro aparelho (sem tocar nas pendentes)
          sA.index('por_escala').openCursor(IDBKeyRange.only(idNum)).onsuccess = (evC) => {
            const c = evC.target.result;
            if (!c) return;
            if (!c.value.pendenteSync && !cpfsRemotos.has(c.value.cpf)) c.delete();
            c.continue();
          };
        };
      });

      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
      tx.onabort    = () => reject(tx.error ?? new Error('Transação abortada.'));
    });

    return lista;
  },

  /**
   * Salva (cria ou edita) uma escala no Supabase via RPC salvar_escala e
   * espelha localmente. Offline: grava local com pendenteSync=true (ID
   * NEGATIVO se for nova). Ao ganhar o ID definitivo, as alocações que
   * já existiam para o ID temporário são movidas e reenviadas.
   * @param {Object} escala
   * @param {string} path
   * @returns {Promise<{ ok: boolean, escala: Object, recusado?: boolean, erro?: string }>}
   *          recusado = o servidor disse não; a escala do aparelho não muda.
   */
  async salvarRemoto(escala, path) {
    const idTemp = escala.id ?? _novoIdTemporario();
    const base   = { ...escala, id: idTemp };

    const offline = async () => {
      await this.salvar({ ...base, path, pendenteSync: true });
      return { ok: false, escala: await this.buscarPorId(idTemp) };
    };

    if (!path) return offline();

    try {
      const { data, error } = await supabase.rpc('salvar_escala', {
        escala_id_input:   base.remotoId ?? null,
        tipo_input:        base.tipo ?? 'culto',
        tipo_culto_input:  base.tipoCulto ?? null,
        titulo_input:      base.titulo ?? '',
        data_iso_input:    base.dataISO,
        hora_inicio_input: base.horaInicio ?? '',
        musica_ids_input:  base.musicaIds ?? [],
        observacoes_input: base.observacoes ?? '',
        path_input:        path,
      });

      if (error) throw error;
      const linha = _unico(data);
      if (!linha?.id) throw new Error('Resposta vazia do servidor.');

      const idFinal = Number(linha.id);
      await this.salvar({
        ...base,
        id:           idFinal,
        remotoId:     idFinal,
        pendenteSync: false,
        path,
      });

      if (idTemp !== idFinal) {
        // Lê as alocações ANTES de apagar o registro temporário (remover()
        // apaga também as filhas) e as reenvia já com o ID definitivo.
        const filhas = await listarViaCursor('alocacoes', 'por_escala', IDBKeyRange.only(idTemp));
        await this.remover(idTemp);
        for (const a of filhas) {
          await alocacoes.salvarRemoto({ ...a, escalaId: idFinal }, idFinal);
        }
      }

      return { ok: true, escala: await this.buscarPorId(idFinal) };

    } catch (e) {
      const erro = _motivoRecusa(e);
      if (erro) return { ok: false, recusado: true, erro, escala: base };
      console.warn('[DB 7° Tom] Sem conexão — escala salva só localmente, será sincronizada depois:', e.message);
      return offline();
    }
  },

  /** Reenvia escalas pendentes e, em seguida, as alocações pendentes. */
  async sincronizarPendentes(path) {
    if (!path) return;
    const todas     = await listarViaCursor('escalas');
    const pendentes = todas.filter(e => e.pendenteSync);
    for (const escala of pendentes) {
      const r = await this.salvarRemoto(escala, path);
      if (r.recusado) {
        // Desiste do envio: a próxima leitura traz a versão que vale para todos.
        if (escala.remotoId == null) await this.remover(escala.id);
        else await this.salvar({ ...escala, pendenteSync: false });
        _avisarRecusa(`A mudança na escala de ${escala.dataISO.split('-').reverse().join('/')}`, r.erro);
      }
    }
    await alocacoes.sincronizarPendentes();
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: ALOCAÇÕES (N:N usuário ↔ escala)
   Regra Sexta↔Sábado: quem está escalado no Culto de Sábado já está
   no Ensaio Oficial (Sexta) da mesma semana. A herança é calculada na
   leitura (nada é duplicado no banco) e marcada com `herdada: true` e
   `escalaOrigemId` (a escala de sábado). Alocação própria na Sexta
   sempre prevalece sobre a herdada.
═══════════════════════════════════════════════════════════════════ */

/** Soma `dias` a uma data ISO (AAAA-MM-DD) sem depender de fuso horário. */
function _somarDiasISO(iso, dias) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/** Dias entre o ensaio oficial e o culto principal, pela agenda da igreja (padrão 1). */
async function _diasEnsaioAteCulto() {
  const ag = (await config.get('agendaIgreja').catch(() => null)) ?? [];
  const ensaio = ag.find?.(d => d.tipoCulto === 'ensaio-sexta');
  const culto  = ag.find?.(d => d.tipoCulto === 'sabado-manha');
  if (!ensaio || !culto) return 1;
  return ((Number(culto.diaSemana) - Number(ensaio.diaSemana) + 7) % 7) || 7;
}

async function _acharEscalaDoDia(iso, tipoCulto) {
  const doDia = await escalas.listarPorPeriodo(iso, iso);
  return doDia.find(e => e.tipoCulto === tipoCulto) ?? null;
}

const alocacoes = {
  salvar(alocacao) {
    // Campos calculados nunca são gravados.
    const { herdada, escalaOrigemId, ...limpa } = alocacao;
    return executar('alocacoes', 'readwrite', (tx) =>
      tx.objectStore('alocacoes').put({
        instrumento: '', observacoes: '', pendenteSync: false,
        ...limpa,
        criadoEm: limpa.criadoEm || new Date().toISOString(),
      })
    );
  },
  async buscarPorEscala(escalaId) {
    const proprias = await listarViaCursor('alocacoes', 'por_escala', IDBKeyRange.only(escalaId));

    const escala = await escalas.buscarPorId(escalaId);
    if (escala?.tipoCulto !== 'ensaio-sexta') return proprias;

    const sabado = await _acharEscalaDoDia(_somarDiasISO(escala.dataISO, await _diasEnsaioAteCulto()), 'sabado-manha');
    if (!sabado) return proprias;

    const doSabado  = await listarViaCursor('alocacoes', 'por_escala', IDBKeyRange.only(sabado.id));
    const jaNaSexta = new Set(proprias.map(a => a.cpf));
    const herdadas  = doSabado
      .filter(a => !jaNaSexta.has(a.cpf))
      .map(a => ({ ...a, escalaId, herdada: true, escalaOrigemId: sabado.id }));

    return [...proprias, ...herdadas];
  },
  async buscarPorUsuario(cpf) {
    const proprias = await listarViaCursor('alocacoes', 'por_usuario', IDBKeyRange.only(cpf));
    const herdadas = [];

    for (const aloc of proprias) {
      const escala = await escalas.buscarPorId(aloc.escalaId);
      if (escala?.tipoCulto !== 'sabado-manha') continue;

      const sexta = await _acharEscalaDoDia(_somarDiasISO(escala.dataISO, -(await _diasEnsaioAteCulto())), 'ensaio-sexta');
      if (!sexta) continue;
      if (proprias.some(p => p.escalaId === sexta.id)) continue;

      herdadas.push({ ...aloc, escalaId: sexta.id, herdada: true, escalaOrigemId: escala.id });
    }

    return [...proprias, ...herdadas];
  },
  remover(escalaId, cpf) {
    return executar('alocacoes', 'readwrite', (tx) =>
      tx.objectStore('alocacoes').delete([escalaId, cpf])
    );
  },

  /**
   * Salva uma alocação no Supabase (salvar_alocacao) e espelha local.
   * Sem remotoId da escala (escala ainda não sincronizada) ou sem rede,
   * grava local com pendenteSync=true; é reenviada em sincronizarPendentes.
   * @param {{escalaId:number, cpf:string, instrumento?:string, observacoes?:string}} alocacao
   * @param {number} escalaRemotoId
   * @returns {Promise<{ok: boolean}>}
   */
  async salvarRemoto(alocacao, escalaRemotoId) {
    if (!escalaRemotoId) {
      await this.salvar({ ...alocacao, pendenteSync: true });
      return { ok: false };
    }
    await _esquecerRemocao(_chaveRemocao('alocacao', Number(escalaRemotoId), alocacao.cpf));
    try {
      const { error } = await supabase.rpc('salvar_alocacao', {
        escala_id_input:    escalaRemotoId,
        usuario_cpf_input:  alocacao.cpf,
        instrumento_input:  alocacao.instrumento ?? '',
        observacoes_input:  alocacao.observacoes ?? '',
      });
      if (error) throw error;
      await this.salvar({ ...alocacao, pendenteSync: false });
      return { ok: true };
    } catch (e) {
      const erro = _motivoRecusa(e);
      if (erro) return { ok: false, recusado: true, erro };
      console.warn('[DB 7° Tom] Sem conexão — alocação salva só localmente:', e.message);
      await this.salvar({ ...alocacao, pendenteSync: true });
      return { ok: false };
    }
  },

  /**
   * Remove uma alocação no Supabase (remover_alocacao) e local.
   * @param {number} escalaId         — id local
   * @param {string} cpf
   * @param {number} [escalaRemotoId] — id remoto, se sincronizado
   * @returns {Promise<{ok: boolean}>}
   */
  async removerRemoto(escalaId, cpf, escalaRemotoId) {
    const r = escalaRemotoId
      ? await _removerOuEnfileirar({ tipo: 'alocacao', id: Number(escalaRemotoId), cpf })
      : { ok: true };                          // a escala ainda nem foi ao servidor
    if (!r.recusado) await this.remover(escalaId, cpf);
    return r;
  },

  /** Reenvia alocações gravadas offline cuja escala já tem ID no servidor. */
  async sincronizarPendentes() {
    const todas = await listarViaCursor('alocacoes');
    for (const a of todas.filter(x => x.pendenteSync)) {
      const escala = await escalas.buscarPorId(a.escalaId);
      if (!escala?.remotoId) continue;
      const r = await this.salvarRemoto(a, escala.remotoId);
      if (r.recusado) {
        await this.remover(a.escalaId, a.cpf);
        _avisarRecusa('A entrada de uma pessoa na escala', r.erro);
      }
    }
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: EVENTOS (ensaios extras / eventos especiais)
═══════════════════════════════════════════════════════════════════ */

/** Apaga (dentro de uma transação já aberta) todas as respostas de um evento. */
function _apagarRespostasDoEvento(storeResp, eventoId) {
  storeResp.index('por_evento').openCursor(IDBKeyRange.only(eventoId)).onsuccess = (ev) => {
    const c = ev.target.result;
    if (!c) return;
    c.delete();
    c.continue();
  };
}

const eventos = {
  salvar(evento) {
    const agora = new Date().toISOString();
    return executar('eventos', 'readwrite', (tx) =>
      tx.objectStore('eventos').put({
        local: '', descricao: '', aberto: true,
        pendenteSync: false, remotoId: null,
        ...evento,
        criadoEm: evento.criadoEm || agora,
      })
    );
  },
  buscarPorId(id) {
    return executar('eventos', 'readonly', (tx) =>
      tx.objectStore('eventos').get(id)
    );
  },
  listarFuturos() {
    const hoje = _hojeLocal();
    return listarViaCursor('eventos', 'por_data', IDBKeyRange.lowerBound(hoje));
  },
  /** Remove o evento e as respostas dele (somente local). */
  async remover(id) {
    await executar(['eventos', 'respostas'], 'readwrite', (tx) => {
      tx.objectStore('eventos').delete(id);
      _apagarRespostasDoEvento(tx.objectStore('respostas'), id);
      return true;
    });
  },

  /**
   * Baixa eventos (com respostas embutidas) do Supabase e espelha em
   * `eventos` + `respostas`. Preserva pendências locais, respeita a
   * retenção e remove o que foi excluído em outro aparelho.
   * @param {string} path
   * @returns {Promise<Array|null>}
   */
  async sincronizarDeRemoto(path) {
    if (!path) return null;

    let data, error;
    try {
      ({ data, error } = await supabase.rpc('listar_eventos_por_path', {
        path_usuario: path,
      }));
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — usando cache local de eventos.', e.message);
      return null;
    }

    if (error) {
      console.warn('[DB 7° Tom] Erro ao buscar eventos do Supabase:', error.message);
      return null;
    }

    const naFila     = await _remocoesNaFila();
    const lista      = data ?? [];
    const limite     = _dataLimite(DIAS_RETENCAO);
    const idsRemotos = new Set(lista.map(r => Number(r.id)));
    const db         = await abrirConexao();

    await new Promise((resolve, reject) => {
      const tx = db.transaction(['eventos', 'respostas'], 'readwrite');
      const sE = tx.objectStore('eventos');
      const sR = tx.objectStore('respostas');

      // Lista vazia também vale: era a última e foi excluída no servidor.
      if (Array.isArray(data)) {
        sE.openCursor().onsuccess = (ev) => {
          const c = ev.target.result;
          if (!c) return;
          const l = c.value;
          if (l.remotoId != null && !l.pendenteSync && !idsRemotos.has(Number(l.remotoId))) {
            _apagarRespostasDoEvento(sR, l.id);
            c.delete();
          }
          c.continue();
        };
      }

      lista.forEach(remoto => {
        if ((remoto.data_iso ?? '') < limite) return;     // fora da retenção local
        const idNum         = Number(remoto.id);
        const respsRemotas  = (remoto.respostas ?? []).filter(r => !naFila.has(_chaveRemocao('resposta', idNum, r.cpf)));
        const cpfsRemotos   = new Set(respsRemotas.map(r => r.cpf));

        sE.get(idNum).onsuccess = (ev) => {
          const local = ev.target.result;
          if (local?.pendenteSync) return;

          sE.put({
            id:           idNum,
            remotoId:     idNum,
            tipo:         remoto.tipo,
            titulo:       remoto.titulo,
            dataISO:      remoto.data_iso,
            horaInicio:   remoto.hora_inicio ?? '',
            local:        remoto.local ?? '',
            descricao:    remoto.descricao ?? '',
            criadorCPF:   remoto.criador_cpf,
            aberto:       remoto.aberto && !naFila.has(_chaveRemocao('encerrar', idNum)),
            path:         remoto.path,
            pendenteSync: false,
            criadoEm:     remoto.criado_em,
          });

          respsRemotas.forEach(r => {
            sR.get([idNum, r.cpf]).onsuccess = (evR) => {
              if (evR.target.result?.pendenteSync) return; // resposta offline ainda não enviada
              sR.put({
                eventoId:     idNum,
                cpf:          r.cpf,
                status:       r.status,
                mensagem:     r.mensagem ?? '',
                pendenteSync: false,
              });
            };
          });

          sR.index('por_evento').openCursor(IDBKeyRange.only(idNum)).onsuccess = (evC) => {
            const c = evC.target.result;
            if (!c) return;
            if (!c.value.pendenteSync && !cpfsRemotos.has(c.value.cpf)) c.delete();
            c.continue();
          };
        };
      });

      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
      tx.onabort    = () => reject(tx.error ?? new Error('Transação abortada.'));
    });

    return lista;
  },

  /**
   * Cria um evento no Supabase (salvar_evento) e espelha localmente.
   * Eventos não são editados depois de criados (só encerrados). Respostas
   * dadas enquanto o evento ainda tinha ID temporário são movidas e
   * reenviadas com o ID definitivo.
   * @param {Object} evento
   * @param {string} path
   * @returns {Promise<{ ok: boolean, evento: Object, recusado?: boolean, erro?: string }>}
   *          recusado = o servidor disse não; nada foi gravado no aparelho.
   */
  async salvarRemoto(evento, path) {
    const idTemp = evento.id ?? _novoIdTemporario();
    const base   = { ...evento, id: idTemp };

    const offline = async () => {
      await this.salvar({ ...base, path, pendenteSync: true });
      return { ok: false, evento: await this.buscarPorId(idTemp) };
    };

    if (!path) return offline();

    try {
      const { data, error } = await supabase.rpc('salvar_evento', {
        tipo_input:        base.tipo,
        titulo_input:      base.titulo,
        data_iso_input:    base.dataISO,
        hora_inicio_input: base.horaInicio ?? '',
        local_input:       base.local ?? '',
        descricao_input:   base.descricao ?? '',
        criador_cpf_input: base.criadorCPF ?? null,
        path_input:        path,
      });

      if (error) throw error;
      const linha = _unico(data);
      if (!linha?.id) throw new Error('Resposta vazia do servidor.');

      const idFinal = Number(linha.id);
      await this.salvar({ ...base, id: idFinal, remotoId: idFinal, pendenteSync: false, path });
      if (base.aberto === false) await _removerOuEnfileirar({ tipo: 'encerrar', id: idFinal });

      if (idTemp !== idFinal) {
        const filhas = await listarViaCursor('respostas', 'por_evento', IDBKeyRange.only(idTemp));
        await this.remover(idTemp);
        for (const r of filhas) {
          await respostas.salvarRemoto({ ...r, eventoId: idFinal }, idFinal);
        }
      }

      return { ok: true, evento: await this.buscarPorId(idFinal) };

    } catch (e) {
      const erro = _motivoRecusa(e);
      if (erro) return { ok: false, recusado: true, erro, evento: base };
      console.warn('[DB 7° Tom] Sem conexão — evento salvo só localmente:', e.message);
      return offline();
    }
  },

  /**
   * Encerra as inscrições de um evento (aberto=false) no Supabase e
   * localmente.
   * @param {Object} evento — precisa ter id local e remotoId (se sincronizado)
   * @returns {Promise<{ok: boolean}>}
   */
  async encerrarRemoto(evento) {
    if (!evento.remotoId) {                    // ainda não enviado: salvarRemoto encerra ao enviar
      await this.salvar({ ...evento, aberto: false });
      return { ok: false };
    }
    const r = await _removerOuEnfileirar({ tipo: 'encerrar', id: Number(evento.remotoId) });
    if (!r.recusado) await this.salvar({ ...evento, aberto: false });
    return r;
  },

  /** Reenvia eventos pendentes e, em seguida, as respostas pendentes. */
  async sincronizarPendentes(path) {
    if (!path) return;
    const todos     = await listarViaCursor('eventos');
    const pendentes = todos.filter(e => e.pendenteSync);
    for (const evento of pendentes) {
      const r = await this.salvarRemoto(evento, path);
      if (r.recusado) {
        await this.remover(evento.id);
        _avisarRecusa(`A criação de "${evento.titulo}"`, r.erro);
      }
    }
    await respostas.sincronizarPendentes();
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: RESPOSTAS (confirmações voluntárias)
═══════════════════════════════════════════════════════════════════ */
const respostas = {
  salvar(resposta) {
    return executar('respostas', 'readwrite', (tx) =>
      tx.objectStore('respostas').put({
        mensagem: '', pendenteSync: false,
        ...resposta,
        criadoEm: resposta.criadoEm || new Date().toISOString(),
      })
    );
  },
  buscarPorEvento(eventoId) {
    return listarViaCursor('respostas', 'por_evento', IDBKeyRange.only(eventoId));
  },
  buscarPorUsuario(cpf) {
    return listarViaCursor('respostas', 'por_usuario', IDBKeyRange.only(cpf));
  },
  remover(eventoId, cpf) {
    return executar('respostas', 'readwrite', (tx) =>
      tx.objectStore('respostas').delete([eventoId, cpf])
    );
  },

  /**
   * Salva uma resposta (RSVP) no Supabase e espelha local. Sem o remotoId
   * do evento ou sem rede, fica local com pendenteSync=true e é reenviada
   * depois.
   * @param {{eventoId:number, cpf:string, status:string, mensagem?:string}} resposta
   * @param {number} eventoRemotoId
   * @returns {Promise<{ok: boolean}>}
   */
  async salvarRemoto(resposta, eventoRemotoId) {
    if (!eventoRemotoId) {
      await this.salvar({ ...resposta, pendenteSync: true });
      return { ok: false };
    }
    await _esquecerRemocao(_chaveRemocao('resposta', Number(eventoRemotoId), resposta.cpf));
    try {
      const { error } = await supabase.rpc('salvar_resposta', {
        evento_id_input:   eventoRemotoId,
        usuario_cpf_input: resposta.cpf,
        status_input:      resposta.status,
        mensagem_input:    resposta.mensagem ?? '',
      });
      if (error) throw error;
      await this.salvar({ ...resposta, pendenteSync: false });
      return { ok: true };
    } catch (e) {
      const erro = _motivoRecusa(e);
      if (erro) return { ok: false, recusado: true, erro };
      console.warn('[DB 7° Tom] Sem conexão — resposta salva só localmente:', e.message);
      await this.salvar({ ...resposta, pendenteSync: true });
      return { ok: false };
    }
  },

  /**
   * Remove uma resposta no Supabase e localmente.
   * @param {number} eventoId
   * @param {string} cpf
   * @param {number} [eventoRemotoId]
   * @returns {Promise<{ok: boolean}>}
   */
  async removerRemoto(eventoId, cpf, eventoRemotoId) {
    const r = eventoRemotoId
      ? await _removerOuEnfileirar({ tipo: 'resposta', id: Number(eventoRemotoId), cpf })
      : { ok: true };
    if (!r.recusado) await this.remover(eventoId, cpf);
    return r;
  },

  /** Reenvia respostas gravadas offline cujo evento já tem ID no servidor. */
  async sincronizarPendentes() {
    const todas = await listarViaCursor('respostas');
    for (const r of todas.filter(x => x.pendenteSync)) {
      const evento = await eventos.buscarPorId(r.eventoId);
      if (!evento?.remotoId) continue;
      const envio = await this.salvarRemoto(r, evento.remotoId);
      if (envio.recusado) {
        await this.remover(r.eventoId, r.cpf);
        _avisarRecusa(`Sua resposta para "${evento.titulo}"`, envio.erro);
      }
    }
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: CONFIG (chave-valor para preferências locais)
═══════════════════════════════════════════════════════════════════ */
const config = {
  async get(chave) {
    const r = await executar('config', 'readonly', (tx) =>
      tx.objectStore('config').get(chave)
    );
    return r?.valor ?? null;
  },
  set(chave, valor) {
    return executar('config', 'readwrite', (tx) =>
      tx.objectStore('config').put({
        chave, valor, atualizadoEm: new Date().toISOString(),
      })
    );
  },
  remover(chave) {
    return executar('config', 'readwrite', (tx) =>
      tx.objectStore('config').delete(chave)
    );
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ SINCRONIZAÇÃO COMPLETA
   1. Envia tudo o que foi feito sem internet (músicas, escalas com
      alocações, eventos com respostas).
   2. Baixa o retrato atual do servidor (equipe, músicas, escalas,
      eventos) para o aparelho, para abrir tudo offline no culto.
   Chamada no login, ao abrir o app, quando a internet volta e quando
   o app volta para a tela. Nunca lança erro: sem rede, devolve false.
═══════════════════════════════════════════════════════════════════ */
let _sincronizando = null;

function sincronizarTudo(path) {
  if (!path) return Promise.resolve(false);
  if (_sincronizando) return _sincronizando;
  _sincronizando = (async () => {
    const passo = async (nome, fn) => {
      try { await fn(); } catch (e) { console.warn(`[DB 7° Tom] Sincronização (${nome}) falhou:`, e?.message ?? e); }
    };
    await passo('remoções pendentes', () => _enviarRemocoes());
    await passo('músicas pendentes',  () => musicas.sincronizarPendentes(path));
    await passo('escalas pendentes',  () => escalas.sincronizarPendentes(path));
    await passo('eventos pendentes',  () => eventos.sincronizarPendentes(path));
    // Um pedido só ao servidor atende todos; aqui cada parte vai para a sua store.
    await Promise.all([
      (async () => {
        await passo('músicas',          () => musicas.sincronizarDeRemoto(path));
        await passo('escalas',          () => escalas.sincronizarDeRemoto(path));
      })(),
      passo('eventos',            () => eventos.sincronizarDeRemoto(path)),
      passo('indisponíveis',      () => indisponiveis.sincronizarDeRemoto()),
      passo('mudanças da banda',  () => alteracoesBanda.sincronizarDeRemoto()),
      passo('agenda da igreja',   () => agendaIgreja.sincronizarDeRemoto()),
    ]);
    // A equipe fica por último: equipe guardada = o aparelho já recebeu tudo (ver temDadosLocais).
    let baixou = false;
    await passo('equipe', async () => { baixou = !!(await usuarios.sincronizarDeRemoto(path)); });
    return baixou;
  })().finally(() => { _sincronizando = null; });
  return _sincronizando;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ INDISPONIBILIDADE (datas em que o músico não pode tocar)
   Guardada em config('indisponiveis') para consulta offline.
═══════════════════════════════════════════════════════════════════ */
const indisponiveis = {
  async listar() {
    return (await config.get('indisponiveis')) ?? [];
  },
  async sincronizarDeRemoto() {
    const { data, error } = await listarIndisponiveis();
    if (error) return null;
    await config.set('indisponiveis', data);
    return data;
  },
  /** Precisa de internet. @returns {{ok:boolean, erro?:string}} */
  async definir(cpf, dataISO, indisponivel, motivo = '') {
    let r;
    try { r = await definirIndisponibilidade(dataISO, indisponivel, motivo); }
    catch { return { ok: false, erro: 'Sem conexão. Tente de novo com internet.' }; }
    if (r.error) {
      const msg = r.error.message ?? '';
      return { ok: false, erro: /^[A-ZÀ-Ú].*\.$/.test(msg) ? msg : 'Sem conexão. Tente de novo com internet.' };
    }
    const lista = (await this.listar()).filter(i => !(i.cpf === cpf && i.dataISO === dataISO));
    if (indisponivel) lista.push({ cpf, dataISO, motivo });
    lista.sort((a, b) => a.dataISO.localeCompare(b.dataISO));
    await config.set('indisponiveis', lista);
    return { ok: true };
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ MUDANÇAS DO LÍDER DE BANDA (aviso ao Diretor/Associado)
   Lista em config('alteracoesBanda'); a última vista em config('alteracoesBandaVistas').
═══════════════════════════════════════════════════════════════════ */
const alteracoesBanda = {
  async listar() {
    return (await config.get('alteracoesBanda')) ?? [];
  },
  async sincronizarDeRemoto() {
    const { data, error } = await listarAlteracoesBanda();
    if (error) return null;
    await config.set('alteracoesBanda', data);
    return data;
  },
  /** Mudanças ainda não vistas, da mais nova para a mais antiga. */
  async naoVistas() {
    const ultima = Number((await config.get('alteracoesBandaVistas')) ?? 0);
    return (await this.listar()).filter(a => Number(a.id) > ultima);
  },
  async marcarVistas() {
    const lista = await this.listar();
    const maior = lista.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0);
    await config.set('alteracoesBandaVistas', maior);
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ AGENDA DE CULTOS DA IGREJA
   Guardada em config('agendaIgreja'); agenda.js lê com carregarAgenda().
═══════════════════════════════════════════════════════════════════ */
const agendaIgreja = {
  async obter() {
    return config.get('agendaIgreja');
  },
  async sincronizarDeRemoto() {
    const { data, error } = await obterAgendaIgreja();
    if (error || !data) return null;
    await config.set('agendaIgreja', data);
    return data;
  },
  /** Precisa de internet. @returns {{ok:boolean, erro?:string}} */
  async salvar(cultos) {
    let r;
    try { r = await salvarAgendaIgreja(cultos); }
    catch { return { ok: false, erro: 'Sem conexão. Tente de novo com internet.' }; }
    if (r.error) {
      const msg = r.error.message ?? '';
      return { ok: false, erro: /^[A-ZÀ-Ú].*\.$/.test(msg) ? msg : 'Não foi possível salvar. Verifique a internet.' };
    }
    await config.set('agendaIgreja', r.data ?? cultos);
    return { ok: true };
  },
};

/** Tom de uma música numa escala (precisa de internet; espelha local). */
async function definirTomNaEscala(escala, musicaId, tom) {
  if (!escala?.remotoId) return { ok: false, erro: 'Salve a escala com internet antes de mudar o tom.' };
  let r;
  try { r = await definirTomEscala(escala.remotoId, musicaId, tom); }
  catch { return { ok: false, erro: 'Sem conexão. Tente de novo com internet.' }; }
  if (r.error) return { ok: false, erro: 'Não foi possível salvar o tom. Verifique a internet.' };
  const tons = { ...(escala.tons ?? {}) };
  if (tom) tons[musicaId] = tom; else delete tons[musicaId];
  await escalas.salvar({ ...escala, tons });
  return { ok: true, tons };
}

/**
 * Garante que os dados do aparelho são de quem está logado; se forem de
 * outra conta, apaga tudo antes de qualquer tela ler.
 * @param {string} uid
 * @param {boolean} mesmaPessoa  dados sem dono anotado (versões antigas) são desta pessoa?
 */
async function prepararDono(uid, mesmaPessoa) {
  if (!uid) return;
  const dono = await config.get('dono');
  if (dono === uid) return;
  if (dono || !mesmaPessoa) await apagarDadosLocais();
  await config.set('dono', uid);
}

/** O aparelho já tem os dados da equipe para abrir sem internet? */
async function temDadosLocais() {
  return (await usuarios.listarTodos()).length > 0;
}

/** Apaga todos os dados do aparelho (ao sair da conta). */
async function apagarDadosLocais() {
  const db = await abrirConexao();
  const nomes = SCHEMA.map(s => s.nome);
  await new Promise((resolve, reject) => {
    const tx = db.transaction(nomes, 'readwrite');
    nomes.forEach(n => tx.objectStore(n).clear());
    tx.oncomplete = () => resolve();
    tx.onerror    = () => reject(tx.error);
    tx.onabort    = () => reject(tx.error ?? new Error('Transação abortada.'));
  });
}

/* ═══════════════════════════════════════════════════════════════════
   ■ EXPORTAÇÃO PÚBLICA
═══════════════════════════════════════════════════════════════════ */
export const DB = {
  abrirConexao,
  limparDadosAntigos,
  sincronizarTudo,
  apagarDadosLocais,
  prepararDono,
  temDadosLocais,
  indisponiveis,
  alteracoesBanda,
  agendaIgreja,
  definirTomNaEscala,
  usuarios,
  musicas,
  escalas,
  alocacoes,
  eventos,
  respostas,
  config,
};
