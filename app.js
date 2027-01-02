/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — app.js
 *  Ponto de entrada da SPA
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { DB }            from './db.js';
import { Auth }          from './auth.js';
import { Router }        from './router.js';
import { TelaDashboard } from './tela-dashboard.js';
import { Agenda }        from './agenda.js';
import { Aparelho, ehCampoDeTexto } from './aparelho.js';
import { redeOk, tentarRedeDeNovo } from './db-supabase.js';
import { init as iniciarIgrejaAtiva } from './igreja-ativa.js';
import { cuidaDeIgrejas, ehCoordenacao } from './papeis.js';
import { OlhoSenha }     from './olho-senha.js';
import { AchouMusica }   from './achou-musica.js';
import { EM_DEMO, CPF_GENERICO_DEMO, entrarNaDemo } from './demo-modo.js';

const CONFIG = Object.freeze({
  CHAVE_TEMA:    '7tom:tema',
  TEMA_ESCURO:   'tema-escuro',
  TEMA_CLARO:    'tema-claro',
  TOAST_DURACAO: 4000,
  TOAST_SAIDA:   220,
});

/* ─── Tema ───────────────────────────────────────────────────────── */

const ModuloTema = (() => {
  let body = null;
  let btn  = null;

  function lerPreferencia() {
    const salvo = localStorage.getItem(CONFIG.CHAVE_TEMA);
    if (salvo === CONFIG.TEMA_ESCURO || salvo === CONFIG.TEMA_CLARO) return salvo;
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? CONFIG.TEMA_ESCURO : CONFIG.TEMA_CLARO;
  }

  function aplicar(tema) {
    const escuro = tema === CONFIG.TEMA_ESCURO;
    body.classList.toggle(CONFIG.TEMA_ESCURO,  escuro);
    body.classList.toggle(CONFIG.TEMA_CLARO,  !escuro);
    // Barra de status do celular na mesma cor do cabeçalho.
    document.querySelectorAll('meta[name="theme-color"]')
      .forEach(meta => { meta.content = escuro ? '#1e1d2e' : '#ffffff'; });
    if (btn) {
      btn.setAttribute('aria-label', escuro ? 'Alternar para modo claro' : 'Alternar para modo escuro');
      btn.setAttribute('title', escuro ? 'Modo claro' : 'Modo escuro');
    }
  }

  function alternar() {
    const novo = body.classList.contains(CONFIG.TEMA_ESCURO) ? CONFIG.TEMA_CLARO : CONFIG.TEMA_ESCURO;
    aplicar(novo);
    localStorage.setItem(CONFIG.CHAVE_TEMA, novo);
  }

  function init() {
    body = document.body;
    btn  = document.getElementById('btn-tema');
    body.style.transition = 'none';
    aplicar(lerPreferencia());
    void body.offsetHeight;
    body.style.transition = '';
    btn?.addEventListener('click', alternar);
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', ev => {
      if (!localStorage.getItem(CONFIG.CHAVE_TEMA))
        aplicar(ev.matches ? CONFIG.TEMA_ESCURO : CONFIG.TEMA_CLARO);
    });
  }

  return { init };
})();

/* ─── Toast ──────────────────────────────────────────────────────── */

const ModuloToast = (() => {
  let area = null;

  function exibir(mensagem, tipo = 'info') {
    if (!area) return;
    const el = document.createElement('div');
    el.className = `toast toast-${tipo}`;
    el.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    el.textContent = mensagem;
    area.appendChild(el);
    const t = setTimeout(() => _remover(el), CONFIG.TOAST_DURACAO * (tipo === 'erro' ? 2 : 1));   // erro traz o motivo: mais tempo para ler
    el.addEventListener('click', () => { clearTimeout(t); _remover(el); }, { once: true });
  }

  function _remover(el) {
    el.classList.add('saindo');
    setTimeout(() => el.remove(), CONFIG.TOAST_SAIDA);
  }

  function init() { area = document.getElementById('area-toast'); }

  return { init, exibir };
})();

window.__7tomToast = ModuloToast;

/* ─── CPF ────────────────────────────────────────────────────────── */

const ModuloCPF = (() => {
  function digitos(v) { return v.replace(/\D/g, ''); }

  function mascarar(d) {
    const s = d.slice(0, 11);
    if (s.length <= 3) return s;
    if (s.length <= 6) return `${s.slice(0,3)}.${s.slice(3)}`;
    if (s.length <= 9) return `${s.slice(0,3)}.${s.slice(3,6)}.${s.slice(6)}`;
    return `${s.slice(0,3)}.${s.slice(3,6)}.${s.slice(6,9)}-${s.slice(9)}`;
  }

  function validar(d) {
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
    const calc = (p, peso) => {
      let s = 0;
      for (let i = 0; i < p.length; i++) s += +p[i] * (peso - i);
      const r = (s * 10) % 11;
      return r >= 10 ? 0 : r;
    };
    return calc(d.slice(0,9), 10) === +d[9] && calc(d.slice(0,10), 11) === +d[10];
  }

  function _limparErro(input) {
    input.classList.remove('estado-erro');
    const erroId = input.getAttribute('aria-describedby')?.split(' ').find(id => id.includes('erro'));
    if (erroId) {
      const el = document.getElementById(erroId);
      if (el) { el.textContent = ''; el.hidden = true; }
    }
  }

  function aoDigitar(ev) {
    const input = ev.target;
    const d = digitos(input.value);
    const novo = mascarar(d);
    if (input.value !== novo) {
      const pos = input.selectionStart;
      const dt  = novo.length - input.value.length;
      input.value = novo;
      input.setSelectionRange(Math.max(0, pos + dt), Math.max(0, pos + dt));
    }
    _limparErro(input);
  }

  function aoColar(ev) {
    ev.preventDefault();
    const colado = (ev.clipboardData || window.clipboardData).getData('text');
    ev.target.value = mascarar(digitos(colado));
    _limparErro(ev.target);
  }

  function init() {
    const input = document.getElementById('input-cpf');
    if (!input) return;
    input.addEventListener('input', aoDigitar);
    input.addEventListener('paste', aoColar);
    const ultimo = Auth.ultimoCPF();
    if (ultimo && !input.value) input.value = mascarar(ultimo);
  }

  return { init, validar, digitos, mascarar };
})();

/* ─── Tela de Acesso ─────────────────────────────────────────────── */

const ModuloAcesso = (() => {
  function mostrarErro(msg) {
    const erro  = document.getElementById('cpf-erro');
    const input = document.getElementById('input-cpf');
    input?.classList.add('estado-erro');
    if (erro) { erro.textContent = msg; erro.hidden = false; }
  }

  function limparErro() {
    const erro  = document.getElementById('cpf-erro');
    const input = document.getElementById('input-cpf');
    input?.classList.remove('estado-erro');
    if (erro) { erro.textContent = ''; erro.hidden = true; }
  }

  function setCarregando(ativo) {
    const btn     = document.getElementById('btn-entrar');
    const spinner = btn?.querySelector('.btn-spinner');
    const texto   = btn?.querySelector('.btn-texto');
    if (!btn) return;
    btn.disabled = ativo;
    btn.classList.toggle('carregando', ativo);
    if (spinner) spinner.hidden = !ativo;
    if (texto)   texto.textContent = ativo ? 'Verificando…' : 'Entrar';
  }

  async function aoSubmeter(ev) {
    ev.preventDefault();
    limparErro();

    const inputCPF   = document.getElementById('input-cpf');
    const inputSenha = document.getElementById('input-senha');
    if (!inputCPF) return;

    const d     = ModuloCPF.digitos(inputCPF.value);
    const senha = inputSenha?.value ?? '';

    if (!d.length)             return mostrarErro('Informe seu CPF para continuar.');
    if (d.length < 11)         return mostrarErro('CPF incompleto.');
    if (d !== CPF_GENERICO_DEMO && !ModuloCPF.validar(d)) return mostrarErro('CPF inválido. Confira os números.');
    if (!senha.trim())         return mostrarErro('Digite sua senha.');

    setCarregando(true);
    const resultado = await Auth.entrar(d, senha);

    if (resultado.demo) return;   // a página está reabrindo na demonstração
    if (resultado.ok) {
      // Primeiro acesso: o servidor só libera os dados depois da senha definitiva.
      if (resultado.usuario?.senhaProvisoria) await pedirSenhaDefinitiva(senha);
      // Baixa os dados antes de abrir, para o painel não aparecer vazio.
      await ModuloSync.sincronizar(true);
      await Agenda.carregarAgenda();
      setCarregando(false);
      Router.navegar('dashboard', {}, true);
    } else {
      setCarregando(false);
      mostrarErro(resultado.erro ?? 'Não foi possível acessar o sistema.');
    }
  }

  /** Modal de primeiro acesso: troca a senha provisória pela definitiva. */
  function pedirSenhaDefinitiva(senhaProvisoria) {
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.innerHTML = `
        <div class="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="ob-titulo">
          <div class="modal-caixa">
            <div class="modal-cabecalho"><h2 id="ob-titulo">Crie sua senha</h2></div>
            <form id="form-onboarding" novalidate>
              <p class="campo-dica">Seja bem-vindo à equipe! Antes de começar, troque a senha provisória por uma só sua.</p>
              <div class="campo-grupo">
                <label class="campo-label" for="ob-senha">Nova senha</label>
                <input id="ob-senha" class="campo-input" type="password" autocomplete="new-password" minlength="6" required />
              </div>
              <div class="campo-grupo">
                <label class="campo-label" for="ob-senha2">Repita a nova senha</label>
                <input id="ob-senha2" class="campo-input" type="password" autocomplete="new-password" minlength="6" required />
              </div>
              <p id="ob-erro" class="campo-erro" hidden role="alert"></p>
              <div class="modal-rodape">
                <button type="submit" class="btn-primario" id="ob-salvar">Salvar senha</button>
              </div>
            </form>
          </div>
        </div>`;
      document.body.appendChild(el);
      const erro = el.querySelector('#ob-erro');
      const btn  = el.querySelector('#ob-salvar');
      el.querySelector('#ob-senha')?.focus();
      el.querySelector('#form-onboarding').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const nova  = el.querySelector('#ob-senha').value;
        const nova2 = el.querySelector('#ob-senha2').value;
        erro.hidden = true;
        if (nova.length < 6)  { erro.textContent = 'A senha precisa ter pelo menos 6 caracteres.'; erro.hidden = false; return; }
        if (nova !== nova2)   { erro.textContent = 'As duas senhas não são iguais.'; erro.hidden = false; return; }
        btn.disabled = true; btn.textContent = 'Salvando…';
        const r = await Auth.concluirOnboarding(senhaProvisoria, nova, '');
        if (!r.ok) {
          erro.textContent = r.erro; erro.hidden = false;
          btn.disabled = false; btn.textContent = 'Salvar senha';
          return;
        }
        el.remove();
        resolve();
      });
    });
  }

  function init() {
    document.getElementById('form-acesso')?.addEventListener('submit', aoSubmeter);

    document.getElementById('btn-demo')?.addEventListener('click', () => {
      if (!entrarNaDemo()) ModuloToast.exibir('Este navegador não permite abrir a demonstração (armazenamento bloqueado).', 'erro');
    });
  }

  return { init };
})();

/* ─── NavBar ─────────────────────────────────────────────────────── */

const ModuloNavBar = (() => {
  function init() {
    document.querySelectorAll('[data-nav-rota]').forEach(btn => {
      btn.addEventListener('click', () => Router.navegar(btn.dataset.navRota));
    });
    document.addEventListener('7tom:rota-entrada', ev => {
      // Quem gerencia o sistema ou a região tem Equipe no menu; o administrador, também Chamados no lugar de Escalas.
      const quem = Auth.ehAdministrador() ? 'administrador' : ehCoordenacao(Auth.usuario?.papel) ? 'coordenacao' : 'equipe';
      const rota = quem !== 'equipe' && ['acessos', 'igrejas'].includes(ev.detail.rota) ? 'equipe' : ev.detail.rota;
      document.querySelectorAll('[data-nav-para]').forEach(btn => {
        btn.hidden = !btn.dataset.navPara.split(' ').includes(quem);
      });
      document.querySelectorAll('[data-nav-rota]').forEach(btn => {
        const ativo = btn.dataset.navRota === rota;
        btn.classList.toggle('nav-ativo', ativo);
        btn.setAttribute('aria-current', ativo ? 'page' : 'false');
      });
    });
  }
  return { init };
})();

/* ─── Sincronização ─────────────────────────────────────────────── */

/**
 * Mantém o aparelho em dia com o servidor:
 *   • no login e ao abrir o app já logado (chamado por ModuloAbertura);
 *   • quando a internet volta (evento online, ou a conferência de ModuloConexao);
 *   • quando o app volta para a tela (no máximo 1 vez por minuto).
 * Primeiro envia o que foi feito offline, depois baixa tudo. Ao terminar,
 * avisa as telas (7tom:dados-atualizados) para se redesenharem.
 */
const ModuloSync = (() => {
  const INTERVALO_MIN_MS = 60 * 1000;
  const CHAVE_PRONTO     = '7tom:pronto-offline';
  let ultimo  = 0;
  let emCurso = null;   // login, volta da rede e troca de tela podem pedir ao mesmo tempo

  function sincronizar(forcar = false) {
    return emCurso ??= _sincronizar(forcar).finally(() => { emCurso = null; });
  }

  async function _sincronizar(forcar) {
    const usuario = Auth.usuario;
    if (!usuario?.path) return false;
    if (!forcar && (!redeOk() || Date.now() - ultimo < INTERVALO_MIN_MS)) return false;
    ultimo = Date.now();
    const esperando = await DB.contarPendentes({ recusadas: false }).catch(() => 0);
    const ok = await DB.sincronizarTudo(usuario.path);
    if (!ok || !Auth.logado) return false;
    await Agenda.carregarAgenda();
    document.dispatchEvent(new CustomEvent('7tom:dados-atualizados'));
    const restam = esperando ? await DB.contarPendentes({ recusadas: false }).catch(() => 0) : 0;
    if (esperando && !restam && !EM_DEMO) ModuloToast.exibir(esperando === 1 ? 'A mudança que estava esperando foi enviada.' : `As ${esperando} mudanças que estavam esperando foram enviadas.`, 'sucesso');
    (Auth.podeGerenciar() ? DB.guardarCopias({ administrador: Auth.ehAdministrador(), cuidaDeIgrejas: cuidaDeIgrejas(Auth.usuario?.papel) }) : Promise.resolve())
      .catch(() => {}).then(_avisarPronto);
    return ok;
  }

  /** Uma vez por aparelho: dados e arquivos do app guardados, já dá para ficar sem internet. */
  async function _avisarPronto() {
    if (EM_DEMO || !('serviceWorker' in navigator) || localStorage.getItem(CHAVE_PRONTO)) return;
    await navigator.serviceWorker.ready;
    if (localStorage.getItem(CHAVE_PRONTO)) return;
    localStorage.setItem(CHAVE_PRONTO, '1');
    ModuloToast.exibir('Tudo guardado neste aparelho. Agora o 7° Tom funciona sem internet.', 'sucesso');
  }

  function init() {
    document.addEventListener('7tom:login', () => { if (!Auth.usuario?.senhaProvisoria) sincronizar(true); });
    document.addEventListener('7tom:envio-recusado', ev => ModuloToast.exibir(ev.detail.mensagem, 'erro'));
    document.addEventListener('7tom:envio-juntado',  ev => ModuloToast.exibir(ev.detail.mensagem, 'aviso'));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') sincronizar();
    });
  }

  return { init, sincronizar, get emCurso() { return !!emCurso; } };
})();

/* ─── Conexão ────────────────────────────────────────────────────── */

/**
 * Faixa no alto com a situação da conexão, só quando há algo a dizer:
 *   • sem internet: o app continua funcionando, e quantas mudanças esperam;
 *   • com internet, mas algo ainda não foi aceito pelo servidor.
 * Enquanto não há conexão, confere sozinho de tempos em tempos: um Wi-Fi que
 * não navega não avisa o navegador quando volta a funcionar.
 */
const ModuloConexao = (() => {
  const ESPERAS_MS = [2, 5, 20, 40, 60, 120, 300].map(s => s * 1000);
  let faixa     = null;
  let relogio   = null;
  let falhas    = 0;
  let ocupado   = false;
  let deNovo    = false;   // a internet voltou no meio de uma tentativa
  let pendentes = 0;

  async function atualizar() {
    pendentes = Auth.logado ? await DB.contarPendentes({ recusadas: false }).catch(() => pendentes) : 0;
    desenhar();
    if (!redeOk() || pendentes) agendar(); else { clearTimeout(relogio); relogio = null; falhas = 0; }
  }

  function texto() {
    const n = pendentes === 1 ? '1 mudança espera' : `${pendentes} mudanças esperam`;
    if (ocupado) return pendentes ? 'Enviando suas mudanças...' : 'Conferindo a conexão...';
    if (redeOk()) return `${n} para ser ${pendentes === 1 ? 'enviada' : 'enviadas'}.`;
    return pendentes ? `Sem internet. ${n} a conexão voltar.` : 'Sem internet. Pode usar o app normalmente.';
  }

  function desenhar() {
    const mostrar = !EM_DEMO && Auth.logado && (!redeOk() || pendentes > 0);
    if (!mostrar) { faixa?.remove(); faixa = null; return; }
    if (!faixa) {
      faixa = document.createElement('aside');
      faixa.className = 'instalar-aviso faixa-conexao';
      faixa.setAttribute('role', 'status');
      faixa.innerHTML = `
        <p class="instalar-aviso-texto"></p>
        <button class="btn-acao-pequeno" type="button"></button>`;
      faixa.querySelector('button').addEventListener('click', () => conferir());
      document.getElementById('container-app').before(faixa);
    }
    faixa.hidden = Router.rotaAtual === 'cifra';   // no culto, a tela toda é da cifra
    const p = faixa.querySelector('p'), t = texto();
    if (p.textContent !== t) p.textContent = t;
    faixa.querySelector('button').textContent = redeOk() ? 'Enviar agora' : 'Tentar de novo';
    faixa.querySelector('button').disabled = ocupado;
  }

  function agendar() {
    if (relogio || !Auth.logado) return;
    relogio = setTimeout(() => {
      relogio = null;
      if (document.visibilityState === 'visible' && navigator.onLine) { falhas++; conferir(); }
      else agendar();
    }, ESPERAS_MS[Math.min(falhas, ESPERAS_MS.length - 1)]);
  }

  /** Tenta falar com o servidor agora e, se der, envia e baixa tudo. */
  async function conferir() {
    if (!Auth.logado) return;
    tentarRedeDeNovo();
    if (ocupado) { deNovo = true; return; }
    clearTimeout(relogio); relogio = null;
    ocupado = true;
    desenhar();
    try {
      if (ModuloSync.emCurso) await ModuloSync.sincronizar(true);   // termina a que já estava presa
      do { deNovo = false; } while (!await ModuloSync.sincronizar(true) && deNovo);
    } finally { ocupado = false; }
    await atualizar();
  }

  function init() {
    document.addEventListener('7tom:rede', atualizar);
    document.addEventListener('7tom:pendencias', atualizar);
    document.addEventListener('7tom:login', atualizar);
    document.addEventListener('7tom:rota-entrada', desenhar);
    document.addEventListener('7tom:logout', atualizar);
    window.addEventListener('online',  () => { falhas = 0; conferir(); });
    window.addEventListener('offline', atualizar);
  }

  return { init, atualizar, conferir };
})();

/* ─── PWA ────────────────────────────────────────────────────────── */

/**
 * Módulo PWA — registro do Service Worker.
 *
 * CORREÇÃO (bug do espaço em branco na tela "Escalas"):
 * Antes, quando um novo sw.js era publicado, o app só exibia um toast
 * "Atualização disponível" e dependia do usuário fechar TODAS as abas
 * manualmente para o novo SW assumir o controle. Na prática, isso faz
 * o usuário continuar rodando router.js/CSS antigos por dias — exatamente
 * a causa do bug em que a tela de acesso não era ocultada corretamente
 * ao trocar de rota.
 *
 * Agora o fluxo é:
 *   1. Ao detectar um SW novo instalado, manda ele pular a espera
 *      (SKIP_WAITING).
 *   2. Quando o novo SW assume o controle (controllerchange), a página
 *      recarrega sozinha UMA vez — garantindo que HTML/CSS/JS shell
 *      fiquem sempre consistentes entre si. Se a pessoa estiver
 *      digitando, com uma janela aberta ou lendo uma cifra, espera ela
 *      terminar. Na primeira visita não há o que atualizar: não recarrega.
 *   3. No iPhone o app fica dias aberto em segundo plano, então a busca
 *      por versão nova também acontece quando ele volta para a tela.
 */
const ModuloPWA = (() => {
  const INTERVALO_BUSCA_MS = 30 * 60 * 1000;
  let jaRecarregou = false;
  let ultimaBusca  = 0;
  let registrado   = false;

  function _ativarSeEmEspera(registro) {
    // Já existe um worker instalado aguardando ativação? Ativa agora.
    if (registro.waiting) {
      registro.waiting.postMessage({ acao: 'SKIP_WAITING' });
    }
  }

  function _observarNovasInstalacoes(registro) {
    registro.addEventListener('updatefound', () => {
      const novoWorker = registro.installing;
      if (!novoWorker) return;

      novoWorker.addEventListener('statechange', () => {
        // 'installed' + já existe um controller = é uma ATUALIZAÇÃO
        // (não a primeira instalação) — pode assumir o controle já.
        if (novoWorker.state === 'installed' && navigator.serviceWorker.controller) {
          console.info('[7° Tom] Nova versão do app instalada. Ativando…');
          novoWorker.postMessage({ acao: 'SKIP_WAITING' });
        }
      });
    });
  }

  function _recarregarQuandoNovoSwAssumirControle() {
    const recarregar = () => {
      if (jaRecarregou) return; // evita loop de reload
      jaRecarregou = true;
      _recarregarQuandoLivre();
    };
    // Quem escuta a troca é o index.html, desde o começo da página: ela pode
    // acontecer antes de o app.js chegar aqui, e aí ninguém recarregaria.
    document.addEventListener('7tom:versao-nova', recarregar);
    if (window.__7tomVersaoNova) recarregar();
  }

  function _ocupado() {
    return Router.rotaAtual === 'cifra' ||
      ehCampoDeTexto(document.activeElement) ||
      !!document.querySelector('.modal-overlay') ||
      !!document.getElementById('input-senha')?.value;
  }

  function _recarregarQuandoLivre() {
    if (_ocupado()) { setTimeout(_recarregarQuandoLivre, 2000); return; }
    console.info('[7° Tom] Novo Service Worker ativo — recarregando…');
    window.location.reload();
  }

  function _buscarAtualizacao(registro) {
    if (Date.now() - ultimaBusca < INTERVALO_BUSCA_MS) return;
    ultimaBusca = Date.now();
    registro.update().catch(() => { /* offline — ignora */ });
  }

  function init() { _recarregarQuandoNovoSwAssumirControle(); }

  async function registrar() {
    if (registrado || !('serviceWorker' in navigator)) return;
    registrado = true;
    const ehAtualizacao = !!navigator.serviceWorker.controller;
    try {
      const registro = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      console.info('[7° Tom] SW registrado:', registro.scope);

      _ativarSeEmEspera(registro);
      _observarNovasInstalacoes(registro);

      navigator.serviceWorker.addEventListener('message', ev => {
        if (ehAtualizacao && ev.data?.tipo === '7TOM_SW_ATUALIZADO') {
          ModuloToast.exibir('Atualizando o app para a versão mais recente…', 'info');
        }
      });

      // Verifica se há uma versão nova ao abrir e ao voltar para o app
      _buscarAtualizacao(registro);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') _buscarAtualizacao(registro);
      });

    } catch (e) {
      console.warn('[7° Tom] Falha ao registrar SW:', e);
    }
  }

  return { init, registrar };
})();

/* ─── Telas sob demanda ──────────────────────────────────────────── */

/**
 * Só o painel vem junto com o app. As outras telas são carregadas logo
 * depois que a primeira aparece, ou na hora, se a pessoa abrir uma antes.
 */
const ModuloTelas = (() => {
  const CARREGAR = {
    escalas: () => import('./tela-escalas.js').then(m => m.TelaEscalas),
    escala:  () => import('./tela-escala.js').then(m => m.TelaEscala),
    cifra:   () => import('./tela-cifra.js').then(m => m.TelaCifra),
    musicas: () => import('./tela-musicas.js').then(m => m.TelaMusicas),
    equipe:  () => import('./tela-equipe.js').then(m => m.TelaEquipe),
    acessos: () => import('./tela-acessos.js').then(m => m.TelaAcessos),
    suporte: () => import('./tela-chamados.js').then(m => m.TelaChamados),
    igrejas: () => import('./tela-igrejas.js').then(m => m.TelaIgrejas),
    eventos: () => import('./tela-eventos.js').then(m => m.TelaEventos),
    perfil:  () => import('./tela-perfil.js').then(m => m.TelaPerfil),
  };
  const prontas  = new Set();
  const chegando = new Map();

  /** @returns {Promise|null} null quando a tela já pode ser aberta */
  function preparar(rota) {
    if (!CARREGAR[rota] || prontas.has(rota)) return null;
    if (!chegando.has(rota)) {
      chegando.set(rota, CARREGAR[rota]()
        .then(tela => { tela.init(); prontas.add(rota); })
        .finally(() => chegando.delete(rota)));
    }
    return chegando.get(rota);
  }

  function prepararTodas() {
    if (window.__7tomVersaoNova) return;   // a página vai recarregar: não mistura telas novas com a base antiga
    Object.keys(CARREGAR).forEach(rota => preparar(rota)?.catch(() => { /* tenta de novo ao abrir a tela */ }));
  }

  function init() {
    TelaDashboard.init();
    Router.aoPreparar(preparar);
    document.addEventListener('7tom:tela-indisponivel', () =>
      ModuloToast.exibir('Não foi possível abrir esta tela. Verifique a internet.', 'erro'));
  }

  return { init, preparar, prepararTodas };
})();

/* ─── Abertura ───────────────────────────────────────────────────── */

/**
 * Decide a primeira tela. Quem já entrou neste aparelho nunca espera a rede:
 *   • sem sessão → login;
 *   • sessão e dados guardados → abre na hora com eles e confere a sessão em
 *     seguida; se o servidor a recusou (conta desativada, senha trocada), vai
 *     ao login;
 *   • sessão sem dados (1º acesso interrompido) → baixa antes de abrir; se a
 *     internet falhar, mostra o aviso com "Tentar de novo".
 */
const ModuloAbertura = (() => {
  const abertura = window.__7tomAbertura;
  let aberta     = false;   // o "Carregando..." já saiu
  let abrindo    = false;   // a tela escolhida está sendo desenhada
  let falhou     = false;   // aviso de falha ocupando a tela
  let tentativa  = 0;

  /** Mostra a tela certa para o usuário (null = login) e só então tira o "Carregando...". */
  async function mostrar(usuario) {
    if (aberta || abrindo) return;
    abrindo = true;
    try {
      await Promise.all([Router.init(usuario), abertura.estilos]);
    } catch (e) {
      console.error('[7° Tom] A primeira tela não carregou:', e);
      abertura.falhaArquivos();
      return;
    }
    aberta = true;
    abertura.concluir();
    document.querySelector('.tela.tela-ativa')?.focus({ preventScroll: true });
    (window.requestIdleCallback ?? setTimeout)(depoisDeAbrir);
  }

  /** O que não é necessário na primeira tela. */
  function depoisDeAbrir() {
    ModuloTelas.prepararTodas();
    ModuloPWA.registrar();
    DB.abrirConexao()
      .then(() => DB.limparDadosAntigos())
      .catch(e => {
        console.error('[7° Tom] Falha IndexedDB:', e);
        ModuloToast.exibir('Erro ao acessar banco local. Recarregue.', 'erro');
      });
    // dropdown.js substitui todo <select> nativo (que abre fora da tela no celular).
    // É opcional: sem ele os <select> nativos continuam funcionando.
    import('./dropdown.js').catch(() => {});
  }

  function mostrarFalha() {
    falhou = true;
    abertura.falha(
      navigator.onLine ? 'Não foi possível falar com o servidor' : 'Você está sem internet',
      'Verifique a conexão e tente de novo. Você continua conectado à sua conta.',
      [{ rotulo: 'Tentar de novo', aoTocar: () => abrirComSessao(Auth.usuario) }]);
    ModuloPWA.registrar();   // uma versão nova do app pode resolver a falha
  }

  async function abrirComSessao(usuario) {
    if (aberta || abrindo) return;
    const vez   = ++tentativa;
    const atual = () => vez === tentativa && !aberta && !abrindo;
    falhou = false;

    abertura.carregando(() => {
      if (atual()) abertura.demora('A internet está lenta. Ainda estamos conferindo seu acesso.',
        [{ rotulo: 'Tentar de novo', aoTocar: () => abrirComSessao(usuario) }]);
    });

    // Tudo o que não depende um do outro começa junto.
    tentarRedeDeNovo();
    const conferencia = Auth.conferirSessao();
    ModuloTelas.preparar(Router.rotaInicial(usuario))?.catch(() => { /* Router.init avisa */ });
    let temDados = false;
    try {
      await DB.prepararDono(usuario.uid, true);
      [temDados] = await Promise.all([DB.temDadosLocais(), Agenda.carregarAgenda()]);
    } catch (e) { console.error('[7° Tom] Falha IndexedDB:', e); }
    if (!atual()) return;

    if (temDados) await mostrar(Auth.usuario);

    const resultado = await conferencia;
    if (vez !== tentativa || !Auth.logado) return;   // recusada: 7tom:logout já levou ao login
    if (resultado === 'expirada') { Auth.sair({ guardarPendentes: true }); return; }
    if (resultado === 'provisoria') {                // a senha provisória é trocada no login
      if (temDados) Auth.sair({ guardarPendentes: true }); else await mostrar(null);
      return;
    }
    if (temDados) {
      if (resultado === 'valida') ModuloSync.sincronizar(true);
      ModuloConexao.atualizar();
      return;
    }
    // Aparelho ainda vazio: baixa os dados antes, para o painel não aparecer vazio.
    const baixou = resultado === 'valida' && await ModuloSync.sincronizar(true);
    if (!atual()) return;
    if (baixou) await mostrar(Auth.usuario); else mostrarFalha();
  }

  function init() {
    document.addEventListener('7tom:sessao-expirada', () => {
      if (!Auth.logado) return;
      DB.contarPendentes().catch(() => 0).then(n => ModuloToast.exibir(n
        ? 'Sua sessão terminou. Entre de novo: o que você fez sem internet está guardado e será enviado.'
        : 'Sua sessão expirou. Entre de novo.', n ? 'aviso' : 'info'));
    });
    // Saiu, ou o servidor recusou a sessão: login (inclusive durante a abertura).
    document.addEventListener('7tom:logout', () => { tentativa++; mostrar(null); });
    window.addEventListener('online', () => {
      if (falhou && !aberta && Auth.logado) abrirComSessao(Auth.usuario);
    });
  }

  return { init, mostrar, abrirComSessao };
})();

/* ─── Bootstrap ──────────────────────────────────────────────────── */

async function inicializar() {
  ModuloTema.init();
  ModuloToast.init();
  ModuloPWA.init();
  Aparelho.init();
  OlhoSenha.init();
  AchouMusica.init();

  ModuloAbertura.init();
  let usuarioLogado = Auth.init();

  ModuloTelas.init();
  ModuloCPF.init();
  ModuloAcesso.init();
  ModuloNavBar.init();
  iniciarIgrejaAtiva();
  ModuloSync.init();
  ModuloConexao.init();

  // Apresentação com dados fictícios: entra sozinha, sem conta nenhuma.
  if (EM_DEMO) usuarioLogado = await (await import('./demo-painel.js')).iniciarDemo();

  if (usuarioLogado && !usuarioLogado.senhaProvisoria) await ModuloAbertura.abrirComSessao(usuarioLogado);
  else await ModuloAbertura.mostrar(null);

  console.info('[7° Tom] Pronto.', Auth.usuario?.nome ?? 'Sem sessão.');
}

function iniciarApp() {
  inicializar().catch(e => {
    console.error('[7° Tom] Falha ao abrir:', e);
    window.__7tomAbertura.falhaArquivos();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', iniciarApp);
} else {
  iniciarApp();
}
