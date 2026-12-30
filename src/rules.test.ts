import { describe, expect, it } from 'vitest'
import { addMonths, balanceNow, investmentStats, monthTotals, parseMoney, planSeries, project, splitInstallments, accountBalance, breaksInvestment, debtStats, goalMonthly, goalSaved, openEntries, periodLabel, preset, shareNote, shiftPeriod, type Account, type InvEntry, type Tx } from './rules'

const tx = (p: Partial<Tx>): Tx => ({ id: 'x', kind: 'despesa', description: 'd', amount: 10, due_date: '2026-12-10', paid_date: null, nature: 'variavel', modality: 'unica', series_id: null, installment_no: 1, installment_total: 1, source: null, notes: null, category_id: null, account_id: null, debt_id: null, to_account_id: null, ...p })
const acc = (p: Partial<Account>): Account => ({ id: 'a', name: 'Conta', bank: null, card_mode: null, type: 'corrente', initial_balance: 0, closing_day: null, due_day: null, archived: false, ...p })
const inv = (kind: InvEntry['kind'], amount: number, entry_date: string, i = 0): InvEntry => ({ id: String(i), investment_id: 'i', kind, amount, entry_date, created_at: `2026-01-01T00:00:0${i}Z` })

describe('dinheiro', () => {
  it('lê o que o usuário digita', () => {
    expect(parseMoney('100')).toBe(100)
    expect(parseMoney('100,5')).toBe(100.5)
    expect(parseMoney('R$ 1.234,56')).toBe(1234.56)
    expect(parseMoney('1234.56')).toBe(1234.56)
    expect(parseMoney('1.234')).toBe(1234)
    expect(parseMoney('')).toBe(0)
  })
  it('parcelas somam o total exato', () => {
    expect(splitInstallments(1, 3)).toEqual([0.33, 0.33, 0.34])
    expect(splitInstallments(1000, 3).reduce((a, b) => a + b, 0)).toBeCloseTo(1000, 2)
  })
})

describe('datas e séries', () => {
  it('fim de mês não estoura', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
  })
  it('parcelada divide o total; recorrente repete o valor', () => {
    const p = planSeries({ tipo: 'parcelada', value: 300, valueIsTotal: true, count: 3, first: '2026-12-10', frequency: 'mensal' })
    expect(p.map((x) => [x.value, x.due])).toEqual([[100, '2026-12-10'], [100, '2027-01-10'], [100, '2027-02-10']])
    const r = planSeries({ tipo: 'recorrente', value: 50, valueIsTotal: false, count: 3, first: '2026-12-01', frequency: 'semanal' })
    expect(r.map((x) => x.due)).toEqual(['2026-12-01', '2026-12-08', '2026-12-15'])
    expect(planSeries({ tipo: 'variavel', value: 9.999, valueIsTotal: false, count: 5, first: '2026-12-01', frequency: 'mensal' })).toHaveLength(1)
  })
})

describe('saldos e previsão', () => {
  const accounts = [acc({ id: 'a', initial_balance: 1000 }), acc({ id: 'c', type: 'cartao', initial_balance: 0 })]
  const txs = [
    tx({ kind: 'receita', amount: 500, paid_date: '2026-12-05', account_id: 'a' }),
    tx({ amount: 200, paid_date: '2026-12-06', account_id: 'a' }),
    tx({ amount: 300, due_date: '2026-11-20' }), // atrasada
    tx({ amount: 150, due_date: '2026-12-28', account_id: 'c' }),
    tx({ kind: 'receita', amount: 2000, due_date: '2027-01-05' }),
  ]
  it('saldo de hoje só conta o que foi pago/recebido', () => {
    expect(balanceNow(accounts, txs)).toBe(1300)
    expect(accountBalance(accounts[0], txs)).toBe(1300)
    expect(accountBalance(accounts[1], txs)).toBe(-150)
  })
  it('totais do mês separam realizado e em aberto', () => {
    expect(monthTotals(txs, '2026-12', [])).toEqual({ month: '2026-12', recDone: 500, recOpen: 0, desDone: 200, desOpen: 150 })
  })
  it('previsão aplica o que está em aberto, atrasados no primeiro mês', () => {
    const p = project(accounts, txs, '2026-12', 2)
    expect(p[0].balance).toBe(850) // 1300 - 300 - 150
    expect(p[1].balance).toBe(2850)
  })
  it('dívida: restante = total - pago', () => {
    const d = { id: 'd', name: 'x', creditor: null, total_amount: 1000, start_date: '2026-01-01', notes: null }
    const s = debtStats(d, [tx({ debt_id: 'd', amount: 250, paid_date: '2026-12-01' }), tx({ debt_id: 'd', amount: 250, due_date: '2027-01-01' })])
    expect(s.remaining).toBe(750)
    expect(s.next?.due_date).toBe('2027-01-01')
  })
})

it('transferência muda o saldo das contas, não as receitas e despesas; pagar fatura tira da conta', () => {
  const accounts = [acc({ id: 'a', initial_balance: 1000 }), acc({ id: 'b', initial_balance: 0 }), acc({ id: 'c', type: 'cartao' })]
  const txs = [
    tx({ kind: 'transferencia', amount: 300, paid_date: '2026-12-01', account_id: 'a', to_account_id: 'b' }),
    tx({ amount: 200, paid_date: '2026-12-10', account_id: 'c' }), // compra no cartão, fatura já paga
    tx({ kind: 'transferencia', amount: 200, paid_date: '2026-12-10', account_id: 'a', to_account_id: 'c' }),
    tx({ kind: 'transferencia', amount: 50, paid_date: '2026-12-11', account_id: 'a', to_account_id: null }), // para conta fora do app
  ]
  expect(accountBalance(accounts[0], txs)).toBe(450)
  expect(accountBalance(accounts[1], txs)).toBe(300)
  expect(balanceNow(accounts, txs)).toBe(750)
  expect(monthTotals(txs, '2026-12', [])).toMatchObject({ recDone: 0, desDone: 200 })
})

it('em aberto: compras do cartão viram uma linha por fatura; resto de fatura não conta como despesa', () => {
  const accounts = [acc({ id: 'a' }), acc({ id: 'c', name: 'Cartão X', type: 'cartao' })]
  const txs = [tx({ id: '1', amount: 10, due_date: '2026-12-20', account_id: 'c' }), tx({ id: '2', amount: 5.5, due_date: '2026-12-20', account_id: 'c' }), tx({ id: '3', amount: 7, due_date: '2026-12-21', account_id: 'a' }), tx({ id: '4', amount: 30, due_date: '2027-01-20', account_id: 'c', carryover: true })]
  expect(openEntries(accounts, txs).map((e) => [e.label, e.date, e.amount, e.count])).toEqual([['Fatura X', '2026-12-20', -15.5, 2], ['d', '2026-12-21', -7, 1], ['Fatura X', '2027-01-20', -30, 1]])
  expect(monthTotals(txs, '2027-01', []).desOpen).toBe(0)
})

describe('investimentos', () => {
  it('atualização vira rendimento do período, descontando aportes e resgates', () => {
    const s = investmentStats([
      inv('aporte', 1000, '2026-01-01', 0),
      inv('atualizacao', 1010, '2026-02-01', 1), // +10
      inv('aporte', 500, '2026-02-10', 2),
      inv('resgate', 100, '2026-02-15', 3),
      inv('atualizacao', 1424.1, '2026-03-01', 4), // esperado 1410 -> +14,10
    ])
    expect(s.periods.map((p) => p.yield)).toEqual([10, 14.1])
    expect(s.periods[0].pct).toBeCloseTo(0.01)
    expect(s.value).toBe(1424.1)
    expect(s.invested).toBe(1400)
    expect(s.profit).toBe(24.1)
  })
  it('sem atualização, valor = aportes', () => {
    expect(investmentStats([inv('aporte', 300, '2026-01-01')]).value).toBe(300)
  })
})

it('meta: quanto guardar por mês', () => {
  expect(goalMonthly({ id: 'g', name: 'x', target_amount: 1200, current_amount: 0, target_date: '2027-12-19' }, '2026-12-19')).toBe(100)
  expect(goalMonthly({ id: 'g', name: 'x', target_amount: 1200, current_amount: 0, target_date: null }, '2026-12-19')).toBeNull()
  // Meta com investimento ligado: conta o valor atual (aporte + rendimento), não só o aplicado.
  const g = { id: 'g', name: 'Reserva', target_amount: 1200, current_amount: 100, target_date: '2027-12-19' }
  const inv = [{ id: 'i', name: 'CDB', type: null, institution: null, archived: false, goal_id: 'g' }, { id: 'j', name: 'Outro', type: null, institution: null, archived: false }]
  const ent = [{ id: '1', investment_id: 'i', kind: 'aporte', amount: 500, entry_date: '2026-12-01', created_at: '1' }, { id: '2', investment_id: 'i', kind: 'atualizacao', amount: 520, entry_date: '2026-12-15', created_at: '2' }, { id: '3', investment_id: 'j', kind: 'aporte', amount: 999, entry_date: '2026-12-01', created_at: '3' }] as InvEntry[]
  expect(goalSaved(g, inv, ent)).toBe(620)
  expect(goalMonthly(g, '2026-12-19', 620)).toBe(48.33)
  const mv = [{ id: 'a', investment_id: 'i', kind: 'aporte', amount: 1000, entry_date: '2026-12-01', created_at: '1' }, { id: 'r', investment_id: 'i', kind: 'resgate', amount: 300, entry_date: '2026-12-02', created_at: '2' }] as InvEntry[]
  expect(breaksInvestment('a', mv)).toBe(true)
  expect(breaksInvestment('r', mv)).toBe(false)
})

describe('período', () => {
  const today = '2026-12-19'
  it('atalhos', () => {
    expect(preset('7d', today)).toEqual({ from: '2026-12-13', to: '2026-12-19' })
    expect(preset('mes-passado', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(preset('3m', today)).toEqual({ from: '2026-10-01', to: '2026-12-31' })
  })
  it('setas andam no tamanho do período', () => {
    expect(shiftPeriod(preset('mes', today), -1)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(shiftPeriod({ from: '2026-01-01', to: '2026-01-31' }, -1)).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(shiftPeriod(preset('ano', today), 1)).toEqual({ from: '2027-01-01', to: '2027-12-31' })
    expect(shiftPeriod(preset('3m', today), -1)).toEqual({ from: '2026-07-01', to: '2026-09-30' })
    expect(shiftPeriod(preset('7d', today), -1)).toEqual({ from: '2026-12-06', to: '2026-12-12' })
  })
  it('nome do período', () => {
    expect(periodLabel(preset('mes', today), today)).toBe('Dezembro de 2026')
    expect(periodLabel(preset('ano', today), today)).toBe('2026')
    expect(periodLabel(preset('hoje', today), today)).toBe('Hoje')
    expect(periodLabel(preset('3m', today), today)).toBe('Out – Dez 2026')
    expect(periodLabel({ from: '2026-11-01', to: '2027-01-31' }, today)).toBe('Nov 2026 – Jan 2027')
    expect(periodLabel(preset('7d', today), today)).toBe('13 dez – 19 dez')
    expect(periodLabel({ from: '2026-12-20', to: '2027-01-05' }, today)).toBe('20 dez 2026 – 5 jan 2027')
  })
})

it('despesa dividida: totais contam só a minha parte, o cartão continua com o valor cheio', () => {
  const cats = [{ id: 'f', kind: 'despesa' as const, name: 'FisiOS', color: '#000000', my_share: 29 }, { id: 'r', kind: 'receita' as const, name: 'Repasse', color: '#000000', my_share: 0 }]
  const txs = [tx({ amount: 100, category_id: 'f', account_id: 'c' }), tx({ amount: 50, account_id: 'c' }), tx({ kind: 'receita', amount: 71, category_id: 'r', paid_date: '2026-12-10' })]
  expect(monthTotals(txs, '2026-12', cats)).toMatchObject({ desOpen: 79, recDone: 0 })
  expect(accountBalance(acc({ id: 'c', type: 'cartao' }), txs)).toBe(-150)
  expect(shareNote(txs[0], cats)).toContain('(29%)')
  expect(shareNote(txs[1], cats)).toBeNull()
})
