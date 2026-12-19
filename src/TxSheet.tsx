import { useState } from 'react'
import { Trash2, Upload } from 'lucide-react'
import { useStore } from './store'
import { Field, MoneyInput, Seg, Sheet } from './ui'
import { brl, FREQ_LABEL, parseMoney, plain, planSeries, todayISO, type Frequency, type Kind, type Tx } from './rules'

type Tipo = 'variavel' | 'recorrente' | 'parcelada'

export function TxSheet({ draft }: { draft: Partial<Tx> }) {
  const { data, write, closeTx, notify, setImporting } = useStore()
  const editing = Boolean(draft.id)
  const inSeries = editing && Boolean(draft.series_id)
  const today = todayISO()

  const [kind, setKind] = useState<Kind>(draft.kind ?? 'despesa')
  const [amount, setAmount] = useState(draft.amount ? plain(draft.amount) : '')
  const [description, setDescription] = useState(draft.description ?? '')
  const [date, setDate] = useState(draft.due_date ?? today)
  const [categoryId, setCategoryId] = useState(draft.category_id ?? '')
  const [accountId, setAccountId] = useState(draft.account_id ?? '')
  const [tipo, setTipo] = useState<Tipo>('variavel')
  const [count, setCount] = useState('12')
  const [valueIsTotal, setValueIsTotal] = useState(true)
  const [frequency, setFrequency] = useState<Frequency>('mensal')
  const [paid, setPaid] = useState(editing ? Boolean(draft.paid_date) : true)
  const [source, setSource] = useState(draft.source ?? '')
  const [notes, setNotes] = useState(draft.notes ?? '')
  const [scope, setScope] = useState<'one' | 'next'>('one')
  const [busy, setBusy] = useState(false)

  const categories = data.categories.filter((c) => c.kind === kind)
  const accounts = data.accounts.filter((a) => !a.archived || a.id === accountId)
  const account = data.accounts.find((a) => a.id === accountId)
  const value = parseMoney(amount)
  const plan = planSeries({ tipo, value, valueIsTotal, count: Number(count), first: date, frequency })
  const paidWord = kind === 'receita' ? 'recebida' : 'paga'

  async function save() {
    if (value <= 0) return notify('Informe um valor maior que zero.')
    const category = data.categories.find((c) => c.id === categoryId)
    const base = {
      kind, description: description.trim() || category?.name || (kind === 'receita' ? 'Receita' : 'Despesa'),
      category_id: categoryId || null, account_id: accountId || null, source: source.trim() || null, notes: notes.trim() || null,
    }
    setBusy(true)
    let ok: boolean
    if (editing) {
      // Só o que está em aberto muda junto; o que já foi pago fica como está.
      if (inSeries && scope === 'next') {
        await write('txs', (t) => t.update({ ...base, amount: value }).eq('series_id', draft.series_id!).gt('installment_no', draft.installment_no!).is('paid_date', null))
      }
      ok = await write('txs', (t) => t.update({ ...base, amount: value, due_date: date, paid_date: paid ? draft.paid_date ?? (date <= today ? date : today) : null }).eq('id', draft.id!))
    } else {
      const series_id = plan.length > 1 ? crypto.randomUUID() : null
      const rows = plan.map((p) => ({
        ...base, amount: p.value, due_date: p.due, paid_date: paid && p.no === 1 ? (p.due <= today ? p.due : today) : null,
        nature: tipo === 'recorrente' ? 'recorrente' : 'variavel', modality: tipo === 'variavel' ? 'unica' : tipo,
        series_id, installment_no: p.no, installment_total: p.total, debt_id: draft.debt_id ?? null,
      }))
      ok = await write('txs', (t) => t.insert(rows))
    }
    setBusy(false)
    if (ok) { notify(editing ? 'Lançamento atualizado.' : plan.length > 1 ? `${plan.length} lançamentos criados.` : 'Lançamento salvo.'); closeTx() }
  }

  async function remove() {
    const all = inSeries && scope === 'next'
    if (!confirm(all ? 'Apagar este lançamento e os próximos em aberto da série?' : 'Apagar este lançamento?')) return
    setBusy(true)
    if (all) await write('txs', (t) => t.delete().eq('series_id', draft.series_id!).gt('installment_no', draft.installment_no!).is('paid_date', null))
    const ok = await write('txs', (t) => t.delete().eq('id', draft.id!))
    setBusy(false)
    if (ok) { notify('Lançamento apagado.'); closeTx() }
  }

  return (
    <Sheet title={editing ? 'Editar lançamento' : 'Novo lançamento'} onClose={closeTx}>
      <Seg value={kind} onChange={(k) => { setKind(k); setCategoryId('') }} options={[['despesa', 'Despesa'], ['receita', 'Receita']]} tone={(k) => (k === 'despesa' ? 'neg' : 'pos')} />
      <MoneyInput big autoFocus={!editing} value={amount} onChange={setAmount} />
      {!editing && !draft.debt_id && <button className="link" onClick={() => { closeTx(); setImporting(true) }}><Upload size={15} />Importar extrato, fatura ou print</button>}

      {!editing && (
        <Seg value={tipo} onChange={(t) => { setTipo(t); setPaid(t === 'variavel') }} options={[['variavel', 'Variável'], ['recorrente', 'Recorrente'], ['parcelada', 'Parcelada']]} />
      )}
      {!editing && tipo === 'parcelada' && (
        <div className="row">
          <Field label="Parcelas"><input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="O valor acima é"><select value={valueIsTotal ? 't' : 'p'} onChange={(e) => setValueIsTotal(e.target.value === 't')}><option value="t">o total da compra</option><option value="p">o valor de cada parcela</option></select></Field>
        </div>
      )}
      {!editing && tipo === 'recorrente' && (
        <div className="row">
          <Field label="Frequência"><select value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>{Object.entries(FREQ_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Repetir quantas vezes"><input inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))} /></Field>
        </div>
      )}
      {!editing && plan.length > 1 && value > 0 && (
        <p className="note">{plan.length}x de {brl(plan[0].value)}{plan[plan.length - 1].value !== plan[0].value ? ` (a última de ${brl(plan[plan.length - 1].value)})` : ''}, até {plan[plan.length - 1].due.split('-').reverse().join('/')}.</p>
      )}

      <Field label="Descrição"><input value={description} maxLength={160} placeholder={kind === 'receita' ? 'Ex.: Atendimentos NEXUS' : 'Ex.: Mercado'} onChange={(e) => setDescription(e.target.value)} /></Field>
      <div className="row">
        <Field label={tipo === 'variavel' || editing ? 'Data' : '1º vencimento'}><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        <Field label="Categoria"><select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}><option value="">Sem categoria</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      </div>
      <div className="row">
        <Field label={kind === 'receita' ? 'Entra em' : 'Sai de'} hint={account?.type === 'cartao' && account.due_day ? `Fatura vence dia ${account.due_day}. Use a data da fatura.` : undefined}>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Sem conta</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        </Field>
        <Field label={kind === 'receita' ? 'Fonte (quem paga)' : 'Para quem'}><input value={source} maxLength={80} onChange={(e) => setSource(e.target.value)} list="sources" /></Field>
      </div>
      <datalist id="sources">{[...new Set(data.txs.map((t) => t.source).filter(Boolean))].map((s) => <option key={s} value={s!} />)}</datalist>

      <label className="check"><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} /><span>Já {paidWord}{!editing && plan.length > 1 ? ' (a primeira)' : ''}</span><small>{paid ? 'Entra no saldo.' : 'Fica como previsão.'}</small></label>
      <Field label="Observações"><textarea rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} /></Field>

      {inSeries && (
        <Field label={`Faz parte de uma série (${draft.installment_no}/${draft.installment_total}). Aplicar em`}>
          <Seg value={scope} onChange={setScope} options={[['one', 'Só esta'], ['next', 'Esta e as próximas em aberto']]} />
        </Field>
      )}

      <div className="actions">
        {editing && <button className="btn ghost danger" disabled={busy} onClick={remove}><Trash2 size={18} />Apagar</button>}
        <button className="btn primary grow" disabled={busy} onClick={save}>{busy ? 'Salvando...' : 'Salvar'}</button>
      </div>
    </Sheet>
  )
}
