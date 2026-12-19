import { useState } from 'react'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Check, RefreshCw } from 'lucide-react'
import { useStore } from '../store'
import { BankLogo, catColor, Donut, Empty, Money, PeriodNav, Seg } from '../ui'
import { balanceNow, brl, dayMonth, investmentStats, monthLabel, monthOf, monthPeriod, monthTotals, project, rangeTotals, shiftMonth, todayISO, type Period, type Tx } from '../rules'

type ChartRange = '6m' | '12m' | 'ano' | 'prox'
const CHART_RANGES: [ChartRange, string][] = [['6m', '6 meses'], ['12m', '12 meses'], ['ano', 'Ano'], ['prox', 'Próximos']]
function chartMonths(r: ChartRange, current: string): string[] {
  if (r === 'ano') return Array.from({ length: 12 }, (_, i) => `${current.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`)
  if (r === 'prox') return Array.from({ length: 6 }, (_, i) => shiftMonth(current, i))
  const n = r === '6m' ? 6 : 12
  return Array.from({ length: n }, (_, i) => shiftMonth(current, i - n + 1))
}

export function Dashboard({ go }: { go: (page: string) => void }) {
  const { data, write, openTx, refresh, notify } = useStore()
  const [refreshing, setRefreshing] = useState(false)
  const doRefresh = async () => { setRefreshing(true); await refresh(); setRefreshing(false); notify('Dados atualizados.') }
  const today = todayISO()
  const current = monthOf(today)
  const [period, setPeriod] = useState<Period>(monthPeriod(current))
  const [chartRange, setChartRange] = useState<ChartRange>('12m')

  // Responde ao período: totais e categorias.
  const t = rangeTotals(data.txs, period.from, period.to)
  const rec = t.recDone + t.recOpen
  const des = t.desDone + t.desOpen
  const byCategory = new Map<string, number>()
  data.txs.filter((x) => x.kind === 'despesa' && x.due_date >= period.from && x.due_date <= period.to).forEach((x) => byCategory.set(x.category_id ?? '', (byCategory.get(x.category_id ?? '') ?? 0) + x.amount))
  const parts = [...byCategory].map(([id, value]) => { const c = data.categories.find((k) => k.id === id); return { label: c?.name ?? 'Sem categoria', value, color: catColor(c?.color) } }).sort((a, b) => b.value - a.value)

  // Não responde: hoje e daqui pra frente.
  const balance = balanceNow(data.accounts, data.txs)
  const projection = project(data.accounts, data.txs, current, 7)
  const overdue = data.txs.filter((x) => !x.paid_date && x.due_date < today && x.kind !== 'transferencia')
  const upcoming = data.txs.filter((x) => !x.paid_date && x.due_date >= today && x.kind !== 'transferencia').sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 6)
  const invested = data.investments.filter((i) => !i.archived).reduce((s, i) => s + investmentStats(data.entries.filter((e) => e.investment_id === i.id)).value, 0)

  // Gráfico: filtro próprio.
  const months = chartMonths(chartRange, current).map((m) => monthTotals(data.txs, m))
  const max = Math.max(1, ...months.flatMap((m) => [m.recDone + m.recOpen, m.desDone + m.desOpen]))
  const hasFuture = months.some((m) => m.month > current)

  const pay = (id: string) => write('txs', (q) => q.update({ paid_date: today }).eq('id', id), [], (rows) => (rows as Tx[]).map((r) => (r.id === id ? { ...r, paid_date: today } : r)))
  const status = period.to < today ? 'Fechado' : period.from > today ? 'Previsão' : 'Realizado + previsto'

  return (
    <div className="page">
      <header className="page-head">
        <h1>Início</h1>
        <button className={`icon-btn bordered${refreshing ? ' spin' : ''}`} disabled={refreshing} aria-label="Atualizar dados" title="Atualizar dados" onClick={doRefresh}><RefreshCw size={18} /></button>
      </header>

      <div className="bento">
        <section className="card hero">
          <span className="label">Saldo em contas hoje</span>
          <strong className="num hero-value">{brl(balance)}</strong>
          <div className="hero-foot">
            <div><span className="label">Previsto para o fim de {monthLabel(current, true).toLowerCase()}</span><Money value={projection[0].balance} /></div>
            {invested > 0 && <div><span className="label">Investido</span><Money value={invested} /></div>}
          </div>
        </section>

        {overdue.length > 0 && (
          <button className="card alert" onClick={() => go('lancamentos')}>
            <AlertTriangle size={18} />
            <span>{overdue.length} {overdue.length === 1 ? 'lançamento atrasado' : 'lançamentos atrasados'}, somando {brl(overdue.reduce((s, x) => s + x.amount, 0))}</span>
          </button>
        )}

        <div className="section-head"><h2>Resumo do período</h2><PeriodNav value={period} onChange={setPeriod} /></div>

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
          <span className="label">Resultado</span>
          <Money value={rec - des} signed className="kpi-value" />
          <small>{status}</small>
        </section>

        <section className="card wide">
          <h3>Despesas por categoria</h3>
          {parts.length ? <Donut parts={parts} /> : <Empty title="Sem despesas neste período" />}
        </section>

        <div className="section-head"><h2>Daqui pra frente</h2></div>

        <section className="card">
          <h3>Próximos vencimentos</h3>
          {upcoming.length ? (
            <ul className="list compact">
              {upcoming.map((x) => {
                const acc = data.accounts.find((a) => a.id === x.account_id)
                return (
                  <li key={x.id}>
                    <button className="check-btn" aria-label={`Marcar ${x.description} como ${x.kind === 'receita' ? 'recebida' : 'paga'}`} onClick={() => pay(x.id)}><Check size={16} /></button>
                    {acc ? <BankLogo bank={acc.bank} name={acc.name} size={32} /> : null}
                    <div onClick={() => openTx(x)}>
                      <b>{x.description}</b>
                      <small>{dayMonth(x.due_date)} · {acc ? acc.name : 'sem conta definida'}</small>
                    </div>
                    <Money value={x.kind === 'receita' ? x.amount : -x.amount} signed />
                  </li>
                )
              })}
            </ul>
          ) : <Empty title="Nada previsto" hint="Lance receitas e despesas futuras para ver a previsão aqui." />}
        </section>

        <section className="card span2">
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

        <section className="card wide">
          <div className="chart-head">
            <h3>Receitas e despesas</h3>
            <Seg value={chartRange} onChange={setChartRange} options={CHART_RANGES} small />
          </div>
          <div className="bars">
            {months.map((m) => {
              const p = monthPeriod(m.month)
              const on = p.from === period.from && p.to === period.to
              return (
                <button key={m.month} className={`bar-col${on ? ' on' : ''}${m.month > current ? ' future' : ''}`} aria-label={`${monthLabel(m.month)}: receitas ${brl(m.recDone + m.recOpen)}, despesas ${brl(m.desDone + m.desOpen)}. Ver no resumo`} onClick={() => setPeriod(p)}>
                  <div className="bar-pair">
                    <i className="pos" style={{ height: `${((m.recDone + m.recOpen) / max) * 100}%` }} />
                    <i className="neg" style={{ height: `${((m.desDone + m.desOpen) / max) * 100}%` }} />
                  </div>
                  <span>{monthLabel(m.month, true)}</span>
                </button>
              )
            })}
          </div>
          <p className="legend"><i className="pos" />Receitas <i className="neg" />Despesas {hasFuture && <><i className="future" />Previsão</>}</p>
        </section>
      </div>
    </div>
  )
}
