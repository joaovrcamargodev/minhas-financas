import { useState } from 'react'
import { Check, CreditCard, Search, Upload } from 'lucide-react'
import { useStore } from '../store'
import { catColor, Empty, Money, PeriodNav, Seg } from '../ui'
import { brl, fromISO, monthOf, monthPeriod, rangeTotals, shareNote, todayISO, type Period, type Tx } from '../rules'

type Filter = 'todas' | 'receita' | 'despesa' | 'aberto'

export function Transactions() {
  const { data, write, openTx, setImporting } = useStore()
  const today = todayISO()
  const [period, setPeriod] = useState<Period>(monthPeriod(monthOf(today)))
  const [filter, setFilter] = useState<Filter>('todas')
  const [query, setQuery] = useState('')

  const cat = (t: Tx) => data.categories.find((c) => c.id === t.category_id)
  const acc = (t: Tx) => data.accounts.find((a) => a.id === t.account_id)
  const onCard = (t: Tx) => t.kind === 'despesa' && acc(t)?.type === 'cartao'
  const q = query.trim().toLowerCase()
  // Atrasados de antes do período aparecem quando o período inclui hoje.
  const overdue = period.from <= today && today <= period.to ? data.txs.filter((t) => !t.paid_date && t.due_date < period.from && t.kind !== 'transferencia') : []
  const rows = [...overdue, ...data.txs.filter((t) => t.due_date >= period.from && t.due_date <= period.to)]
    .filter((t) => filter === 'todas' || (filter === 'aberto' ? !t.paid_date : t.kind === filter))
    .filter((t) => !q || [t.description, t.source, cat(t)?.name, acc(t)?.name].some((s) => s?.toLowerCase().includes(q)))
    .sort((a, b) => b.due_date.localeCompare(a.due_date) || a.description.localeCompare(b.description))
  const totals = rangeTotals(data.txs, period.from, period.to, data.categories)
  const days = [...new Set(rows.map((t) => t.due_date))]

  const toggle = (t: Tx) => {
    const paid_date = t.paid_date ? null : t.due_date <= today ? t.due_date : today
    write('txs', (x) => x.update({ paid_date }).eq('id', t.id), [], (rows) => (rows as Tx[]).map((r) => (r.id === t.id ? { ...r, paid_date } : r)))
  }

  return (
    <div className="page">
      <header className="page-head"><h1>Lançamentos</h1><button className="btn ghost" onClick={() => setImporting(true)}><Upload size={18} />Importar</button></header>
      <div className="period-bar"><PeriodNav value={period} onChange={setPeriod} /></div>
      <div className="summary">
        <div><span className="label">Receitas</span><Money value={totals.recDone + totals.recOpen} className="pos" /></div>
        <div><span className="label">Despesas</span><Money value={totals.desDone + totals.desOpen} className="neg" /></div>
        <div><span className="label">Resultado</span><Money value={totals.recDone + totals.recOpen - totals.desDone - totals.desOpen} signed /></div>
      </div>
      <div className="toolbar">
        <Seg value={filter} onChange={setFilter} options={[['todas', 'Todas'], ['receita', 'Receitas'], ['despesa', 'Despesas'], ['aberto', 'Em aberto']]} />
        <div className="search"><Search size={16} /><input placeholder="Buscar" aria-label="Buscar lançamentos" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
      </div>

      {!rows.length && <Empty title="Nenhum lançamento aqui" hint="Toque no + para lançar uma receita ou despesa." />}
      {days.map((day) => (
        <section key={day} className="day">
          <h4>{fromISO(day).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' })}{day < today && rows.some((t) => t.due_date === day && !t.paid_date && t.kind !== 'transferencia') ? <em className="tag neg">atrasado</em> : null}</h4>
          <ul className="list card">
            {rows.filter((t) => t.due_date === day).map((t) => (
              <li key={t.id} className={t.paid_date ? '' : 'open'}>
{onCard(t) ? <span className="card-mark" title="Compra no cartão: a baixa é feita pela fatura"><CreditCard size={16} /></span> : <button className={`check-btn${t.paid_date ? ' done' : ''}`} aria-label={t.paid_date ? 'Desfazer baixa' : t.kind === 'receita' ? 'Marcar como recebida' : 'Marcar como paga'} onClick={() => toggle(t)}><Check size={16} /></button>}
                <div onClick={() => openTx(t)}>
                  <b><i className="dot" style={{ background: catColor(cat(t)?.color) }} />{t.description}{t.installment_total > 1 && <em className="tag">{t.installment_no}/{t.installment_total}</em>}</b>
                  <small>{t.entry_id ? t.description : t.kind === 'transferencia' ? `Transferência · ${acc(t)?.name ?? 'fora'} → ${data.accounts.find((x) => x.id === t.to_account_id)?.name ?? 'fora'}` : [shareNote(t, data.categories), cat(t)?.name, acc(t)?.name, t.source, t.nature === 'recorrente' ? 'Recorrente' : null].filter(Boolean).join(' · ') || 'Sem categoria'}</small>
                </div>
                {t.kind === 'transferencia' ? <span className="num">{brl(t.amount)}</span> : <Money value={t.kind === 'receita' ? t.amount : -t.amount} signed />}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {rows.length > 0 && <p className="note center">{rows.length} lançamentos · {brl(rows.filter((t) => !t.paid_date && t.kind !== 'transferencia').reduce((s, t) => s + t.amount, 0))} em aberto</p>}
    </div>
  )
}
