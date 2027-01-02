/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — auth.js
 *  Autenticação via Supabase RPC (CPF + Senha com hash bcrypt)
 *
 *  Fluxo:
 *    1. Usuário digita CPF e Senha na tela de acesso
 *    2. auth.entrar(cpf, senha) chama supabase.rpc('autenticar_usuario')
 *    3. O banco compara o hash no servidor e retorna os dados básicos
 *       — incluindo `senha_provisoria`, usado pelo router.js para
 *       decidir se o usuário precisa ser preso na tela de onboarding
 *    4. Sessão criada em localStorage (o app abre offline no culto)
 *    5. Router navega para o dashboard (ou onboarding, se pendente)
 *    6. auth.sair() limpa a sessão e volta para #acesso
 *
 *  Sessão:
 *    • Armazenada em localStorage; o servidor invalida o token (60 dias sem uso)
 *    • Chave: '7tom:sessao'
 *    • Valor: JSON com cpf, nome, email, funcao_id, path,
 *      senhaProvisoria, timestamp
 *
 *  Hierarquia de papéis:
 *    root      → administrador do sistema — acesso total irrestrito
 *    lider     → acesso total + gestão da equipe
 *    musico    → acesso às suas escalas, cifras e eventos
 *
 *  NOVO — ONBOARDING (primeiro acesso):
 *    `entrar()` agora também guarda `senha_provisoria` na sessão
 *    (alias `senhaProvisoria`, camelCase, para consistência com o
 *    resto do app). Quando `true`, o router.js força a navegação
 *    para #onboarding antes de liberar qualquer rota interna.
 *    `concluirOnboarding()` chama a RPC `concluir_onboarding`, que
 *    troca a senha definitiva e grava o instrumento/função em uma
 *    única operação no banco — só depois disso a sessão local é
 *    atualizada com `senhaProvisoria = false`.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { supabase, encerrarSessaoRemota, temSessaoRemota, conferirSessaoRemota, faltouRede, salvarCoordenacao as enviarCoordenacao } from './db-supabase.js';
import { Router }   from './router.js';
import { DB }       from './db.js';
import { PAPEIS_GESTAO } from './papeis.js';
import { EM_DEMO, UID_CONTA_DEMO, chaveLocal, entrarNaDemo, sairDaDemo } from './demo-modo.js';

const CHAVE_SESSAO     = chaveLocal('7tom:sessao');
const CHAVE_ULTIMO_CPF = chaveLocal('7tom:ultimo-cpf');


let _sessaoAtual = null;

/* ─── Sessão ─────────────────────────────────────────────────────── */

/* A sessão fica no aparelho (localStorage), não só na aba: o músico abre
   o app sem internet no culto mesmo que o celular tenha fechado o app.
   Quem invalida a sessão é o servidor (evento 7tom:sessao-expirada). */
function lerSessao() {
  try {
    let raw = localStorage.getItem(CHAVE_SESSAO);
    if (!raw) {
      // Migra sessões abertas antes desta versão (eram só da aba).
      raw = sessionStorage.getItem(CHAVE_SESSAO);
      if (raw) { localStorage.setItem(CHAVE_SESSAO, raw); sessionStorage.removeItem(CHAVE_SESSAO); }
    }
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function salvarSessao(usuario) {
  const sessao = {
    uid:                   usuario.uid ?? null,
    cpf:                   usuario.cpf,
    nome:                  usuario.nome,
    email:                 usuario.email,
    funcao_id:             usuario.funcao_id,
    papel:                 usuario.funcao_id, // alias para compatibilidade
    instrumento_principal: usuario.instrumento_principal ?? null,
    path:                  usuario.path,
    igrejas:               usuario.igrejas ?? null,   // Departamental e Coordenador: as que podem abrir
    tocaEm:                usuario.toca_em ?? null,   // idem: igreja em que também tocam ou cantam
    senhaProvisoria:       usuario.senha_provisoria ?? false,
    iniciadaEm:            new Date().toISOString(),
  };
  localStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
  _sessaoAtual = sessao;
}

function limparSessao() {
  localStorage.removeItem(CHAVE_SESSAO);
  sessionStorage.removeItem(CHAVE_SESSAO);
  _sessaoAtual = null;
}

/* ─── Eventos ────────────────────────────────────────────────────── */

/** Usa a mensagem do servidor quando ela é uma frase para a pessoa (ex.: "CPF inválido."). */
function _mensagemServidor(error, padrao) {
  const msg = error?.message ?? '';
  if (faltouRede(error)) return 'Sem internet. Isto precisa de conexão, porque a senha é conferida no servidor.';
  if (/SESSAO_INVALIDA/.test(msg)) return 'Sua sessão expirou. Saia e entre de novo.';
  if (/SENHA_PROVISORIA/.test(msg)) return 'Troque sua senha provisória antes de fazer isso.';
  if (/duplicate key|usuarios_pkey|unique/i.test(msg)) return 'Já existe uma conta com esse CPF.';
  if (/check constraint/i.test(msg)) return 'O banco não aceitou um dos dados (papel ou formato). Confira e tente de novo.';
  if (/^[A-ZÀ-Ú].*[.!]$/.test(msg) && !/permission|function/i.test(msg)) return msg;
  // Erro técnico: mostra o código para o suporte conseguir identificar a causa.
  const cod = error?.code ? ` (código ${error.code})` : '';
  console.error('[Auth] Erro do servidor:', error);
  return msg ? `${padrao}${cod} Detalhe: ${msg.slice(0, 140)}` : padrao;
}

function emitir(tipo, detalhe = {}) {
  document.dispatchEvent(new CustomEvent(tipo, { detail: detalhe, bubbles: false }));
}

/* ─── Operações públicas ─────────────────────────────────────────── */

async function entrar(cpf, senha) {
  if (!cpf || cpf.length !== 11) return { ok: false, erro: 'CPF inválido.' };
  if (!senha || !senha.trim())   return { ok: false, erro: 'Digite sua senha.' };

  let data, error;
  try {
    ({ data, error } = await supabase.rpc('autenticar_usuario', {
      cpf_input:   cpf,
      senha_input: senha,
    }));
  } catch (e) {
    console.error('[Auth] Falha de rede:', e);
    return { ok: false, erro: 'Sem conexão com o servidor. Verifique sua internet.' };
  }

  if (error) {
    console.error('[Auth] Erro Supabase:', error.message);
    // Mensagens próprias do servidor (ex.: muitas tentativas) vão direto para a pessoa.
    if (faltouRede(error)) return { ok: false, erro: 'Sem internet. Para entrar na conta é preciso conexão; depois disso o app funciona sem ela.' };
    if (error.amigavel) return { ok: false, erro: error.message };
    return { ok: false, erro: 'Não foi possível entrar. Tente novamente em instantes.' };
  }

  if (!data || data.length === 0) {
    return { ok: false, erro: 'CPF ou senha incorretos.' };
  }

  if (data[0].ativo === false) {
    return { ok: false, erro: 'Sua conta foi desativada. Fale com a liderança da equipe.' };
  }

  // A Conta Demonstração nunca abre os dados reais: encerra a sessão dela e abre a demonstração.
  if (!EM_DEMO && data[0].uid === UID_CONTA_DEMO) {
    await encerrarSessaoRemota();
    return entrarNaDemo() ? { ok: true, demo: true } : { ok: false, erro: 'Este navegador não permite abrir a demonstração.' };
  }

  // Aparelho compartilhado: apaga o que tenha sobrado de outra conta antes de abrir o painel.
  await DB.prepararDono(data[0].uid, ultimoCPF() === cpf)
    .catch(e => console.warn('[Auth] Não foi possível conferir os dados locais:', e));

  salvarSessao(data[0]);
  localStorage.setItem(CHAVE_ULTIMO_CPF, cpf);
  Router.definirUsuario(_sessaoAtual);
  emitir('7tom:login', { usuario: _sessaoAtual });
  console.info(
    `[Auth] Login — ${data[0].nome} (${data[0].funcao_id})` +
    (_sessaoAtual.senhaProvisoria ? ' — senha provisória pendente' : '')
  );

  return { ok: true, usuario: _sessaoAtual };
}

/**
 * Conclui o onboarding de primeiro acesso: troca a senha provisória
 * pela definitiva e grava o instrumento/função escolhido, em uma
 * única chamada RPC (`concluir_onboarding`). Só atualiza a sessão
 * local (liberando o `senhaProvisoria`) depois de confirmar sucesso
 * no banco — nunca libera acesso otimisticamente no cliente.
 * @param {string} senhaAtual  — a senha provisória usada para logar
 * @param {string} senhaNova
 * @param {string} instrumento
 * @returns {Promise<{ok: boolean, erro?: string}>}
 */
async function concluirOnboarding(senhaAtual, senhaNova, instrumento) {
  if (!_sessaoAtual?.cpf) return { ok: false, erro: 'Sessão inválida. Faça login novamente.' };
  if (!senhaAtual?.trim()) return { ok: false, erro: 'Digite a senha provisória.' };
  if (!senhaNova?.trim() || senhaNova.trim().length < 6) {
    return { ok: false, erro: 'A nova senha precisa ter pelo menos 6 caracteres.' };
  }

  let data, error;
  try {
    ({ data, error } = await supabase.rpc('concluir_onboarding', {
      cpf_input:          _sessaoAtual.cpf,
      senha_atual_input:  senhaAtual,
      senha_nova_input:   senhaNova,
      instrumento_input:  instrumento,
    }));
  } catch (e) {
    console.error('[Auth] Falha de rede no onboarding:', e);
    return { ok: false, erro: 'Sem conexão com o servidor. Verifique sua internet.' };
  }

  if (error) {
    console.error('[Auth] Erro Supabase no onboarding:', error.message);
    return { ok: false, erro: _mensagemServidor(error, 'Não foi possível concluir. Tente novamente em instantes.') };
  }

  const resultado = data?.[0];
  if (!resultado?.ok) {
    return { ok: false, erro: resultado?.mensagem ?? 'Não foi possível concluir o onboarding.' };
  }

  // Só agora, com confirmação do banco, libera a sessão local
  _sessaoAtual = {
    ..._sessaoAtual,
    instrumento_principal: instrumento || _sessaoAtual.instrumento_principal,
    senhaProvisoria:       false,
  };
  localStorage.setItem(CHAVE_SESSAO, JSON.stringify(_sessaoAtual));
  Router.definirUsuario(_sessaoAtual);
  emitir('7tom:onboarding-concluido', { usuario: _sessaoAtual });
  console.info('[Auth] Onboarding concluído —', _sessaoAtual.nome);

  return { ok: true };
}

/**
 * Edita um membro existente (nome, papel, instrumentos, status ativo
 * e, se quem edita for root, o path). Exige confirmação da própria
 * senha de quem edita — mesma Opção A de segurança usada em
 * criarUsuario/excluirUsuario. Passe `null`/`undefined` nos campos
 * que não devem mudar.
 * @param {string} cpfAlvo
 * @param {{nome?:string, papel?:string, instrumentos?:string[], ativo?:boolean, path?:string}} campos
 * @param {string} senhaAdminConfirmacao
 * @returns {Promise<{ok: boolean, erro?: string}>}
 */
async function editarUsuario(cpfAlvo, campos, senhaAdminConfirmacao) {
  if (!_sessaoAtual?.cpf) return { ok: false, erro: 'Sessão inválida. Faça login novamente.' };
  if (!senhaAdminConfirmacao?.trim()) return { ok: false, erro: 'Confirme sua senha para salvar.' };

  let data, error;
  try {
    ({ data, error } = await supabase.rpc('editar_usuario', {
      cpf_admin_input:      _sessaoAtual.cpf,
      senha_admin_input:    senhaAdminConfirmacao,
      cpf_alvo_input:       cpfAlvo,
      nome_input:           campos.nome ?? null,
      papel_input:          campos.papel ?? null,
      instrumentos_input:   campos.instrumentos ?? null,
      ativo_input:          campos.ativo ?? null,
      path_override_input:  campos.path ?? null,
    }));
  } catch (e) {
    console.error('[Auth] Falha de rede ao editar usuário:', e);
    return { ok: false, erro: 'Sem conexão com o servidor. Verifique sua internet.' };
  }

  if (error) {
    console.error('[Auth] Erro Supabase ao editar usuário:', error.message);
    return { ok: false, erro: _mensagemServidor(error, 'Não foi possível salvar. Tente novamente.') };
  }

  const resultado = data?.[0];
  if (!resultado?.ok) {
    return { ok: false, erro: resultado?.mensagem ?? 'Não foi possível salvar.' };
  }

  return { ok: true };
}

/**
 * @param {{ guardarPendentes?: boolean }} [opcoes]  true = quem encerrou foi o servidor, e não a
 *   pessoa: o que ela fez sem internet fica guardado para quando entrar de novo.
 */
function sair({ guardarPendentes = false } = {}) {
  if (EM_DEMO) { sairDaDemo(); return; }
  const saindo = _sessaoAtual;
  limparSessao();
  encerrarSessaoRemota();
  // Celular compartilhado: o próximo a entrar não vê equipe nem escalas de quem saiu.
  (guardarPendentes ? DB.apagarMenosPendentes() : DB.apagarDadosLocais()).catch(e => console.warn('[Auth] Não foi possível limpar os dados locais:', e));
  Router.definirUsuario(null);
  emitir('7tom:logout', { usuario: saindo });
  Router.navegar('acesso', {}, true);
  console.info('[Auth] Sessão encerrada.');
}

/**
 * Exclui definitivamente um membro (RPC deletar_usuario). Exige
 * confirmação da própria senha de quem exclui — mesma Opção A de
 * segurança usada em criarUsuario. Ninguém pode se autoexcluir
 * (bloqueado tanto aqui quanto no banco, em camadas).
 * @param {string} cpfAlvo
 * @param {string} senhaAdminConfirmacao
 * @returns {Promise<{ok: boolean, erro?: string}>}
 */
async function excluirUsuario(cpfAlvo, senhaAdminConfirmacao) {
  if (!_sessaoAtual?.cpf) return { ok: false, erro: 'Sessão inválida. Faça login novamente.' };
  if (!senhaAdminConfirmacao?.trim()) return { ok: false, erro: 'Confirme sua senha para excluir.' };
  if (cpfAlvo === _sessaoAtual.cpf) return { ok: false, erro: 'Você não pode excluir a si mesmo.' };

  let data, error;
  try {
    ({ data, error } = await supabase.rpc('deletar_usuario', {
      cpf_admin_input:   _sessaoAtual.cpf,
      senha_admin_input: senhaAdminConfirmacao,
      cpf_alvo_input:    cpfAlvo,
    }));
  } catch (e) {
    console.error('[Auth] Falha de rede ao excluir usuário:', e);
    return { ok: false, erro: 'Sem conexão com o servidor. Verifique sua internet.' };
  }

  if (error) {
    console.error('[Auth] Erro Supabase ao excluir usuário:', error.message);
    return { ok: false, erro: _mensagemServidor(error, 'Não foi possível excluir. Tente novamente.') };
  }

  const resultado = data?.[0];
  if (!resultado?.ok) {
    return { ok: false, erro: resultado?.mensagem ?? 'Não foi possível excluir o membro.' };
  }

  return { ok: true };
}

/**
 * Ativa ou desativa um membro (RPC definir_status_membro). Também
 * exige confirmação da própria senha de quem está gerenciando.
 * Uma conta desativada tem o login recusado por entrar() a partir
 * de agora (ver checagem de `ativo` acima).
 * @param {string} cpfAlvo
 * @param {boolean} ativo
 * @param {string} senhaAdminConfirmacao
 * @returns {Promise<{ok: boolean, erro?: string}>}
 */
async function definirStatusMembro(cpfAlvo, ativo, senhaAdminConfirmacao) {
  if (!_sessaoAtual?.cpf) return { ok: false, erro: 'Sessão inválida. Faça login novamente.' };
  if (!senhaAdminConfirmacao?.trim()) return { ok: false, erro: 'Confirme sua senha para continuar.' };
  if (cpfAlvo === _sessaoAtual.cpf) return { ok: false, erro: 'Você não pode alterar seu próprio status.' };

  let data, error;
  try {
    ({ data, error } = await supabase.rpc('definir_status_membro', {
      cpf_admin_input:   _sessaoAtual.cpf,
      senha_admin_input: senhaAdminConfirmacao,
      cpf_alvo_input:    cpfAlvo,
      ativo_input:       ativo,
    }));
  } catch (e) {
    console.error('[Auth] Falha de rede ao mudar status do membro:', e);
    return { ok: false, erro: 'Sem conexão com o servidor. Verifique sua internet.' };
  }

  if (error) {
    console.error('[Auth] Erro Supabase ao mudar status do membro:', error.message);
    return { ok: false, erro: _mensagemServidor(error, 'Não foi possível concluir. Tente novamente.') };
  }

  const resultado = data?.[0];
  if (!resultado?.ok) {
    return { ok: false, erro: resultado?.mensagem ?? 'Não foi possível concluir.' };
  }

  return { ok: true };
}

/**
 * Cria um novo membro na equipe (Supabase), exigindo confirmação da
 * senha de quem está convidando (Opção A de segurança) — sem essa
 * confirmação, a chave anônima pública permitiria criar usuários
 * sem nenhuma barreira. O novo membro herda o `path` (igreja/região)
 * de quem convidou, a menos que quem convida seja root e informe um
 * path diferente.
 * @param {string} cpfNovo
 * @param {string} nomeNovo
 * @param {string} papelNovo             — ex: 'musico', 'diretor'
 * @param {string} senhaAdminConfirmacao — a própria senha de quem convida
 * @param {string} [senhaInicial]        — opcional; padrão do banco ('123456') se vazio
 * @param {string} [pathOverride]        — só respeitado se quem convida for root
 * @param {string[]} [instrumentos]      — o que a pessoa toca ou canta
 * @returns {Promise<{ok: boolean, erro?: string}>}
 */
async function criarUsuario(cpfNovo, nomeNovo, papelNovo, senhaAdminConfirmacao, senhaInicial, pathOverride, instrumentos = []) {
  if (!_sessaoAtual?.cpf) return { ok: false, erro: 'Sessão inválida. Faça login novamente.' };
  if (!senhaAdminConfirmacao?.trim()) {
    return { ok: false, erro: 'Confirme sua senha para convidar um novo membro.' };
  }
  if (!cpfNovo || cpfNovo.length !== 11) return { ok: false, erro: 'CPF inválido.' };
  if (!nomeNovo?.trim()) return { ok: false, erro: 'Nome é obrigatório.' };

  let data, error;
  try {
    ({ data, error } = await supabase.rpc('criar_usuario', {
      cpf_admin_input:     _sessaoAtual.cpf,
      senha_admin_input:   senhaAdminConfirmacao,
      cpf_novo_input:      cpfNovo,
      nome_novo_input:     nomeNovo,
      papel_novo_input:    papelNovo || 'musico',
      senha_inicial_input: senhaInicial?.trim() || null,
      path_override_input: pathOverride?.trim() || null,
      instrumentos_input:  instrumentos,
    }));
  } catch (e) {
    console.error('[Auth] Falha de rede ao criar usuário:', e);
    return { ok: false, erro: 'Sem conexão com o servidor. Verifique sua internet.' };
  }

  if (error) {
    console.error('[Auth] Erro Supabase ao criar usuário:', error.message);
    return { ok: false, erro: _mensagemServidor(error, 'Não foi possível criar o membro. Tente novamente.') };
  }

  const resultado = data?.[0];
  if (!resultado?.ok) {
    return { ok: false, erro: resultado?.mensagem ?? 'Não foi possível criar o membro.' };
  }

  return { ok: true, senhaTemporaria: resultado.senha_temporaria ?? null, uid: resultado.uid ?? null };
}

/**
 * Cria (com `cpf`) ou altera (com `uid`) um Departamental ou Coordenador de música.
 * @returns {Promise<{ok: boolean, erro?: string, senhaTemporaria?: string, uid?: string}>}
 */
async function salvarCoordenacao(conta, senhaConfirmacao) {
  if (!senhaConfirmacao?.trim()) return { ok: false, erro: 'Confirme sua senha para salvar.' };
  const { data, error } = await enviarCoordenacao(conta, senhaConfirmacao);
  if (error) return { ok: false, erro: _mensagemServidor(error, 'Não foi possível salvar. Tente novamente.') };
  if (data?.erro) return { ok: false, erro: data.erro };
  return { ok: true, senhaTemporaria: data?.senhaTemporaria ?? null, uid: data?.membro?.uid ?? null };
}

function init() {
  // O servidor encerrou a sessão (expirada ou derrubada em outro aparelho): volta para o login.
  document.addEventListener('7tom:sessao-expirada', () => { if (_sessaoAtual) sair({ guardarPendentes: true }); });
  document.addEventListener('7tom:usuario-atual', ev => _atualizarSessao(ev.detail));

  const sessao = lerSessao();
  // Sessão salva antes da API v2 não tem token do servidor: pede login de novo.
  if (sessao && !temSessaoRemota()) {
    limparSessao();
    return null;
  }
  if (sessao) {
    _sessaoAtual = sessao;
    console.info(`[Auth] Sessão restaurada — ${sessao.nome}`);
    return sessao;
  }
  return null;
}

/** Papel, igreja ou nome mudaram no servidor: a sessão do aparelho acompanha. */
async function _atualizarSessao(u) {
  const nomeDaqui = await DB.perfil.temPendente().catch(() => false);   // o nome mudado aqui ainda vai ser enviado
  if (!_sessaoAtual || _sessaoAtual.uid !== u.uid) return;
  const papel = u.papel ?? _sessaoAtual.papel;
  const path  = u.path  ?? _sessaoAtual.path;
  const nome  = nomeDaqui ? _sessaoAtual.nome : u.nome ?? _sessaoAtual.nome;
  const igrejas = u.igrejas ?? null;
  const tocaEm  = u.tocaEm ?? null;
  if (papel === _sessaoAtual.papel && path === _sessaoAtual.path && nome === _sessaoAtual.nome
    && tocaEm === (_sessaoAtual.tocaEm ?? null) && String(igrejas ?? '') === String(_sessaoAtual.igrejas ?? '')) return;
  _sessaoAtual = { ..._sessaoAtual, papel, funcao_id: papel, path, nome, igrejas, tocaEm };
  localStorage.setItem(CHAVE_SESSAO, JSON.stringify(_sessaoAtual));
  Router.definirUsuario(_sessaoAtual);
  emitir('7tom:sessao-mudou');
}

function podeGerenciar() {
  return _sessaoAtual ? PAPEIS_GESTAO.includes(_sessaoAtual.funcao_id ?? _sessaoAtual.papel) : false;
}

/**
 * Troca a senha de quem já está usando o app (Perfil → Trocar senha).
 * Usa a mesma função do primeiro acesso; o servidor confere a senha atual
 * e encerra as sessões dos outros aparelhos.
 * @returns {Promise<{ok: boolean, erro?: string}>}
 */
async function trocarSenha(senhaAtual, senhaNova) {
  if (!_sessaoAtual?.cpf) return { ok: false, erro: 'Sessão inválida. Faça login novamente.' };
  if (!senhaAtual) return { ok: false, erro: 'Digite a senha atual.' };
  if (!senhaNova || senhaNova.length < 6) return { ok: false, erro: 'A nova senha precisa ter pelo menos 6 caracteres.' };
  let data, error;
  try {
    ({ data, error } = await supabase.rpc('concluir_onboarding', {
      cpf_input:         _sessaoAtual.cpf,
      senha_atual_input: senhaAtual,
      senha_nova_input:  senhaNova,
      instrumento_input: '',
    }));
  } catch {
    return { ok: false, erro: 'Sem conexão com o servidor. Verifique sua internet.' };
  }
  if (error) return { ok: false, erro: _mensagemServidor(error, 'Não foi possível trocar a senha. Tente novamente.') };
  const resultado = data?.[0];
  if (!resultado?.ok) return { ok: false, erro: resultado?.mensagem ?? 'Não foi possível trocar a senha.' };
  return { ok: true };
}

/**
 * Muda o próprio nome e instrumentos no banco e na sessão deste aparelho.
 * Sem internet, vale já neste aparelho e vai ao banco depois.
 * @returns {Promise<{ok: boolean, pendente?: boolean, erro?: string}>}
 */
async function editarPerfil(nome, instrumentos) {
  if (!_sessaoAtual?.cpf) return { ok: false, erro: 'Sessão inválida. Faça login novamente.' };
  let data, error;
  try {
    ({ data, error } = await supabase.rpc('editar_perfil', { nome_input: nome, instrumentos_input: instrumentos }));
  } catch (e) { error = e; }
  const pendente = !!error && faltouRede(error);
  if (pendente) await DB.perfil.guardar(_sessaoAtual.cpf, nome, instrumentos);
  else if (!error) await DB.perfil.esquecer();
  if (error && !pendente) return { ok: false, erro: _mensagemServidor(error, 'Não foi possível salvar. Tente novamente.') };
  _sessaoAtual = {
    ..._sessaoAtual,
    nome:                  data?.nome ?? nome,
    instrumentos:          data?.instrumentos ?? instrumentos,
    instrumento_principal: data?.instrumentoPrincipal ?? instrumentos[0] ?? _sessaoAtual.instrumento_principal,
  };
  localStorage.setItem(CHAVE_SESSAO, JSON.stringify(_sessaoAtual));
  Router.definirUsuario(_sessaoAtual);
  return { ok: true, pendente };
}

/** Administrador (root): é o suporte do sistema, não toca nem é escalado. */
function ehAdministrador() {
  return (_sessaoAtual?.funcao_id ?? _sessaoAtual?.papel) === 'root';
}

function ehMesmoUsuario(cpf) { return _sessaoAtual?.cpf === cpf; }
function ultimoCPF()         { return localStorage.getItem(CHAVE_ULTIMO_CPF); }

export const Auth = {
  init, entrar, sair, conferirSessao: conferirSessaoRemota, concluirOnboarding, trocarSenha, editarPerfil, criarUsuario, excluirUsuario,
  definirStatusMembro, editarUsuario, salvarCoordenacao,
  podeGerenciar, ehAdministrador, ehMesmoUsuario, ultimoCPF,
  get usuario() { return _sessaoAtual ? { ..._sessaoAtual } : null; },
  get logado()  { return _sessaoAtual !== null; },
};