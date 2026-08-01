/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — db.js
 *  Camada de abstração do IndexedDB (Offline-First)
 *
 *  SINCRONIZAÇÃO COMPLETA (NOVO):
 *    Antes, só `musicas` sincronizava de verdade com o Supabase.
 *    `escalas`, `alocacoes` e `eventos`/`respostas` viviam só no
 *    IndexedDB local — cada aparelho era uma ilha. Agora todas essas
 *    stores têm o mesmo padrão de sincronização (sincronizarDeRemoto
 *    / salvarRemoto / sincronizarPendentes), espelhando as novas
 *    tabelas e RPCs criadas no Supabase (listar_escalas_por_path,
 *    salvar_escala, salvar_alocacao, remover_alocacao,
 *    listar_eventos_por_path, salvar_evento, salvar_resposta,
 *    remover_resposta). `musicas` também ganhou o campo `colecao`
 *    (Hinário/CD Jovem) propagado de ponta a ponta.
 *
 *  CORREÇÃO (bug "DataError: Failed to execute 'only' on 'IDBKeyRange'"):
 *    `usuarios.listarTodos()` usava IDBKeyRange.only(true) sobre um
 *    índice booleano — IndexedDB não aceita boolean como chave.
 *    Corrigido varrendo a store via cursor e filtrando em JS.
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
    const range  = IDBKeyRange.upperBound(limite, true);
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
   * Baixa a equipe (todos os usuários) do path no Supabase via
   * listar_usuarios_por_path e espelha no IndexedDB local. Sem essa
   * função, a tela de Equipe e o modal "Alocar Membro" só enxergavam
   * o que já existia localmente no próprio aparelho — um membro
   * criado em outro dispositivo nunca aparecia aqui, mesmo já salvo
   * no Supabase. Não retorna nem grava `senha`/`email` (o Supabase
   * já nem devolve esses campos nessa RPC, por segurança).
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

    const db = await abrirConexao();
    await new Promise((resolve, reject) => {
      const tx    = db.transaction('usuarios', 'readwrite');
      const store = tx.objectStore('usuarios');

      (data ?? []).forEach(remoto => {
        store.put({
          cpf:                   remoto.cpf,
          nome:                  remoto.nome,
          papel:                 remoto.funcao_id,
          instrumentoPrincipal:  remoto.instrumento_principal ?? '',
          instrumentos:          remoto.instrumentos ?? [],
          path:                  remoto.path,
          ativo:                 remoto.ativo,
          senhaProvisoria:       remoto.senha_provisoria,
          atualizadoEm:          new Date().toISOString(),
        });
      });

      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
    });

    return data ?? [];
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

  /**
   * Remove uma música do catálogo compartilhado (RPC deletar_musica,
   * que já existia no banco mas nunca era chamada por nenhuma tela)
   * e localmente. Escopada por path — só remove se a música pertencer
   * à igreja/região de quem está excluindo.
   * @param {number} id         — id local (para remoção local)
   * @param {string} path
   * @param {number} [remotoId] — id remoto, se a música já foi sincronizada
   * @returns {Promise<{ok: boolean}>}
   */
  async removerRemoto(id, path, remotoId) {
    await this.remover(id);
    if (!remotoId || !path) return { ok: false };
    try {
      const { error } = await supabase.rpc('deletar_musica', {
        musica_id_input: remotoId,
        path_usuario:    path,
      });
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão ao remover música remota:', e.message);
      return { ok: false };
    }
  },

  /**
   * Busca a lista de músicas do path no Supabase e espelha no
   * IndexedDB local. Sem rede, retorna null (cache local segue valendo).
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
          colecao:      remota.colecao ?? '',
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
   * Salva uma música no Supabase (criação ou edição) e espelha no
   * IndexedDB. Sem internet, salva só localmente com pendenteSync=true.
   *
   * CORREÇÃO (colisão de ID local × remoto): registros criados antes
   * de sincronizar usam um ID temporário NEGATIVO — os IDs reais do
   * Supabase (bigint identity) são sempre positivos, então um ID
   * negativo nunca pode colidir com um registro remoto de outra
   * música, mesmo em bancos recém-criados onde a numeração remota
   * começa do 1 (o mesmo valor que o autoIncrement local também usa
   * para o primeiro registro). Sem essa proteção, dois registros
   * completamente diferentes podiam acabar com o mesmo `id` e um
   * sobrescrevia o outro via `put()` — foi o que causou uma música
   * já cadastrada "sumir" ao sincronizar uma música nova.
   * @param {Object} musica
   * @param {string} path
   * @returns {Promise<{ ok: boolean, musica: Object }>}
   */
  async salvarRemoto(musica, path) {
    const idTemporario = musica.id ?? -Date.now();
    const musicaComId  = { ...musica, id: idTemporario };

    if (!path) {
      const salvaLocal = await this.salvar(musicaComId);
      return { ok: false, musica: salvaLocal };
    }

    try {
      const { data, error } = await supabase.rpc('salvar_musica', {
        titulo_input:        musicaComId.titulo,
        path_input:          path,
        musica_id_input:     musicaComId.remotoId ?? null,
        autor_input:         musicaComId.autor ?? '',
        tom_input:           musicaComId.tom ?? '',
        cifra_input:         musicaComId.cifra ?? '',
        url_partitura_input: musicaComId.urlPartitura ?? '',
        tags_input:          musicaComId.tags ?? [],
        colecao_input:       musicaComId.colecao ?? '',
      });

      if (error) throw error;
      const linha = Array.isArray(data) ? data[0] : data;
      if (!linha) throw new Error('Resposta vazia do servidor.');

      const idFinal = Number(linha.id);
      const salva = {
        ...musicaComId,
        id:           idFinal,
        remotoId:     idFinal,
        pendenteSync: false,
        colecao:      linha.colecao ?? musicaComId.colecao ?? '',
        path:         linha.path,
        atualizadoEm: linha.atualizado_em,
        criadoEm:     linha.criado_em,
      };
      await this.salvar(salva);

      // Limpa o registro órfão do ID temporário, se o ID mudou
      if (idTemporario !== idFinal) {
        await this.remover(idTemporario).catch(() => {});
      }

      return { ok: true, musica: salva };

    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — música salva só localmente, será sincronizada depois:', e.message);
      const salvaLocal = await this.salvar({ ...musicaComId, path, pendenteSync: true });
      return { ok: false, musica: salvaLocal };
    }
  },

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
        pendenteSync: false, remotoId: null,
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

  /**
   * Baixa as escalas (com alocações embutidas) do Supabase e
   * espelha em `escalas` + `alocacoes` locais. Mesma lógica de
   * musicas.sincronizarDeRemoto.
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

    const db = await abrirConexao();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['escalas', 'alocacoes'], 'readwrite');
      const storeEscalas   = tx.objectStore('escalas');
      const storeAlocacoes = tx.objectStore('alocacoes');

      (data ?? []).forEach(remota => {
        const idNum = Number(remota.id);
        storeEscalas.put({
          id:           idNum,
          remotoId:     idNum,
          tipo:         remota.tipo,
          tipoCulto:    remota.tipo_culto,
          titulo:       remota.titulo,
          dataISO:      remota.data_iso,
          horaInicio:   remota.hora_inicio ?? '',
          musicaIds:    (remota.musica_ids ?? []).map(Number),
          observacoes:  remota.observacoes ?? '',
          path:         remota.path,
          pendenteSync: false,
          criadoEm:     remota.criado_em,
          atualizadoEm: remota.atualizado_em,
        });

        (remota.alocacoes ?? []).forEach(a => {
          storeAlocacoes.put({
            escalaId:    idNum,
            cpf:         a.cpf,
            instrumento: a.instrumento ?? '',
            observacoes: a.observacoes ?? '',
          });
        });
      });

      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
    });

    return data ?? [];
  },

  /**
   * Salva (cria ou edita) uma escala no Supabase via RPC salvar_escala
   * e espelha localmente. Offline: cai para gravação local com
   * pendenteSync=true. Mesma proteção contra colisão de ID local ×
   * remoto usada em musicas.salvarRemoto (ver comentário lá).
   * @param {Object} escala
   * @param {string} path
   * @returns {Promise<{ ok: boolean, escala: Object }>}
   */
  async salvarRemoto(escala, path) {
    const idTemporario = escala.id ?? -Date.now();
    const escalaComId  = { ...escala, id: idTemporario };

    if (!path) {
      const salvaLocal = await this.salvar(escalaComId);
      return { ok: false, escala: salvaLocal };
    }

    try {
      const { data, error } = await supabase.rpc('salvar_escala', {
        escala_id_input:   escalaComId.remotoId ?? null,
        tipo_input:        escalaComId.tipo ?? 'culto',
        tipo_culto_input:  escalaComId.tipoCulto ?? null,
        titulo_input:      escalaComId.titulo ?? '',
        data_iso_input:    escalaComId.dataISO,
        hora_inicio_input: escalaComId.horaInicio ?? '',
        musica_ids_input:  escalaComId.musicaIds ?? [],
        observacoes_input: escalaComId.observacoes ?? '',
        path_input:        path,
      });

      if (error) throw error;
      const linha = Array.isArray(data) ? data[0] : data;
      if (!linha?.id) throw new Error('Resposta vazia do servidor.');

      const idFinal = Number(linha.id);
      const salva = {
        ...escalaComId,
        id:           idFinal,
        remotoId:     idFinal,
        pendenteSync: false,
        path,
      };
      await this.salvar(salva);

      if (idTemporario !== idFinal) {
        await this.remover(idTemporario).catch(() => {});
      }

      return { ok: true, escala: salva };

    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — escala salva só localmente, será sincronizada depois:', e.message);
      const salvaLocal = await this.salvar({ ...escalaComId, path, pendenteSync: true });
      return { ok: false, escala: salvaLocal };
    }
  },

  async sincronizarPendentes(path) {
    if (!path) return;
    const todas     = await listarViaCursor('escalas');
    const pendentes = todas.filter(e => e.pendenteSync);
    for (const escala of pendentes) {
      await this.salvarRemoto(escala, path);
    }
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

  /**
   * Salva uma alocação no Supabase (salvar_alocacao) e espelha
   * localmente. Requer que a escala já tenha um remotoId (ou seja,
   * já esteja sincronizada) — senão, salva só localmente.
   * @param {{escalaId:number, cpf:string, instrumento?:string, observacoes?:string}} alocacao
   * @param {number} escalaRemotoId
   * @returns {Promise<{ok: boolean}>}
   */
  async salvarRemoto(alocacao, escalaRemotoId) {
    if (!escalaRemotoId) {
      await this.salvar(alocacao);
      return { ok: false };
    }
    try {
      const { error } = await supabase.rpc('salvar_alocacao', {
        escala_id_input:    escalaRemotoId,
        usuario_cpf_input:  alocacao.cpf,
        instrumento_input:  alocacao.instrumento ?? '',
        observacoes_input:  alocacao.observacoes ?? '',
      });
      if (error) throw error;
      await this.salvar(alocacao);
      return { ok: true };
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — alocação salva só localmente:', e.message);
      await this.salvar(alocacao);
      return { ok: false };
    }
  },

  /**
   * Remove uma alocação no Supabase (remover_alocacao) e local.
   * @param {number} escalaId       — id local (para remoção local)
   * @param {string} cpf
   * @param {number} [escalaRemotoId] — id remoto, se sincronizado
   * @returns {Promise<{ok: boolean}>}
   */
  async removerRemoto(escalaId, cpf, escalaRemotoId) {
    await this.remover(escalaId, cpf);
    if (!escalaRemotoId) return { ok: false };
    try {
      const { error } = await supabase.rpc('remover_alocacao', {
        escala_id_input:   escalaRemotoId,
        usuario_cpf_input: cpf,
      });
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão ao remover alocação remota:', e.message);
      return { ok: false };
    }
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
    const hoje = new Date().toISOString().slice(0, 10);
    return listarViaCursor('eventos', 'por_data', IDBKeyRange.lowerBound(hoje));
  },
  remover(id) {
    return executar('eventos', 'readwrite', (tx) =>
      tx.objectStore('eventos').delete(id)
    );
  },

  /**
   * Baixa eventos (com respostas embutidas) do Supabase e espelha
   * em `eventos` + `respostas` locais.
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

    const db = await abrirConexao();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['eventos', 'respostas'], 'readwrite');
      const storeEventos   = tx.objectStore('eventos');
      const storeRespostas = tx.objectStore('respostas');

      (data ?? []).forEach(remoto => {
        const idNum = Number(remoto.id);
        storeEventos.put({
          id:           idNum,
          remotoId:     idNum,
          tipo:         remoto.tipo,
          titulo:       remoto.titulo,
          dataISO:      remoto.data_iso,
          horaInicio:   remoto.hora_inicio ?? '',
          local:        remoto.local ?? '',
          descricao:    remoto.descricao ?? '',
          criadorCPF:   remoto.criador_cpf,
          aberto:       remoto.aberto,
          path:         remoto.path,
          pendenteSync: false,
          criadoEm:     remoto.criado_em,
        });

        (remoto.respostas ?? []).forEach(r => {
          storeRespostas.put({
            eventoId: idNum,
            cpf:      r.cpf,
            status:   r.status,
            mensagem: r.mensagem ?? '',
          });
        });
      });

      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
    });

    return data ?? [];
  },

  /**
   * Cria um evento no Supabase (salvar_evento) e espelha localmente.
   * Eventos não são editados depois de criados (só encerrados), por
   * isso não há "atualização" aqui — só criação. Mesma proteção
   * contra colisão de ID local × remoto usada em musicas.salvarRemoto.
   * @param {Object} evento
   * @param {string} path
   * @returns {Promise<{ ok: boolean, evento: Object }>}
   */
  async salvarRemoto(evento, path) {
    const idTemporario = evento.id ?? -Date.now();
    const eventoComId  = { ...evento, id: idTemporario };

    if (!path) {
      const salvaLocal = await this.salvar(eventoComId);
      return { ok: false, evento: salvaLocal };
    }

    try {
      const { data, error } = await supabase.rpc('salvar_evento', {
        tipo_input:        eventoComId.tipo,
        titulo_input:      eventoComId.titulo,
        data_iso_input:    eventoComId.dataISO,
        hora_inicio_input: eventoComId.horaInicio ?? '',
        local_input:       eventoComId.local ?? '',
        descricao_input:   eventoComId.descricao ?? '',
        criador_cpf_input: eventoComId.criadorCPF ?? null,
        path_input:        path,
      });

      if (error) throw error;
      const linha = Array.isArray(data) ? data[0] : data;
      if (!linha?.id) throw new Error('Resposta vazia do servidor.');

      const idFinal = Number(linha.id);
      const salva = {
        ...eventoComId,
        id:           idFinal,
        remotoId:     idFinal,
        pendenteSync: false,
        path,
      };
      await this.salvar(salva);

      if (idTemporario !== idFinal) {
        await this.remover(idTemporario).catch(() => {});
      }

      return { ok: true, evento: salva };

    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — evento salvo só localmente:', e.message);
      const salvaLocal = await this.salvar({ ...eventoComId, path, pendenteSync: true });
      return { ok: false, evento: salvaLocal };
    }
  },

  /**
   * Encerra as inscrições de um evento (aberto=false) no Supabase e
   * localmente.
   * @param {Object} evento — precisa ter id local e remotoId (se sincronizado)
   * @returns {Promise<{ok: boolean}>}
   */
  async encerrarRemoto(evento) {
    await this.salvar({ ...evento, aberto: false });
    if (!evento.remotoId) return { ok: false };
    try {
      const { error } = await supabase.rpc('encerrar_evento', {
        evento_id_input: evento.remotoId,
      });
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão ao encerrar evento remoto:', e.message);
      return { ok: false };
    }
  },

  async sincronizarPendentes(path) {
    if (!path) return;
    const todos     = await listarViaCursor('eventos');
    const pendentes = todos.filter(e => e.pendenteSync);
    for (const evento of pendentes) {
      await this.salvarRemoto(evento, path);
    }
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

  /**
   * Salva uma resposta (RSVP) no Supabase e espelha localmente.
   * Requer o remotoId do evento (se ele não estiver sincronizado
   * ainda, salva só localmente).
   * @param {{eventoId:number, cpf:string, status:string, mensagem?:string}} resposta
   * @param {number} eventoRemotoId
   * @returns {Promise<{ok: boolean}>}
   */
  async salvarRemoto(resposta, eventoRemotoId) {
    await this.salvar(resposta);
    if (!eventoRemotoId) return { ok: false };
    try {
      const { error } = await supabase.rpc('salvar_resposta', {
        evento_id_input:   eventoRemotoId,
        usuario_cpf_input: resposta.cpf,
        status_input:      resposta.status,
        mensagem_input:    resposta.mensagem ?? '',
      });
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão — resposta salva só localmente:', e.message);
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
    await this.remover(eventoId, cpf);
    if (!eventoRemotoId) return { ok: false };
    try {
      const { error } = await supabase.rpc('remover_resposta', {
        evento_id_input:   eventoRemotoId,
        usuario_cpf_input: cpf,
      });
      if (error) throw error;
      return { ok: true };
    } catch (e) {
      console.warn('[DB 7° Tom] Sem conexão ao remover resposta remota:', e.message);
      return { ok: false };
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