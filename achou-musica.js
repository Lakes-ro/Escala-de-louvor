/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — achou-musica.js
 *  "Achou a música?" — na volta do Cifra Club ou do Letras
 *
 *  O app abre a busca em outro site e não enxerga o resultado. Por isso
 *  ele pergunta, numa faixa pequena que some sozinha:
 *    • Achei     → não pergunta mais sobre esse link neste aparelho;
 *    • Não achei → explica os motivos prováveis (o primeiro é nome ou autor
 *      digitado errado) e o que fazer. Quem gerencia corrige ali mesmo; de
 *      quem não gerencia, o aviso vai para o painel do administrador.
 *  O administrador pode desligar a pergunta no painel (painel-links.js).
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

import { Auth } from './auth.js';
import { DB }   from './db.js';
import { esc }  from './seguranca.js';
import { EM_DEMO } from './demo-modo.js';
import { SITES, linkMusica, linkBusca, textoDaBusca, prepararLinks, perguntaLigada } from './links-musica.js';

const CHAVE_SAIDA      = '7tom:saida-musica';        // o último toque num botão, à espera da volta
const CHAVE_RESPONDIDO = '7tom:musicas-respondidas'; // links sobre os quais a pessoa já respondeu
const VALE_MS   = 30 * 60 * 1000;
const MINIMO_MS = 4000;       // voltou antes disso: nem deu tempo de olhar
const FAIXA_MS  = 30 * 1000;

const ler    = (chave, padrao) => { try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch { return padrao; } };
const gravar = (chave, valor) => { try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* sem espaço */ } };
const aviso  = (texto, tipo) => window.__7tomToast?.exibir(texto, tipo);

const jaRespondeu = (url) => ler(CHAVE_RESPONDIDO, []).includes(url);
const respondeu   = (url) => gravar(CHAVE_RESPONDIDO, [...ler(CHAVE_RESPONDIDO, []).filter(u => u !== url), url].slice(-200));

/* ─── Saída e volta ──────────────────────────────────────────────── */
function aoSair(ev) {
  const link = ev.target.closest?.('.link-musica');
  if (!link || ev.defaultPrevented || EM_DEMO || !navigator.onLine || !perguntaLigada() || jaRespondeu(link.href)) return;
  tirarFaixa();
  gravar(CHAVE_SAIDA, { id: Number(link.dataset.musicaId), tipo: link.dataset.tipo, url: link.href, uid: Auth.usuario?.uid, em: Date.now() });
}

async function aoVoltar() {
  if (document.visibilityState !== 'visible' || !Auth.logado) return;
  const saida = ler(CHAVE_SAIDA, null);
  if (!saida || Date.now() - saida.em < MINIMO_MS) return;
  localStorage.removeItem(CHAVE_SAIDA);
  if (Date.now() - saida.em > VALE_MS || saida.uid !== Auth.usuario?.uid || !SITES[saida.tipo]) return;
  const musica = await DB.musicas.buscarPorId(saida.id).catch(() => null);
  if (musica) mostrarFaixa(musica, saida);
}

/* ─── Faixa ──────────────────────────────────────────────────────── */
let _relogio = null;
function tirarFaixa() {
  clearTimeout(_relogio);
  document.getElementById('achou-musica')?.remove();
}

function mostrarFaixa(musica, { tipo, url }) {
  tirarFaixa();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="achou-musica" id="achou-musica" role="region" aria-label="Achou a música?">
      <p role="status">Achou <strong>${esc(musica.titulo)}</strong> no ${SITES[tipo].nome}?</p>
      <div class="achou-musica-botoes">
        <button type="button" class="btn-secundario" data-resposta="nao">Não achei</button>
        <button type="button" class="btn-primario" data-resposta="sim">Achei</button>
      </div>
    </div>`);
  const faixa = document.getElementById('achou-musica');
  faixa.addEventListener('click', ev => {
    const resposta = ev.target.closest('[data-resposta]')?.dataset.resposta;
    if (!resposta) return;
    respondeu(url);
    tirarFaixa();
    if (resposta === 'nao') abrirAjuda(musica, tipo);
  });
  _relogio = setTimeout(tirarFaixa, FAIXA_MS);
}

/* ─── Ajuda de quem não achou ────────────────────────────────────── */
const botaoLink = (musica, tipo, url, texto) => (url ? `
  <a class="link-musica" href="${esc(url)}" data-tipo="${tipo}" data-musica-id="${esc(musica.id)}"
    target="_blank" rel="noopener noreferrer">${SITES[tipo].icone} ${texto}</a>` : '');

function htmlTentativas(musica, tipo) {
  const outro     = tipo === 'tocar' ? 'cantar' : 'tocar';
  const soTitulo  = linkBusca(tipo, textoDaBusca({ titulo: musica.titulo }));
  const mesmaCoisa = soTitulo === linkMusica(tipo, musica);
  return `
    <div class="links-musica">
      ${mesmaCoisa ? '' : botaoLink(musica, tipo, soTitulo, 'Buscar só pelo nome')}
      ${botaoLink(musica, outro, linkMusica(outro, musica), `Procurar no ${SITES[outro].nome}`)}
    </div>`;
}

function abrirAjuda(musica, tipo) {
  const site    = SITES[tipo].nome;
  const corrige = Auth.podeGerenciar();
  document.getElementById('modal-nao-achei')?.remove();
  document.body.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-nao-achei" role="dialog" aria-modal="true" aria-labelledby="na-titulo">
      <div class="modal-caixa">
        <div class="modal-cabecalho">
          <h2 id="na-titulo">Música não encontrada</h2>
          <button class="btn-icone" type="button" data-fechar aria-label="Fechar">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <p class="na-rotulo">1. Confira se o nome e o autor estão certos</p>
        <p class="campo-dica">Uma letra trocada já faz o ${site} não achar. Está assim no 7° Tom:</p>
        ${corrige ? `
          <form id="na-form" novalidate>
            <div class="campo-grupo">
              <label class="campo-label" for="na-musica">Nome da música</label>
              <input id="na-musica" class="campo-input" type="text" maxlength="200" autocomplete="off" value="${esc(musica.titulo)}" />
            </div>
            <div class="campo-grupo">
              <label class="campo-label" for="na-autor">Cantor, ministério ou autor</label>
              <input id="na-autor" class="campo-input" type="text" maxlength="200" autocomplete="off" value="${esc(musica.autor ?? '')}" placeholder="Não preenchido" />
            </div>
            <p id="na-erro" class="campo-erro" hidden role="alert"></p>
            <button type="submit" class="btn-primario" id="na-salvar">Salvar correção</button>
          </form>` : `
          <dl class="na-dados">
            <div><dt>Nome</dt><dd>${esc(musica.titulo)}</dd></div>
            <div><dt>Autor</dt><dd>${esc(musica.autor || 'Não preenchido')}</dd></div>
          </dl>
          <p class="campo-dica">Se algo estiver errado, avise o seu Diretor de Louvor. Ele corrige em Músicas.</p>`}

        <p class="na-rotulo">2. Se está tudo certo, pode ser que</p>
        <ul class="na-motivos">
          <li>a música seja muito recente e o ${site} ainda não tenha publicado;</li>
          <li>o site use outro nome ou outro cantor para ela;</li>
          <li>o site não tenha essa música.</li>
        </ul>

        <p class="na-rotulo">3. Tente de outro jeito</p>
        <div id="na-tentativas">${htmlTentativas(musica, tipo)}</div>

        <div class="modal-rodape na-rodape">
          ${corrige
            ? '<button type="button" class="btn-secundario" id="na-avisar">Avisar o administrador</button>'
            : '<p class="campo-dica" id="na-situacao" role="status">Avisando o administrador…</p>'}
          <button type="button" class="btn-secundario" data-fechar>Fechar</button>
        </div>
      </div>
    </div>`);

  const modal = document.getElementById('modal-nao-achei');
  modal.addEventListener('click', ev => {
    if (ev.target === modal || ev.target.closest('[data-fechar]') || ev.target.closest('.link-musica')) setTimeout(() => modal.remove());
  });
  modal.addEventListener('keydown', ev => { if (ev.key === 'Escape') modal.remove(); });
  modal.querySelector('[data-fechar]').focus();

  if (!corrige) {
    avisarAdministrador(musica, tipo).then(texto => { const el = modal.querySelector('#na-situacao'); if (el) el.textContent = texto; });
    return;
  }

  modal.querySelector('#na-avisar').addEventListener('click', async ev => {
    ev.target.disabled = true;
    aviso(await avisarAdministrador(musica, tipo), 'info');
  });

  modal.querySelector('#na-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const erro   = modal.querySelector('#na-erro');
    const btn    = modal.querySelector('#na-salvar');
    const titulo = modal.querySelector('#na-musica').value.trim();
    const autor  = modal.querySelector('#na-autor').value.trim();
    const falhou = (texto) => { erro.textContent = texto; erro.hidden = false; btn.disabled = false; btn.textContent = 'Salvar correção'; };
    erro.hidden = true;
    if (!titulo) return falhou('O nome da música não pode ficar vazio.');
    if (titulo === musica.titulo && autor === (musica.autor ?? '')) return falhou('Nada mudou. Corrija o nome ou o autor antes de salvar.');
    btn.disabled = true; btn.textContent = 'Salvando…';
    let r;
    try {
      const atual = await DB.musicas.buscarPorId(musica.id) ?? musica;   // não desfaz o que mudou nesse meio tempo
      r = await DB.musicas.salvarRemoto({ ...atual, titulo, autor }, Auth.usuario?.path);
    } catch (e) {
      console.error('[7° Tom] Erro ao corrigir música:', e);
      return falhou('Não foi possível salvar. Tente de novo.');
    }
    if (r.recusado) return falhou(r.erro);
    musica = r.musica;
    btn.disabled = false; btn.textContent = 'Salvar correção';
    modal.querySelector('#na-tentativas').innerHTML = `
      <div class="links-musica">${botaoLink(musica, tipo, linkBusca(tipo, textoDaBusca(musica)), 'Buscar com o nome corrigido')}</div>`;
    modal.querySelector('#na-tentativas a')?.focus();
    aviso(r.ok ? 'Música corrigida. Busque de novo.' : 'Corrigida neste aparelho. Será enviada quando a internet voltar.', r.ok ? 'sucesso' : 'aviso');
    document.dispatchEvent(new CustomEvent('7tom:dados-atualizados'));
  });
}

/** @returns {Promise<string>} o que dizer à pessoa */
async function avisarAdministrador(musica, tipo) {
  const r = await DB.linksMusicas.naoAchei(musica.id, tipo).catch(() => ({ recusado: true }));
  if (r.ok) return 'O administrador do 7° Tom foi avisado e pode ajustar a busca desta música.';
  if (r.recusado) return 'Não foi possível avisar o administrador agora.';
  return 'O administrador será avisado quando a internet voltar.';
}

export const AchouMusica = {
  init() {
    document.addEventListener('click', aoSair);
    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', aoVoltar);      // no iPhone o site pode abrir por cima do app, sem escondê-lo
    window.addEventListener('pageshow', aoVoltar);
    document.addEventListener('7tom:logout', () => { tirarFaixa(); document.getElementById('modal-nao-achei')?.remove(); });
    document.addEventListener('7tom:dados-atualizados', async () => { await prepararLinks(); aoVoltar(); });
  },
};
