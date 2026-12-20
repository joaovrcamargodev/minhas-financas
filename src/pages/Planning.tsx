import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useStore } from '../store'
import { Empty, Field, Money, MoneyInput, Progress, RowActions, Sheet } from '../ui'
import { addMonths, brl, dayMonth, debtStats, goalMonthly, isoBR, monthLabel, monthOf, parseMoney, plain, shiftMonth, splitInstallments, todayISO, type Debt, type Goal, type Tx } from '../rules'

// ---------- Compras parceladas ----------
export function Installments() {
  const { data, openTx, write } = useStore()
  const today = todayISO()
  const groups = new Map<string, Tx[]>()
  data.txs.filter((t) => t.series_id && t.modality === 'parcelada' && !t.debt_id).forEach((t) => groups.set(t.series_id!, [...(groups.get(t.series_id!) ?? []), t]))
  const series = [...groups.values()].map((items) => {
    const open = items.filter((t) => !t.paid_date).sort((a, b) => a.due_date.localeCompare(b.due_date))
    // Pagas = número da próxima parcela em aberto - 1 (a série pode começar no meio, quando lançada a partir de uma fatura).
    const paid = open[0] ? open[0].installment_no - 1 : items[0].installment_total
    return { items, open, first: open[0] ?? items[0], paid, remaining: open.reduce((s, t) => s + t.amount, 0) }
  }).sort((a, b) => b.remaining - a.remaining)
  const active = series.filter((s) => s.open.length)
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(monthOf(today), i)).map((m) => ({ m, v: active.flatMap((s) => s.open).filter((t) => monthOf(t.due_date) === m).reduce((s, t) => s + t.amount, 0) }))

  return (
    <div className="page">
      <header className="page-head"><h1>Parcelas</h1><button className="btn primary" onClick={() => openTx({ kind: 'despesa' })}><Plus size={18} />Nova compra</button></header>
      {!series.length && <Empty title="Nenhuma compra parcelada" hint='No novo lançamento, escolha "Parcelada" e a conta do cartão.' />}
      {active.length > 0 && (
        <section className="card">
          <h3>Comprometido nos próximos meses</h3>
          <div className="chips">{months.map(({ m, v }) => <div key={m} className="chip"><span className="label">{monthLabel(m, true)}</span><b className="num">{brl(v)}</b></div>)}</div>
        </section>
      )}
      <div className="grid">
        {series.map(({ items, open, first, paid, remaining }) => (
          <section key={first.series_id} className="card" onClick={() => openTx(open[0] ?? items[items.length - 1])}>
            <div className="card-top"><b>{first.description}</b><span className="top-end"><Money value={remaining} /><RowActions onEdit={() => openTx(open[0] ?? items[items.length - 1])} onDelete={() => {
              if (!open.length) return void (confirm('Apagar esta compra e todas as parcelas?') && write('txs', (t) => t.delete().eq('series_id', first.series_id!)))
              if (confirm(`Apagar as ${open.length} parcelas em aberto desta compra? As já pagas continuam nos lançamentos.`)) write('txs', (t) => t.delete().eq('series_id', first.series_id!).is('paid_date', null))
            }} /></span></div>
            <small>{data.accounts.find((a) => a.id === first.account_id)?.name ?? 'Sem conta'} · {paid} de {first.installment_total} pagas{open[0] ? ` · próxima ${dayMonth(open[0].due_date)} (${brl(open[0].amount)})` : ' · quitada'}</small>
            <Progress value={paid / first.installment_total} />
          </section>
        ))}
      </div>
    </div>
  )
}

// ---------- Dívidas ----------
export function Debts() {
  const { data, write, openTx, notify } = useStore()
  const [form, setForm] = useState<Partial<Debt> | null>(null)
  const total = data.debts.reduce((s, d) => s + debtStats(d, data.txs).remaining, 0)

  return (
    <div className="page">
      <header className="page-head"><h1>Dívidas</h1><button className="btn primary" onClick={() => setForm({})}><Plus size={18} />Nova dívida</button></header>
      {data.debts.length ? <section className="card kpi"><span className="label">Falta pagar no total</span><strong className="num">{brl(total)}</strong></section> : <Empty title="Nenhuma dívida cadastrada" hint="Cadastre empréstimos e financiamentos e acompanhe quanto falta." />}
      <div className="grid">
        {data.debts.map((d) => {
          const s = debtStats(d, data.txs)
          return (
            <section key={d.id} className="card">
              <div className="card-top" onClick={() => setForm(d)}><b>{d.name}</b><span className="top-end"><Money value={s.remaining} /><RowActions onEdit={() => setForm(d)} onDelete={() => confirm('Apagar a dívida? Os lançamentos ligados a ela continuam nos Lançamentos.') && write('debts', (t) => t.delete().eq('id', d.id), ['txs'])} /></span></div>
              <small>{d.creditor ? `${d.creditor} · ` : ''}{brl(s.paid)} pagos de {brl(d.total_amount)}{s.next ? ` · próxima ${dayMonth(s.next.due_date)} (${brl(s.next.amount)})` : ''}</small>
              <Progress value={s.pct} />
              <div className="actions"><button className="btn ghost" onClick={() => (s.next ? openTx(s.next) : openTx({ kind: 'despesa', description: d.name, debt_id: d.id, source: d.creditor }))}>{s.next ? 'Ver próxima parcela' : 'Registrar pagamento'}</button></div>
            </section>
          )
        })}
      </div>
      {form && <DebtForm debt={form} onClose={() => setForm(null)} write={write} notify={notify} />}
    </div>
  )
}

function DebtForm({ debt, onClose, write, notify }: { debt: Partial<Debt>; onClose: () => void } & Pick<ReturnType<typeof useStore>, 'write' | 'notify'>) {
  const [name, setName] = useState(debt.name ?? '')
  const [creditor, setCreditor] = useState(debt.creditor ?? '')
  const [total, setTotal] = useState(debt.total_amount ? plain(debt.total_amount) : '')
  const [count, setCount] = useState('')
  const [first, setFirst] = useState(addMonths(todayISO(), 1))

  async function save() {
    const total_amount = parseMoney(total)
    if (!name.trim() || total_amount <= 0) return notify('Informe o nome e o valor total da dívida.')
    const row = { name: name.trim(), creditor: creditor.trim() || null, total_amount }
    if (debt.id) { if (await write('debts', (t) => t.update(row).eq('id', debt.id!))) onClose(); return }
    const id = crypto.randomUUID()
    if (!(await write('debts', (t) => t.insert({ id, ...row })))) return
    const n = Math.min(120, Number(count) || 0)
    if (n > 0) {
      const series_id = crypto.randomUUID()
      await write('txs', (t) => t.insert(splitInstallments(total_amount, n).map((amount, i) => ({ kind: 'despesa', description: row.name, amount, due_date: addMonths(first, i), modality: 'parcelada', series_id, installment_no: i + 1, installment_total: n, source: row.creditor, debt_id: id }))))
    }
    onClose()
  }
  async function remove() {
    if (!confirm('Apagar a dívida? Os lançamentos ligados a ela continuam nos Lançamentos.')) return
    if (await write('debts', (t) => t.delete().eq('id', debt.id!), ['txs'])) onClose()
  }
  return (
    <Sheet title={debt.id ? 'Editar dívida' : 'Nova dívida'} onClose={onClose}>
      <Field label="Nome"><input value={name} maxLength={80} placeholder="Ex.: Financiamento do carro" onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Para quem deve"><input value={creditor} maxLength={80} onChange={(e) => setCreditor(e.target.value)} /></Field>
      <Field label="Valor total a pagar (com juros)"><MoneyInput value={total} onChange={setTotal} /></Field>
      {!debt.id && (
        <div className="row">
          <Field label="Gerar parcelas mensais" hint="Deixe vazio para lançar os pagamentos na mão."><input inputMode="numeric" placeholder="Nº de parcelas" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="1º vencimento"><input type="date" value={first} onChange={(e) => e.target.value && setFirst(e.target.value)} /></Field>
        </div>
      )}
      <div className="actions">
        {debt.id && <button className="btn ghost danger" onClick={remove}>Apagar</button>}
        <button className="btn primary grow" onClick={save}>Salvar</button>
      </div>
    </Sheet>
  )
}

// ---------- Metas ----------
export function Goals() {
  const { data, write, notify } = useStore()
  const [form, setForm] = useState<Partial<Goal> | null>(null)
  const today = todayISO()
  return (
    <div className="page">
      <header className="page-head"><h1>Metas</h1><button className="btn primary" onClick={() => setForm({})}><Plus size={18} />Nova meta</button></header>
      {!data.goals.length && <Empty title="Nenhuma meta ainda" hint="Defina um objetivo, um valor e uma data. O app mostra quanto guardar por mês." />}
      <div className="grid">
        {data.goals.map((g) => {
          const monthly = goalMonthly(g, today)
          const done = g.current_amount >= g.target_amount
          return (
            <section key={g.id} className="card" onClick={() => setForm(g)}>
              <div className="card-top"><b>{g.name}</b><span className="top-end"><span className="num">{Math.floor((g.current_amount / g.target_amount) * 100)}%</span><RowActions onEdit={() => setForm(g)} onDelete={() => confirm('Apagar esta meta?') && write('goals', (t) => t.delete().eq('id', g.id))} /></span></div>
              <small>{brl(g.current_amount)} de {brl(g.target_amount)}{g.target_date ? ` · até ${isoBR(g.target_date)}` : ''}</small>
              <Progress value={g.current_amount / g.target_amount} />
              <small>{done ? 'Meta batida.' : monthly ? `Guardando ${brl(monthly)} por mês você chega lá.` : `Faltam ${brl(g.target_amount - g.current_amount)}.`}</small>
            </section>
          )
        })}
      </div>
      {form && <GoalForm goal={form} onClose={() => setForm(null)} write={write} notify={notify} />}
    </div>
  )
}

function GoalForm({ goal, onClose, write, notify }: { goal: Partial<Goal>; onClose: () => void } & Pick<ReturnType<typeof useStore>, 'write' | 'notify'>) {
  const [name, setName] = useState(goal.name ?? '')
  const [target, setTarget] = useState(goal.target_amount ? plain(goal.target_amount) : '')
  const [current, setCurrent] = useState(goal.current_amount ? plain(goal.current_amount) : '')
  const [add, setAdd] = useState('')
  const [date, setDate] = useState(goal.target_date ?? '')
  async function save() {
    const target_amount = parseMoney(target)
    if (!name.trim() || target_amount <= 0) return notify('Informe o nome e o valor da meta.')
    const row = { name: name.trim(), target_amount, current_amount: parseMoney(current) + parseMoney(add), target_date: date || null }
    if (await write('goals', (t) => (goal.id ? t.update(row).eq('id', goal.id) : t.insert(row)))) onClose()
  }
  async function remove() { if (confirm('Apagar esta meta?') && (await write('goals', (t) => t.delete().eq('id', goal.id!)))) onClose() }
  return (
    <Sheet title={goal.id ? 'Meta' : 'Nova meta'} onClose={onClose}>
      <Field label="Objetivo"><input value={name} maxLength={80} placeholder="Ex.: Reserva de emergência" onChange={(e) => setName(e.target.value)} /></Field>
      <div className="row">
        <Field label="Valor da meta"><MoneyInput value={target} onChange={setTarget} /></Field>
        <Field label="Data alvo (opcional)"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <div className="row">
        <Field label="Já guardado"><MoneyInput value={current} onChange={setCurrent} label="Já guardado" /></Field>
        {goal.id && <Field label="Guardar mais agora"><MoneyInput value={add} onChange={setAdd} label="Guardar mais agora" /></Field>}
      </div>
      <div className="actions">
        {goal.id && <button className="btn ghost danger" onClick={remove}>Apagar</button>}
        <button className="btn primary grow" onClick={save}>Salvar</button>
      </div>
    </Sheet>
  )
}
