/**
 * analise-audio.js — 7° Tom
 * ─────────────────────────────────────────────────────────────────
 * Extrai os acordes de um áudio (arquivo completo ou prévia de 30 s)
 * direto no aparelho, sem enviar nada para servidor.
 *
 *   AnaliseAudio.analisar(arrayBuffer, { origem, titulo, artista,
 *                         compasso: '4/4'|'3/4'|'6/8', onProgresso })
 *     → Promise<mapa>
 *   AnaliseAudio.gerarTextoCifra(mapa) → texto em grade de compassos
 *
 * mapa = {
 *   acordes: [{ acorde, inicio_ms, compasso, batida, secao, confianca }],
 *   analise: { bpm_global, tom_detectado, compasso, cobertura, avisos, gerado_em, … },
 *   grade:   { batidas_ms, primeiro_tempo_forte_idx },
 * }
 *
 * A decodificação usa o próprio navegador (mp3, m4a/aac, wav, ogg);
 * o cálculo pesado roda em analise-worker.js para não travar a tela.
 * O resultado é um ponto de partida: o músico revisa na tela da cifra.
 * ─────────────────────────────────────────────────────────────────
 */

const TAXA = 22050;
const DURACAO_MAX_S = 10 * 60;
const BATIDAS_POR_COMPASSO = Object.freeze({ '4/4': 4, '3/4': 3, '6/8': 2 });

/** Decodifica o áudio já na taxa de 22050 Hz e mistura para mono. */
async function _decodificar(arrayBuffer) {
  const Ctx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Ctx) throw new Error('sem_web_audio');
  const ctx = new Ctx(1, TAXA, TAXA);
  const audio = await new Promise((ok, falha) => {
    const p = ctx.decodeAudioData(arrayBuffer, ok, falha);
    if (p?.then) p.then(ok, falha);
  });
  const canais = audio.numberOfChannels;
  const taxa = audio.sampleRate;
  const total = Math.min(audio.length, Math.floor(DURACAO_MAX_S * taxa));
  const mono = new Float32Array(total);
  for (let c = 0; c < canais; c++) {
    const dados = audio.getChannelData(c);
    for (let i = 0; i < total; i++) mono[i] += dados[i] / canais;
  }
  return { mono, taxa, cortado: audio.length > total };
}

function _rodarWorker(mensagem, onProgresso) {
  return new Promise((ok, falha) => {
    let worker;
    try {
      worker = new Worker(new URL('./analise-worker.js', import.meta.url));
    } catch (e) {
      falha(new Error('sem_worker'));
      return;
    }
    worker.onmessage = (ev) => {
      const m = ev.data || {};
      if (m.tipo === 'progresso') onProgresso?.(Math.round(10 + m.p * 0.9), m.etapa);
      else if (m.tipo === 'resultado') { worker.terminate(); ok(m.resultado); }
      else if (m.tipo === 'erro') { worker.terminate(); falha(new Error(m.mensagem)); }
    };
    worker.onerror = (e) => { worker.terminate(); falha(new Error(e.message || 'erro_worker')); };
    worker.postMessage(mensagem, [mensagem.amostras.buffer]);
  });
}

async function analisar(arrayBuffer, opcoes = {}) {
  const { origem = 'arquivo', compasso = '4/4', onProgresso } = opcoes;
  onProgresso?.(2, 'Lendo o áudio…');
  const { mono, taxa, cortado } = await _decodificar(arrayBuffer);
  onProgresso?.(10, 'Lendo o áudio…');

  const resultado = await _rodarWorker({
    tipo: 'analisar',
    amostras: mono,
    taxa,
    batidasPorCompasso: BATIDAS_POR_COMPASSO[compasso] ?? 4,
    origem,
  }, onProgresso);

  if (cortado && !resultado.analise.avisos.includes('audio_curto_apenas_trecho_analisado')) {
    resultado.analise.avisos.push('audio_curto_apenas_trecho_analisado');
    resultado.analise.cobertura = 'parcial';
  }
  resultado.analise.origem = origem;
  if (opcoes.titulo)  resultado.analise.titulo  = opcoes.titulo;
  if (opcoes.artista) resultado.analise.artista = opcoes.artista;
  return resultado;
}

/**
 * Transforma o mapa em grade de compassos que a tela de cifra entende
 * (linhas só de acordes, 4 compassos por linha):
 *
 *   [Música]
 *   | G       | G       | C   D   | Em      |
 *
 * Cada tempo ocupa 4 colunas; um acorde aparece no tempo em que entra
 * e é repetido no início de cada compasso, como numa grade de banda.
 */
function gerarTextoCifra(mapa) {
  const acordes = (mapa?.acordes ?? []).filter(a => a?.acorde);
  if (!acordes.length) return '';
  const bpc = BATIDAS_POR_COMPASSO[mapa.analise?.compasso] ?? 4;
  const LARG = 4, POR_LINHA = 4;

  // Agrupa por seção, mantendo a ordem.
  const ordenados = [...acordes].sort((a, b) =>
    (a.compasso - b.compasso) || (a.batida - b.batida) || ((a.inicio_ms ?? 0) - (b.inicio_ms ?? 0)));
  const linhas = [];
  let secaoAtual = null;
  let compassos = [];
  const fecharSecao = () => {
    for (let i = 0; i < compassos.length; i += POR_LINHA) {
      linhas.push('| ' + compassos.slice(i, i + POR_LINHA).join('| ') + '|');
    }
    compassos = [];
  };

  let idx = 0;
  let vigente = null;
  const ultimo = ordenados[ordenados.length - 1].compasso;
  for (let c = ordenados[0].compasso; c <= ultimo; c++) {
    const tempos = new Array(bpc).fill('');
    let secaoDoCompasso = null;
    while (idx < ordenados.length && ordenados[idx].compasso === c) {
      const a = ordenados[idx++];
      const pos = Math.min(bpc, Math.max(1, a.batida || 1)) - 1;
      tempos[pos] = a.acorde;
      vigente = a.acorde;
      secaoDoCompasso ??= a.secao;
    }
    if (!tempos[0]) {
      // Repete o acorde que vem do compasso anterior no tempo 1.
      let anterior = null;
      for (let k = idx - 1; k >= 0; k--) {
        if (ordenados[k].compasso < c) { anterior = ordenados[k].acorde; break; }
      }
      tempos[0] = anterior ?? '';
      if (!tempos[0]) tempos[0] = vigente ?? '';
    }
    const secao = secaoDoCompasso ?? secaoAtual;
    if (secao !== secaoAtual) {
      fecharSecao();
      if (linhas.length) linhas.push('');
      linhas.push(`[${secao || 'Acordes'}]`);
      secaoAtual = secao;
    }
    compassos.push(tempos.map(t => (t || '').padEnd(LARG - 1) + ' ').join('').replace(/\s+$/, '').padEnd(bpc * LARG - 1) + ' ');
  }
  fecharSecao();
  return linhas.join('\n');
}

export const AnaliseAudio = Object.freeze({ analisar, gerarTextoCifra });
export default AnaliseAudio;
