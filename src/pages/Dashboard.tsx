import { useState } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Check, RefreshCw } from 'lucide-react'
import { useStore } from '../store'
import { catColor, Donut, Empty, Money, MonthNav } from '../ui'
import { balanceNow, brl, dayMonth, investmentStats, monthLabel, monthOf, monthTotals, project, shiftMonth, todayISO } from '../rules'

export function Dashboard({ go }: { go: (page: string) => void }) {
  const { data, write, openTx, refresh, notify } = useStore()
  const [refreshing, setRefreshing] = useState(false)
  const doRefresh = async () => { setRefreshing(true); await refresh(); setRefreshing(false); notify('Dados atualizados.') }
  const today = todayISO()
  const current = monthOf(today)
  const [month, setMonth] = useState(current)

  const t = monthTotals(data.txs, month)
  const rec = t.recDone + t.recOpen
  const des = t.desDone + t.desOpen
  const balance = balanceNow(data.accounts, data.txs)
  const projection = project(data.accounts, data.txs, current, 7)
  const overdue = data.txs.filter((x) => !x.paid_date && x.due_date < today)
  const upcoming = data.txs.filter((x) => !x.paid_date && x.due_date >= today).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 6)

  const months = Array.from({ length: 12 }, (_, i) => monthTotals(data.txs, shiftMonth(current, i - 5)))
  const max = Math.max(1, ...months.flatMap((m) => [m.recDone + m.recOpen, m.desDone + m.desOpen]))

  const byCategory = new Map<string, number>()
  data.txs.filter((x) => x.kind === 'despesa' && monthOf(x.due_date) === month).forEach((x) => byCategory.set(x.category_id ?? '', (byCategory.get(x.category_id ?? '') ?? 0) + x.amount))
  const parts = [...byCategory].map(([id, value]) => { const c = data.categories.find((k) => k.id === id); return { label: c?.name ?? 'Sem categoria', value, color: catColor(c?.color) } }).sort((a, b) => b.value - a.value)

  const invested = data.investments.filter((i) => !i.archived).reduce((s, i) => s + investmentStats(data.entries.filter((e) => e.investment_id === i.id)).value, 0)
  const pay = (id: string) => write('txs', (q) => q.update({ paid_date: today }).eq('id', id))

  return (
    <div className="page">
      <header className="page-head"><h1>Início</h1><div className="head-tools"><button className={`icon-btn bordered${refreshing ? ' spin' : ''}`} disabled={refreshing} aria-label="Atualizar dados" title="Atualizar dados" onClick={doRefresh}><RefreshCw size={18} /></button><MonthNav month={month} onChange={setMonth} /></div></header>

      <div className="bento">
        <section className="card hero">
          <span className="label">Saldo em contas hoje</span>
          <strong className="num hero-value">{brl(balance)}</strong>
          <div className="hero-foot">
            <div><span className="label">Previsto para o fim de {monthLabel(current, true).toLowerCase()}</span><Money value={projection[0].balance} /></div>
            {invested > 0 && <div><span className="label">Investido</span><Money value={invested} /></div>}
          </div>
        </section>

        <section className="card kpi">
          <span className="label"><ArrowUpRight size={15} className="pos" />Receitas</span>
          <strong className="num">{brl(rec)}</strong>
          <small>{brl(t.recDone)} recebido · {brl(t.recOpen)} previsto</small>
        </section>
        <section className="card kpi">
          <span className="label"><ArrowDownRight size={15} className="neg" />Despesas</span>
          <strong className="num">{brl(des)}</strong>
          <small>{brl(t.desDone)} pago · {brl(t.desOpen)} previsto</small>
        </section>
        <section className="card kpi">
          <span className="label">Resultado do mês</span>
          <Money value={rec - des} signed className="kpi-value" />
          <small>{month > current ? 'Previsão' : month === current ? 'Realizado + previsto' : 'Fechado'}</small>
        </section>

        {overdue.length > 0 && (
          <button className="card alert" onClick={() => go('lancamentos')}>
            <AlertTriangle size={18} />
            <span>{overdue.length} {overdue.length === 1 ? 'lançamento atrasado' : 'lançamentos atrasados'}, somando {brl(overdue.reduce((s, x) => s + x.amount, 0))}</span>
          </button>
        )}

        <section className="card wide">
          <h3>Receitas e despesas</h3>
          <div className="bars" aria-hidden="true">
            {months.map((m) => (
              <button key={m.month} className={`bar-col${m.month === month ? ' on' : ''}${m.month > current ? ' future' : ''}`} onClick={() => setMonth(m.month)}>
                <div className="bar-pair">
                  <i className="pos" style={{ height: `${((m.recDone + m.recOpen) / max) * 100}%` }} />
                  <i className="neg" style={{ height: `${((m.desDone + m.desOpen) / max) * 100}%` }} />
                </div>
                <span>{monthLabel(m.month, true)}</span>
              </button>
            ))}
          </div>
          <p className="legend"><i className="pos" />Receitas <i className="neg" />Despesas <i className="future" />Meses futuros (previsão)</p>
        </section>

        <section className="card">
          <h3>Saldo previsto</h3>
          <ul className="list compact">
            {projection.map((p) => (
              <li key={p.month}>
                <div><b>{monthLabel(p.month)}</b><small>entra {brl(p.rec)} · sai {brl(p.des)}</small></div>
                <Money value={p.balance} className={p.balance < 0 ? 'neg' : ''} />
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h3>Despesas por categoria</h3>
          {parts.length ? <Donut parts={parts} /> : <Empty title="Sem despesas neste mês" />}
        </section>

        <section className="card">
          <h3>Próximos vencimentos</h3>
          {upcoming.length ? (
            <ul className="list compact">
              {upcoming.map((x) => (
                <li key={x.id}>
                  <button className="check-btn" aria-label={`Marcar ${x.description} como ${x.kind === 'receita' ? 'recebida' : 'paga'}`} onClick={() => pay(x.id)}><Check size={16} /></button>
                  <div onClick={() => openTx(x)}><b>{x.description}</b><small>{dayMonth(x.due_date)}</small></div>
                  <Money value={x.kind === 'receita' ? x.amount : -x.amount} signed />
                </li>
              ))}
            </ul>
          ) : <Empty title="Nada previsto" hint="Lance receitas e despesas futuras para ver a previsão aqui." />}
        </section>
      </div>
    </div>
  )
}
