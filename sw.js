'use strict';


/* ═══════════════════════════════════════════════════════════════════
   ■ VERSÃO & NOMES DE CACHE
   Incrementar VERSAO_CACHE invalida e reconstrói todos os caches.
═══════════════════════════════════════════════════════════════════ */
const VERSAO_CACHE = 'v48';

const CACHE_SHELL    = `7tom-shell-${VERSAO_CACHE}`;
const CACHE_ASSETS   = `7tom-assets-${VERSAO_CACHE}`;
/* Partituras em PDF: sem versão no nome, para uma atualização do app não apagar
   o que a pessoa já tinha guardado para ler sem internet. */
const CACHE_PARTITURAS = '7tom-partituras';

// Todos os caches que pertencem a esta versão
const CACHES_VALIDOS = [CACHE_SHELL, CACHE_ASSETS, CACHE_PARTITURAS];


/* ═══════════════════════════════════════════════════════════════════
   ■ SHELL OBRIGATÓRIO
   Estes arquivos DEVEM estar em cache para o app funcionar offline.
   Se qualquer um falhar no install, o SW é rejeitado.
═══════════════════════════════════════════════════════════════════ */
const SHELL_OBRIGATORIO = [
  './',
  './index.html',
  './style.css',
  './style-telas.css',
  './style-componentes.css',
  './manifest.json',
  './app.js',
  './router.js',
  './auth.js',
  './db.js',
  './db-supabase.js',
  './supabase-lib.js',
  './juntar.js',
  './fonte-inter.woff2',
  './fonte-playfair.woff2',
  './agenda.js',
  './cifras.js',
  './impressao-escala.js',
  './seguranca.js',
  './igreja.js',
  './cidades.js',
  './links-musica.js',
  './busca-letra.js',
  './achou-musica.js',
  './painel-links.js',
  './funcoes.js',
  './papeis.js',
  './lider-banda.js',
  './igreja-ativa.js',
  './uso-musica.js',
  './desenho.js',
  './aparelho.js',
  './olho-senha.js',
  './tela-dashboard.js',
  './tela-escalas.js',
  './tela-escala.js',
  './tela-cifra.js',
  './tela-musicas.js',
  './tela-equipe.js',
  './tela-acessos.js',
  './tela-chamados.js',
  './tela-eventos.js',
  './tela-perfil.js',
  './demo-modo.js',
  './demo-dados.js',
  './demo-servidor.js',
  './demo-painel.js',
  './demo-geral.js',
  './demo.css',
  './planilha.js',
  './copia-seguranca.js',
  './falhas.js',
  './tela-gestao.js',
  './tela-regiao.js',
  './tela-igrejas.js',
  './cartao-igrejas.js',
];

/* Assets opcionais — falha não impede a instalação */
const ASSETS_OPCIONAIS = [
  './analise-audio.js',
  './analise-worker.js',
  './demo-partitura.pdf',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png',
];


/* ═══════════════════════════════════════════════════════════════════
   ■ EVENTO: INSTALL
   Pré-cacheia o shell. Usa waitUntil para travar a instalação até
   que todos os arquivos obrigatórios estejam em cache.
═══════════════════════════════════════════════════════════════════ */
self.addEventListener('install', (evento) => {
  console.info(`[SW 7° Tom] Instalando ${VERSAO_CACHE}…`);

  evento.waitUntil(
    (async () => {
      // Cache do shell (crítico — falha bloqueia instalação)
      const cacheShell = await caches.open(CACHE_SHELL);
      // cache: 'reload' ignora cópias antigas do navegador e não mistura versões
      await cacheShell.addAll(
        SHELL_OBRIGATORIO.map(url => new Request(url, { cache: 'reload' }))
      );
      console.info('[SW 7° Tom] Shell obrigatório em cache.');

      // Cache de assets opcionais (ignora falhas individuais)
      const cacheAssets = await caches.open(CACHE_ASSETS);
      await Promise.allSettled(
        ASSETS_OPCIONAIS.map(url =>
          cacheAssets.add(url).catch(erro =>
            console.warn(`[SW 7° Tom] Asset opcional falhou: ${url}`, erro)
          )
        )
      );

      // Ativa imediatamente sem esperar o tab fechar
      await self.skipWaiting();
      console.info('[SW 7° Tom] Instalação concluída.');
    })()
  );
});


/* ═══════════════════════════════════════════════════════════════════
   ■ EVENTO: ACTIVATE
   Limpa caches de versões antigas e assume o controle de todos
   os clients abertos.
═══════════════════════════════════════════════════════════════════ */
self.addEventListener('activate', (evento) => {
  console.info(`[SW 7° Tom] Ativando ${VERSAO_CACHE}…`);

  evento.waitUntil(
    (async () => {
      // Remove caches de versões anteriores
      const chaves = await caches.keys();
      const parasRemover = chaves.filter(
        chave => !CACHES_VALIDOS.includes(chave)
      );

      await Promise.all(parasRemover.map(chave => {
        console.info(`[SW 7° Tom] Removendo cache antigo: ${chave}`);
        return caches.delete(chave);
      }));

      // Assume controle de todos os clients sem recarregar
      await self.clients.claim();
      console.info('[SW 7° Tom] Ativo e em controle.');

      // Notifica todos os clients sobre a atualização
      const todosClients = await self.clients.matchAll({ type: 'window' });
      todosClients.forEach(client =>
        client.postMessage({
          tipo: '7TOM_SW_ATUALIZADO',
          versao: VERSAO_CACHE,
        })
      );
    })()
  );
});


/* ═══════════════════════════════════════════════════════════════════
   ■ FUNÇÕES DE ESTRATÉGIA
═══════════════════════════════════════════════════════════════════ */

/**
 * Cache First: tenta cache, cai na rede se não encontrar.
 * Usado para o shell e assets estáticos.
 * @param {Request} requisicao
 * @param {string} nomeCache
 * @returns {Promise<Response>}
 */
async function cacheFirst(requisicao, nomeCache) {
  const cache    = await caches.open(nomeCache);
  const cached   = await cache.match(requisicao);

  if (cached) {
    return cached;
  }

  try {
    const resposta = await fetch(requisicao);
    // Só armazena respostas válidas (não erros de rede/servidor)
    if (resposta && resposta.status === 200 && resposta.type !== 'error') {
      cache.put(requisicao, resposta.clone());
    }
    return resposta;
  } catch (erro) {
    console.warn('[SW 7° Tom] Cache First falhou, sem rede:', requisicao.url);
    // Falha de rede de verdade: devolver a página no lugar de um .js só esconderia o problema.
    return Response.error();
  }
}

/** Abrir o app (por qualquer endereço dele) sempre usa a página guardada. */
async function pagina(requisicao) {
  const cache = await caches.open(CACHE_SHELL);
  return (await cache.match('./index.html')) ?? fetch(requisicao);
}


/* ═══════════════════════════════════════════════════════════════════
   ■ ROTEADOR DE REQUISIÇÕES
   Classifica cada URL e aplica a estratégia correta.
═══════════════════════════════════════════════════════════════════ */

/**
 * Determina se a URL é do shell da aplicação.
 * @param {URL} url
 * @returns {boolean}
 */
function eShell(url) {
  const pathSemBarra = url.pathname.replace(/\/$/, '');
  return (
    url.origin === self.location.origin &&
    (
      SHELL_OBRIGATORIO.some(p => url.pathname.endsWith(p.replace('./', '/'))) ||
      pathSemBarra === new URL('./', self.location).pathname.replace(/\/$/, '')
    )
  );
}

/**
 * Determina se a URL é de um PDF (partitura).
 * @param {URL} url
 * @returns {boolean}
 */
function ePDF(url) {
  return url.pathname.endsWith('.pdf');
}

/**
 * Determina se a URL é de uma imagem.
 * @param {URL} url
 * @returns {boolean}
 */
function eImagem(url) {
  return /\.(png|jpg|jpeg|webp|svg|ico)$/i.test(url.pathname);
}


/* ═══════════════════════════════════════════════════════════════════
   ■ EVENTO: FETCH
   Intercepta TODAS as requisições e aplica a estratégia correta.
═══════════════════════════════════════════════════════════════════ */
self.addEventListener('fetch', (evento) => {
  const requisicao = evento.request;

  // Ignora requisições não-GET (POST de sync, etc.)
  if (requisicao.method !== 'GET') return;

  // Ignora requisições de extensões do browser
  if (!requisicao.url.startsWith('http')) return;

  const url = new URL(requisicao.url);

  // ── Abertura do app ──
  if (requisicao.mode === 'navigate' && url.origin === self.location.origin && !ePDF(url)) {
    evento.respondWith(pagina(requisicao));
    return;
  }

  // ── Shell da aplicação ──
  if (eShell(url)) {
    evento.respondWith(
      cacheFirst(requisicao, CACHE_SHELL)
    );
    return;
  }

  // ── PDFs de partituras ──
  if (ePDF(url)) {
    evento.respondWith(
      cacheFirst(requisicao, CACHE_PARTITURAS)
    );
    return;
  }

  // ── Imagens e ícones ──
  if (eImagem(url)) {
    evento.respondWith(
      cacheFirst(requisicao, CACHE_ASSETS)
    );
    return;
  }

  // ── Demais requisições mesma origem ──
  if (url.origin === self.location.origin) {
    evento.respondWith(
      cacheFirst(requisicao, CACHE_SHELL)
    );
    return;
  }

  // Requisições cross-origin não mapeadas: deixa a rede decidir
});


/* ═══════════════════════════════════════════════════════════════════
   ■ EVENTO: MESSAGE
   Canal de comunicação com o app principal.
   Permite forçar atualizações ou limpar caches sob demanda.
═══════════════════════════════════════════════════════════════════ */
self.addEventListener('message', (evento) => {
  const dados = evento.data;
  if (!dados || !dados.acao) return;

  switch (dados.acao) {

    // Força a ativação imediata de um SW em espera
    case 'SKIP_WAITING':
      self.skipWaiting();
      break;

    // Pré-cacheia um PDF de partitura enviado pelo app
    case 'CACHEAR_PDF':
      if (dados.url) {
        caches.open(CACHE_PARTITURAS).then(cache => {
          cache.add(dados.url)
            .then(() => console.info(`[SW 7° Tom] PDF cacheado: ${dados.url}`))
            .catch(e => console.warn(`[SW 7° Tom] Falha ao cachear PDF:`, e));
        });
      }
      break;

    // Remove um PDF específico do cache (ex: partitura desatualizada)
    case 'REMOVER_PDF':
      if (dados.url) {
        caches.open(CACHE_PARTITURAS).then(cache => {
          cache.delete(dados.url)
            .then(() => console.info(`[SW 7° Tom] PDF removido do cache: ${dados.url}`));
        });
      }
      break;

    // Limpa apenas o cache de assets (mantém o shell intacto)
    case 'LIMPAR_ASSETS':
      caches.delete(CACHE_ASSETS).then(() => {
        console.info('[SW 7° Tom] Cache de assets limpo.');
        if (evento.source) {
          evento.source.postMessage({ tipo: '7TOM_ASSETS_LIMPOS' });
        }
      });
      break;

    default:
      console.warn('[SW 7° Tom] Mensagem desconhecida:', dados.acao);
  }
});
