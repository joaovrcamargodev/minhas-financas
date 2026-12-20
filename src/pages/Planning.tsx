import { useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { useStore } from '../store'
import { BankLogo, Empty, Field, Money, MoneyInput, Progress, RowActions, Sheet } from '../ui'
import { AccountSelect, cashAccounts, MoveMoney } from '../MoveMoney'
import { addMonths, brl, dayMonth, debtStats, goalMonthly, goalSaved, investmentStats, isoBR, monthLabel, monthOf, parseMoney, plain, shiftMonth, splitInstallments, todayISO, type Debt, type Goal, type Tx } from '../rules'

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
  const [pay, setPay] = useState<Debt | null>(null)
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
              <div className="actions">
                {s.remaining > 0 && <button className="btn primary sm" onClick={() => setPay(d)}>Pagar</button>}
                {s.next && <button className="btn ghost sm" onClick={() => openTx(s.next!)}>Ver próxima parcela</button>}
              </div>
            </section>
          )
        })}
      </div>
      {pay && <PayDebt debt={pay} onClose={() => setPay(null)} />}
      {form && <DebtForm debt={form} onClose={() => setForm(null)} write={write} notify={notify} />}
    </div>
  )
}

/**
 * Pagar dívida: o dinheiro sai de uma conta. Paga a próxima parcela em aberto; pagando menos, o resto segue em aberto
 * na mesma parcela. Sem parcelas geradas, registra o pagamento direto na dívida.
 */
function PayDebt({ debt, onClose }: { debt: Debt; onClose: () => void }) {
  const { data, write, notify } = useStore()
  const today = todayISO()
  const s = debtStats(debt, data.txs)
  const accounts = cashAccounts(data.accounts, data.txs)
  const [amount, setAmount] = useState(plain(s.next?.amount ?? 0))
  const [date, setDate] = useState(today)
  const [account, setAccount] = useState(accounts[0]?.a.id ?? '')
  const [busy, setBusy] = useState(false)
  const v = parseMoney(amount)
  const bal = accounts.find((x) => x.a.id === account)?.bal ?? 0
  async function save() {
    if (v <= 0) return notify('Informe quanto você pagou.')
    if (v > s.remaining + 0.005) return notify(`Falta pagar ${brl(s.remaining)} desta dívida.`)
    setBusy(true)
    const n = s.next
    const paid = { paid_date: date, account_id: account || null }
    const ok = !n
      ? await write('txs', (t) => t.insert({ kind: 'despesa', description: debt.name, amount: v, due_date: date, source: debt.creditor, debt_id: debt.id, ...paid }))
      : v >= n.amount
        ? await write('txs', (t) => t.update({ ...paid, amount: v }).eq('id', n.id))
        : (await write('txs', (t) => t.update({ amount: Math.round((n.amount - v) * 100) / 100 }).eq('id', n.id))) &&
          (await write('txs', (t) => t.insert({ kind: 'despesa', description: `${n.description} (parte)`, amount: v, due_date: date, source: n.source, category_id: n.category_id, debt_id: debt.id, ...paid })))
    setBusy(false)
    if (ok) { notify(n && v < n.amount ? `Pago ${brl(v)}. ${brl(n.amount - v)} da parcela seguem em aberto.` : 'Pagamento registrado.'); onClose() }
  }
  return (
    <Sheet title={`Pagar · ${debt.name}`} onClose={onClose}>
      <p className="note">{s.next ? `Próxima parcela: ${brl(s.next.amount)}, vence ${isoBR(s.next.due_date)}` : 'Sem parcelas geradas.'} · falta {brl(s.remaining)}</p>
      <div className="row">
        <Field label="Quanto você pagou"><MoneyInput value={amount} onChange={setAmount} label="Quanto você pagou" /></Field>
        <Field label="Dia do pagamento"><input type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </div>
      <AccountSelect label="Sai de qual conta" value={account} onChange={setAccount} accounts={accounts} none="Nenhuma conta do app" />
      {account && v > bal && <p className="note warn">A conta fica negativa: o saldo dela é {brl(bal)}.</p>}
      {s.next && v > 0 && v < s.next.amount && <p className="note">Pagamento parcial: {brl(s.next.amount - v)} seguem em aberto na parcela de {isoBR(s.next.due_date)}.</p>}
      <div className="actions"><button className="btn primary grow" disabled={busy} onClick={save}>{busy ? 'Salvando...' : 'Confirmar pagamento'}</button></div>
    </Sheet>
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
  const [view, setView] = useState('')
  const [move, setMove] = useState<{ mode: 'aporte' | 'resgate'; goal: Goal } | null>(null)
  const today = todayISO()
  const removeGoal = (g: Goal) => confirm('Apagar esta meta? Os investimentos dela continuam em Investimentos, sem meta.') && write('goals', (t) => t.delete().eq('id', g.id), ['investments'])
  const shown = data.goals.find((g) => g.id === view)
  return (
    <div className="page">
      <header className="page-head"><h1>Metas</h1><button className="btn primary" onClick={() => setForm({})}><Plus size={18} />Nova meta</button></header>
      {!data.goals.length && <Empty title="Nenhuma meta ainda" hint="Defina um objetivo, um valor e uma data. Depois toque em Guardar: o dinheiro sai de uma conta e vai para um investimento da meta." />}
      <div className="grid">
        {data.goals.map((g) => {
          const saved = goalSaved(g, data.investments, data.entries)
          const monthly = goalMonthly(g, today, saved)
          return (
            <section key={g.id} className="card" onClick={() => setView(g.id)}>
              <div className="card-top"><b>{g.name}</b><span className="top-end"><span className="num">{Math.floor((saved / g.target_amount) * 100)}%</span><RowActions onEdit={() => setForm(g)} onDelete={() => removeGoal(g)} /></span></div>
              <small>{brl(saved)} de {brl(g.target_amount)}{g.target_date ? ` · até ${isoBR(g.target_date)}` : ''}</small>
              <Progress value={saved / g.target_amount} />
              <small>{saved >= g.target_amount ? 'Meta batida.' : monthly ? `Guardando ${brl(monthly)} por mês você chega lá.` : `Faltam ${brl(g.target_amount - saved)}.`}</small>
              <div className="actions">
                <button className="btn primary sm" onClick={(e) => { e.stopPropagation(); setMove({ mode: 'aporte', goal: g }) }}><Plus size={16} />Guardar</button>
                {saved > g.current_amount && <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); setMove({ mode: 'resgate', goal: g }) }}>Retirar</button>}
              </div>
            </section>
          )
        })}
      </div>
      {shown && !move && !form && <GoalView goal={shown} onClose={() => setView('')} onMove={(mode) => setMove({ mode, goal: shown })} onEdit={() => setForm(shown)} />}
      {move && <MoveMoney mode={move.mode} goal={move.goal} onClose={() => setMove(null)} />}
      {form && <GoalForm goal={form} onClose={() => setForm(null)} write={write} notify={notify} />}
    </div>
  )
}

/** O que abre ao tocar na meta: progresso, onde o dinheiro está e o histórico de guardar/retirar. */
function GoalView({ goal, onClose, onMove, onEdit }: { goal: Goal; onClose: () => void; onMove: (m: 'aporte' | 'resgate') => void; onEdit: () => void }) {
  const { data } = useStore()
  const today = todayISO()
  const saved = goalSaved(goal, data.investments, data.entries)
  const monthly = goalMonthly(goal, today, saved)
  const invs = data.investments.filter((i) => i.goal_id === goal.id).map((i) => ({ i, s: investmentStats(data.entries.filter((e) => e.investment_id === i.id)) }))
  const ids = new Set(invs.map((x) => x.i.id))
  const history = data.entries.filter((e) => ids.has(e.investment_id) && e.kind !== 'atualizacao').sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at))
  const accOf = (entry: string) => { const t = data.txs.find((x) => x.entry_id === entry); return data.accounts.find((a) => a.id === (t?.account_id ?? t?.to_account_id))?.name }
  return (
    <Sheet title={goal.name} onClose={onClose}>
      <div className="summary">
        <div><span className="label">Guardado</span><Money value={saved} /></div>
        <div><span className="label">Meta</span><Money value={goal.target_amount} /></div>
        <div><span className="label">Falta</span><Money value={Math.max(0, goal.target_amount - saved)} /></div>
      </div>
      <Progress value={saved / goal.target_amount} />
      <p className="note">{saved >= goal.target_amount ? 'Meta batida.' : monthly ? `Até ${isoBR(goal.target_date!)}: guarde ${brl(monthly)} por mês.` : goal.target_date ? '' : 'Sem data alvo. Defina uma em Editar para ver quanto guardar por mês.'}</p>
      <div className="actions">
        <button className="btn primary grow" onClick={() => onMove('aporte')}><Plus size={18} />Guardar</button>
        <button className="btn ghost grow" disabled={saved <= goal.current_amount} onClick={() => onMove('resgate')}>Retirar</button>
      </div>
      <h3>Onde está o dinheiro</h3>
      {!invs.length && !goal.current_amount && <p className="note">Nada guardado ainda. Ao guardar, você escolhe de qual conta sai e em que investimento fica.</p>}
      <ul className="list compact">
        {invs.map(({ i, s }) => (
          <li key={i.id}>
            <BankLogo bank={i.bank} name={i.institution ?? i.name} size={32} />
            <div><b>{i.name}</b><small>{[i.yield_type === 'variavel' ? 'Renda variável' : i.yield_type === 'fixo' ? 'Renda fixa' : null, i.rate, i.maturity_date ? `vence ${isoBR(i.maturity_date)}` : null].filter(Boolean).join(' · ') || 'Investimento'}{s.profit ? ` · rendeu ${brl(s.profit)}` : ''}</small></div>
            <Money value={s.value} />
          </li>
        ))}
        {goal.current_amount > 0 && <li><div><b>Guardado fora do app</b><small>Informado na meta</small></div><Money value={goal.current_amount} /></li>}
      </ul>
      {history.length > 0 && (
        <>
          <h3>Histórico</h3>
          <ul className="list compact">
            {history.map((e) => (
              <li key={e.id}>
                <div><b>{e.kind === 'aporte' ? 'Guardou' : 'Retirou'}</b><small>{isoBR(e.entry_date)} · {data.investments.find((i) => i.id === e.investment_id)?.name}{accOf(e.id) ? ` · ${e.kind === 'aporte' ? 'de' : 'para'} ${accOf(e.id)}` : ''}</small></div>
                <Money value={e.kind === 'resgate' ? -e.amount : e.amount} signed />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="actions"><button className="btn ghost grow" onClick={onEdit}><Pencil size={16} />Editar meta</button></div>
    </Sheet>
  )
}

function GoalForm({ goal, onClose, write, notify }: { goal: Partial<Goal>; onClose: () => void } & Pick<ReturnType<typeof useStore>, 'write' | 'notify'>) {
  const [name, setName] = useState(goal.name ?? '')
  const [target, setTarget] = useState(goal.target_amount ? plain(goal.target_amount) : '')
  const [current, setCurrent] = useState(goal.current_amount ? plain(goal.current_amount) : '')
  const [date, setDate] = useState(goal.target_date ?? '')
  async function save() {
    const target_amount = parseMoney(target)
    if (!name.trim() || target_amount <= 0) return notify('Informe o nome e o valor da meta.')
    const row = { name: name.trim(), target_amount, current_amount: parseMoney(current), target_date: date || null }
    if (await write('goals', (t) => (goal.id ? t.update(row).eq('id', goal.id) : t.insert(row)))) onClose()
  }
  return (
    <Sheet title={goal.id ? 'Editar meta' : 'Nova meta'} onClose={onClose}>
      <Field label="Objetivo"><input value={name} maxLength={80} placeholder="Ex.: Reserva de emergência" onChange={(e) => setName(e.target.value)} /></Field>
      <div className="row">
        <Field label="Valor da meta"><MoneyInput value={target} onChange={setTarget} label="Valor da meta" /></Field>
        <Field label="Data alvo (opcional)"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <Field label="Já guardado fora do app (opcional)" hint="Dinheiro que já existe e não está nas contas nem nos investimentos do app. O resto, use o botão Guardar: assim ele sai de uma conta."><MoneyInput value={current} onChange={setCurrent} label="Já guardado fora do app" /></Field>
      <div className="actions"><button className="btn primary grow" onClick={save}>Salvar</button></div>
    </Sheet>
  )
}
