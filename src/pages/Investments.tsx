import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useStore } from '../store'
import { Empty, Field, Money, MoneyInput, pct, RowActions, Sheet } from '../ui'
import { breaksInvestment, brl, investmentStats, isoBR, parseMoney, todayISO, type InvEntry, type Investment } from '../rules'
import { invDraft, InvFields, invRow, MoveMoney } from '../MoveMoney'

const KIND_LABEL: Record<InvEntry['kind'], string> = { aporte: 'Aporte', resgate: 'Resgate', atualizacao: 'Atualização de valor' }

export function Investments() {
  const { data, write } = useStore()
  const [open, setOpen] = useState<Partial<Investment> | null>(null)
  const [move, setMove] = useState<{ mode: 'aporte' | 'resgate'; inv?: Investment } | null>(null)
  const list = data.investments.filter((i) => !i.archived).map((i) => ({ i, s: investmentStats(data.entries.filter((e) => e.investment_id === i.id)) }))
  const value = list.reduce((s, x) => s + x.s.value, 0)
  const invested = list.reduce((s, x) => s + x.s.invested, 0)

  return (
    <div className="page">
      <header className="page-head"><h1>Investimentos</h1><button className="btn primary" onClick={() => setMove({ mode: 'aporte' })}><Plus size={18} />Novo</button></header>
      {list.length ? (
        <section className="card hero">
          <span className="label">Patrimônio investido</span>
          <strong className="num hero-value">{brl(value)}</strong>
          <div className="hero-foot">
            <div><span className="label">Aplicado</span><Money value={invested} /></div>
            <div><span className="label">Rendimento</span><Money value={value - invested} signed /> <small>{pct(invested > 0 ? (value - invested) / invested : null)}</small></div>
          </div>
        </section>
      ) : <Empty title="Nenhum investimento" hint="Cadastre um investimento, lance os aportes e depois vá atualizando o valor. O app calcula o rendimento de cada período." />}
      <div className="grid">
        {list.map(({ i, s }) => (
          <section key={i.id} className="card" onClick={() => setOpen(i)}>
            <div className="card-top"><b>{i.name}</b><span className="top-end"><Money value={s.value} /><RowActions onEdit={() => setOpen(i)} onDelete={() => confirm('Apagar este investimento e todo o histórico dele?') && write('investments', (t) => t.delete().eq('id', i.id), ['entries'])} /></span></div>
            <small>{[i.type, i.institution, data.goals.find((g) => g.id === i.goal_id)?.name].filter(Boolean).join(' · ') || 'Investimento'}</small>
            <div className="card-top"><small>Rendimento</small><span><Money value={s.profit} signed /> <small>{pct(s.profitPct)}</small></span></div>
            <small>{s.lastUpdate ? `Atualizado em ${isoBR(s.lastUpdate)}` : 'Ainda sem atualização de valor'}</small>
          </section>
        ))}
      </div>
      {open && !move && <InvestmentSheet inv={open} onClose={() => setOpen(null)} onMove={(mode, inv) => setMove({ mode, inv })} />}
      {move && <MoveMoney mode={move.mode} investment={move.inv} onClose={() => { setOpen(move.inv ?? null); setMove(null) }} />}
    </div>
  )
}

function InvestmentSheet({ inv, onClose, onMove }: { inv: Partial<Investment>; onClose: () => void; onMove: (mode: 'aporte' | 'resgate', inv: Investment) => void }) {
  const { data, write, notify } = useStore()
  const [id, setId] = useState(inv.id)
  const [d, setD] = useState(invDraft(inv))
  const [goal, setGoal] = useState(inv.goal_id ?? '')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())
  const name = data.investments.find((i) => i.id === id)?.name ?? ''

  const entries = data.entries.filter((e) => e.investment_id === id)
  const s = investmentStats(entries)
  const history = [...entries].sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at))
  const yieldOf = (e: InvEntry) => (e.kind === 'atualizacao' ? s.periods.filter((p) => p.to === e.entry_date).pop() : undefined)
  const current = () => data.investments.find((i) => i.id === id)!

  async function saveInfo() {
    const row = { ...invRow(d), goal_id: goal || null }
    if (id) { if (await write('investments', (t) => t.update(row).eq('id', id))) notify('Salvo.'); return }
    const newId = crypto.randomUUID()
    if (await write('investments', (t) => t.insert({ id: newId, ...row }))) { setId(newId); notify('Criado. Agora lance o primeiro aporte.') }
  }
  async function update() {
    if (!amount) return notify('Informe quanto vale hoje.')
    if (await write('entries', (t) => t.insert({ investment_id: id, kind: 'atualizacao', amount: parseMoney(amount), entry_date: date }))) { setAmount(''); notify('Valor atualizado. Rendimento calculado.') }
  }
  async function remove() { if (confirm('Apagar este investimento e todo o histórico dele? Os aportes e resgates saem das contas também.') && (await write('investments', (t) => t.delete().eq('id', id!), ['entries', 'txs']))) onClose() }

  return (
    <Sheet title={id ? name || 'Investimento' : 'Novo investimento'} onClose={onClose}>
      {id && (
        <div className="summary">
          <div><span className="label">Valor atual</span><Money value={s.value} /></div>
          <div><span className="label">Aplicado</span><Money value={s.invested} /></div>
          <div><span className="label">Rendimento</span><Money value={s.profit} signed /></div>
        </div>
      )}
      {id && (
        <>
          <div className="actions">
            <button className="btn primary grow" onClick={() => onMove('aporte', current())}>Aportar</button>
            <button className="btn ghost grow" disabled={s.value <= 0} onClick={() => onMove('resgate', current())}>Resgatar</button>
          </div>
          <section className="card inset">
            <h3>Atualizar valor</h3>
            <div className="row">
              <Field label="Quanto vale hoje (total)"><MoneyInput value={amount} onChange={setAmount} label="Quanto vale hoje" /></Field>
              <Field label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
            </div>
            {parseMoney(amount) > 0 && <p className="note">Rendimento desde a última atualização: <Money value={parseMoney(amount) - s.value} signed /></p>}
            <button className="btn ghost" onClick={update}>Atualizar</button>
          </section>
        </>
      )}
      <InvFields d={d} set={setD} />
      <Field label="Meta (opcional)">
        <select value={goal} onChange={(e) => setGoal(e.target.value)}>
          <option value="">Sem meta</option>
          {data.goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </Field>
      <div className="actions">
        {id && <button className="btn ghost danger" onClick={remove}>Apagar</button>}
        <button className="btn ghost grow" onClick={saveInfo}>{id ? 'Salvar dados' : 'Criar investimento'}</button>
      </div>
      {history.length > 0 && (
        <>
          <h3>Histórico</h3>
          <ul className="list compact">
            {history.map((e) => {
              const y = yieldOf(e)
              return (
                <li key={e.id}>
                  <div><b>{KIND_LABEL[e.kind]}</b><small>{isoBR(e.entry_date)}{y ? ` · rendeu ${brl(y.yield)} (${pct(y.pct)})` : ''}</small></div>
                  <Money value={e.kind === 'resgate' ? -e.amount : e.amount} signed={e.kind !== 'atualizacao'} />
                  <button className="icon-btn" aria-label="Apagar lançamento" onClick={() => breaksInvestment(e.id, data.entries) ? notify('Esse dinheiro já foi retirado em parte. Apague antes o resgate.') : confirm(e.kind === 'atualizacao' ? 'Apagar esta atualização de valor?' : 'Apagar este lançamento? A transferência da conta é desfeita junto.') && write('entries', (t) => t.delete().eq('id', e.id), ['txs'])}><Trash2 size={16} /></button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Sheet>
  )
}
