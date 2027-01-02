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
         obterAgendaIgreja, salvarAgendaIgreja, listarChamados, abrirChamado, responderChamado, mudarStatusChamado,
         resolverFalhas, carregarAcessos, carregarPainelGestao, carregarPainelLinks, obterLinksMusica, avisarMusicaNaoAchada,
         faltouRede, lerDeNovo, temSessaoRemota, escolherIgreja, tentarRedeDeNovo } from './db-supabase.js';
import { mudou, juntarCampos, CAMPOS_ESCALA, CAMPOS_MUSICA } from './juntar.js';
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
  // getAll lê tudo de uma vez: um cursor faria uma ida ao banco por registro.
  return executar(nomeStore, 'readonly', (tx) => {
    const store = tx.objectStore(nomeStore);
    return (nomeIndice ? store.index(nomeIndice) : store).getAll(range);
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
/** Avisa que outra pessoa mexeu na mesma coisa enquanto este aparelho estava sem internet. */
function _avisarJuncao(mensagem) {
  document.dispatchEvent(new CustomEvent('7tom:envio-juntado', { detail: { mensagem } }));
}
/** Algo ficou esperando envio (ou deixou de esperar): o aviso no alto se atualiza. */
function _avisarPendencias() {
  document.dispatchEvent(new CustomEvent('7tom:pendencias'));
}

/* ═══════════════════════════════════════════════════════════════════
   ■ UM ENVIO POR VEZ
   A tela e a sincronização podem querer enviar a mesma coisa ao mesmo
   tempo. Em fila, o segundo já enxerga o que o primeiro gravou: nada é
   criado em dobro e uma versão antiga nunca cobre uma mais nova.
   Só os métodos públicos entram na fila; os internos (com _) já estão nela.
═══════════════════════════════════════════════════════════════════ */
let _ultimoEnvio = Promise.resolve();
function _umPorVez(fn) {
  const vez = _ultimoEnvio.then(fn);
  _ultimoEnvio = vez.catch(() => { /* quem chamou trata o erro */ });
  return vez;
}

/* O que nasce sem internet tem ID negativo e ganha o definitivo ao ser enviado.
   Uma tela aberta (ou um endereço guardado) ainda conhece o antigo: aqui um leva ao outro. */
const _chaveId = (store, id) => `idTrocado:${store}:${id}`;
async function _idAtual(store, id) {
  return Number(id) < 0 ? (await config.get(_chaveId(store, id))) ?? id : id;
}
async function _anotarTrocaDeId(store, antigo, novo) {
  if (Number(antigo) < 0) await config.set(_chaveId(store, antigo), novo);
}

/** Lê uma lista do servidor, como ela está agora. null = sem conexão. */
async function _lerRemoto(rpc, path) {
  lerDeNovo();
  try {
    const { data, error } = await supabase.rpc(rpc, { path_usuario: path });
    return error ? null : data ?? [];
  } catch { return null; }
}

/* ═══════════════════════════════════════════════════════════════════
   ■ FILA DE ENVIO
   Ações feitas sem internet que não são um registro com pendenteSync
   (remoções, datas em que não pode, agenda, perfil, chamados…). Ficam em
   config('remocoesPendentes') até o servidor confirmar. Enquanto estão na
   fila, o que vem do servidor não desfaz a mudança no aparelho.
   Cada item: { chave, tipo, id, cpf?, ...dados } (`id` é o do servidor).
═══════════════════════════════════════════════════════════════════ */
const CHAVE_REMOCOES = 'remocoesPendentes';

const _REMOCOES = {
  alocacao: { oque: 'A retirada da escala',       rpc: (r) => supabase.rpc('remover_alocacao', { escala_id_input: r.id, usuario_cpf_input: r.cpf }) },
  resposta: { oque: 'A mudança da sua resposta',  rpc: (r) => supabase.rpc('remover_resposta', { evento_id_input: r.id, usuario_cpf_input: r.cpf }) },
  musica:   { oque: 'A exclusão da música',       rpc: (r) => supabase.rpc('deletar_musica',   { musica_id_input: r.id }) },
  evento:   { oque: 'A exclusão do evento',       rpc: (r) => supabase.rpc('deletar_evento',   { evento_id_input: r.id }) },
  encerrar: { oque: 'O fim das inscrições',       rpc: (r) => supabase.rpc('encerrar_evento',  { evento_id_input: r.id }) },
  escala:   { oque: 'A exclusão da escala',       rpc: (r) => supabase.rpc('deletar_escala',   { escala_id_input: r.id }), antes: _escalaMudouDepois },
  indisponivel: {
    oque: 'A data em que você não pode',
    rpc: (r) => definirIndisponibilidade(r.id, r.indisponivel, r.motivo),
    antes: (r) => (r.id < _hojeLocal() ? 'passou' : null),   // a data já foi: não há o que avisar
  },
  agenda:   { oque: 'A mudança nos dias de culto', rpc: (r) => salvarAgendaIgreja(r.cultos) },
  perfil:   { oque: 'A mudança no seu perfil',     rpc: (r) => supabase.rpc('editar_perfil', { nome_input: r.nome, instrumentos_input: r.instrumentos }) },
  chamado:  { oque: 'A abertura do chamado',       rpc: (r) => abrirChamado(r.categoria, r.assunto, r.texto) },
  chamadoResposta: { oque: 'A mensagem no chamado', rpc: (r) => responderChamado(r.id, r.texto) },
  chamadoStatus:   { oque: 'A situação do chamado', rpc: (r) => mudarStatusChamado(r.id, r.status) },
  falhas:   { oque: 'A falha resolvida',           rpc: (r) => resolverFalhas(r.ids) },
  naoAchada: { oque: 'O aviso de música não encontrada', rpc: (r) => avisarMusicaNaoAchada(r.id, r.cpf) },
};

const _chaveRemocao = (tipo, id, cpf) => [tipo, id, cpf].filter(v => v != null).join(':');

/** Lê e regrava a fila numa transação só, para duas telas não se atropelarem. */
async function _mudarRemocoes(mudar) {
  await executar('config', 'readwrite', (tx) => {
    const store = tx.objectStore('config');
    const req   = store.get(CHAVE_REMOCOES);
    req.onsuccess = () => store.put({
      chave: CHAVE_REMOCOES, valor: mudar(req.result?.valor ?? []), atualizadoEm: new Date().toISOString(),
    });
    return true;   // resolve no fim da transação
  });
  _avisarPendencias();
}
const _enfileirarRemocao = (r) => {
  const chave = _chaveRemocao(r.tipo, r.id, r.cpf);
  return _mudarRemocoes(fila => [...fila.filter(x => x.chave !== chave), { ...r, chave, em: new Date().toISOString() }]);
};
const _esquecerRemocao = async (chave) => {
  if ((await _remocoesNaFila()).has(chave)) await _mudarRemocoes(fila => fila.filter(x => x.chave !== chave));
};

const _lerFila = async () => (await config.get(CHAVE_REMOCOES)) ?? [];

/** Chaves que ainda esperam envio (para não trazer de volta o que foi removido). */
async function _remocoesNaFila() {
  return new Set((await _lerFila()).map(r => r.chave));
}

/**
 * Envia ao servidor; sem internet, põe na fila.
 * @returns {Promise<{ok: boolean, recusado?: boolean, erro?: string}>}
 */
function _removerOuEnfileirar(r) { return _umPorVez(() => _enviarOuEnfileirar(r)); }

async function _enviarOuEnfileirar(r) {
  let error, data;
  try { ({ error, data } = await _REMOCOES[r.tipo].rpc(r)); } catch (e) { error = e; }
  if (!error) {
    await _esquecerRemocao(_chaveRemocao(r.tipo, r.id, r.cpf));   // uma versão antiga não pode ir depois
    return { ok: true, data };
  }
  const erro = _motivoRecusa(error);
  if (erro) return { ok: false, recusado: true, erro };
  console.warn('[DB 7° Tom] Sem conexão — guardado para enviar depois:', error.message);
  await _enfileirarRemocao(r);
  return { ok: false };
}

/** Envia o que está na fila. Recusado pelo servidor: sai da fila e a pessoa é avisada. */
async function _enviarRemocoes(path) {
  for (const { chave } of await _lerFila()) {
    const semRede = await _umPorVez(async () => {
      const r = (await _lerFila()).find(x => x.chave === chave);   // pode ter mudado enquanto esperava
      if (!r) return false;
      const barrado = await _REMOCOES[r.tipo].antes?.(r, path);
      if (barrado === 'sem-rede') return true;
      if (barrado) { await _esquecerRemocao(chave); return false; }
      let error;
      try { ({ error } = await _REMOCOES[r.tipo].rpc(r)); } catch (e) { error = e; }
      const motivo = error ? _motivoRecusa(error) : null;
      if (error && !motivo) return faltouRede(error);   // outro erro do servidor não segura o resto da fila
      await _esquecerRemocao(chave);
      if (motivo) _avisarRecusa(_REMOCOES[r.tipo].oque, motivo);
      return false;
    });
    if (semRede) return;
  }
}

/** Escala excluída sem internet, mas mudada por outra pessoa nesse meio tempo: não apaga o trabalho dela. */
async function _escalaMudouDepois(r, path) {
  if (!r.versao) return null;
  const lista = await _lerRemoto('listar_escalas_por_path', path);
  if (!lista) return 'sem-rede';
  const atual = lista.find(e => Number(e.id) === r.id);
  if (!atual || atual.atualizado_em === r.versao) return null;
  _avisarJuncao(`A escala de ${_dataBR(atual.data_iso)} foi mudada por outra pessoa depois que você a excluiu. Ela foi mantida; se ainda quiser, exclua de novo.`);
  return 'mudou';
}

const _dataBR = (iso) => String(iso ?? '').split('-').reverse().join('/');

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
        if (!cursor.value.pendenteSync && !cursor.value.tonsPendentes) { cursor.delete(); removidos++; }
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
      if (!pais.has(c.value[campoPai]) && !c.value.pendenteSync) { c.delete(); removidos++; }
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

    const perfil = (await _lerFila()).find(r => r.tipo === 'perfil');   // mudança do próprio perfil ainda não enviada
    const lista  = (data ?? []).map(r => (perfil && r.cpf === perfil.cpf
      ? { ...r, nome: perfil.nome, instrumentos: perfil.instrumentos, instrumento_principal: perfil.instrumentos[0] ?? '' } : r));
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
            alcance:               remoto.alcance ?? null,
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
    const tonsPendentes = e.tonsPendentes ? { ...e.tonsPendentes } : null;
    if (tonsPendentes && idTemp in tonsPendentes) { tonsPendentes[idFinal] ??= tonsPendentes[idTemp]; delete tonsPendentes[idTemp]; }
    const pendente = reenviar || !!e.pendenteSync;
    // A base continua sendo o que o servidor tinha, só com o ID novo da mesma música.
    const base = e.pendenteSync ? e.base ?? null : pendente && e.remotoId != null ? _retrato({ ...e, musicaIds: e.musicaIds.filter(id => id > 0) }, CAMPOS_ESCALA) : null;
    if (base) base.musicaIds = (base.musicaIds ?? []).map(id => (id === idTemp ? idFinal : id));
    await executar('escalas', 'readwrite', (tx) =>
      tx.objectStore('escalas').put({ ...e, musicaIds: novos, tons, tonsPendentes, base, pendenteSync: pendente })
    );
  }
}

/** Cópia só dos campos que se editam: a versão do servidor guardada antes da 1ª mudança sem internet. */
const _retrato = (r, campos) => Object.fromEntries(Object.keys(campos).map(c => [c, r[c] ?? campos[c].vazio]));

/** Base de comparação de um registro que vai ficar pendente (null = nunca esteve no servidor). */
const _baseDe = (antes, campos) =>
  (antes?.pendenteSync ? antes.base ?? null : antes?.remotoId != null ? _retrato(antes, campos) : null);

// numeric: "Hino 2" vem antes de "Hino 10" (hinários na ordem do número).
const _ordemTitulo = new Intl.Collator('pt-BR', { numeric: true });

const musicas = {
  async buscarPorId(idPedido) {
    const id = await _idAtual('musicas', idPedido);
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
    return todas.sort((a, b) => _ordemTitulo.compare(a.titulo, b.titulo));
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
  async removerRemoto(idPedido, path, remotoPedido) {
    const id       = await _idAtual('musicas', idPedido);
    const remotoId = remotoPedido ?? (id > 0 ? id : null);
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

      // Quase sempre nada mudou: grava só a diferença, para não prender o banco
      // (e a tela) regravando o catálogo inteiro a cada sincronização.
      store.getAll().onsuccess = (ev) => {
        const locais = new Map(ev.target.result.map(l => [Number(l.id), l]));
        if (idsRemotos.size) {
          for (const l of locais.values()) {
            if (l.remotoId != null && !l.pendenteSync && !idsRemotos.has(Number(l.remotoId))) {
              apagadas.push(l.id);
              store.delete(l.id);
            }
          }
        }

        lista.forEach(remota => {
          const id    = Number(remota.id);
          const local = locais.get(id);
          if (local?.pendenteSync) return;       // edição offline ainda não enviada

          const nova = {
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
          };
          if (!local || JSON.stringify(local) !== JSON.stringify(nova)) store.put(nova);
        });
      };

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
  salvarRemoto(musica, path, mapa) { return _umPorVez(() => this._salvar(musica, path, mapa)); },

  async _salvar(pedida, path, mapa) {
    const id     = pedida.id != null ? await _idAtual('musicas', pedida.id) : _novoIdTemporario();
    const antes  = pedida.id != null ? await this.buscarPorId(id) : null;
    // Salvar de novo resolve um conflito ou uma recusa anterior.
    const musica = { ...pedida, id, remotoId: pedida.remotoId ?? antes?.remotoId ?? null, recusa: null, conflito: false };
    const mapaFinal = mapa !== undefined ? mapa : await config.get(_chaveMapa(id));

    const guardar = async () => {
      await musicas.salvar({ ...musica, path: musica.path ?? path, pendenteSync: true, base: _baseDe(antes, CAMPOS_MUSICA) });
      if (mapaFinal) await config.set(_chaveMapa(id), mapaFinal);
      _avisarPendencias();
      return { ok: false, musica: await musicas.buscarPorId(id) };
    };

    if (!path) return guardar();

    // Já havia mudança esperando envio: junta tudo e confere com o servidor antes.
    if (antes?.pendenteSync) {
      await guardar();
      const r = await this._reenviar(id, path, await _lerRemoto('listar_musicas_por_path', path), { decidido: true });
      if (r.recusado) await _putMusica(antes);
      return r;
    }
    const r = await this._enviar(musica, path, mapaFinal);
    return r.semRede ? guardar() : r;
  },

  /** Manda ao servidor e grava o resultado. { semRede } = nada mudou no aparelho. */
  async _enviar(musica, path, mapaFinal) {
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
        base:         null,
        conflito:     false,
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
        await _anotarTrocaDeId('musicas', musica.id, idFinal);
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
      console.warn('[DB 7° Tom] Sem conexão — música será enviada depois:', e.message);
      return { ok: false, semRede: true, musica };
    }
  },

  /**
   * Envia uma música que ficou pendente, juntando com o que mudou no servidor.
   * Se a cifra (ou o título) foi mudada dos dois lados, não escolhe sozinho:
   * as duas ficam guardadas e a pessoa decide no cartão da música.
   * @param {Object[]|null} remotas  lista atual do servidor (null = sem conexão)
   */
  async _reenviar(id, path, remotas, { decidido = false } = {}) {
    const minha = await this.buscarPorId(id);
    if (!minha?.pendenteSync) return { ok: true, musica: minha };
    if (!remotas) return { ok: false, musica: minha };

    let envio = minha;
    if (minha.remotoId != null) {
      const atual = remotas.find(r => Number(r.id) === Number(minha.remotoId))
        ?? remotas.find(r => Number(r.origem_id) === Number(minha.remotoId));   // outro líder criou a versão da igreja
      if (atual && minha.base && !decidido) {
        const daEquipe = _retrato({ ...atual, urlPartitura: atual.url_partitura }, CAMPOS_MUSICA);
        const { valor, conflitos } = juntarCampos(minha, daEquipe, minha.base, CAMPOS_MUSICA);
        if (conflitos.includes('cifra') || conflitos.includes('titulo')) {
          // A base passa a ser a versão da equipe: se a pessoa salvar a dela, vai sem novo conflito.
          await _putMusica({ ...minha, conflito: true, base: daEquipe, recusa: 'outra pessoa mudou esta música enquanto você estava sem internet. Abra e salve para usar a sua.' });
          _avisarJuncao(`"${minha.titulo}" foi mudada por você e por outra pessoa. As duas versões estão guardadas: escolha em Músicas.`);
          return { ok: false, conflito: true, musica: minha };
        }
        envio = { ...minha, ...valor };
      }
    } else {
      // O envio anterior pode ter chegado sem a resposta voltar: não cria em dobro.
      const igual = remotas.find(r => r.path === minha.path && !mudou(r.titulo, minha.titulo)
        && !mudou(r.autor ?? '', minha.autor ?? '') && !mudou(r.cifra ?? '', minha.cifra ?? ''));
      if (igual) envio = { ...minha, remotoId: Number(igual.id) };
    }
    return this._enviar(envio, path, await config.get(_chaveMapa(id)));
  },

  /** Desiste da versão deste aparelho e fica com a da equipe. Precisa de internet para baixar. */
  async descartarMinha(id, path) {
    const musica = await this.buscarPorId(id);
    if (!musica?.remotoId) return false;
    const remotas = await _lerRemoto('listar_musicas_por_path', path);
    if (!remotas) return false;
    await _putMusica({ ...musica, pendenteSync: false, conflito: false, recusa: null, base: null });
    await this.sincronizarDeRemoto(path);
    _avisarPendencias();
    return true;
  },

  /**
   * Reenvia ao Supabase as músicas pendentes e os extras (coleção e
   * mapa de acordes) que ficaram para trás.
   * @param {string} path
   */
  async sincronizarPendentes(path) {
    if (!path) return;
    // Em conflito, espera a pessoa escolher uma das versões.
    const pendentes = (await this.listarTodas()).filter(m => m.pendenteSync && !m.conflito);
    const remotas   = pendentes.length ? await _lerRemoto('listar_musicas_por_path', path) : null;
    if (pendentes.length && !remotas) return;
    for (const musica of pendentes) {
      const r = await _umPorVez(() => this._reenviar(musica.id, path, remotas));
      // Recusada: fica no aparelho (pode ter uma cifra inteira digitada), com o
      // motivo no cartão da música, até a pessoa corrigir. Avisa uma vez só.
      if (r.recusado && musica.recusa !== r.erro) {
        await _putMusica({ ...musica, recusa: r.erro });
        _avisarRecusa(`A música "${musica.titulo}"`, r.erro);
      }
    }

    const extras = (await this.listarTodas()).filter(m => m.extrasPendentes && m.remotoId != null && !m.pendenteSync);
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

  const locais = new Map((await listarViaCursor('musicas')).map(m => [Number(m.id), m]));
  for (const extra of (data ?? [])) {
    const id     = Number(extra.id);
    const mudou  = (m) => extra.colecao != null && extra.colecao !== (m.colecao ?? '');
    let   local  = locais.get(id);
    if (!local || !(mudou(local) || extra.mapa_gerado_em)) continue;
    local = await musicas.buscarPorId(id);       // pode ter sido editada enquanto as outras eram vistas
    if (!local || local.pendenteSync || local.extrasPendentes) continue;

    if (mudou(local)) await _putMusica({ ...local, colecao: extra.colecao });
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

/** Tons do servidor com os que foram mudados aqui e ainda não foram enviados ('' = voltou ao original). */
function _comTonsPendentes(tons, pendentes) {
  const sai = { ...(tons ?? {}), ...(pendentes ?? {}) };
  for (const id of Object.keys(sai)) if (!sai[id]) delete sai[id];
  return sai;
}

/** Apaga (dentro de uma transação já aberta) todas as alocações de uma escala. */
function _apagarAlocacoesDaEscala(storeAloc, escalaId) {
  storeAloc.index('por_escala').openCursor(IDBKeyRange.only(escalaId)).onsuccess = (ev) => {
    const c = ev.target.result;
    if (!c) return;
    c.delete();
    c.continue();
  };
}

/** Cultos fixos: o banco aceita só um de cada por dia na igreja. */
const _ehCultoFixo = (t) => /^(sabado-manha|domingo-noite|quarta-noite|ensaio-sexta|semanal-\d+)$/.test(t ?? '');

/** Guarda a versão que o servidor deu à escala, para saber depois se outra pessoa mexeu. */
async function _anotarVersao(escalaId, versao) {
  const e = versao ? await escalas.buscarPorId(escalaId) : null;
  if (e) await executar('escalas', 'readwrite', (tx) => tx.objectStore('escalas').put({ ...e, versaoServidor: versao }));
}

/** Os campos da escala como o servidor a devolveu. */
const _escalaDaEquipe = (linha) => _retrato({
  tipoCulto: linha.tipo_culto, titulo: linha.titulo, dataISO: linha.data_iso, horaInicio: linha.hora_inicio ?? '',
  musicaIds: (linha.musica_ids ?? []).map(Number), observacoes: linha.observacoes ?? '',
}, CAMPOS_ESCALA);

const _avisarEscalaJunta = (escala) =>
  _avisarJuncao(`A escala de ${_dataBR(escala.dataISO)} também foi mudada por outra pessoa. Juntamos as duas versões; confira se ficou certo.`);

const escalas = {
  async buscarPorId(idPedido) {
    const id = await _idAtual('escalas', idPedido);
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
   * Remove uma escala do Supabase (RPC deletar_escala, escopada por path)
   * e do aparelho (junto com as alocações). Sem internet, some daqui e a
   * exclusão vai para a fila.
   * @returns {Promise<{ok: boolean, recusado?: boolean, erro?: string}>}
   */
  async removerRemoto(idPedido, _path, remotoPedido) {
    const escala   = await this.buscarPorId(idPedido);
    const id       = escala?.id ?? idPedido;
    const remotoId = escala?.remotoId ?? remotoPedido;
    // Escala que nunca chegou ao servidor: basta apagar no aparelho.
    if (remotoId == null) { await this.remover(id); _avisarPendencias(); return { ok: true }; }
    const r = await _removerOuEnfileirar({ tipo: 'escala', id: Number(remotoId), versao: escala?.versaoServidor ?? null });
    if (r.recusado) return r;
    await this.remover(id);
    // O que esperava envio para dentro dela perdeu o sentido.
    if (!r.ok) await _mudarRemocoes(fila => fila.filter(x => !(x.tipo === 'alocacao' && x.id === Number(remotoId))));
    return r;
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
    const lista      = (data ?? []).filter(r => !naFila.has(_chaveRemocao('escala', Number(r.id))));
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
            tons:         _comTonsPendentes(remota.tons, local?.tonsPendentes),
            tonsPendentes: local?.tonsPendentes ?? null,
            versaoServidor: remota.atualizado_em,
            observacoes:  remota.observacoes ?? '',
            path:         remota.path,
            pendenteSync: false,
            criadoEm:     remota.criado_em,
            atualizadoEm: remota.atualizado_em,
          });

          // Líder trocado aqui e ainda não enviado vale mais que o do servidor.
          sA.index('por_escala').getAll(IDBKeyRange.only(idNum)).onsuccess = (evL) => {
            const liderDaqui = evL.target.result.some(a => a.pendenteSync && a.lider);
            alocsRemotas.forEach(a => {
              sA.get([idNum, a.cpf]).onsuccess = (evA) => {
                if (evA.target.result?.pendenteSync) return; // alocação offline ainda não enviada
                sA.put({
                  escalaId:     idNum,
                  cpf:          a.cpf,
                  instrumento:  a.instrumento ?? '',
                  observacoes:  a.observacoes ?? '',
                  lider:        !!a.lider && !liderDaqui,
                  pendenteSync: false,
                });
              };
            });
          };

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
  salvarRemoto(escala, path) { return _umPorVez(() => this._salvar(escala, path)); },

  /**
   * Muda só alguns campos da escala. `mudanca` recebe a escala como está no
   * momento de salvar (depois do que já esperava na vez) e devolve os campos
   * novos, ou null se não há o que mudar. Use isto, e não uma cópia da
   * escala lida antes: dois toques seguidos desfariam o primeiro.
   * @param {(escala: Object) => Object|null} mudanca
   */
  mudar(id, mudanca, path) {
    return _umPorVez(async () => {
      const atual = await this.buscarPorId(id);
      if (!atual) return { ok: false, recusado: true, erro: 'Esta escala não existe mais. Ela pode ter sido excluída por outra pessoa.' };
      const campos = mudanca(atual);
      return campos ? this._salvar({ ...atual, ...campos }, path) : { ok: true, escala: atual };
    });
  },

  async _salvar(pedida, path) {
    const id     = pedida.id != null ? await _idAtual('escalas', pedida.id) : _novoIdTemporario();
    const antes  = pedida.id != null ? await this.buscarPorId(id) : null;
    const escala = {
      ...pedida, id,
      remotoId:       pedida.remotoId ?? antes?.remotoId ?? null,
      tons:           antes?.tons ?? pedida.tons ?? {},
      tonsPendentes:  antes?.tonsPendentes ?? null,
      versaoServidor: antes?.versaoServidor ?? null,
    };

    const guardar = async () => {
      await this.salvar({ ...escala, path, pendenteSync: true, base: _baseDe(antes, CAMPOS_ESCALA) });
      _avisarPendencias();
      return { ok: false, escala: await this.buscarPorId(id) };
    };

    // Uma música criada sem internet ainda não existe no servidor: a escala vai depois dela.
    const temMusicaNova = (escala.musicaIds ?? []).some(m => m < 0);
    if (!path || temMusicaNova) return guardar();

    // Já havia mudança esperando envio: junta tudo e confere com o servidor antes.
    if (antes?.pendenteSync) {
      await guardar();
      const r = await this._reenviar(id, path, await _lerRemoto('listar_escalas_por_path', path));
      if (r.recusado) await executar('escalas', 'readwrite', (tx) => tx.objectStore('escalas').put(antes));
      return r;
    }
    const r = await this._enviar(escala, path, _baseDe(antes, CAMPOS_ESCALA));
    return r.semRede ? guardar() : r;
  },

  /**
   * Manda ao servidor e grava o resultado. { semRede } = nada mudou no aparelho.
   * Se outra pessoa mudou a escala depois da versão deste aparelho, o servidor
   * não grava e devolve a dela: as duas são juntadas a partir da `base` (como
   * a escala estava antes da minha mudança) e enviadas de novo.
   */
  async _enviar(escala, path, base = null, tentativa = 1) {
    try {
      const { data, error } = await supabase.rpc('salvar_escala', {
        versao_input:      base && tentativa <= 4 ? escala.versaoServidor : null,
        escala_id_input:   escala.remotoId ?? null,
        tipo_input:        escala.tipo ?? 'culto',
        tipo_culto_input:  escala.tipoCulto ?? null,
        titulo_input:      escala.titulo ?? '',
        data_iso_input:    escala.dataISO,
        hora_inicio_input: escala.horaInicio ?? '',
        musica_ids_input:  (escala.musicaIds ?? []).filter(m => m > 0),
        observacoes_input: escala.observacoes ?? '',
        path_input:        path,
      });

      if (error) throw error;
      const linha = _unico(data);
      if (!linha?.id) throw new Error('Resposta vazia do servidor.');

      if (linha.mudou) {
        const daEquipe = _escalaDaEquipe(linha);
        const j = juntarCampos(escala, daEquipe, base, CAMPOS_ESCALA);
        const r = await this._enviar({
          ...escala, ...j.valor, tons: _comTonsPendentes(linha.tons, escala.tonsPendentes), versaoServidor: linha.atualizado_em,
        }, path, daEquipe, tentativa + 1);
        if (r.ok && j.juntou) _avisarEscalaJunta(r.escala);
        return r;
      }

      const idFinal = Number(linha.id);
      await this.salvar({
        ...escala,
        id:             idFinal,
        remotoId:       idFinal,
        pendenteSync:   false,
        base:           null,
        musicaIds:      (linha.musica_ids ?? escala.musicaIds ?? []).map(Number),
        observacoes:    linha.observacoes ?? escala.observacoes ?? '',
        tons:           _comTonsPendentes(linha.tons ?? escala.tons, escala.tonsPendentes),
        versaoServidor: linha.atualizado_em ?? null,
        path,
      });

      if (escala.id !== idFinal) {
        // Lê as alocações ANTES de apagar o registro temporário (remover()
        // apaga também as filhas) e as reenvia já com o ID definitivo.
        const filhas = await listarViaCursor('alocacoes', 'por_escala', IDBKeyRange.only(escala.id));
        await _anotarTrocaDeId('escalas', escala.id, idFinal);
        for (const a of filhas) await alocacoes.salvar({ ...a, escalaId: idFinal, pendenteSync: true });
        await this.remover(escala.id);
        for (const a of filhas) await alocacoes._salvar({ ...a, escalaId: idFinal }, idFinal);
      }

      return { ok: true, escala: await this.buscarPorId(idFinal) };

    } catch (e) {
      const erro = _motivoRecusa(e);
      if (erro) return { ok: false, recusado: true, erro, escala };
      console.warn('[DB 7° Tom] Sem conexão — escala será enviada depois:', e.message);
      return { ok: false, semRede: true, escala };
    }
  },

  /**
   * Envia uma escala que ficou pendente, juntando com o que outra pessoa
   * mudou enquanto isso: cada campo fica com quem mexeu nele; músicas que
   * cada um acrescentou ficam todas; observações dos dois ficam.
   * @param {Object[]|null} remotas  lista atual do servidor (null = sem conexão)
   */
  async _reenviar(id, path, remotas) {
    const minha = await this.buscarPorId(id);
    if (!minha?.pendenteSync) return { ok: true, escala: minha };
    if (!remotas) return { ok: false, escala: minha };

    let atual, base = minha.base;
    if (minha.remotoId != null) {
      atual = remotas.find(r => Number(r.id) === Number(minha.remotoId));
    } else {
      // Outra pessoa pode ter criado o mesmo culto, ou o envio anterior chegou sem a resposta voltar.
      atual = remotas.find(r => r.tipo_culto === minha.tipoCulto && r.data_iso === minha.dataISO
        && (_ehCultoFixo(minha.tipoCulto) || (r.titulo === minha.titulo && (r.hora_inicio ?? '') === (minha.horaInicio ?? ''))));
      base = { ..._retrato(minha, CAMPOS_ESCALA), musicaIds: [], observacoes: '' };
    }

    let envio = minha;
    let aviso = false;
    let daEquipe = null;
    if (atual) {
      daEquipe = _escalaDaEquipe(atual);
      envio = { ...minha, remotoId: Number(atual.id), versaoServidor: atual.atualizado_em };
      if (base) {
        const j = juntarCampos(minha, daEquipe, base, CAMPOS_ESCALA);
        envio = { ...envio, ...j.valor };
        aviso = j.juntou;
      }
      envio.tons = _comTonsPendentes(atual.tons, minha.tonsPendentes);
    }
    const r = await this._enviar(envio, path, daEquipe);
    if (r.ok && aviso) _avisarEscalaJunta(envio);
    return r.semRede ? { ok: false, escala: minha } : r;
  },

  /** Envia os tons mudados sem internet (a escala já precisa existir no servidor). */
  async _enviarTons(id) {
    const escala = await this.buscarPorId(id);
    if (!escala?.remotoId || escala.pendenteSync) return;
    const faltam = { ...(escala.tonsPendentes ?? {}) };
    let versao = escala.versaoServidor;
    for (const [musicaId, tom] of Object.entries(faltam)) {
      if (Number(musicaId) < 0) continue;
      let r;
      try { r = await definirTomEscala(escala.remotoId, Number(musicaId), tom); } catch (e) { r = { error: e }; }
      const motivo = r.error ? _motivoRecusa(r.error) : null;
      if (r.error && !motivo) break;
      delete faltam[musicaId];
      if (motivo) _avisarRecusa('A mudança de tom', motivo);
      else versao = r.data?.atualizadoEm ?? versao;
    }
    const resta = Object.keys(faltam).length ? faltam : null;
    await this.salvar({ ...escala, tonsPendentes: resta, versaoServidor: versao });
  },

  /** Reenvia escalas pendentes e, em seguida, os tons e as alocações pendentes. */
  async sincronizarPendentes(path) {
    if (!path) return;
    const pendentes = (await listarViaCursor('escalas')).filter(e => e.pendenteSync);
    const remotas   = pendentes.length ? await _lerRemoto('listar_escalas_por_path', path) : null;
    if (pendentes.length && !remotas) return;
    for (const escala of pendentes) {
      const r = await _umPorVez(() => this._reenviar(escala.id, path, remotas));
      if (r.recusado) {
        // Desiste do envio: a próxima leitura traz a versão que vale para todos.
        if (escala.remotoId == null) await this.remover(escala.id);
        else await this.salvar({ ...escala, pendenteSync: false, base: null });
        _avisarRecusa(`A mudança na escala de ${_dataBR(escala.dataISO)}`, r.erro);
      }
    }
    for (const e of (await listarViaCursor('escalas')).filter(x => x.tonsPendentes)) {
      await _umPorVez(() => this._enviarTons(e.id));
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
    const { herdada, escalaOrigemId, liderHerdado, ...limpa } = alocacao;
    if (liderHerdado) delete limpa.lider;
    return executar('alocacoes', 'readwrite', (tx) =>
      tx.objectStore('alocacoes').put({
        instrumento: '', observacoes: '', pendenteSync: false,
        ...limpa,
        criadoEm: limpa.criadoEm || new Date().toISOString(),
      })
    );
  },
  async buscarPorEscala(idPedido) {
    const escalaId = await _idAtual('escalas', idPedido);
    const proprias = await listarViaCursor('alocacoes', 'por_escala', IDBKeyRange.only(escalaId));

    const escala = await escalas.buscarPorId(escalaId);
    if (escala?.tipoCulto !== 'ensaio-sexta') return proprias;

    const sabado = await _acharEscalaDoDia(_somarDiasISO(escala.dataISO, await _diasEnsaioAteCulto()), 'sabado-manha');
    if (!sabado) return proprias;

    const doSabado  = await listarViaCursor('alocacoes', 'por_escala', IDBKeyRange.only(sabado.id));
    const jaNaSexta = new Set(proprias.map(a => a.cpf));
    // Líder do ensaio: o escolhido nele ou, sem escolha, o do culto principal.
    const liderSabado = proprias.some(a => a.lider) ? null : doSabado.find(a => a.lider)?.cpf;
    const herdadas  = doSabado
      .filter(a => !jaNaSexta.has(a.cpf))
      .map(a => ({ ...a, lider: a.cpf === liderSabado, escalaId, herdada: true, escalaOrigemId: sabado.id }));

    return [...proprias.map(a => (a.cpf === liderSabado ? { ...a, lider: true, liderHerdado: true } : a)), ...herdadas];
  },
  /** A pessoa é a líder da banda desta escala? */
  async ehLider(escalaId, cpf) {
    return (await this.buscarPorEscala(escalaId)).some(a => a.cpf === cpf && a.lider);
  },
  /** Quem já foi líder da banda em alguma escala guardada no aparelho. */
  async listarLideres() {
    return [...new Set((await listarViaCursor('alocacoes')).filter(a => a.lider).map(a => a.cpf))];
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
   * @param {{escalaId:number, cpf:string, instrumento?:string, observacoes?:string, lider?:boolean}} alocacao
   * @param {number} escalaRemotoId
   * @returns {Promise<{ok: boolean}>}
   */
  salvarRemoto(alocacao, escalaRemotoId) { return _umPorVez(() => this._salvar(alocacao, escalaRemotoId)); },

  async _salvar(pedida, remotoPedido) {
    const alocacao       = { ...pedida, escalaId: await _idAtual('escalas', pedida.escalaId) };
    const escalaRemotoId = remotoPedido ?? (alocacao.escalaId > 0 ? alocacao.escalaId : null);
    if (!escalaRemotoId) {
      if (alocacao.lider) await this._umLiderSo(alocacao);
      await this.salvar({ ...alocacao, pendenteSync: true });
      _avisarPendencias();
      return { ok: false };
    }
    await _esquecerRemocao(_chaveRemocao('alocacao', Number(escalaRemotoId), alocacao.cpf));
    try {
      const { data, error } = await supabase.rpc('salvar_alocacao', {
        escala_id_input:    escalaRemotoId,
        usuario_cpf_input:  alocacao.cpf,
        instrumento_input:  alocacao.instrumento ?? '',
        observacoes_input:  alocacao.observacoes ?? '',
        lider_input:        alocacao.liderHerdado ? undefined : alocacao.lider,
      });
      if (error) throw error;
      if (alocacao.lider) await this._umLiderSo(alocacao);
      await this.salvar({ ...alocacao, pendenteSync: false });
      await _anotarVersao(alocacao.escalaId, data?.atualizadoEm);
      return { ok: true };
    } catch (e) {
      const erro = _motivoRecusa(e);
      if (erro) return { ok: false, recusado: true, erro };
      console.warn('[DB 7° Tom] Sem conexão — alocação salva só localmente:', e.message);
      if (alocacao.lider) await this._umLiderSo(alocacao);
      await this.salvar({ ...alocacao, pendenteSync: true });
      _avisarPendencias();
      return { ok: false };
    }
  },

  /** Cada escala tem um líder: quem era deixa de ser (no servidor, a mesma chamada já faz isso). */
  async _umLiderSo({ escalaId, cpf, liderHerdado }) {
    if (liderHerdado) return;
    const daEscala = await listarViaCursor('alocacoes', 'por_escala', IDBKeyRange.only(escalaId));
    for (const a of daEscala) if (a.lider && a.cpf !== cpf) await this.salvar({ ...a, lider: false });
  },

  /**
   * Remove uma alocação no Supabase (remover_alocacao) e local.
   * @param {number} escalaId         — id local
   * @param {string} cpf
   * @param {number} [escalaRemotoId] — id remoto, se sincronizado
   * @returns {Promise<{ok: boolean}>}
   */
  async removerRemoto(idPedido, cpf, remotoPedido) {
    const escalaId       = await _idAtual('escalas', idPedido);
    const escalaRemotoId = remotoPedido ?? (escalaId > 0 ? escalaId : null);
    const r = escalaRemotoId
      ? await _removerOuEnfileirar({ tipo: 'alocacao', id: Number(escalaRemotoId), cpf })
      : { ok: true };                          // a escala ainda nem foi ao servidor
    if (!r.recusado) await this.remover(escalaId, cpf);
    if (r.ok) await _anotarVersao(escalaId, r.data?.atualizadoEm);
    _avisarPendencias();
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
  async buscarPorId(idPedido) {
    const id = await _idAtual('eventos', idPedido);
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
    const lista      = (data ?? []).filter(r => !naFila.has(_chaveRemocao('evento', Number(r.id))));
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
   * Cria ou edita um evento no Supabase (salvar_evento) e espelha localmente.
   * As respostas continuam com ele quando é editado. Respostas
   * dadas enquanto o evento ainda tinha ID temporário são movidas e
   * reenviadas com o ID definitivo.
   * @param {Object} evento
   * @param {string} path
   * @returns {Promise<{ ok: boolean, evento: Object, recusado?: boolean, erro?: string }>}
   *          recusado = o servidor disse não; nada foi gravado no aparelho.
   */
  salvarRemoto(evento, path) { return _umPorVez(() => this._salvar(evento, path)); },

  async _salvar(evento, path) {
    const idTemp = evento.id ?? _novoIdTemporario();
    const base   = { ...evento, id: idTemp };

    const offline = async () => {
      await this.salvar({ ...base, path, pendenteSync: true });
      _avisarPendencias();
      return { ok: false, evento: await this.buscarPorId(idTemp) };
    };

    if (!path) return offline();

    try {
      const { data, error } = await supabase.rpc('salvar_evento', {
        evento_id_input:   base.remotoId ?? null,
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

      return { ok: true, evento: await this._gravarEnviado(base, Number(linha.id), path) };

    } catch (e) {
      const erro = _motivoRecusa(e);
      if (erro) return { ok: false, recusado: true, erro, evento: base };
      console.warn('[DB 7° Tom] Sem conexão — evento salvo só localmente:', e.message);
      return offline();
    }
  },

  /** O evento já está no servidor: grava com o ID definitivo e leva junto as respostas. */
  async _gravarEnviado(evento, idFinal, path) {
    await this.salvar({ ...evento, id: idFinal, remotoId: idFinal, pendenteSync: false, path });
    if (evento.id !== idFinal) {
      const filhas = await listarViaCursor('respostas', 'por_evento', IDBKeyRange.only(evento.id));
      await _anotarTrocaDeId('eventos', evento.id, idFinal);
      for (const r of filhas) await respostas.salvar({ ...r, eventoId: idFinal, pendenteSync: true });
      await this.remover(evento.id);
      for (const r of filhas) await respostas._salvar({ ...r, eventoId: idFinal }, idFinal);
    }
    // Só depois das respostas: com as inscrições encerradas, o servidor não as aceitaria.
    if (evento.aberto === false && evento.remotoId == null) await _enviarOuEnfileirar({ tipo: 'encerrar', id: idFinal });
    return this.buscarPorId(idFinal);
  },

  /** Exclui o evento e as respostas dele. Sem internet, some daqui e a exclusão vai para a fila. */
  async removerRemoto(idPedido) {
    const evento = await this.buscarPorId(idPedido);
    if (!evento) return { ok: true };
    const r = evento.remotoId == null ? { ok: true } : await _removerOuEnfileirar({ tipo: 'evento', id: Number(evento.remotoId) });
    if (!r.recusado) await this.remover(evento.id);
    _avisarPendencias();
    return r;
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
      _avisarPendencias();
      return { ok: false };
    }
    const r = await _removerOuEnfileirar({ tipo: 'encerrar', id: Number(evento.remotoId) });
    if (!r.recusado) await this.salvar({ ...evento, aberto: false });
    return r;
  },

  /** Reenvia eventos pendentes e, em seguida, as respostas pendentes. */
  async sincronizarPendentes(path) {
    if (!path) return;
    const pendentes = (await listarViaCursor('eventos')).filter(e => e.pendenteSync);
    const remotos   = pendentes.length ? await _lerRemoto('listar_eventos_por_path', path) : null;
    if (pendentes.length && !remotos) return;
    for (const { id } of pendentes) {
      let evento;
      const r = await _umPorVez(async () => {
        evento = await this.buscarPorId(id);
        if (!evento?.pendenteSync) return { ok: true };
        // O envio anterior pode ter chegado sem a resposta voltar: não cria em dobro.
        const igual = evento.remotoId == null && remotos.find(x => x.titulo === evento.titulo && x.data_iso === evento.dataISO && x.tipo === evento.tipo
          && (x.hora_inicio ?? '') === (evento.horaInicio ?? '') && x.criador_cpf === evento.criadorCPF);
        if (igual) { await this._gravarEnviado(evento, Number(igual.id), path); return { ok: true }; }
        return this._salvar(evento, path);
      });
      if (r.recusado) {
        // Edição recusada: a próxima leitura traz a versão que vale para todos.
        if (evento.remotoId == null) await this.remover(evento.id);
        else await this.salvar({ ...evento, pendenteSync: false });
        _avisarRecusa(`${evento.remotoId == null ? 'A criação de' : 'A mudança em'} "${evento.titulo}"`, r.erro);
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
  async buscarPorEvento(idPedido) {
    const eventoId = await _idAtual('eventos', idPedido);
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
  salvarRemoto(resposta, eventoRemotoId) { return _umPorVez(() => this._salvar(resposta, eventoRemotoId)); },

  async _salvar(pedida, remotoPedido) {
    const resposta       = { ...pedida, eventoId: await _idAtual('eventos', pedida.eventoId) };
    const eventoRemotoId = remotoPedido ?? (resposta.eventoId > 0 ? resposta.eventoId : null);
    if (!eventoRemotoId) {
      await this.salvar({ ...resposta, pendenteSync: true });
      _avisarPendencias();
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
      _avisarPendencias();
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
  async removerRemoto(idPedido, cpf, remotoPedido) {
    const eventoId       = await _idAtual('eventos', idPedido);
    const eventoRemotoId = remotoPedido ?? (eventoId > 0 ? eventoId : null);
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
let _limpezas      = 0;      // quantas vezes o aparelho foi esvaziado (ver comCopia)
let _enviando      = null;

/** Envia tudo o que foi feito sem internet. Músicas antes das escalas que as usam. */
function enviarPendentes(path) {
  if (!path) return Promise.resolve();
  _enviando ??= (async () => {
    const passo = async (nome, fn) => {
      try { await fn(); } catch (e) { console.warn(`[DB 7° Tom] Envio (${nome}) falhou:`, e?.message ?? e); }
    };
    await passo('fila',    () => _enviarRemocoes(path));
    await passo('músicas', () => musicas.sincronizarPendentes(path));
    await passo('escalas', () => escalas.sincronizarPendentes(path));
    await passo('eventos', () => eventos.sincronizarPendentes(path));
  })().finally(() => { _enviando = null; _avisarPendencias(); });
  return _enviando;
}

/**
 * Quantas mudanças feitas neste aparelho ainda não chegaram ao servidor.
 * @param {{ recusadas?: boolean }} [opcoes]  false = sem as músicas que esperam uma decisão da pessoa
 */
async function contarPendentes({ recusadas = true } = {}) {
  const stores = ['musicas', 'escalas', 'alocacoes', 'eventos', 'respostas'];
  const listas = await Promise.all(stores.map(s => listarViaCursor(s)));
  return listas.flat().reduce((n, r) => n + (r.pendenteSync && (recusadas || !r.recusa) ? 1 : 0) + Object.keys(r.tonsPendentes ?? {}).length, 0)
    + (await _lerFila()).length;
}

/**
 * Espera a rede por pouco tempo antes de desenhar uma tela. Se ela demorar, a
 * tela abre com o que está no aparelho e se atualiza quando a resposta chegar.
 */
async function esperarPouco(promessa, ms = 1500) {
  let demorou = false;
  const fim = Promise.resolve(promessa).then(
    (r) => { if (demorou && r) document.dispatchEvent(new CustomEvent('7tom:dados-atualizados')); return r; },
    () => null);
  return Promise.race([fim, new Promise(ok => setTimeout(() => { demorou = true; ok(null); }, ms))]);
}

/**
 * Consulta que só o servidor responde (painel, acessos, chamados), com a última
 * resposta guardada no aparelho para quando não houver internet.
 * @returns {Promise<{data, error, salvoEm?: string}>} salvoEm = veio do aparelho
 */
async function comCopia(nome, buscar) {
  const guardada = await copiaGuardada(nome);
  const limpezas = _limpezas;
  const busca = buscar().then(async (r) => {
    if (!r.error && limpezas === _limpezas) await config.set(`copia:${nome}`, r.data);   // quem pediu já saiu? não guarda
    return r;
  });
  if (!guardada) return busca;
  const r = await Promise.race([busca, new Promise(ok => setTimeout(() => ok(null), 4000))]);
  if (r && !(r.error && faltouRede(r.error))) return r;
  return guardada;
}

/** A última resposta guardada, para mostrar na hora enquanto comCopia() busca a nova. null = nunca houve. */
async function copiaGuardada(nome) {
  const c = await executar('config', 'readonly', (tx) => tx.objectStore('config').get(`copia:${nome}`));
  return c ? { data: c.valor, error: null, salvoEm: c.atualizadoEm } : null;
}

/**
 * Quem gerencia abre Acessos, Chamados e o painel sem internet mesmo que nunca
 * tenha entrado neles: guarda a primeira cópia, e a renova de hora em hora.
 */
async function guardarCopias({ administrador }) {
  const buscas = { acessos: () => carregarAcessos(300), chamados: listarChamados };
  if (administrador) Object.assign(buscas, { gestao: carregarPainelGestao, links: carregarPainelLinks });
  await Promise.all(Object.entries(buscas).map(async ([nome, buscar]) => {
    const guardada = await copiaGuardada(nome);
    if (guardada && Date.now() - Date.parse(guardada.salvoEm) < 60 * 60 * 1000) return;
    await comCopia(nome, buscar);
  }));
}

function sincronizarTudo(path) {
  if (!path) return Promise.resolve(false);
  if (_sincronizando) return _sincronizando;
  _sincronizando = (async () => {
    const passo = async (nome, fn) => {
      try { await fn(); } catch (e) { console.warn(`[DB 7° Tom] Sincronização (${nome}) falhou:`, e?.message ?? e); }
    };
    await enviarPendentes(path);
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
      passo('links das músicas',  () => linksMusicas.sincronizarDeRemoto()),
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
    // O que foi marcado aqui e ainda não foi enviado continua valendo neste aparelho.
    const lista = (await _lerFila()).filter(r => r.tipo === 'indisponivel').reduce((l, r) => this._aplicar(l, r), data);
    await config.set('indisponiveis', lista);
    return lista;
  },
  _aplicar(lista, { dono, id: dataISO, indisponivel, motivo }) {
    const nova = lista.filter(i => !(i.cpf === dono && i.dataISO === dataISO));
    if (indisponivel) nova.push({ cpf: dono, dataISO, motivo });
    return nova.sort((a, b) => a.dataISO.localeCompare(b.dataISO));
  },
  /** Sem internet, fica na fila. @returns {{ok:boolean, pendente?:boolean, erro?:string}} */
  async definir(cpf, dataISO, indisponivel, motivo = '') {
    if (indisponivel && dataISO < _hojeLocal()) return { ok: false, erro: 'Escolha uma data de hoje em diante.' };
    const item = { tipo: 'indisponivel', id: dataISO, dono: cpf, indisponivel: !!indisponivel, motivo };
    const r = await _removerOuEnfileirar(item);
    if (r.recusado) return r;
    await config.set('indisponiveis', this._aplicar(await this.listar(), item));
    return { ok: true, pendente: !r.ok };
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
    if ((await _remocoesNaFila()).has('agenda:igreja')) return null;   // a daqui ainda vai ser enviada
    await config.set('agendaIgreja', data);
    return data;
  },
  /** Sem internet, fica na fila. @returns {{ok:boolean, pendente?:boolean, erro?:string}} */
  async salvar(cultos) {
    const r = await _removerOuEnfileirar({ tipo: 'agenda', id: 'igreja', cultos });
    if (r.recusado) return r;
    await config.set('agendaIgreja', r.data ?? cultos.map(c => ({ ...c, tipo: c.tipoCulto === 'ensaio-sexta' ? 'ensaio-oficial' : 'culto' })));
    return { ok: true, pendente: !r.ok };
  },
};

/* ═══════════════════════════════════════════════════════════════════
   ■ CIFRA CLUB E LETRAS (ajustes do administrador; ver links-musica.js)
═══════════════════════════════════════════════════════════════════ */
const linksMusicas = {
  obter: () => config.get('linksMusicas'),
  async sincronizarDeRemoto() {
    const { data, error } = await obterLinksMusica();
    if (error || !data) return null;
    await config.set('linksMusicas', data);
    return data;
  },
  /** "Não achei": chega ao painel do administrador. Sem internet, fica na fila. */
  async naoAchei(musicaId, site) {
    const id = (await musicas.buscarPorId(musicaId))?.remotoId;
    if (!id) return { ok: false, recusado: true };   // a música ainda nem chegou ao servidor
    return _removerOuEnfileirar({ tipo: 'naoAchada', id: Number(id), cpf: site });
  },
};

/** Tom de uma música numa escala. Sem internet, fica guardado na escala e vai depois. */
function definirTomNaEscala(pedida, musicaId, tom) {
  return _umPorVez(async () => {
    const escala = pedida ? await escalas.buscarPorId(pedida.id) : null;
    if (!escala) return { ok: false, erro: 'Escala não encontrada.' };
    await escalas.salvar({
      ...escala,
      tons:          _comTonsPendentes(escala.tons, { [musicaId]: tom }),
      tonsPendentes: { ...(escala.tonsPendentes ?? {}), [musicaId]: tom },
    });
    if (!escala.remotoId || escala.pendenteSync) { _avisarPendencias(); return { ok: true, pendente: true }; }
    await escalas._enviarTons(escala.id);
    const pendente = !!(await escalas.buscarPorId(escala.id))?.tonsPendentes;
    if (pendente) _avisarPendencias();
    return { ok: true, pendente };
  });
}

/* ═══════════════════════════════════════════════════════════════════
   ■ PERFIL, CHAMADOS E FALHAS
   Vão para a fila quando não há internet; as telas mostram na hora.
═══════════════════════════════════════════════════════════════════ */
const perfil = {
  guardar: (cpf, nome, instrumentos) => _enfileirarRemocao({ tipo: 'perfil', id: 'eu', dono: cpf, cpf, nome, instrumentos }),
  esquecer: async () => { await _mudarRemocoes(fila => fila.filter(r => r.tipo !== 'perfil')); },
  temPendente: async () => (await _lerFila()).some(r => r.tipo === 'perfil'),
};

const chamados = {
  /**
   * Chamados do servidor (ou a última cópia) com o que foi escrito aqui e ainda não foi enviado.
   * soGuardados = sem esperar o servidor; null se nunca houve cópia.
   */
  async listar(autorNome, { soGuardados = false } = {}) {
    const r = soGuardados ? await copiaGuardada('chamados') : await comCopia('chamados', listarChamados);
    if (!r) return null;
    const fila = (await _lerFila()).filter(x => /^chamado/.test(x.tipo));
    if (r.error && !(faltouRede(r.error) && fila.length)) return r;
    const lista = structuredClone(Array.isArray(r.data) ? r.data : []);
    for (const x of fila) {
      if (x.tipo === 'chamado') {
        lista.unshift({
          id: x.id, naoEnviado: true, categoria: x.categoria, assunto: x.assunto, status: 'aberto', autorNome,
          criadoEm: x.em, atualizadoEm: x.em, mensagens: [{ em: x.em, texto: x.texto, doSuporte: false, autorNome }],
        });
        continue;
      }
      const c = lista.find(y => y.id === x.id);
      if (!c) continue;
      if (x.tipo === 'chamadoStatus') c.status = x.status;
      else c.mensagens = [...(c.mensagens ?? []), { em: x.em, texto: x.texto, doSuporte: !!x.doSuporte, autorNome, naoEnviada: true }];
    }
    return { ...r, data: lista, error: null };
  },
  abrir: (categoria, assunto, texto) =>
    _removerOuEnfileirar({ tipo: 'chamado', id: _novoIdTemporario(), categoria, assunto, texto }),
  async responder(id, texto, doSuporte) {
    if (id > 0) return _removerOuEnfileirar({ tipo: 'chamadoResposta', id, cpf: _novoIdTemporario(), texto, doSuporte });
    // O chamado ainda nem foi enviado: o texto novo vai junto com ele.
    await _mudarRemocoes(fila => fila.map(r => (r.tipo === 'chamado' && r.id === id ? { ...r, texto: `${r.texto}\n\n${texto}` } : r)));
    return { ok: false };
  },
  mudarStatus: (id, status) => _removerOuEnfileirar({ tipo: 'chamadoStatus', id, status }),
};

const falhas = {
  async resolver(ids) {
    const r = await _removerOuEnfileirar({ tipo: 'falhas', id: ids[0], ids });
    const copia = r.recusado ? null : await config.get('copia:gestao');
    if (copia?.falhas) await config.set('copia:gestao', { ...copia, falhas: copia.falhas.filter(f => f.ids[0] !== ids[0]) });
    return r;
  },
};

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

/**
 * A sessão acabou no servidor: apaga os dados do aparelho, menos o que ainda não
 * foi enviado. Se a mesma pessoa entrar de novo, vai; se entrar outra, prepararDono apaga.
 */
async function apagarMenosPendentes() {
  await _umPorVez(_manterPendentes);
  await _depoisDaSincronizacao(() => _umPorVez(_manterPendentes));
}

/** Uma atualização que já estava no meio não pode regravar a equipe de quem saiu. */
async function _depoisDaSincronizacao(apagar) {
  const emAndamento = _sincronizando;
  if (!emAndamento || temSessaoRemota()) return;
  await emAndamento.catch(() => {});
  if (!temSessaoRemota()) await apagar();
}

async function _manterPendentes() {
  _limpezas++;
  const [m, e, a, v, r] = await Promise.all(['musicas', 'escalas', 'alocacoes', 'eventos', 'respostas'].map(s => listarViaCursor(s)));
  const ficam = {
    musicas:   m.filter(x => x.pendenteSync),
    alocacoes: a.filter(x => x.pendenteSync),
    respostas: r.filter(x => x.pendenteSync),
  };
  const pais = (filhas, campo) => new Set(filhas.map(f => f[campo]));
  const comEscala = pais(ficam.alocacoes, 'escalaId'), comEvento = pais(ficam.respostas, 'eventoId');
  ficam.escalas = e.filter(x => x.pendenteSync || x.tonsPendentes || comEscala.has(x.id));
  ficam.eventos = v.filter(x => x.pendenteSync || comEvento.has(x.id));
  const mapas = new Set(ficam.musicas.map(x => _chaveMapa(x.id)));
  ficam.config = (await listarViaCursor('config')).filter(c =>
    c.chave === 'dono' || c.chave === CHAVE_REMOCOES || c.chave.startsWith('idTrocado:') || mapas.has(c.chave));
  const db = await abrirConexao();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(SCHEMA.map(s => s.nome), 'readwrite');
    SCHEMA.forEach(({ nome }) => {
      const store = tx.objectStore(nome);
      store.clear();
      (ficam[nome] ?? []).forEach(x => store.put(x));
    });
    tx.oncomplete = () => resolve();
    tx.onerror    = () => reject(tx.error);
    tx.onabort    = () => reject(tx.error ?? new Error('Transação abortada.'));
  });
}

/** Apaga todos os dados do aparelho (ao sair da conta). */
async function apagarDadosLocais() {
  await _apagarTudo();
  await _depoisDaSincronizacao(_apagarTudo);
}

async function _apagarTudo() {
  _limpezas++;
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

/**
 * Departamental e Coordenador: passa a trabalhar em outra igreja. O que foi feito
 * na atual precisa ter sido enviado; depois o aparelho fica só com os dados da nova.
 * @returns {Promise<{ ok: boolean, erro?: string }>}
 */
async function trocarIgreja(atual, nova) {
  tentarRedeDeNovo();
  if (await contarPendentes()) await enviarPendentes(atual);
  if (await contarPendentes()) {
    return { ok: false, erro: 'Há mudanças desta igreja esperando envio. Conecte à internet, espere enviar e troque de novo.' };
  }
  await _sincronizando?.catch(() => {});
  const r = await _umPorVez(async () => {
    const { error } = await escolherIgreja(nova);
    if (error) {
      return { ok: false, erro: faltouRede(error) ? 'Trocar de igreja precisa de internet.' : _motivoRecusa(error) ?? 'Não foi possível trocar de igreja agora. Tente de novo.' };
    }
    const dono = await config.get('dono');
    await _apagarTudo();
    if (dono) await config.set('dono', dono);
    return { ok: true };
  });
  if (r.ok) await sincronizarTudo(nova);
  return r;
}

/* ═══════════════════════════════════════════════════════════════════
   ■ EXPORTAÇÃO PÚBLICA
═══════════════════════════════════════════════════════════════════ */
export const DB = {
  abrirConexao,
  limparDadosAntigos,
  sincronizarTudo,
  enviarPendentes,
  contarPendentes,
  esperarPouco,
  comCopia,
  copiaGuardada,
  guardarCopias,
  perfil,
  chamados,
  falhas,
  apagarDadosLocais,
  apagarMenosPendentes,
  prepararDono,
  trocarIgreja,
  temDadosLocais,
  indisponiveis,
  alteracoesBanda,
  agendaIgreja,
  linksMusicas,
  definirTomNaEscala,
  usuarios,
  musicas,
  escalas,
  alocacoes,
  eventos,
  respostas,
  config,
};
