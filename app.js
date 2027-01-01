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

    // Olhinho — login
    const btnOlho  = document.getElementById('btn-olho-senha');
    const inputPwd = document.getElementById('input-senha');
    btnOlho?.addEventListener('click', () => {
      const visivel = inputPwd.type === 'text';
      inputPwd.type = visivel ? 'password' : 'text';
      btnOlho.classList.toggle('ativo', !visivel);
      btnOlho.setAttribute('aria-label', visivel ? 'Mostrar senha' : 'Ocultar senha');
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
      // O administrador não é escalado: no lugar de Escalas e Eventos ele tem Chamados e Equipe.
      const adm  = Auth.ehAdministrador();
      const rota = adm && ev.detail.rota === 'acessos' ? 'equipe' : ev.detail.rota;
      document.querySelectorAll('[data-nav-para]').forEach(btn => {
        btn.hidden = (btn.dataset.navPara === 'administrador') !== adm;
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
 *   • quando a internet volta (evento online);
 *   • quando o app volta para a tela (no máximo 1 vez por minuto).
 * Primeiro envia o que foi feito offline, depois baixa tudo. Ao terminar,
 * avisa as telas (7tom:dados-atualizados) para se redesenharem.
 */
const ModuloSync = (() => {
  const INTERVALO_MIN_MS = 60 * 1000;
  let ultimo = 0;

  async function sincronizar(forcar = false) {
    const usuario = Auth.usuario;
    if (!usuario?.path || !(navigator.onLine || EM_DEMO)) return false;
    if (!forcar && Date.now() - ultimo < INTERVALO_MIN_MS) return false;
    ultimo = Date.now();
    const ok = await DB.sincronizarTudo(usuario.path);
    if (ok) await Agenda.carregarAgenda();
    if (ok) document.dispatchEvent(new CustomEvent('7tom:dados-atualizados'));
    return ok;
  }

  function init() {
    document.addEventListener('7tom:login', () => sincronizar(true));
    document.addEventListener('7tom:envio-recusado', ev => ModuloToast.exibir(ev.detail.mensagem, 'erro'));
    window.addEventListener('online', () => sincronizar(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') sincronizar();
    });
  }

  return { init, sincronizar };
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
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (jaRecarregou) return; // evita loop de reload
      jaRecarregou = true;
      _recarregarQuandoLivre();
    });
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

  async function registrar() {
    if (registrado || !('serviceWorker' in navigator)) return;
    registrado = true;
    const ehAtualizacao = !!navigator.serviceWorker.controller;
    try {
      const registro = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      console.info('[7° Tom] SW registrado:', registro.scope);

      _ativarSeEmEspera(registro);
      _observarNovasInstalacoes(registro);
      if (ehAtualizacao) _recarregarQuandoNovoSwAssumirControle();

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

  return { registrar };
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
 * Decide a primeira tela. O "Carregando..." do index.html só sai quando a
 * sessão foi conferida e a tela certa está desenhada:
 *   • sem sessão, ou sessão que o servidor recusou → login;
 *   • sessão confirmada → painel (ou a tela do endereço);
 *   • internet ou servidor falhou → a sessão fica. Com dados guardados no
 *     aparelho, abre com eles e um aviso com "Tentar de novo" (o app precisa
 *     abrir sem internet no culto). Sem dados, só o aviso.
 */
const ModuloAbertura = (() => {
  const abertura = window.__7tomAbertura;
  let aberta     = false;   // o "Carregando..." já saiu
  let abrindo    = false;   // a tela escolhida está sendo desenhada
  let falhou     = false;   // aviso de falha ocupando a tela
  let tentativa  = 0;
  let faixa      = null;    // aviso no alto, com o app aberto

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

  function tirarFaixa() { faixa?.remove(); faixa = null; }

  function mostrarFaixa(texto) {
    if (!faixa) {
      faixa = document.createElement('aside');
      faixa.className = 'instalar-aviso';
      faixa.setAttribute('role', 'status');
      faixa.innerHTML = `
        <p class="instalar-aviso-texto"></p>
        <button class="btn-acao-pequeno" type="button">Tentar de novo</button>`;
      faixa.querySelector('button').addEventListener('click', reconferir);
      document.getElementById('container-app').before(faixa);
    }
    faixa.querySelector('p').textContent = texto;
    faixa.querySelector('button').disabled = false;
  }

  const TEXTO_SALVO = 'Sem conexão. Mostrando o que está salvo neste aparelho.';

  /** Confere de novo com o app já aberto a partir dos dados guardados. */
  async function reconferir() {
    if (!faixa) return;
    faixa.querySelector('button').disabled = true;
    faixa.querySelector('p').textContent = 'Conferindo a conexão...';
    aoConferirAberto(await Auth.conferirSessao());
  }

  function aoConferirAberto(resultado) {
    if (!Auth.logado) return;   // sessão recusada: 7tom:logout já levou ao login
    if (resultado === 'valida')        { tirarFaixa(); ModuloSync.sincronizar(true); }
    else if (resultado === 'provisoria') Auth.sair();
    else                                 mostrarFaixa(TEXTO_SALVO);
  }

  async function abrirComSessao(usuario) {
    if (aberta || abrindo) return;
    const vez   = ++tentativa;
    const atual = () => vez === tentativa && !aberta && !abrindo;
    falhou = false;

    // Tudo o que não depende um do outro começa junto.
    const conferencia = Auth.conferirSessao();
    ModuloTelas.preparar(Router.rotaInicial(usuario))?.catch(() => { /* Router.init avisa */ });
    // true/false = tem ou não dados guardados; null = o aparelho não deixou abrir o banco
    let temDados = false;
    const local = DB.prepararDono(usuario.uid, true)
      .then(() => Promise.all([DB.temDadosLocais(), Agenda.carregarAgenda()]))
      .then(([tem]) => { temDados = tem; })
      .catch(e => { console.error('[7° Tom] Falha IndexedDB:', e); temDados = null; });

    abertura.carregando(() => {
      if (!atual()) return;
      abertura.demora('A internet está lenta. Ainda estamos conferindo seu acesso.', [temDados
        ? { rotulo: 'Abrir com o que está salvo', aoTocar: () => abrirComSalvos('Internet lenta. Mostrando o que está salvo neste aparelho.') }
        : { rotulo: 'Tentar de novo', aoTocar: () => abrirComSessao(usuario) }]);
    });

    const [resultado] = await Promise.all([conferencia, local]);
    if (vez !== tentativa) return;
    if (aberta || abrindo) { aoConferirAberto(resultado); return; }

    if (resultado === 'expirada') { if (Auth.logado) Auth.sair(); return; }
    if (resultado === 'provisoria') { await mostrar(null); return; }   // a senha provisória é trocada no login
    if (resultado === 'sem-conexao') {
      if (temDados) await abrirComSalvos(TEXTO_SALVO);
      else mostrarFalha();
      return;
    }

    // Sessão confirmada. Aparelho ainda vazio: baixa os dados antes, para o painel não aparecer vazio.
    if (temDados === false) {
      const baixou = await ModuloSync.sincronizar(true);
      if (!atual()) return;
      if (!baixou) { mostrarFalha(); return; }
      await mostrar(Auth.usuario);
      return;
    }
    await mostrar(Auth.usuario);
    ModuloSync.sincronizar(true);
  }

  async function abrirComSalvos(texto) {
    mostrarFaixa(texto);
    await mostrar(Auth.usuario);
  }

  function init() {
    document.addEventListener('7tom:sessao-expirada', () => {
      if (Auth.logado) ModuloToast.exibir('Sua sessão expirou. Entre de novo.', 'info');
    });
    // Saiu, ou o servidor recusou a sessão: login (inclusive durante a abertura).
    document.addEventListener('7tom:logout', () => { tentativa++; tirarFaixa(); mostrar(null); });
    document.addEventListener('7tom:dados-atualizados', tirarFaixa);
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
  Aparelho.init();

  ModuloAbertura.init();
  let usuarioLogado = Auth.init();

  ModuloTelas.init();
  ModuloCPF.init();
  ModuloAcesso.init();
  ModuloNavBar.init();
  ModuloSync.init();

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
