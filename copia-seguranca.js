/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — copia-seguranca.js
 *  Botão "Baixar cópia de segurança" (Perfil, só para o administrador).
 *
 *  O banco confere o papel e a senha e devolve tudo num arquivo só
 *  (função api_copia_seguranca). Este arquivo só baixa: nunca apaga
 *  nem recoloca dados. As senhas das pessoas não vêm na cópia.
 * ═══════════════════════════════════════════════════════════════════
 */

'use strict';

import { baixarCopiaSeguranca } from './db-supabase.js';
import { EH_IOS } from './aparelho.js';

/** Totais mostrados depois de baixar, para conferir se veio tudo. */
const RESUMO = [
  ['usuarios', 'pessoa', 'pessoas'], ['musicas', 'música', 'músicas'],
  ['escalas', 'escala', 'escalas'], ['eventos', 'evento', 'eventos'],
];

/** copia-7tom-2027-01-01-0930.json (data e hora do aparelho) */
function nomeArquivo(d = new Date()) {
  const n = (v) => String(v).padStart(2, '0');
  return `copia-7tom-${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())}-${n(d.getHours())}${n(d.getMinutes())}.json`;
}

/** No iPhone abre o "Compartilhar" (Salvar em Arquivos); nos outros, baixa direto. */
async function salvarArquivo(arquivo) {
  if (EH_IOS && navigator.canShare?.({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo] }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(arquivo);
  const a = document.createElement('a');
  a.href = url;
  a.download = arquivo.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function mensagemErro(r) {
  const msg = r.error?.message ?? r.data?.erro ?? '';
  if (!msg && r.data?.ok && r.data.copia?.tabelas) return '';
  if (/fetch|network|load failed/i.test(msg)) return 'Sem conexão. Tente de novo.';
  if (/SESSAO_INVALIDA/.test(msg)) return 'Sua sessão expirou. Entre de novo no app.';
  if (r.error?.code === 'PGRST202') return 'O banco de dados ainda não tem a cópia de segurança ativada.';
  return msg || 'Não foi possível gerar a cópia agora. Tente de novo em instantes.';
}

export function abrirCopiaSeguranca(tela) {
  document.getElementById('modal-copia')?.remove();
  tela.insertAdjacentHTML('beforeend', `
    <div class="modal-overlay" id="modal-copia" role="dialog" aria-modal="true" aria-labelledby="mc-titulo">
      <div class="modal-caixa" style="max-width:420px">
        <div class="modal-cabecalho">
          <h2 id="mc-titulo">Cópia de segurança</h2>
          <button class="btn-icone" type="button" data-fechar aria-label="Fechar">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div id="mc-corpo">
          <p class="acessos-modal-texto">Junta pessoas, músicas, escalas e eventos num arquivo só. Nada é apagado nem alterado, e as senhas ficam de fora.</p>
          <form id="mc-form" novalidate>
            <div class="campo-grupo">
              <label class="campo-label" for="mc-senha">Confirme sua senha *</label>
              <input id="mc-senha" class="campo-input" type="password" required
                autocomplete="current-password" placeholder="Sua própria senha de acesso" />
            </div>
            <p id="mc-erro" class="campo-erro" hidden role="alert"></p>
            <div class="modal-rodape">
              <button type="button" class="btn-secundario" data-fechar>Cancelar</button>
              <button type="submit" class="btn-primario" id="mc-ok">Baixar cópia</button>
            </div>
          </form>
        </div>
      </div>
    </div>`);

  const modal  = document.getElementById('modal-copia');
  const fechar = () => modal.remove();
  modal.addEventListener('click', ev => {
    if (ev.target === modal || ev.target.closest('[data-fechar]')) fechar();
  });

  modal.querySelector('#mc-form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const erro = modal.querySelector('#mc-erro');
    const btn  = modal.querySelector('#mc-ok');
    const mostrar = (msg) => { erro.textContent = msg; erro.hidden = false; };
    const senha = modal.querySelector('#mc-senha').value;
    erro.hidden = true;
    if (!senha) return mostrar('Digite sua senha.');
    if (!navigator.onLine) return mostrar('Sem internet. A cópia precisa de conexão.');

    btn.disabled = true; btn.textContent = 'Juntando os dados…';
    const r = await baixarCopiaSeguranca(senha);
    if (!modal.isConnected) return;   // fechou a janela enquanto esperava
    const msg = mensagemErro(r);
    if (msg) {
      btn.disabled = false; btn.textContent = 'Baixar cópia';
      return mostrar(msg);
    }

    const { copia } = r.data;
    const arquivo = new File([JSON.stringify(copia)], nomeArquivo(), { type: 'application/json' });
    const totais = RESUMO.map(([t, um, varios]) => {
      const n = copia.totais?.[t] ?? 0;
      return `${n} ${n === 1 ? um : varios}`;
    }).join(', ');
    modal.querySelector('#mc-corpo').innerHTML = `
      <p class="acessos-modal-texto" role="status"><strong>Cópia pronta:</strong> ${totais}.</p>
      <p class="acessos-modal-texto">Guarde o arquivo <strong>${arquivo.name}</strong> no computador ou no Google Drive. Ele tem dados pessoais, como CPFs: não envie em grupos nem coloque no GitHub.</p>
      <div class="modal-rodape">
        <button type="button" class="btn-secundario" data-fechar>Fechar</button>
        <button type="button" class="btn-primario" id="mc-salvar">${EH_IOS ? 'Salvar arquivo' : 'Baixar de novo'}</button>
      </div>`;
    modal.querySelector('#mc-salvar').addEventListener('click', () => salvarArquivo(arquivo));
    // No iPhone o "Compartilhar" só abre com um toque; nos outros já baixa.
    if (!EH_IOS) salvarArquivo(arquivo);
  });

  requestAnimationFrame(() => modal.querySelector('#mc-senha')?.focus());
}
