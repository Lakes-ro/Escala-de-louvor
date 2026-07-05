/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — db.js
 *  Camada de abstração do IndexedDB (Offline-First)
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
 *  SINCRONIZAÇÃO (musicas):
 *    A tabela `musicas` do Supabase (via RPC listar_musicas_por_path /
 *    salvar_musica) é a FONTE DE VERDADE, compartilhada entre todos os
 *    dispositivos do mesmo path. O IndexedDB local funciona como cache
 *    offline: espelha o que veio do servidor e guarda localmente (com
 *    a flag pendenteSync=true) qualquer gravação feita sem internet,
 *    para reenviar automaticamente na próxima vez que o app abrir com
 *    conexão disponível.
 *
 *  CORREÇÃO (bug "DataError: Failed to execute 'only' on 'IDBKeyRange'"):
 *    `usuarios.listarTodos()` usava IDBKeyRange.only(true) sobre o
 *    índice 'por_ativo', cujo campo (`ativo`) é um booleano. O
 *    IndexedDB NÃO aceita boolean como chave válida em um KeyRange
 *    (apenas string, number, Date e Array são chaves válidas), então
 *    a chamada lançava DataError sempre que um gestor (root/diretor/
 *    associado) abria uma escala — tela-escala.js chama esse método
 *    para listar membros disponíveis para alocação.
 *    A correção varre a store inteira via cursor (sem KeyRange) e
 *    filtra `ativo !== false` em JavaScript. Isso também é retro-
 *    compatível com registros já gravados como `ativo: true/false`
 *    (booleano), sem precisar de migração de versão do banco.
 *
 *  API exportada (todas as funções retornam Promises):
 *    DB.abrirConexao()
 *    DB.limparDadosAntigos()
 *    DB.usuarios.{buscarPorCPF, salvar, listarTodos, listarPorPapel, remover}
 *    DB.musicas.{buscarPorId, salvar, listarTodas, buscarPorTitulo, remover,
 *                sincronizarDeRemoto, salvarRemoto, sincronizarPendentes}
 *    DB.escalas.{buscarPorId, salvar, listarPorPeriodo, listarFuturas, remover}
 *    DB.alocacoes.{salvar, buscarPorEscala, buscarPorUsuario, remover}
 *    DB.eventos.{salvar, buscarPorId, listarFuturos, remover}
 *    DB.respostas.{salvar, buscarPorEvento, buscarPorUsuario, remover}
 *    DB.config.{get, set, remover}
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { supabase } from './db-supabase.js';

/* ═══════════════════════════════════════════════════════════════════
   ■ CONFIGURAÇÃO DO BANCO
═══════════════════════════════════════════════════════════════════ */
const NOME_BANCO   = '7tom-db';
const VERSAO_BANCO = 1;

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
function abrirConexao() {
  if (_db) return Promise.resolve(_db);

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
   ■ UTILITÁRIO: WRAPPER DE TRANSAÇÃO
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

/* ═══════════════════════════════════════════════════════════════════
   ■ GARBAGE COLLECTOR LOCAL
   Remove escalas e eventos com mais de 2 dias para liberar espaço.
   Chamada silenciosa — erros são logados mas nunca propagados.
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
    const range  = IDBKeyRange.upperBound(limite, true); // exclusive
    const req    = indice.openCursor(range);
    let removidos = 0;
    req.onsuccess = (ev) => {
      const cursor = ev.target.result;
      if (cursor) { cursor.delete(); removidos++; cursor.continue(); }
      else resolve(removidos);
    };
    req.onerror = () => reject(req.error);
  });
}

async function limparDadosAntigos() {
  const limite = _dataLimite(2);
  try {
    const [escalasRemovidas, eventosRemovidos] = await Promise.all([
      _limparStore('escalas', 'por_data', limite),
      _limparStore('eventos', 'por_data', limite),
    ]);
    const total = escalasRemovidas + eventosRemovidos;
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
   *
   * CORREÇÃO: antes usava `IDBKeyRange.only(true)` sobre o índice
   * 'por_ativo'. O IndexedDB não aceita valores booleanos como chave
   * de KeyRange (DataError). Agora varremos a store inteira via
   * cursor (sem range) e filtramos em JavaScript — funciona tanto
   * para registros com `ativo` booleano quanto numérico, sem exigir
   * migração de versão do banco.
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
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: MÚSICAS
═══════════════════════════════════════════════════════════════════ */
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
        autor: '', tom: '', cifra: '', urlPartitura: '', tags: [],
        pendenteSync: false, remotoId: null,
        ...musica,
        atualizadoEm: agora,
        criadoEm: musica.criadoEm || agora,
      })
    );
  },
  async listarTodas() {
    const todas = await listarViaCursor('musicas');
    return todas.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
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

  /* ── SINCRONIZAÇÃO COM SUPABASE (fonte de verdade por path) ────
     Corrige o bug de "armazenamento ilhado": antes disso, o
     IndexedDB local era a ÚNICA fonte de dados, então cada
     aparelho via só as músicas que ele mesmo tinha criado.
     Agora, sempre que a tela de músicas abre (com internet), o app
     baixa a lista atual do Supabase e sobrescreve o cache local. */

  /**
   * Busca a lista de músicas do path no Supabase e espelha no
   * IndexedDB local (cache offline). Se não houver rede, retorna
   * null e quem chamou deve usar listarTodas() (cache existente).
   * @param {string} path — ex: 'brasil.rj.rio_das_ostras'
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

    const db = await abrirConexao();
    await new Promise((resolve, reject) => {
      const tx    = db.transaction('musicas', 'readwrite');
      const store = tx.objectStore('musicas');

      (data ?? []).forEach(remota => {
        store.put({
          id:           Number(remota.id),
          titulo:       remota.titulo,
          autor:        remota.autor ?? '',
          tom:          remota.tom ?? '',
          cifra:        remota.cifra ?? '',
          urlPartitura: remota.url_partitura ?? '',
          tags:         remota.tags ?? [],
          path:         remota.path,
          remotoId:     Number(remota.id),
          pendenteSync: false,
          criadoEm:     remota.criado_em,
          atualizadoEm: remota.atualizado_em,
        });
      });

      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
    });

    return data ?? [];
  },

  /**
   * Salva uma música no Supabase (criação ou edição) e espelha o
   * resultado no IndexedDB. Sem internet, salva só localmente com
   * pendenteSync=true para reenviar depois.
   * @param {Object} musica — dados do formulário (pode ter remotoId se for edição)
   * @param {string} path
   * @returns {Promise<{ ok: boolean, musica: Object }>}
   */
  async salvarRemoto(musica, path) {
    if (!path) {
      const salvaLocal = await this.salvar(musica);
      return { ok: false, musica: salvaLocal };
    }

    try {
      const { data, error } = await supabase.rpc('salvar_musica', {
        titulo_input:        musica.titulo,
        path_input:          path,
        musica_id_input:     musica.remotoId ?? null,
        autor_input:         musica.autor ?? '',
        tom_input:           musica.tom ?? '',
        cifra_input:         musica.cifra ?? '',
        url_partitura_input: musica.urlPartitura ?? '',
        tags_input:          musica.tags ?? [],
      });

      if (error) throw error;

      const salva = {
        ...musica,
        id:           Number(data.id),
        remotoId:     Number(data.id),
        pendenteSync: false,
        path:         data.path,
        atualizadoEm: data.atualizado_em,
        criadoEm:     data.criado_em,
      };
      await this.salvar(salva);
      return { ok: true, musica: salva };

    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — música salva só localmente, será sincronizada depois:', e.message);
      const salvaLocal = await this.salvar({ ...musica, path, pendenteSync: true });
      return { ok: false, musica: salvaLocal };
    }
  },

  /**
   * Reenvia ao Supabase todas as músicas locais marcadas como
   * pendentes (criadas/editadas offline). Chamado automaticamente
   * ao reabrir a tela de músicas com conexão disponível.
   * @param {string} path
   */
  async sincronizarPendentes(path) {
    if (!path) return;
    const todas     = await this.listarTodas();
    const pendentes = todas.filter(m => m.pendenteSync);
    for (const musica of pendentes) {
      await this.salvarRemoto(musica, path);
    }
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: ESCALAS
═══════════════════════════════════════════════════════════════════ */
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
        ...escala,
        atualizadoEm: agora,
        criadoEm: escala.criadoEm || agora,
      })
    );
  },
  listarPorPeriodo(dataInicio, dataFim) {
    return listarViaCursor('escalas', 'por_data',
      IDBKeyRange.bound(dataInicio, dataFim + '\uffff'));
  },
  listarFuturas() {
    const hoje = new Date().toISOString().slice(0, 10);
    return listarViaCursor('escalas', 'por_data', IDBKeyRange.lowerBound(hoje));
  },
  remover(id) {
    return executar('escalas', 'readwrite', (tx) =>
      tx.objectStore('escalas').delete(id)
    );
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: ALOCAÇÕES (N:N usuário ↔ escala)
═══════════════════════════════════════════════════════════════════ */
const alocacoes = {
  salvar(alocacao) {
    return executar('alocacoes', 'readwrite', (tx) =>
      tx.objectStore('alocacoes').put({
        instrumento: '', observacoes: '',
        ...alocacao,
        criadoEm: alocacao.criadoEm || new Date().toISOString(),
      })
    );
  },
  buscarPorEscala(escalaId) {
    return listarViaCursor('alocacoes', 'por_escala', IDBKeyRange.only(escalaId));
  },
  buscarPorUsuario(cpf) {
    return listarViaCursor('alocacoes', 'por_usuario', IDBKeyRange.only(cpf));
  },
  remover(escalaId, cpf) {
    return executar('alocacoes', 'readwrite', (tx) =>
      tx.objectStore('alocacoes').delete([escalaId, cpf])
    );
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: EVENTOS (ensaios extras / eventos especiais)
═══════════════════════════════════════════════════════════════════ */
const eventos = {
  salvar(evento) {
    const agora = new Date().toISOString();
    return executar('eventos', 'readwrite', (tx) =>
      tx.objectStore('eventos').put({
        local: '', descricao: '', aberto: true,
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
    const hoje = new Date().toISOString().slice(0, 10);
    return listarViaCursor('eventos', 'por_data', IDBKeyRange.lowerBound(hoje));
  },
  remover(id) {
    return executar('eventos', 'readwrite', (tx) =>
      tx.objectStore('eventos').delete(id)
    );
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ STORE: RESPOSTAS (confirmações voluntárias)
═══════════════════════════════════════════════════════════════════ */
const respostas = {
  salvar(resposta) {
    return executar('respostas', 'readwrite', (tx) =>
      tx.objectStore('respostas').put({
        mensagem: '',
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
   ■ EXPORTAÇÃO PÚBLICA
═══════════════════════════════════════════════════════════════════ */
export const DB = {
  abrirConexao,
  limparDadosAntigos,
  usuarios,
  musicas,
  escalas,
  alocacoes,
  eventos,
  respostas,
  config,
};
