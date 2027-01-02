/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — demo-servidor.js
 *  Servidor fictício da demonstração
 *
 *  Responde às mesmas funções do banco (sessao_entrar + api_*), no mesmo
 *  formato e com as mesmas regras de papel, mas lê e grava só no
 *  localStorage deste aparelho. Não conhece o endereço do Supabase e
 *  não faz nenhuma chamada de rede.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { chaveLocal } from './demo-modo.js';
import { criarBase, hojeISO, IGREJA, VERSAO_BASE } from './demo-dados.js';

const CHAVE_ESTADO = chaveLocal('estado');
const PADRAO = ['sabado-manha', 'domingo-noite', 'quarta-noite', 'ensaio-sexta'];

let _b = null;

function base() {
  if (_b) return _b;
  try { _b = JSON.parse(localStorage.getItem(CHAVE_ESTADO) || 'null'); } catch { _b = null; }
  // As datas são relativas a hoje: base de outro dia, ou de outra versão, é refeita.
  if (_b?.criadaEm !== hojeISO() || _b.versao !== VERSAO_BASE) { _b = criarBase(); gravar(); }
  return _b;
}
function gravar() {
  try { localStorage.setItem(CHAVE_ESTADO, JSON.stringify(_b)); } catch { /* fica só na memória */ }
}
export function resetarBase() { _b = criarBase(); gravar(); }

/* ─── Regras ─────────────────────────────────────────────────────── */
const falhar = (msg) => { throw new Error(msg); };
const texto  = (v, max) => String(v ?? '').trim().slice(0, max);
const agora  = () => new Date().toISOString();
const novoId = () => base().proximoId++;
const gestor = (u) => ['diretor', 'associado'].includes(u.papel);
const exigeGestor = (u) => { if (!gestor(u)) falhar('Apenas o Diretor ou o Associado podem fazer isso.'); };
const porUid = (uid) => base().usuarios.find(u => u.uid === uid);
const achar  = (lista, id, nome) => base()[lista].find(x => x.id === Number(id)) ?? falhar(`${nome} não encontrado(a).`);

function sessao(token) {
  return base().usuarios.find(u => token === `demo-${u.uid}` && u.ativo) ?? falhar('SESSAO_INVALIDA');
}
function registrar(acao, ator, alvo, detalhe = '') {
  base().registro.unshift({ id: novoId(), em: agora(), acao, atorUid: ator.uid, alvoUid: alvo.uid, alvoNome: alvo.nome, detalhe });
}
function avisarMudanca(u, e, detalhe) {
  base().alteracoesBanda.unshift({ id: novoId(), escalaId: e.id, autor: u.nome, detalhe, criadoEm: agora() });
}
/** O líder da banda só conduz a escala em que foi escolhido (e o ensaio dela, se ele não tiver outro líder). */
function podeConduzir(u, e) {
  const esta = (x) => x.alocacoes.some(a => a.uid === u.uid && a.lider);
  if (esta(e)) return true;
  if (e.tipoCulto !== 'ensaio-sexta' || e.alocacoes.some(a => a.lider)) return false;
  const dia = (t) => base().agenda.find(c => c.tipoCulto === t).diaSemana;
  const dias = ((dia('sabado-manha') - dia('ensaio-sexta') + 7) % 7) || 7;
  const [a, m, d] = e.dataISO.split('-').map(Number);
  const culto = new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
  return base().escalas.some(x => x.tipoCulto === 'sabado-manha' && x.dataISO === culto && esta(x));
}

const jMembro = (m, quem) => ({
  uid: m.uid, nome: m.nome, papel: m.papel, instrumentos: m.instrumentos, instrumentoPrincipal: m.instrumentoPrincipal ?? '', ativo: m.ativo,
  ...(gestor(quem) && { senhaProvisoria: m.senhaProvisoria }),
  ...(m.uid === quem.uid && { cpf: m.cpf, path: m.path }),
  ...(quem.papel === 'diretor' && { cpfMascarado: `${m.cpf.slice(0, 3)}.***.***-**` }),
});
const jEu = (u) => ({ ...jMembro(u, u), senhaProvisoria: false, path: u.path });
const senhaNova = () => `demo${Math.floor(1000 + Math.random() * 9000)}`;

/** Só quem o líder pode gerir: Músico e Convidado (ou a própria pessoa). */
function alvoDaGestao(u, uid, { proprio = false } = {}) {
  exigeGestor(u);
  const m = porUid(uid) ?? falhar('Membro não encontrado.');
  if (m.uid === u.uid) { if (!proprio) falhar('Você não pode fazer isso com a própria conta.'); }
  else if (gestor(m)) falhar('Só o administrador pode alterar líderes.');
  return m;
}
const PAPEIS_BASE = ['musico', 'convidado'];

/* ─── Funções (mesmos nomes e parâmetros do banco) ───────────────── */
const FUNCOES = {
  sessao_entrar({ cpf_input }) {
    const u = base().usuarios.find(x => x.cpf === cpf_input);
    if (!u) return { ok: false, erro: 'CPF ou senha incorretos.' };
    u.ultimoAcesso = agora();
    return { ok: true, token: `demo-${u.uid}`, usuario: jEu(u) };
  },
  sessao_sair: () => null,

  api_sincronizar({ token_input }) {
    const u = sessao(token_input), b = base();
    return {
      servidorEm: agora(), agenda: b.agenda, usuario: jEu(u),
      equipe: b.usuarios.filter(m => m.ativo || gestor(u)).map(m => jMembro(m, u)),
      musicas: b.musicas, escalas: b.escalas, eventos: b.eventos,
      alteracoesBanda: gestor(u) ? b.alteracoesBanda.map(a => {
        const e = b.escalas.find(x => x.id === a.escalaId);
        return e && { ...a, dataISO: e.dataISO, titulo: e.titulo || e.tipoCulto };
      }).filter(Boolean) : [],
      indisponiveis: b.indisponiveis.filter(i => i.dataISO >= hojeISO())
        .map(i => ({ ...i, motivo: i.uid === u.uid ? i.motivo : null })),
    };
  },

  api_links_musica({ token_input }) { sessao(token_input); return { tocar: null, cantar: null, perguntar: false, musicas: {} }; },

  /* Músicas */
  api_salvar_musica(a) {
    exigeGestor(sessao(a.token_input));
    if (!texto(a.titulo_input, 200)) falhar('Título obrigatório.');
    let m = a.musica_id_input != null ? achar('musicas', a.musica_id_input, 'Música') : null;
    if (!m) { m = { id: novoId(), path: IGREJA }; base().musicas.push(m); }
    return Object.assign(m, {
      titulo: texto(a.titulo_input, 200), autor: texto(a.autor_input, 200), tom: texto(a.tom_input, 4), cifra: a.cifra_input ?? '',
      urlPartitura: texto(a.url_partitura_input, 1000), tags: a.tags_input ?? [], colecao: texto(a.colecao_input, 60), atualizadoEm: agora(),
    });
  },
  api_excluir_musica({ token_input, musica_id_input }) {
    exigeGestor(sessao(token_input));
    base().musicas = base().musicas.filter(m => m.id !== musica_id_input);
    base().escalas.forEach(e => { e.musicaIds = e.musicaIds.filter(i => i !== musica_id_input); });
    return null;
  },
  api_listar_extras_musicas: ({ token_input }) => { sessao(token_input); return []; },
  api_buscar_mapa_acordes({ token_input, musica_id_input }) { sessao(token_input); return base().mapas[musica_id_input] ?? null; },
  api_salvar_extras_musica(a) {
    exigeGestor(sessao(a.token_input));
    const m = achar('musicas', a.musica_id_input, 'Música');
    if (a.colecao_input) m.colecao = a.colecao_input;
    if (a.mapa_acordes_input) base().mapas[m.id] = a.mapa_acordes_input;
    return null;
  },

  /* Escalas */
  api_salvar_escala(a) {
    const u = sessao(a.token_input), b = base();
    const atual = a.escala_id_input != null ? achar('escalas', a.escala_id_input, 'Escala') : null;
    if (!gestor(u) && !(atual && podeConduzir(u, atual))) exigeGestor(u);
    const musicaIds = [...new Set(a.musica_ids_input ?? [])].filter(i => b.musicas.some(m => m.id === i));
    const observacoes = texto(a.observacoes_input, 4000);
    if (!gestor(u)) {
      const antes = { ids: String(atual.musicaIds), obs: atual.observacoes };
      Object.assign(atual, { musicaIds, observacoes, atualizadoEm: agora() });
      if (antes.ids !== String(musicaIds)) avisarMudanca(u, atual, 'Músicas: ' + musicaIds.map(i => b.musicas.find(m => m.id === i).titulo).join(', '));
      if (antes.obs !== observacoes) avisarMudanca(u, atual, 'Observações: ' + (observacoes || '(apagadas)').slice(0, 300));
      return atual;
    }
    if (!a.data_iso_input) falhar('Data obrigatória.');
    const tipoCulto = a.tipo_culto_input;
    const igual = (PADRAO.includes(tipoCulto) || /^semanal-/.test(tipoCulto ?? ''))
      && b.escalas.find(e => e.tipoCulto === tipoCulto && e.dataISO === a.data_iso_input && e !== atual);
    if (igual && atual) falhar('Já existe uma escala desse culto nesse dia.');
    if (igual) {
      if (musicaIds.length) igual.musicaIds = musicaIds;
      if (observacoes) igual.observacoes = observacoes;
      return igual;
    }
    const e = atual ?? { id: novoId(), alocacoes: [], tons: {} };
    if (!atual) b.escalas.push(e);
    return Object.assign(e, {
      tipo: { 'ensaio-sexta': 'ensaio-oficial', 'ensaio-extra': 'ensaio-extra', 'evento-especial': 'evento-especial' }[tipoCulto] ?? 'culto',
      tipoCulto, titulo: texto(a.titulo_input, 120), dataISO: a.data_iso_input, horaInicio: texto(a.hora_inicio_input, 5),
      musicaIds, observacoes, atualizadoEm: agora(),
    });
  },
  /** Como no banco: se a escala mudou depois da versão informada, não grava e devolve a atual. */
  api_salvar_escala_conferindo({ versao_input, ...a }) {
    sessao(a.token_input);
    const e = achar('escalas', a.escala_id_input, 'Escala');
    if ((e.atualizadoEm ?? null) !== versao_input) return { mudou: true, escala: e };
    return { mudou: false, escala: FUNCOES.api_salvar_escala(a) };
  },
  api_excluir_escala({ token_input, escala_id_input }) {
    exigeGestor(sessao(token_input));
    base().escalas = base().escalas.filter(e => e.id !== escala_id_input);
    return null;
  },
  api_salvar_alocacao(a) {
    exigeGestor(sessao(a.token_input));
    const e = achar('escalas', a.escala_id_input, 'Escala');
    const m = porUid(a.membro_uid_input) ?? falhar('Membro não encontrado.');
    if (!m.ativo) falhar(`A conta de ${m.nome} está desativada.`);
    const lider = a.lider_input ?? !!e.alocacoes.find(x => x.uid === m.uid)?.lider;
    if (lider) e.alocacoes.forEach(x => { x.lider = false; });
    e.alocacoes = [...e.alocacoes.filter(x => x.uid !== m.uid), { uid: m.uid, instrumento: texto(a.instrumento_input, 40), lider }];
    return e;
  },
  api_remover_alocacao(a) {
    exigeGestor(sessao(a.token_input));
    const e = achar('escalas', a.escala_id_input, 'Escala');
    e.alocacoes = e.alocacoes.filter(x => x.uid !== a.membro_uid_input);
    return e;
  },
  api_definir_tom_escala(a) {
    const u = sessao(a.token_input), e = achar('escalas', a.escala_id_input, 'Escala');
    if (!gestor(u) && !podeConduzir(u, e)) exigeGestor(u);
    const tom = texto(a.tom_input, 4);
    if (tom) e.tons[a.musica_id_input] = tom; else delete e.tons[a.musica_id_input];
    if (!gestor(u)) {
      const titulo = base().musicas.find(m => m.id === a.musica_id_input)?.titulo ?? 'uma música';
      avisarMudanca(u, e, `Tom de ${titulo} ${tom ? 'mudou para ' + tom : 'voltou ao original'}`);
    }
    return e;
  },

  /* Eventos */
  api_salvar_evento(a) {
    const u = sessao(a.token_input); exigeGestor(u);
    if (!texto(a.titulo_input, 120) || !a.data_iso_input) falhar('Título e data são obrigatórios.');
    const campos = {
      tipo: a.tipo_input, titulo: texto(a.titulo_input, 120), dataISO: a.data_iso_input, horaInicio: texto(a.hora_inicio_input, 5),
      local: texto(a.local_input, 120), descricao: texto(a.descricao_input, 2000),
    };
    if (a.evento_id_input != null) return Object.assign(achar('eventos', a.evento_id_input, 'Evento'), campos);
    const e = { id: novoId(), ...campos, aberto: true, criadorUid: u.uid, respostas: [] };
    base().eventos.push(e);
    return e;
  },
  api_excluir_evento({ token_input, evento_id_input }) {
    exigeGestor(sessao(token_input));
    base().eventos = base().eventos.filter(e => e.id !== evento_id_input);
    return null;
  },
  api_definir_inscricoes(a) {
    exigeGestor(sessao(a.token_input));
    return Object.assign(achar('eventos', a.evento_id_input, 'Evento'), { aberto: a.aberto_input });
  },
  api_responder_evento(a) {
    const u = sessao(a.token_input), e = achar('eventos', a.evento_id_input, 'Evento');
    if (!e.aberto) falhar('As respostas para este evento foram encerradas.');
    e.respostas = e.respostas.filter(r => r.uid !== u.uid);
    if (a.status_input) e.respostas.push({ uid: u.uid, status: a.status_input, mensagem: texto(a.mensagem_input, 280) });
    return e;
  },

  /* Pessoas. Na demonstração qualquer senha de confirmação serve. */
  api_criar_membro(a) {
    const u = sessao(a.token_input); exigeGestor(u);
    if (!texto(a.nome_input, 120)) falhar('Nome obrigatório.');
    if (!PAPEIS_BASE.includes(a.papel_input)) falhar('Só o administrador cadastra líderes (Diretor ou Associado). Você pode cadastrar instrumentistas, vocais e convidados.');
    if (base().usuarios.some(m => m.cpf === a.cpf_input)) falhar('Já existe um membro com esse CPF.');
    const m = {
      uid: `demo-novo-${novoId()}`, cpf: a.cpf_input, nome: texto(a.nome_input, 120), papel: a.papel_input, instrumentos: a.instrumentos_input ?? [],
      instrumentoPrincipal: a.instrumentos_input?.[0] ?? '', ativo: true, senhaProvisoria: true, path: IGREJA,
      criadoPor: u.uid, criadoEm: agora(), ultimoAcesso: null, sessoes: 0,
    };
    base().usuarios.push(m);
    registrar('criou', u, m, `Papel: ${m.papel}`);
    return { membro: jMembro(m, u), senhaTemporaria: a.senha_inicial_input || senhaNova() };
  },
  api_editar_membro(a) {
    const u = sessao(a.token_input), m = alvoDaGestao(u, a.membro_uid_input, { proprio: true });
    if (m === u && (a.papel_input !== m.papel || !a.ativo_input)) falhar('Você não pode mudar seu próprio papel nem se desativar.');
    if (m !== u && !PAPEIS_BASE.includes(a.papel_input)) falhar('Só o administrador pode promover alguém a líder.');
    if (!texto(a.nome_input, 120)) falhar('Nome obrigatório.');
    if (a.papel_input !== m.papel) registrar('papel', u, m, `${m.papel} → ${a.papel_input}`);
    if (a.ativo_input !== m.ativo) registrar(a.ativo_input ? 'reativou' : 'desativou', u, m);
    Object.assign(m, { nome: texto(a.nome_input, 120), papel: a.papel_input, instrumentos: a.instrumentos_input ?? [], instrumentoPrincipal: a.instrumentos_input?.[0] ?? '', ativo: a.ativo_input });
    return jMembro(m, u);
  },
  api_excluir_membro(a) {
    const u = sessao(a.token_input), m = alvoDaGestao(u, a.membro_uid_input), b = base();
    registrar('excluiu', u, m, `Papel: ${m.papel}`);
    b.usuarios = b.usuarios.filter(x => x !== m);
    b.escalas.forEach(e => { e.alocacoes = e.alocacoes.filter(x => x.uid !== m.uid); });
    b.eventos.forEach(e => { e.respostas = e.respostas.filter(x => x.uid !== m.uid); });
    b.indisponiveis = b.indisponiveis.filter(x => x.uid !== m.uid);
    return { ok: true };
  },
  api_redefinir_senha_membro(a) {
    const u = sessao(a.token_input), m = alvoDaGestao(u, a.membro_uid_input);
    Object.assign(m, { senhaProvisoria: true, sessoes: 0 });
    registrar('redefiniu_senha', u, m);
    return { senhaTemporaria: senhaNova() };
  },
  api_encerrar_sessoes_membro(a) {
    const u = sessao(a.token_input), m = alvoDaGestao(u, a.membro_uid_input), aparelhos = m.sessoes;
    m.sessoes = 0;
    registrar('desconectou', u, m, `${aparelhos} aparelho(s)`);
    return { ok: true, aparelhos };
  },
  api_editar_perfil(a) {
    const u = sessao(a.token_input);
    if (!texto(a.nome_input, 120)) falhar('Nome obrigatório.');
    Object.assign(u, { nome: texto(a.nome_input, 120), instrumentos: a.instrumentos_input ?? [], instrumentoPrincipal: a.instrumentos_input?.[0] ?? '' });
    return jEu(u);
  },
  api_definir_senha: ({ token_input }) => jEu(sessao(token_input)),
  api_definir_indisponibilidade(a) {
    const u = sessao(a.token_input), b = base();
    if (!a.data_iso_input || a.data_iso_input < hojeISO()) falhar('Escolha uma data de hoje em diante.');
    b.indisponiveis = b.indisponiveis.filter(i => !(i.uid === u.uid && i.dataISO === a.data_iso_input));
    if (a.indisponivel_input) b.indisponiveis.push({ uid: u.uid, dataISO: a.data_iso_input, motivo: texto(a.motivo_input, 120) });
    return { ok: true };
  },
  api_definir_agenda(a) {
    exigeGestor(sessao(a.token_input));
    base().agenda = a.cultos_input.map(c => ({ ...c, tipo: c.tipoCulto === 'ensaio-sexta' ? 'ensaio-oficial' : 'culto' }));
    return base().agenda;
  },

  api_acessos(a) {
    const u = sessao(a.token_input); exigeGestor(u);
    return {
      servidorEm: agora(),
      membros: base().usuarios.map(({ cpf, path, instrumentos, instrumentoPrincipal, ...m }) =>
        ({ ...m, ...(u.papel === 'diretor' && { cpfMascarado: `${cpf.slice(0, 3)}.***.***-**` }) })),
      registro: base().registro.slice(0, a.limite_input ?? 300).map(r => ({
        ...r, alvoNome: r.alvoNome ?? porUid(r.alvoUid)?.nome, atorNome: porUid(r.atorUid)?.nome,
      })),
    };
  },

  /* Suporte */
  api_chamados(a) { exigeGestor(sessao(a.token_input)); return base().chamados; },
  api_chamado_abrir(a) {
    const u = sessao(a.token_input); exigeGestor(u);
    if (!texto(a.assunto_input, 120)) falhar('Escreva o assunto do chamado.');
    if (!texto(a.texto_input, 4000)) falhar('Descreva o que você precisa.');
    const c = {
      id: novoId(), criadoEm: agora(), atualizadoEm: agora(), autorUid: u.uid, autorNome: u.nome, categoria: a.categoria_input || 'duvida',
      assunto: texto(a.assunto_input, 120), status: 'aberto',
      mensagens: [{ id: novoId(), em: agora(), texto: texto(a.texto_input, 4000), doSuporte: false, autorNome: u.nome }],
    };
    base().chamados.unshift(c);
    return c;
  },
  api_chamado_responder(a) {
    const u = sessao(a.token_input); exigeGestor(u);
    const c = achar('chamados', a.chamado_id_input, 'Chamado');
    if (!texto(a.texto_input, 4000)) falhar('Escreva a mensagem.');
    c.mensagens.push({ id: novoId(), em: agora(), texto: texto(a.texto_input, 4000), doSuporte: false, autorNome: u.nome });
    if (c.status === 'resolvido') c.status = 'aberto';
    c.atualizadoEm = agora();
    return c;
  },
  api_chamado_status(a) {
    exigeGestor(sessao(a.token_input));
    return Object.assign(achar('chamados', a.chamado_id_input, 'Chamado'), { status: a.status_input, atualizadoEm: agora() });
  },
};

/** Mesmo contrato de supabase.rpc: { data, error }. */
export function rpc(nome, args = {}) {
  try {
    const fn = FUNCOES[nome];
    if (!fn) return { data: null, error: { message: 'Isto não está disponível na demonstração.' } };
    const data = structuredClone(fn(args) ?? null);
    gravar();
    return { data, error: null };
  } catch (e) {
    return { data: null, error: { message: e.message, code: 'P0001' } };
  }
}
