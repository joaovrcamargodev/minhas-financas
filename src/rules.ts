// Regras puras do app: dinheiro, datas, séries, saldos e rendimento. Sem tela e sem banco.

export type Kind = 'receita' | 'despesa'
export interface Account { id: string; name: string; bank: string | null; card_mode: 'debito' | 'credito' | 'multi' | null; type: 'corrente' | 'poupanca' | 'carteira' | 'cartao' | 'outro'; initial_balance: number; closing_day: number | null; due_day: number | null; archived: boolean }
export interface Category { id: string; kind: Kind; name: string; color: string; my_share?: number }
export interface Debt { id: string; name: string; creditor: string | null; total_amount: number; start_date: string; notes: string | null }
export interface Tx {
  id: string; kind: Kind | 'transferencia'; description: string; amount: number; due_date: string; paid_date: string | null
  nature: 'recorrente' | 'variavel'; modality: 'unica' | 'parcelada' | 'recorrente'
  series_id: string | null; installment_no: number; installment_total: number
  source: string | null; notes: string | null; category_id: string | null; account_id: string | null; debt_id: string | null
  /** Só em transferência: conta de destino (account_id é a origem). */
  to_account_id: string | null
  /** Resto de fatura paga em parte: dívida em aberto no cartão que não conta de novo como despesa. */
  carryover?: boolean
  /** Aporte/resgate de investimento que gerou esta transferência. */
  entry_id?: string | null
}
export interface Goal { id: string; name: string; target_amount: number; current_amount: number; target_date: string | null }
export interface Investment {
  id: string; name: string; type: string | null; institution: string | null; archived: boolean
  bank?: string | null; goal_id?: string | null; yield_type?: 'fixo' | 'variavel' | null; rate?: string | null; maturity_date?: string | null
}
export interface InvEntry { id: string; investment_id: string; kind: 'aporte' | 'resgate' | 'atualizacao'; amount: number; entry_date: string; created_at: string }

export const round2 = (n: number) => Math.round(n * 100) / 100
const sum = (ns: number[]) => round2(ns.reduce((a, b) => a + b, 0))

// ---------- Dinheiro ----------
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const brl = (n: number) => BRL.format(n || 0)
export const plain = (n: number) => (n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "100" = 100, "100,5" = 100.5, "1.234,56" = 1234.56, "1234.56" = 1234.56, "1.234" = 1234. */
export function parseMoney(text: string): number {
  const c = (text || '').replace(/[^\d.,]/g, '')
  if (!c) return 0
  let n: string
  if (c.includes(',')) n = c.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(c)) n = c.replace(/\./g, '')
  else n = c
  const v = Number(n)
  return Number.isFinite(v) ? round2(v) : 0
}

// ---------- Datas (sempre texto yyyy-mm-dd, sem fuso) ----------
const pad = (n: number) => String(n).padStart(2, '0')
export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const fromISO = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12) }
export const todayISO = () => toISO(new Date())
export const monthOf = (iso: string) => iso.slice(0, 7)
export const isoBR = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}` }
export const dayMonth = (iso: string) => fromISO(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '')

/** Soma meses mantendo o dia (31/01 + 1 mês = 28 ou 29/02). */
export function addMonths(iso: string, months: number): string {
  const b = fromISO(iso)
  const t = new Date(b.getFullYear(), b.getMonth() + months, 1, 12)
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()
  t.setDate(Math.min(b.getDate(), last))
  return toISO(t)
}
export function addDays(iso: string, days: number): string { const d = fromISO(iso); d.setDate(d.getDate() + days); return toISO(d) }
export const shiftMonth = (month: string, n: number) => monthOf(addMonths(`${month}-01`, n))
export const monthLabel = (month: string, short = false) => {
  const s = fromISO(`${month}-01`).toLocaleDateString('pt-BR', short ? { month: 'short' } : { month: 'long', year: 'numeric' }).replace('.', '')
  return s.charAt(0).toUpperCase() + s.slice(1)
}
export const monthEnd = (month: string) => addDays(addMonths(`${month}-01`, 1), -1)

// ---------- Séries (parcelada / recorrente) ----------
export type Frequency = 'semanal' | 'quinzenal' | 'mensal' | 'anual'
export const FREQ_LABEL: Record<Frequency, string> = { semanal: 'Semanal', quinzenal: 'Quinzenal', mensal: 'Mensal', anual: 'Anual' }
export function nthDue(first: string, f: Frequency, i: number): string {
  if (f === 'semanal') return addDays(first, 7 * i)
  if (f === 'quinzenal') return addDays(first, 14 * i)
  return addMonths(first, f === 'anual' ? 12 * i : i)
}

/** Divide em N parcelas em centavos; a última absorve o arredondamento (1,00/3 = 0,33 + 0,33 + 0,34). */
export function splitInstallments(total: number, count: number): number[] {
  const cents = Math.round(total * 100)
  const base = Math.floor(cents / count)
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? cents - base * (count - 1) : base) / 100)
}

export interface SeriesInput { tipo: 'variavel' | 'recorrente' | 'parcelada'; value: number; valueIsTotal: boolean; count: number; first: string; frequency: Frequency }
export interface Planned { no: number; total: number; value: number; due: string }
export const MAX_SERIES = 120
export function planSeries(i: SeriesInput): Planned[] {
  if (i.tipo === 'variavel') return [{ no: 1, total: 1, value: round2(i.value), due: i.first }]
  const count = Math.min(MAX_SERIES, Math.max(i.tipo === 'parcelada' ? 1 : 2, Math.floor(i.count) || 1))
  const values = i.tipo === 'parcelada' && i.valueIsTotal ? splitInstallments(i.value, count) : Array.from({ length: count }, () => round2(i.value))
  const f = i.tipo === 'parcelada' ? 'mensal' : i.frequency
  return values.map((v, k) => ({ no: k + 1, total: count, value: v, due: nthDue(i.first, f, k) }))
}

// ---------- Saldos e previsão ----------
const signed = (t: Tx) => (t.kind === 'receita' ? t.amount : t.kind === 'despesa' ? -t.amount : 0)

/**
 * Saldo de uma conta = saldo inicial + o que já entrou - o que já saiu, contando transferências.
 * Cartão: só o que está em aberto (fatura); pagar a fatura é uma transferência da conta para o cartão.
 */
export function accountBalance(a: Account, txs: Tx[]): number {
  if (a.type === 'cartao') return -sum(txs.filter((t) => t.account_id === a.id && !t.paid_date && t.kind === 'despesa').map((t) => t.amount))
  const paid = txs.filter((t) => t.paid_date)
  const moved = sum(paid.filter((t) => t.kind === 'transferencia').map((t) => (t.to_account_id === a.id ? t.amount : 0) - (t.account_id === a.id ? t.amount : 0)))
  return round2(a.initial_balance + sum(paid.filter((t) => t.account_id === a.id).map(signed)) + moved)
}

/** Dinheiro disponível hoje: soma dos saldos das contas (sem cartão) + lançamentos pagos sem conta. Compra no cartão só pesa quando a fatura é paga. */
export function balanceNow(accounts: Account[], txs: Tx[]): number {
  const loose = sum(txs.filter((t) => t.paid_date && !t.account_id).map(signed))
  return round2(sum(accounts.filter((a) => a.type !== 'cartao').map((a) => accountBalance(a, txs))) + loose)
}

export interface Totals { recDone: number; recOpen: number; desDone: number; desOpen: number }
/** Parte minha (%) nas categorias divididas com outras pessoas; sem categoria ou sem divisão, 100. */
export const shareOf = (t: Tx, cats: Category[]) => cats.find((c) => c.id === t.category_id)?.my_share ?? 100
/** Quanto do lançamento é meu de verdade. O valor cheio continua valendo para fatura e saldo de conta. */
export const myAmount = (t: Tx, cats: Category[]) => round2((t.amount * shareOf(t, cats)) / 100)

/** Aviso curto da divisão, ou null quando o lançamento é todo meu. */
export function shareNote(t: Tx, cats: Category[]): string | null {
  const s = shareOf(t, cats)
  if (t.kind === 'transferencia' || s === 100) return null
  return s === 0 ? 'não conta nos seus totais' : `sua parte ${brl(myAmount(t, cats))} (${s}%)`
}

export function rangeTotals(txs: Tx[], from: string, to: string, cats: Category[]): Totals {
  const m = txs.filter((t) => t.due_date >= from && t.due_date <= to && !t.carryover)
  const pick = (k: Kind, done: boolean) => sum(m.filter((t) => t.kind === k && !!t.paid_date === done).map((t) => myAmount(t, cats)))
  return { recDone: pick('receita', true), recOpen: pick('receita', false), desDone: pick('despesa', true), desOpen: pick('despesa', false) }
}
export type MonthTotals = Totals & { month: string }
export const monthTotals = (txs: Tx[], month: string, cats: Category[]): MonthTotals => ({ month, ...rangeTotals(txs, `${month}-01`, monthEnd(month), cats) })

// ---------- Período (filtro do topo) ----------
export interface Period { from: string; to: string }
export const monthPeriod = (month: string): Period => ({ from: `${month}-01`, to: monthEnd(month) })
const yearOf = (iso: string) => iso.slice(0, 4)
const isMonth = (p: Period) => p.from.endsWith('-01') && p.to === monthEnd(monthOf(p.from))
const isYear = (p: Period) => p.from.endsWith('-01-01') && p.to === `${yearOf(p.from)}-12-31`
const days = (p: Period) => Math.round((fromISO(p.to).getTime() - fromISO(p.from).getTime()) / 86400000) + 1

export type PresetId = 'hoje' | '7d' | '30d' | 'mes' | 'mes-passado' | 'mes-que-vem' | '3m' | '6m' | 'ano'
export const PRESETS: [PresetId, string][] = [['hoje', 'Hoje'], ['7d', '7 dias'], ['30d', '30 dias'], ['mes', 'Este mês'], ['mes-passado', 'Mês passado'], ['mes-que-vem', 'Próximo mês'], ['3m', 'Últimos 3 meses'], ['6m', 'Últimos 6 meses'], ['ano', 'Este ano']]
export function preset(id: PresetId, today: string): Period {
  const m = monthOf(today)
  switch (id) {
    case 'hoje': return { from: today, to: today }
    case '7d': return { from: addDays(today, -6), to: today }
    case '30d': return { from: addDays(today, -29), to: today }
    case 'mes': return monthPeriod(m)
    case 'mes-passado': return monthPeriod(shiftMonth(m, -1))
    case 'mes-que-vem': return monthPeriod(shiftMonth(m, 1))
    case '3m': return { from: `${shiftMonth(m, -2)}-01`, to: monthEnd(m) }
    case '6m': return { from: `${shiftMonth(m, -5)}-01`, to: monthEnd(m) }
    case 'ano': return { from: `${yearOf(today)}-01-01`, to: `${yearOf(today)}-12-31` }
  }
}

/** Setas do topo: andam no tamanho do período (mês a mês, ano a ano, ou N dias). */
export function shiftPeriod(p: Period, dir: 1 | -1): Period {
  if (isMonth(p)) return monthPeriod(shiftMonth(monthOf(p.from), dir))
  if (isYear(p)) { const y = Number(yearOf(p.from)) + dir; return { from: `${y}-01-01`, to: `${y}-12-31` } }
  // Vários meses inteiros (ex.: últimos 3 meses): anda de N em N meses.
  if (p.from.endsWith('-01') && p.to === monthEnd(monthOf(p.to))) {
    const n = (Number(yearOf(p.to)) - Number(yearOf(p.from))) * 12 + Number(p.to.slice(5, 7)) - Number(p.from.slice(5, 7)) + 1
    return { from: `${shiftMonth(monthOf(p.from), dir * n)}-01`, to: monthEnd(shiftMonth(monthOf(p.to), dir * n)) }
  }
  const n = days(p) * dir
  return { from: addDays(p.from, n), to: addDays(p.to, n) }
}

const shortDay = (iso: string, withYear: boolean) => fromISO(iso).toLocaleDateString('pt-BR', withYear ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }).replace(/\./g, '').replace(' de ', ' ')
export function periodLabel(p: Period, today: string): string {
  if (isMonth(p)) return monthLabel(monthOf(p.from))
  if (isYear(p)) return yearOf(p.from)
  if (p.from.endsWith('-01') && p.to === monthEnd(monthOf(p.to))) {
    const y = yearOf(p.from) === yearOf(p.to) ? '' : ` ${yearOf(p.from)}`
    return `${monthLabel(monthOf(p.from), true)}${y} – ${monthLabel(monthOf(p.to), true)} ${yearOf(p.to)}`
  }
  if (p.from === p.to) return p.from === today ? 'Hoje' : shortDay(p.from, yearOf(p.from) !== yearOf(today))
  const sameYear = yearOf(p.from) === yearOf(p.to)
  return `${shortDay(p.from, !sameYear)} – ${shortDay(p.to, !sameYear || yearOf(p.to) !== yearOf(today))}`.replace(/ de /g, ' ')
}

export interface Projection { month: string; rec: number; des: number; balance: number }
/** Saldo esperado no fim de cada mês: parte do saldo de hoje e aplica o que está em aberto. Atrasados entram no 1º mês. */
export function project(accounts: Account[], txs: Tx[], fromMonth: string, months: number): Projection[] {
  let balance = balanceNow(accounts, txs)
  const open = txs.filter((t) => !t.paid_date)
  return Array.from({ length: months }, (_, i) => {
    const month = shiftMonth(fromMonth, i)
    const inMonth = open.filter((t) => (i === 0 ? monthOf(t.due_date) <= month : monthOf(t.due_date) === month))
    const rec = sum(inMonth.filter((t) => t.kind === 'receita').map((t) => t.amount))
    const des = sum(inMonth.filter((t) => t.kind === 'despesa').map((t) => t.amount))
    balance = round2(balance + rec - des)
    return { month, rec, des, balance }
  })
}

// ---------- Em aberto: lançamentos soltos e faturas ----------
export interface OpenEntry { key: string; date: string; label: string; amount: number; accountId: string | null; tx?: Tx; cardId?: string; count: number }
/** O que está em aberto, com as compras de cada cartão agrupadas numa linha por fatura (cartão + vencimento). */
export function openEntries(accounts: Account[], txs: Tx[]): OpenEntry[] {
  const cards = new Map(accounts.filter((a) => a.type === 'cartao').map((a) => [a.id, a]))
  const out = new Map<string, OpenEntry>()
  for (const t of txs) {
    if (t.paid_date || t.kind === 'transferencia') continue
    const card = t.kind === 'despesa' && t.account_id ? cards.get(t.account_id) : undefined
    if (!card) { out.set(t.id, { key: t.id, date: t.due_date, label: t.description, amount: t.kind === 'receita' ? t.amount : -t.amount, accountId: t.account_id, tx: t, count: 1 }); continue }
    const key = `${card.id}|${t.due_date}`
    const e = out.get(key) ?? { key, date: t.due_date, label: `Fatura ${card.name.replace(/^cart[aã]o\s+/i, '')}`, amount: 0, accountId: card.id, cardId: card.id, count: 0 }
    e.amount = round2(e.amount - t.amount); e.count += 1
    out.set(key, e)
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date))
}

// ---------- Dívidas ----------
export function debtStats(d: Debt, txs: Tx[]) {
  const mine = txs.filter((t) => t.debt_id === d.id)
  const paid = sum(mine.filter((t) => t.paid_date).map((t) => t.amount))
  const next = mine.filter((t) => !t.paid_date).sort((a, b) => a.due_date.localeCompare(b.due_date))[0] ?? null
  return { paid, remaining: Math.max(0, round2(d.total_amount - paid)), pct: Math.min(1, paid / d.total_amount), next, count: mine.length }
}

// ---------- Investimentos ----------
export interface YieldPeriod { from: string | null; to: string; yield: number; pct: number | null }
/**
 * Aporte/resgate mexem no valor e no total investido. Uma "atualização" informa o valor total naquele dia:
 * a diferença para o valor que o app esperava (última atualização + aportes - resgates) é o rendimento do período.
 */
export function investmentStats(entries: InvEntry[]) {
  const sorted = [...entries].sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at))
  let value = 0, invested = 0, last: string | null = null
  const periods: YieldPeriod[] = []
  for (const e of sorted) {
    if (e.kind === 'aporte') { value += e.amount; invested += e.amount; last ??= e.entry_date }
    else if (e.kind === 'resgate') { value -= e.amount; invested -= e.amount }
    else {
      const y = round2(e.amount - value)
      periods.push({ from: last, to: e.entry_date, yield: y, pct: value > 0 ? y / value : null })
      value = e.amount
      last = e.entry_date
    }
  }
  value = round2(value); invested = round2(invested)
  const profit = round2(value - invested)
  return { value, invested, profit, profitPct: invested > 0 ? profit / invested : null, periods, lastUpdate: periods.length ? periods[periods.length - 1].to : null }
}

/** Quanto guardar por mês para bater a meta na data. */
/** Tirar este lançamento deixaria o investimento negativo? (ex.: desfazer um aporte que já foi parcialmente resgatado) */
export function breaksInvestment(entryId: string, entries: InvEntry[]): boolean {
  const e = entries.find((x) => x.id === entryId)
  return !!e && e.kind === 'aporte' && investmentStats(entries.filter((x) => x.investment_id === e.investment_id && x.id !== entryId)).value < -0.005
}

/** Guardado na meta = o que foi guardado fora do app (current_amount) + valor atual dos investimentos ligados a ela. */
export function goalSaved(g: Goal, investments: Investment[], entries: InvEntry[]): number {
  return round2(g.current_amount + sum(investments.filter((i) => i.goal_id === g.id).map((i) => investmentStats(entries.filter((e) => e.investment_id === i.id)).value)))
}

export function goalMonthly(g: Goal, today: string, saved = g.current_amount): number | null {
  if (!g.target_date || saved >= g.target_amount) return null
  const a = fromISO(today), b = fromISO(g.target_date)
  const months = Math.max(1, (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth())
  return round2((g.target_amount - saved) / months)
}
