/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — demo-modo.js
 *  Liga e desliga o modo demonstração (apresentação com dados fictícios)
 *
 *  A demonstração NÃO usa conta nem sessão do banco real:
 *    • db-supabase.js nem cria o cliente do Supabase; as chamadas vão
 *      para demo-servidor.js, que roda neste aparelho;
 *    • IndexedDB e localStorage usam nomes próprios (chaveLocal), então
 *      nada se mistura com quem usa o app de verdade neste aparelho;
 *    • a marca fica em sessionStorage: vale só para esta aba.
 *  EM_DEMO é lido uma vez, na abertura. Entrar e sair recarregam a página,
 *  para que nenhum módulo fique com metade real e metade demonstração.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

const CHAVE_MARCA = '7tom:modo-demo';
const PREFIXO     = 'demo:';

/** "Conta Demonstração" que já existe no banco. Quem entra com ela (CPF e senha)
    cai na demonstração; a sessão real é encerrada na hora (ver auth.js). */
export const UID_CONTA_DEMO = 'cf7946d0-ff29-4191-88fd-b464cb447b72';

/** CPF genérico dessa conta, se for um número que a conferência de CPF recusa
    (ex.: dígitos repetidos). Vazio = nenhuma exceção no login. */
export const CPF_GENERICO_DEMO = '';

export const NOME_BANCO_DEMO = '7tom-demo-db';

export const EM_DEMO = (() => {
  try { return sessionStorage.getItem(CHAVE_MARCA) === '1'; } catch { return false; }
})();

/** Nome da chave de armazenamento: na demonstração ela é outra. */
export const chaveLocal = (chave) => (EM_DEMO ? PREFIXO + chave : chave);

function _reabrir(rota) {
  history.replaceState(null, '', `#${rota}`);
  location.reload();
}

/** @returns {boolean} false quando o navegador não deixa guardar a marca */
export function entrarNaDemo() {
  try {
    sessionStorage.setItem(CHAVE_MARCA, '1');
    if (sessionStorage.getItem(CHAVE_MARCA) !== '1') return false;
  } catch { return false; }
  _reabrir('dashboard');
  return true;
}

/** Sai da demonstração e apaga tudo o que ela guardou neste aparelho. */
export async function sairDaDemo() {
  if (!EM_DEMO) return;
  sessionStorage.removeItem(CHAVE_MARCA);
  try {
    Object.keys(localStorage).filter(k => k.startsWith(PREFIXO)).forEach(k => localStorage.removeItem(k));
  } catch { /* sem armazenamento */ }
  await new Promise(resolve => {
    const pedido = indexedDB.deleteDatabase(NOME_BANCO_DEMO);
    pedido.onsuccess = pedido.onerror = resolve;
    setTimeout(resolve, 1000);   // outra aba pode estar segurando o banco
  });
  _reabrir('acesso');
}
