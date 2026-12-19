// Leitura de extrato, fatura (CSV/Excel) e texto de print (OCR). Puro: recebe linhas/texto, devolve itens para revisão.
import { addDays, parseMoney, type Kind, type Tx } from './rules'

export type Cell = string | number | Date | null | undefined | boolean
export interface ImportItem { date: string; description: string; amount: number; kind: Kind }

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const pad = (n: number) => String(n).padStart(2, '0')
const valid = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate()

/** Sem ano na data: assume o ano atual; se cair mais de um mês no futuro, é do ano passado. */
function withYear(m: number, d: number, today: string): string | null {
  const y = Number(today.slice(0, 4))
  if (!valid(y, m, d)) return null
  const iso = `${y}-${pad(m)}-${pad(d)}`
  return iso > addDays(today, 31) ? `${y - 1}-${pad(m)}-${pad(d)}` : iso
}

/** Acha uma data no texto: 2026-12-19, 19/12/2026, 19/12/26, 19/12, 19 dez, 19 de dezembro de 2026. */
export function findDate(text: string, today: string): { iso: string; match: string } | null {
  // Vale a data que aparece primeiro na linha ("09 DEZ aliexpress 12/12": a data é 09 DEZ, 12/12 é a parcela).
  const found: { iso: string; match: string; at: number }[] = []
  let m = text.match(/\b(\d{4})-(\d{2})-(\d{2})/)
  if (m && valid(+m[1], +m[2], +m[3])) found.push({ iso: `${m[1]}-${m[2]}-${m[3]}`, match: m[0], at: m.index! })
  m = text.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?(?![\d,])/)
  if (m) {
    if (!m[3]) { const iso = withYear(+m[2], +m[1], today); if (iso) found.push({ iso, match: m[0], at: m.index! }) }
    else { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; if (valid(y, +m[2], +m[1])) found.push({ iso: `${y}-${pad(+m[2])}-${pad(+m[1])}`, match: m[0], at: m.index! }) }
  }
  m = text.match(/\b(\d{1,2})\s*(?:de\s+)?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\.?(?:\s*(?:de\s+)?(\d{4}))?/i)
  if (m) {
    const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1
    if (m[3]) { if (valid(+m[3], mo, +m[1])) found.push({ iso: `${m[3]}-${pad(mo)}-${pad(+m[1])}`, match: m[0], at: m.index! }) }
    else { const iso = withYear(mo, +m[1], today); if (iso) found.push({ iso, match: m[0], at: m.index! }) }
  }
  if (found.length) { const { iso, match } = found.sort((a, b) => a.at - b.at)[0]; return { iso, match } }
  if (/^\s*hoje\b/i.test(text)) return { iso: today, match: 'hoje' }
  if (/^\s*ontem\b/i.test(text)) return { iso: addDays(today, -1), match: 'ontem' }
  return null
}

const cellDate = (c: Cell, today: string) => (c instanceof Date ? `${c.getUTCFullYear()}-${pad(c.getUTCMonth() + 1)}-${pad(c.getUTCDate())}` : typeof c === 'string' && c.trim().length <= 24 ? findDate(c.trim(), today)?.iso ?? null : null)

const MONEY_CELL = /^\(?\s*[-+−]?\s*(R\$)?\s*[-+−]?\s*\d[\d.]*([.,]\d{1,2})?\s*\)?\s*[CD]?$/i
/** Valor com sinal: "-1.234,56", "(12,00)", "12,00 D", "−R$ 5,00" são negativos. null se não for número. */
export function signedMoney(c: Cell): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? Math.round(c * 100) / 100 : null
  if (typeof c !== 'string' || !MONEY_CELL.test(c.trim())) return null
  const s = c.trim()
  const negative = /[-−]|^\(|D$/i.test(s)
  return (negative ? -1 : 1) * parseMoney(s)
}

// ---------- CSV ----------
export function parseCSV(text: string): string[][] {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? ''
  const delimiter = [';', '\t', ','].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') quoted = false; else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delimiter) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim()))
}

// ---------- Tabela (CSV ou Excel) -> itens ----------
const H = { credit: /cr[eé]dito|entrada/i, debit: /d[eé]bito|sa[ií]da/i, amount: /valor|amount|montante|quantia|price/i, skip: /saldo|balance|doc|n[uú]mero|^id|identificador|ag[eê]ncia|parcela/i, desc: /descri|hist[oó]rico|lan[cç]amento|title|estabelecimento|memo|detalhe|nome/i }

export function tableToItems(rows: Cell[][], today: string): ImportItem[] {
  const width = Math.max(0, ...rows.map((r) => r.length))
  const cols = Array.from({ length: width }, (_, i) => i)
  const count = (i: number, test: (c: Cell) => boolean) => rows.filter((r) => test(r[i])).length
  const dateCol = cols.map((i) => [i, count(i, (c) => cellDate(c, today) !== null)] as const).sort((a, b) => b[1] - a[1])[0]
  if (!dateCol || !dateCol[1]) return []
  const data = rows.filter((r) => cellDate(r[dateCol[0]], today) !== null)
  const firstData = rows.indexOf(data[0])
  // Cabeçalho: a linha de títulos mais próxima acima dos dados (pula linhas soltas como "Valor da fatura anterior").
  const headerRow = rows.slice(Math.max(0, firstData - 4), firstData).reverse().find((r) => r.filter((c) => typeof c === 'string' && c.trim() && cellDate(c, today) === null && signedMoney(c) === null).length >= 3)
  const header = (headerRow ?? []).map((c) => (typeof c === 'string' ? c.trim() : ''))
  const isMoney = (c: Cell) => signedMoney(c) !== null && c !== ''
  const moneyCols = cols.filter((i) => i !== dateCol[0] && !H.skip.test(header[i] ?? '') && data.filter((r) => isMoney(r[i])).length >= Math.max(1, data.length * 0.3))
  const credit = moneyCols.find((i) => H.credit.test(header[i] ?? ''))
  const debit = moneyCols.find((i) => H.debit.test(header[i] ?? '') && i !== credit)
  // Sem cabeçalho que ajude: prefere a coluna com mais valores quebrados (centavos), que não é número de documento.
  const cents = (i: number) => data.filter((r) => { const v = signedMoney(r[i]); return v !== null && !Number.isInteger(v) }).length
  const amountCol = moneyCols.find((i) => H.amount.test(header[i] ?? '')) ?? [...moneyCols].sort((a, b) => cents(b) - cents(a))[0]
  const textCols = cols.filter((i) => i !== dateCol[0] && !moneyCols.includes(i))
  const avgLen = (i: number) => data.reduce((s, r) => s + (typeof r[i] === 'string' && !isMoney(r[i]) ? (r[i] as string).trim().length : 0), 0)
  const descCol = textCols.find((i) => H.desc.test(header[i] ?? '')) ?? [...textCols].sort((a, b) => avgLen(b) - avgLen(a))[0]
  const parcelCol = cols.find((i) => /parcel/i.test(header[i] ?? ''))

  return data.flatMap((r) => {
    let value: number | null
    if (credit !== undefined && debit !== undefined) value = Math.abs(signedMoney(r[credit]) ?? 0) - Math.abs(signedMoney(r[debit]) ?? 0)
    else value = amountCol === undefined ? null : signedMoney(r[amountCol])
    if (!value) return []
    const parcel = parcelCol === undefined ? null : String(r[parcelCol] ?? '').match(/(\d+)\s*(?:de|\/)\s*(\d+)/)
    const description = (String(descCol === undefined ? '' : r[descCol] ?? '').replace(/\s+/g, ' ').trim().slice(0, 150) || 'Sem descrição') + (parcel ? ` (${parcel[1]}/${parcel[2]})` : '')
    return [{ date: cellDate(r[dateCol[0]], today)!, description, amount: Math.abs(Math.round(value * 100) / 100), kind: value < 0 ? 'despesa' : 'receita' } satisfies ImportItem]
  })
}

// ---------- Texto de print (OCR) -> itens ----------
// Sinal só conta colado ao valor (no máximo um espaço). No PDF, colunas distantes vêm separadas por tab: o "-" da coluna vizinha não vira sinal.
const MONEY_IN_TEXT = /([-+−–] ?)?(?:R ?\$ ?)?([-+−–] ?)?(\d{1,3}(?:\.\d{3})*,\d{2})(?!\d)(?: ?([DC])\b)?/
const SUMMARY = /\bsaldo\b|\btotal\b|limite|dispon[ií]vel|fatura atual|pagamento m[ií]nimo/i
const INCOME = /recebid|dep[oó]sito|estorno|reembolso|sal[aá]rio|rendimento|cr[eé]dito em conta|cashback/i

type Col = { x: number; text: string }
type Parsed = ImportItem & { sign: string; cols?: Col[] }
const MONEY_G = new RegExp(MONEY_IN_TEXT.source, 'g')
const hasLetters = (s: string) => s.replace(/[^a-zA-ZÀ-ú]/g, '').length >= 3
const cleanCol = (t: string) => t.replace(MONEY_G, ' ').replace(/[|•·]+/g, ' ').replace(/(^|\s)[-–](?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()
// Colunas de texto de uma linha (sem valores, sinais soltos e a data do começo). Linha de print não tem posição: x = NaN.
const textCols = (segs: Col[], drop = '') => segs.map((s, i) => ({ x: s.x, text: cleanCol(i === 0 && drop ? s.text.replace(drop, ' ') : s.text) })).filter((c) => c.text)
// Linha quebrada: cada pedaço vai para a coluna mais próxima ("CODE" fica com "PAGAMENTO DE PIX QR", "QUARESMA DA SILVA" com "MARIA APARECIDA").
function mergeCols(a: Col[], b: Col[]): Col[] {
  if ([...a, ...b].every((c) => Number.isFinite(c.x))) {
    const out = a.map((c) => ({ ...c }))
    for (const c of b) {
      const near = out.reduce((best, o) => (Math.abs(o.x - c.x) < Math.abs(best.x - c.x) ? o : best), out[0])
      if (near && Math.abs(near.x - c.x) < 40) near.text += ` ${c.text}`; else out.push({ ...c })
    }
    return out.sort((p, q) => p.x - q.x)
  }
  return b.length === a.length ? a.map((x, i) => ({ x: x.x, text: `${x.text} ${b[i].text}` }))
    : b.length < a.length ? [...a.slice(0, -1), { ...a[a.length - 1], text: `${a[a.length - 1].text} ${b.map((c) => c.text).join(' ')}` }] : [...a, ...b]
}
// Colunas viram "Lançamento – Descrição"; coluna só de números (parcela "12/12") cola na anterior.
const describe = (cols: Col[]) => cols.map((c) => c.text).reduce((s, t, i) => (!i ? t : /[a-zA-ZÀ-ú]/.test(t) ? `${s} – ${t}` : `${s} ${t}`), '').slice(0, 160)
// Cabeçalho de tabela, número de cartão mascarado, titular com final do cartão, rodapé: não é continuação de lançamento.
const NOT_CONTINUATION = /^(data|valor|descri|lan[cç]amentos?\b|movimenta|benefici|saldo|total|cart[aã]o\b|despesas da fatura|resumo|p[aá]gina|per[ií]odo)|\*{2,}|^[A-ZÀ-Ú .]+ \d{4}$|V\.DOL|U\$/i
export const PAGE_BREAK = '\f'

/** Linhas de texto (print ou PDF) -> lançamentos. A data pode estar na linha ou num cabeçalho acima; a descrição, na linha ou na de cima. */
function parseLines(lines: string[], today: string, strict = false): Parsed[] {
  const items: Parsed[] = []
  let date = today, pending = ''
  let open: { date: string; desc: string } | null = null
  let carry: Col[] | null = null // linhas soltas, sem data e sem valor: continuação do item de cima ou descrição do de baixo
  let carried = 0 // mais de 2 linhas soltas seguidas é texto da página (aviso, propaganda), não lançamento
  const appendToLast = (cols: Col[]) => {
    const it = items[items.length - 1]
    if (!it) return
    it.cols = mergeCols(it.cols ?? [{ x: NaN, text: it.description }], cols)
    it.description = describe(it.cols)
  }
  const flushCarry = () => { if (carry) appendToLast(carry); carry = null }
  for (const raw of lines) {
    if (raw === PAGE_BREAK) { flushCarry(); open = null; carried = 0; continue }
    const segs: Col[] = raw.split('\t').map((s) => { const i = s.indexOf(SEG); return { x: i >= 0 ? Number(s.slice(0, i)) : NaN, text: s.slice(i + 1).replace(/[ \u00a0]+/g, ' ').trim() } }).filter((s) => s.text)
    let line = segs.map((s) => s.text).join('\t')
    if (!line) continue
    const d = findDate(line, today)
    let ownCols: Col[] = []
    let startsDatedLine = false
    if (strict) {
      // Tabela em que todo lançamento começa com a data. Linha sem data é continuação (descrição quebrada,
      // compra em dólar com a cotação embaixo) ou cabeçalho; linha com valor e sem data é resumo.
      const startsDated = d && line.indexOf(d.match) === 0
      const bareParcel = startsDated && /^\d{1,2}\/\d{1,2}$/.test(d!.match)
      // "06/10" sozinho numa linha é a parcela do item de cima, não uma data nova.
      if (bareParcel && !line.replace(d!.match, '').trim()) {
        if (open) open.desc += ` ${d!.match}`; else appendToLast([{ x: NaN, text: d!.match }])
        continue
      }
      startsDatedLine = !!startsDated && !(open && bareParcel)
      if (startsDatedLine) carried = 0
      if (startsDatedLine) { open = null; date = d!.iso; line = line.replace(d!.match, ' ').trim() }
      else if (open) {
        const mm = line.match(MONEY_IN_TEXT)
        if (!mm) continue
        const extra = line.replace(MONEY_G, ' ').split(/\s+/).filter((w) => w && !/\$|V\.DOL|^\d+,\d+$|^[-–]$/.test(w)).join(' ')
        line = `${open.desc} ${extra}\t${mm[0]}`.trim()
        date = open.date; open = null
      } else {
        if (MONEY_IN_TEXT.test(line)) { carry = null; carried = 0; continue } // total ou saldo solto
        if (!NOT_CONTINUATION.test(line.replace(/\t/g, ' ')) && hasLetters(line) && carried >= 0) {
          carried += 1
          if (carried > 2) { carry = null; carried = -1 } else carry = carry ? mergeCols(carry, textCols(segs)) : textCols(segs)
        }
        continue
      }
      if (!MONEY_IN_TEXT.test(line)) { flushCarry(); open = { date, desc: line.replace(/\t/g, ' ') }; continue }
      ownCols = startsDatedLine ? textCols(segs, d!.match) : [{ x: NaN, text: cleanCol(line.replace(/\t/g, ' ')) }].filter((c) => c.text)
    } else if (d) { date = d.iso; line = line.replace(d.match, ' ').trim() }
    const m = line.match(MONEY_IN_TEXT)
    if (!m) { if (hasLetters(line)) pending = line; continue }
    const sign = (m[1] ?? m[2] ?? m[4] ?? '').trim().replace(/[−–]/, '-')
    const rest = line.replace(MONEY_G, ' ').replace(/[|•·]+/g, ' ').replace(/(^|\s)[-–](?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim()
    if (strict) {
      // Linha com data e valor sem sinal e sem texto: saldo do dia (extrato Itaú). O texto solto acima era do item anterior.
      if (!hasLetters(rest) && !sign) { flushCarry(); continue }
      // Só cidade ("BELO HORIZONT") ou nada: o nome está na linha de cima (fatura Sicoob). Senão, o texto solto era do item anterior.
      const own = hasLetters(rest) && !(carry && stripCity(rest) === '')
      if (own) flushCarry()
      if (/^(saldo|total|limite|pagamento m[ií]nimo)/i.test(rest)) { carry = null; continue }
      const cols = own ? ownCols : carry ?? ownCols
      carry = null
      const amount = parseMoney(m[3])
      if (!amount) continue
      items.push({ date, description: cols.length ? describe(cols) : 'Sem descrição', amount, kind: sign === '+' || sign === 'C' ? 'receita' : sign ? 'despesa' : 'despesa', sign, cols })
      continue
    }
    const own = hasLetters(rest)
    // "Saldo disponível" numa linha e o valor na de baixo também é resumo, não lançamento.
    if (SUMMARY.test(line) || (!own && SUMMARY.test(pending))) { pending = ''; continue }
    const amount = parseMoney(m[3])
    if (!amount) continue
    const description = (own ? rest : pending || rest || 'Sem descrição').slice(0, 160)
    const kind: Kind = sign === '+' || sign === 'C' ? 'receita' : sign ? 'despesa' : INCOME.test(`${description} ${pending}`) ? 'receita' : 'despesa'
    items.push({ date, description, amount, kind, sign })
    pending = ''
  }
  flushCarry()
  return items
}

export function textToItems(text: string, today: string): ImportItem[] {
  return parseLines(text.split(/\r?\n/), today).map(({ sign: _, cols: __, ...i }) => i)
}

// ---------- OFX ----------
/** OFX (extrato ou cartão): cada <STMTTRN> vira um lançamento. Valor negativo = saída. */
export function ofxToItems(text: string): { items: ImportItem[]; card: boolean } {
  const items = [...text.matchAll(/<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi)].flatMap(([, block]) => {
    const tag = (name: string) => block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'))?.[1].trim() ?? ''
    const d = tag('DTPOSTED').match(/^(\d{4})(\d{2})(\d{2})/)
    const value = signedMoney(tag('TRNAMT'))
    if (!d || !value) return []
    const description = (tag('MEMO') || tag('NAME') || 'Sem descrição').replace(/\s+/g, ' ').slice(0, 160)
    return [{ date: `${d[1]}-${d[2]}-${d[3]}`, description, amount: Math.abs(value), kind: (value < 0 ? 'despesa' : 'receita') as Kind }]
  })
  return { items, card: /<CCSTMTRS>/i.test(text) }
}

// ---------- PDF ----------
export interface PdfText { str: string; x: number; y: number; w: number }
const SEG = '\u001f'
/** Linha de PDF sem as posições das colunas (só o texto, colunas separadas por tab). */
export const plainLine = (l: string) => l.split('\t').map((s) => s.slice(s.indexOf(SEG) + 1)).join('\t')
const NEXT_SECTION = /pr[oó]ximas faturas|compras parceladas\s*-\s*pr[oó]ximas|^\s*pr[oó]xima fatura\s*$/i
const STARTS_WITH_DATE = /^\s*\d{1,2}[/.]\d{1,2}(?![\d,])|^\s*\d{1,2}\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)/i

function toLines(items: PdfText[]): string[] {
  const rows: { y: number; items: PdfText[] }[] = []
  for (const it of [...items].sort((a, b) => b.y - a.y)) {
    const row = rows.find((r) => Math.abs(r.y - it.y) <= 3)
    if (row) row.items.push(it); else rows.push({ y: it.y, items: [it] })
  }
  // Cada coluna sai como "x<SEG>texto", separada por tab: a posição x permite encaixar a linha quebrada na coluna certa.
  return rows.map((r) => {
    const segs: { x: number; text: string }[] = []
    r.items.sort((a, b) => a.x - b.x).forEach((it, i, arr) => {
      const gap = i ? it.x - (arr[i - 1].x + arr[i - 1].w) : Infinity
      if (gap > 8) segs.push({ x: it.x, text: it.str }); else segs[segs.length - 1].text += (gap > 1.5 ? ' ' : '') + it.str
    })
    return segs.filter((s) => s.text.trim()).map((s) => `${Math.round(s.x)}${SEG}${s.text.trim()}`).join('\t')
  }).filter(Boolean)
}

/** Fragmentos de uma página -> linhas. Fatura em duas colunas (ex.: Itaú): lê a coluna da esquerda e depois a da direita. */
export function pageLines(items: PdfText[], pageWidth: number): string[] {
  // Parcelas de próximas faturas ficam abaixo do título dessa seção, em qualquer coluna: corta pela altura, não pela ordem.
  const heading = items.find((i) => NEXT_SECTION.test(i.str))
  const clean = items.filter((i) => i.str.trim() && (!heading || i.y > heading.y + 1))
  const dates = clean.filter((i) => STARTS_WITH_DATE.test(i.str))
  const rightDates = dates.filter((i) => i.x > pageWidth * 0.4)
  if (rightDates.length >= 3 && dates.length - rightDates.length >= 3) {
    const split = Math.min(...rightDates.map((i) => i.x)) - 4
    return [...toLines(clean.filter((i) => i.x < split)), ...toLines(clean.filter((i) => i.x >= split))]
  }
  return toLines(clean)
}

// Em ordem de preferência: o total só das compras do período bate com a soma; o total a pagar pode incluir saldo anterior.
const PRINTED_TOTALS = [/despesas do m[eê]s/i, /total dos lan[cç]amentos atuais/i, /total (desta|da sua|da) fatura|fatura atual/i]

/**
 * Linhas do PDF -> lançamentos. Descobre se é extrato (saídas com "-" ou "D") ou fatura (compras sem sinal, pagamentos com "-"),
 * e guarda o total impresso para conferir a soma.
 */
export function pdfToItems(pages: string[][], today: string): { items: ImportItem[]; style: 'extrato' | 'fatura'; printedTotal: number | null; dueDate: string | null } {
  const lines = pages.flatMap((page) => {
    const cut = page.findIndex((l) => NEXT_SECTION.test(l)) // parcelas futuras não são desta fatura
    return [...(cut >= 0 ? page.slice(0, cut) : page), PAGE_BREAK]
  })
  const all = pages.flat().map(plainLine)
  let printedTotal: number | null = null
  for (const re of PRINTED_TOTALS) {
    const hit = all.find((l) => re.test(l) && MONEY_IN_TEXT.test(l))
    if (hit) { printedTotal = parseMoney(hit.match(MONEY_IN_TEXT)![3]); break }
  }
  // Vencimento: data na mesma linha de "vencimento" ou na de baixo.
  let dueDate: string | null = null
  for (let i = 0; i < all.length && !dueDate; i++) if (/vencimento/i.test(all[i])) dueDate = findDate(`${all[i].replace(/.*vencimento/i, '')} ${all[i + 1] ?? ''}`, today)?.iso ?? null
  // Se a maioria dos lançamentos tem a data no começo da linha, exige isso de todas (evita ler cabeçalhos e tabelas de parcelamento).
  const dated = lines.map(plainLine).filter((l) => { const d = findDate(l.trim(), today); return d && l.trim().indexOf(d.match) === 0 && MONEY_IN_TEXT.test(l) }).length
  const rows = parseLines(lines, today, dated >= 3)
  const negatives = rows.filter((r) => r.sign === '-' || r.sign === 'D').length
  // O próprio documento costuma dizer o que é; se não disser, extrato tem muitas saídas com sinal e fatura tem poucas.
  // Conta só títulos e textos (linhas sem valor): no extrato, "PAGAMENTO DE FATURA" é lançamento, não diz o tipo do documento.
  const titles = lines.map(plainLine).filter((l) => !MONEY_IN_TEXT.test(l))
  const fatura = titles.filter((l) => /fatura|cart[aã]o de cr[eé]dito/i.test(l)).length
  const extrato = titles.filter((l) => /extrato|saldo anterior|saldo do dia|conta corrente/i.test(l)).length
  const style = fatura !== extrato ? (fatura > extrato ? 'fatura' : 'extrato') : negatives >= Math.max(1, rows.length * 0.4) ? 'extrato' : 'fatura'
  const items = rows.map(({ sign, cols: _, ...r }): ImportItem => ({
    ...r,
    // Fatura: compra vem sem sinal; crédito vem marcado ("-" no Itaú, "+" no Inter).
    kind: style === 'extrato' ? (sign === '-' || sign === 'D' ? 'despesa' : 'receita') : (sign && sign !== 'D' ? 'receita' : 'despesa'),
  }))
  return { items, style, printedTotal, dueDate }
}

/** Planilha de fatura: diz que é fatura e traz o vencimento (célula "Vencimento" com a data logo abaixo ou ao lado). */
export function tableInfo(rows: Cell[][], today: string): { bill: boolean; dueDate: string | null } {
  const bill = rows.some((r) => r.some((c) => typeof c === 'string' && /fatura|cart[aã]o de cr[eé]dito/i.test(c)))
  for (let i = 0; i < rows.length; i++) for (let j = 0; j < rows[i].length; j++) {
    if (typeof rows[i][j] !== 'string' || !/^\s*(data de )?vencimento\s*$/i.test(rows[i][j] as string)) continue
    for (const c of [rows[i + 1]?.[j], rows[i][j + 1], rows[i + 2]?.[j]]) { const d = cellDate(c, today); if (d) return { bill, dueDate: d } }
  }
  return { bill, dueDate: null }
}

// Fatura do Itaú cola cidade e país no fim do nome ("PADARIA E CONFEITARIABelo HorizontBRA"): tira para ficar legível.
const CITIES = 'belo horizon|s[aã]o paulo|rio de janeir|curitiba|bras[ií]lia|contagem|nova lima|betim|osasco|barueri|porto alegre|salvador|recife|fortaleza|campinas|florian[oó]polis|goi[aâ]nia|uberl[aâ]ndia|juiz de fora|vit[oó]ria|campo grande|manaus|bel[eé]m|natal'
const stripCity = (s: string) => s.replace(new RegExp(`\\s*(${CITIES})[a-zà-ú]*\\s*(BRA)?\\s*(\\(\\d+\\/\\d+\\))?\\s*$`, 'i'), (_m, _c, _b, parcel) => (parcel ? ` ${parcel}` : '')).replace(/\s{2,}BRA$/, '').replace(/\s{2,}/g, ' ').trim()
const UF = /\s+–\s+(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/
export const cleanMerchant = (s: string) => stripCity(s.replace(UF, '')).replace(/\s*–\s*$/, '') || s

/** Banco do arquivo, pelo nome do arquivo e pelo texto (para já escolher o cartão ou a conta certa). */
const BANK_HINTS: [string, RegExp][] = [
  ['sicoob', /sicoob/i], ['inter', /bancointer|banco inter|conta inter|inter loop|fatura[-_ ]inter/i], ['itau', /ita[uú]/i],
  ['mercadopago', /mercado ?pago/i], ['xp', /\bxp\b|xp investimentos|xpi\.com/i],
]
export const detectBank = (text: string) => BANK_HINTS.find(([, re]) => re.test(text))?.[0] ?? null

// ---------- Ajuda na revisão ----------
const norm = (s: string) => s.toLowerCase().replace(/\d+/g, '').replace(/\s+/g, ' ').trim()
/** Mesma data, valor e tipo de um lançamento que já existe = provável repetido. */
export const isDuplicate = (i: ImportItem, txs: Tx[]) => txs.some((t) => t.kind === i.kind && t.amount === i.amount && (t.due_date === i.date || t.paid_date === i.date))
/** Sugere a categoria que você já usou para uma descrição igual (ignorando números). */
export function guessCategory(i: ImportItem, txs: Tx[]): string {
  const key = norm(i.description)
  const hit = key && [...txs].reverse().find((t) => t.kind === i.kind && t.category_id && norm(t.description) === key)
  return hit ? hit.category_id! : ''
}
