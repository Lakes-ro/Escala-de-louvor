/**
 * ═══════════════════════════════════════════════════════════════════
 *  7° TOM — planilha.js
 *  Monta um arquivo .xlsx (Excel, Google Planilhas, Numbers) com várias
 *  abas já formatadas, sem biblioteca: um .xlsx é um ZIP de arquivos XML.
 *
 *  criarPlanilha([{ nome, titulo, nota, cor, filtro,
 *                   colunas: [{ titulo, largura, tipo }], linhas: [[…]] }])
 *  tipo: 'texto' (padrão) | 'forte' | 'centro' | 'alerta' | 'data' | 'marca'
 *  ('marca' pinta só a célula preenchida; em 'alerta', vazio vira "Tudo certo")
 *  Datas entram como 'AAAA-MM-DD'; '\n' no texto quebra a linha na célula.
 * ═══════════════════════════════════════════════════════════════════
 */
'use strict';

const xml = (v) => String(v ?? '')
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 0 → A, 25 → Z, 26 → AA */
const coluna = (i) => (i >= 26 ? coluna(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
/** Número de dias do Excel (o dia 0 é 30/12/1899). */
const serial = (iso) => { const [a, m, d] = iso.split('-').map(Number); return Date.UTC(a, m - 1, d) / 864e5 + 25569; };

/* Posições em cellXfs, na ordem do XML abaixo. */
const ESTILO = { titulo: 1, nota: 2, cabecalho: 3, texto: 4, forte: 5, centro: 6, alerta: 7, data: 8, cabecalhoCentro: 9, marca: 10, certo: 11 };

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="[$-416]ddd\\,\\ dd/mm/yyyy"/></numFmts>
<fonts count="7">
<font><sz val="11"/><color rgb="FF1A1814"/><name val="Calibri"/></font>
<font><b/><sz val="16"/><color rgb="FF1E1B4B"/><name val="Calibri"/></font>
<font><sz val="11"/><color rgb="FF524F47"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FF1A1814"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFB91C1C"/><name val="Calibri"/></font>
<font><sz val="11"/><color rgb="FF166534"/><name val="Calibri"/></font>
</fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF1E1B4B"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE0E7FF"/></patternFill></fill></fills>
<borders count="2"><border/><border><left/><right/><top/><bottom style="thin"><color rgb="FFD4CFC6"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="12">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf fontId="1" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf fontId="2" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf fontId="3" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf fontId="0" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf fontId="4" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf fontId="0" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf fontId="5" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="4" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
<xf fontId="3" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf fontId="4" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>
<xf fontId="6" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function celula(ref, valor, tipo) {
  const vazio = valor == null || valor === '';
  if (tipo === 'alerta' && vazio) return celula(ref, 'Tudo certo', 'certo');
  if (tipo === 'marca' && vazio) tipo = 'centro';
  const s = ESTILO[tipo] ?? ESTILO.texto;
  if (vazio) return `<c r="${ref}" s="${s}"/>`;
  if (tipo === 'data' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return `<c r="${ref}" s="${s}"><v>${serial(valor)}</v></c>`;
  if (typeof valor === 'number') return `<c r="${ref}" s="${s}"><v>${valor}</v></c>`;
  // Texto sempre como texto: nada que uma pessoa digitou vira fórmula.
  return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(valor)}</t></is></c>`;
}

/** Linhas que o texto ocupa na célula; sem altura definida, alguns apps cortam o texto. */
const linhasDe = (v, largura) => String(v ?? '').split('\n')
  .reduce((n, parte) => n + Math.max(1, Math.ceil(parte.length / Math.max(1, largura - 1))), 0);

function folha(aba) {
  const ultima = coluna(aba.colunas.length - 1);
  const fim    = 3 + aba.linhas.length;
  const linhas = aba.linhas.map((linha, i) => {
    const altura = Math.max(...aba.colunas.map((c, j) => (c.tipo === 'data' ? 1 : linhasDe(linha[j], c.largura)))) * 15 + 6;
    return `<row r="${i + 4}" ht="${Math.min(altura, 400)}" customHeight="1">${aba.colunas.map((c, j) => celula(coluna(j) + (i + 4), linha[j], c.tipo)).join('')}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><tabColor rgb="FF${aba.cor ?? '1E1B4B'}"/><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane xSplit="${aba.fixas ?? 1}" ySplit="3" topLeftCell="${coluna(aba.fixas ?? 1)}4" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<cols>${aba.colunas.map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c.largura}" customWidth="1"/>`).join('')}</cols>
<sheetData>
<row r="1" ht="27" customHeight="1">${celula('A1', aba.titulo, 'titulo')}</row>
<row r="2" ht="20" customHeight="1">${celula('A2', aba.nota, 'nota')}</row>
<row r="3" ht="${Math.max(...aba.colunas.map(c => linhasDe(c.titulo, c.largura))) * 15 + 8}" customHeight="1">${aba.colunas.map((c, j) => celula(coluna(j) + 3, c.titulo, ['centro', 'marca'].includes(c.tipo) ? 'cabecalhoCentro' : 'cabecalho')).join('')}</row>
${linhas}</sheetData>
${aba.filtro && aba.linhas.length ? `<autoFilter ref="A3:${ultima}${fim}"/>` : ''}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

/* ─── ZIP sem compressão ─────────────────────────────────────────── */
const TABELA_CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(bytes) {
  let c = ~0;
  for (const b of bytes) c = TABELA_CRC[(c ^ b) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

function zipar(arquivos) {
  const texto = new TextEncoder();
  const partes = [], indice = [];
  let posicao = 0;
  const bloco = (campos) => {   // [valor, bytes] em little-endian
    const v = new DataView(new ArrayBuffer(campos.reduce((n, [, t]) => n + t, 0)));
    let p = 0;
    for (const [valor, t] of campos) { if (t === 4) v.setUint32(p, valor, true); else v.setUint16(p, valor, true); p += t; }
    return new Uint8Array(v.buffer);
  };
  for (const [nome, conteudo] of Object.entries(arquivos)) {
    const n = texto.encode(nome), dados = texto.encode(conteudo);
    // versão, UTF-8, sem compressão, hora 0, data 01/01/1980, crc, tamanhos, nome, extra
    const comum = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x21, 2], [crc32(dados), 4], [dados.length, 4], [dados.length, 4], [n.length, 2], [0, 2]];
    const cabeca = bloco([[0x04034b50, 4], ...comum]);
    indice.push(bloco([[0x02014b50, 4], [20, 2], ...comum, [0, 2], [0, 2], [0, 2], [0, 4], [posicao, 4]]), n);
    partes.push(cabeca, n, dados);
    posicao += cabeca.length + n.length + dados.length;
  }
  const total = Object.keys(arquivos).length;
  const tamanho = indice.reduce((s, b) => s + b.length, 0);
  return [...partes, ...indice, bloco([[0x06054b50, 4], [0, 2], [0, 2], [total, 2], [total, 2], [tamanho, 4], [posicao, 4], [0, 2]])];
}

/** @returns {Blob} arquivo .xlsx */
export function criarPlanilha(abas) {
  const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pac = 'http://schemas.openxmlformats.org/package/2006';
  const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const nomeAba = (a) => xml(a.nome.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  const arquivos = {
    '[Content_Types].xml': `${cab}<Types xmlns="${pac}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${cab}<Relationships xmlns="${pac}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${cab}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${abas.map((a, i) => `<sheet name="${nomeAba(a)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${abas.map((a, i) => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${nomeAba(a).replace(/'/g, "''")}'!$3:$3</definedName>`).join('')}</definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': `${cab}<Relationships xmlns="${pac}/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': ESTILOS,
  };
  abas.forEach((a, i) => { arquivos[`xl/worksheets/sheet${i + 1}.xml`] = folha(a); });
  return new Blob(zipar(arquivos), { type: `${tipo}.sheet` });
}
