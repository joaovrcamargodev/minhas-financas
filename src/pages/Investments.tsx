import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useStore } from '../store'
import { Empty, Field, Money, MoneyInput, pct, RowActions, Seg, Sheet } from '../ui'
import { brl, investmentStats, isoBR, parseMoney, todayISO, type InvEntry, type Investment } from '../rules'

const KIND_LABEL: Record<InvEntry['kind'], string> = { aporte: 'Aporte', resgate: 'Resgate', atualizacao: 'Atualização de valor' }

export function Investments() {
  const { data, write } = useStore()
  const [open, setOpen] = useState<Partial<Investment> | null>(null)
  const list = data.investments.filter((i) => !i.archived).map((i) => ({ i, s: investmentStats(data.entries.filter((e) => e.investment_id === i.id)) }))
  const value = list.reduce((s, x) => s + x.s.value, 0)
  const invested = list.reduce((s, x) => s + x.s.invested, 0)

  return (
    <div className="page">
      <header className="page-head"><h1>Investimentos</h1><button className="btn primary" onClick={() => setOpen({})}><Plus size={18} />Novo</button></header>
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
            <small>{[i.type, i.institution].filter(Boolean).join(' · ') || 'Investimento'}</small>
            <div className="card-top"><small>Rendimento</small><span><Money value={s.profit} signed /> <small>{pct(s.profitPct)}</small></span></div>
            <small>{s.lastUpdate ? `Atualizado em ${isoBR(s.lastUpdate)}` : 'Ainda sem atualização de valor'}</small>
          </section>
        ))}
      </div>
      {open && <InvestmentSheet inv={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function InvestmentSheet({ inv, onClose }: { inv: Partial<Investment>; onClose: () => void }) {
  const { data, write, notify } = useStore()
  const [id, setId] = useState(inv.id)
  const [name, setName] = useState(inv.name ?? '')
  const [type, setType] = useState(inv.type ?? '')
  const [institution, setInstitution] = useState(inv.institution ?? '')
  const [kind, setKind] = useState<InvEntry['kind']>(inv.id ? 'atualizacao' : 'aporte')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayISO())

  const entries = data.entries.filter((e) => e.investment_id === id)
  const s = investmentStats(entries)
  const history = [...entries].sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at))
  const yieldOf = (e: InvEntry) => (e.kind === 'atualizacao' ? s.periods.filter((p) => p.to === e.entry_date).pop() : undefined)

  async function saveInfo() {
    if (!name.trim()) return notify('Dê um nome ao investimento.')
    const row = { name: name.trim(), type: type.trim() || null, institution: institution.trim() || null }
    if (id) { if (await write('investments', (t) => t.update(row).eq('id', id))) notify('Salvo.'); return }
    const newId = crypto.randomUUID()
    if (await write('investments', (t) => t.insert({ id: newId, ...row }))) setId(newId)
  }
  async function addEntry() {
    const v = parseMoney(amount)
    if (v <= 0 && kind !== 'atualizacao') return notify('Informe o valor.')
    if (await write('entries', (t) => t.insert({ investment_id: id, kind, amount: v, entry_date: date }))) { setAmount(''); notify(kind === 'atualizacao' ? 'Valor atualizado. Rendimento calculado.' : `${KIND_LABEL[kind]} lançado.`) }
  }
  async function remove() { if (confirm('Apagar este investimento e todo o histórico dele?') && (await write('investments', (t) => t.delete().eq('id', id!), ['entries']))) onClose() }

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
        <section className="card inset">
          <Seg value={kind} onChange={setKind} options={[['atualizacao', 'Atualizar valor'], ['aporte', 'Aporte'], ['resgate', 'Resgate']]} />
          <div className="row">
            <Field label={kind === 'atualizacao' ? 'Quanto vale hoje (total)' : 'Valor'}><MoneyInput value={amount} onChange={setAmount} /></Field>
            <Field label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
          </div>
          {kind === 'atualizacao' && parseMoney(amount) > 0 && <p className="note">Rendimento desde a última atualização: <Money value={parseMoney(amount) - s.value} signed /></p>}
          <button className="btn primary" onClick={addEntry}>Lançar</button>
        </section>
      )}
      <Field label="Nome"><input value={name} maxLength={80} placeholder="Ex.: CDB Banco Inter" onChange={(e) => setName(e.target.value)} /></Field>
      <div className="row">
        <Field label="Tipo"><input value={type} maxLength={40} placeholder="CDB, Tesouro, ações..." onChange={(e) => setType(e.target.value)} /></Field>
        <Field label="Instituição"><input value={institution} maxLength={60} onChange={(e) => setInstitution(e.target.value)} /></Field>
      </div>
      <div className="actions">
        {id && <button className="btn ghost danger" onClick={remove}>Apagar</button>}
        <button className="btn ghost grow" onClick={saveInfo}>{id ? 'Salvar dados' : 'Criar e lançar aporte'}</button>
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
                  <button className="icon-btn" aria-label="Apagar lançamento" onClick={() => confirm('Apagar este lançamento do histórico?') && write('entries', (t) => t.delete().eq('id', e.id))}><Trash2 size={16} /></button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Sheet>
  )
}
