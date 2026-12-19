// Regras puras do app: dinheiro, datas, séries, saldos e rendimento. Sem tela e sem banco.

export type Kind = 'receita' | 'despesa'
export interface Account { id: string; name: string; type: 'corrente' | 'poupanca' | 'carteira' | 'cartao' | 'outro'; initial_balance: number; closing_day: number | null; due_day: number | null; archived: boolean }
export interface Category { id: string; kind: Kind; name: string; color: string }
export interface Debt { id: string; name: string; creditor: string | null; total_amount: number; start_date: string; notes: string | null }
export interface Tx {
  id: string; kind: Kind; description: string; amount: number; due_date: string; paid_date: string | null
  nature: 'recorrente' | 'variavel'; modality: 'unica' | 'parcelada' | 'recorrente'
  series_id: string | null; installment_no: number; installment_total: number
  source: string | null; notes: string | null; category_id: string | null; account_id: string | null; debt_id: string | null
}
export interface Goal { id: string; name: string; target_amount: number; current_amount: number; target_date: string | null }
export interface Investment { id: string; name: string; type: string | null; institution: string | null; archived: boolean }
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
const signed = (t: Tx) => (t.kind === 'receita' ? t.amount : -t.amount)

/** Saldo de uma conta = saldo inicial + o que já entrou - o que já saiu. Cartão: só o que está em aberto (fatura). */
export function accountBalance(a: Account, txs: Tx[]): number {
  const mine = txs.filter((t) => t.account_id === a.id)
  if (a.type === 'cartao') return -sum(mine.filter((t) => !t.paid_date && t.kind === 'despesa').map((t) => t.amount))
  return round2(a.initial_balance + sum(mine.filter((t) => t.paid_date).map(signed)))
}

/** Dinheiro disponível hoje: saldos iniciais (sem cartão) + tudo que já foi recebido - tudo que já foi pago. */
export function balanceNow(accounts: Account[], txs: Tx[]): number {
  const initial = sum(accounts.filter((a) => a.type !== 'cartao').map((a) => a.initial_balance))
  return round2(initial + sum(txs.filter((t) => t.paid_date).map(signed)))
}

export interface MonthTotals { month: string; recDone: number; recOpen: number; desDone: number; desOpen: number }
export function monthTotals(txs: Tx[], month: string): MonthTotals {
  const m = txs.filter((t) => monthOf(t.due_date) === month)
  const pick = (k: Kind, done: boolean) => sum(m.filter((t) => t.kind === k && !!t.paid_date === done).map((t) => t.amount))
  return { month, recDone: pick('receita', true), recOpen: pick('receita', false), desDone: pick('despesa', true), desOpen: pick('despesa', false) }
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
export function goalMonthly(g: Goal, today: string): number | null {
  if (!g.target_date || g.current_amount >= g.target_amount) return null
  const a = fromISO(today), b = fromISO(g.target_date)
  const months = Math.max(1, (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth())
  return round2((g.target_amount - g.current_amount) / months)
}
