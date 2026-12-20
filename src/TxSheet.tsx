import { useState } from 'react'
import { Trash2, Upload } from 'lucide-react'
import { useStore } from './store'
import { Field, MoneyInput, Seg, Sheet } from './ui'
import { breaksInvestment, brl, FREQ_LABEL, isoBR, parseMoney, plain, planSeries, todayISO, type Frequency, type Tx } from './rules'

type Tipo = 'variavel' | 'recorrente' | 'parcelada'
const KINDS: [Tx['kind'], string][] = [['despesa', 'Despesa'], ['receita', 'Receita'], ['transferencia', 'Transferência']]
const tone = (k: Tx['kind']) => (k === 'despesa' ? 'neg' : k === 'receita' ? 'pos' : '')


export function TxSheet({ draft }: { draft: Partial<Tx> }) {
  const { data, write, closeTx, notify, setImporting } = useStore()
  const editing = Boolean(draft.id)
  const inSeries = editing && Boolean(draft.series_id)
  const today = todayISO()

  const [kind, setKind] = useState<Tx['kind']>(draft.kind ?? 'despesa')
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

  // Aporte/resgate: a transferência nasce do investimento. Editar aqui deixaria os dois diferentes; só dá para desfazer.
  if (draft.entry_id) return (
    <Sheet title="Movimentação de investimento" onClose={closeTx}>
      <p><b>{draft.description}</b></p>
      <p className="note">{brl(draft.amount ?? 0)} em {isoBR(draft.due_date ?? '')} · {data.accounts.find((a) => a.id === (draft.account_id ?? draft.to_account_id))?.name ?? 'sem conta'}</p>
      <p className="note">Para mudar o valor ou a conta, apague e lance de novo pela meta ou em Investimentos.</p>
      <div className="actions"><button className="btn ghost danger grow" disabled={busy} onClick={async () => { if (breaksInvestment(draft.entry_id!, data.entries)) return notify('Esse dinheiro já foi retirado em parte. Desfaça antes o resgate.'); if (confirm('Desfazer este aporte/resgate? Some do investimento e o saldo da conta volta.') && (await write('entries', (t) => t.delete().eq('id', draft.entry_id!), ['txs']))) closeTx() }}><Trash2 size={18} />Desfazer</button></div>
    </Sheet>
  )
  if (kind === 'transferencia') return <TransferForm draft={draft} amount={amount} setAmount={setAmount} onKind={editing ? undefined : setKind} />

  return (
    <Sheet title={editing ? 'Editar lançamento' : 'Novo lançamento'} onClose={closeTx}>
      {!editing && <Seg value={kind} onChange={(k) => { setKind(k); setCategoryId('') }} options={KINDS} tone={tone} />}
      {editing && <Seg value={kind} onChange={(k) => { setKind(k); setCategoryId('') }} options={KINDS.slice(0, 2)} tone={tone} />}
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

function TransferForm({ draft, amount, setAmount, onKind }: { draft: Partial<Tx>; amount: string; setAmount: (v: string) => void; onKind?: (k: Tx['kind']) => void }) {
  const { data, write, closeTx, notify } = useStore()
  const today = todayISO()
  const editing = Boolean(draft.id)
  const [from, setFrom] = useState(draft.account_id ?? '')
  const [to, setTo] = useState(draft.to_account_id ?? '')
  const [date, setDate] = useState(draft.due_date ?? today)
  const [description, setDescription] = useState(draft.description ?? '')
  const [busy, setBusy] = useState(false)
  const accounts = data.accounts.filter((a) => !a.archived || a.id === from || a.id === to)
  const name = (id: string) => data.accounts.find((a) => a.id === id)?.name
  async function save() {
    const value = parseMoney(amount)
    if (value <= 0) return notify('Informe um valor maior que zero.')
    if (!from && !to) return notify('Escolha a conta de origem ou a de destino.')
    if (from === to) return notify('Origem e destino são a mesma conta.')
    const row = {
      kind: 'transferencia', amount: value, due_date: date, paid_date: date <= today ? date : null, account_id: from || null, to_account_id: to || null, category_id: null,
      description: description.trim() || `Transferência ${name(from) ?? 'de fora'} → ${name(to) ?? 'fora'}`,
    }
    setBusy(true)
    const ok = await write('txs', (t) => (editing ? t.update(row).eq('id', draft.id!) : t.insert(row)))
    setBusy(false)
    if (ok) { notify('Transferência salva.'); closeTx() }
  }
  async function remove() {
    if (!confirm('Apagar esta transferência?')) return
    if (await write('txs', (t) => t.delete().eq('id', draft.id!))) closeTx()
  }
  const options = (skip: string) => accounts.filter((a) => a.id !== skip).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)
  return (
    <Sheet title={editing ? 'Editar transferência' : 'Novo lançamento'} onClose={closeTx}>
      {onKind && <Seg value={'transferencia' as Tx['kind']} onChange={onKind} options={KINDS} tone={tone} />}
      <MoneyInput big autoFocus={!editing} value={amount} onChange={setAmount} />
      <div className="row">
        <Field label="Sai de"><select value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Fora do app</option>{options(to)}</select></Field>
        <Field label="Vai para" hint="Para pagar fatura, escolha o cartão."><select value={to} onChange={(e) => setTo(e.target.value)}><option value="">Fora do app</option>{options(from)}</select></Field>
      </div>
      <div className="row">
        <Field label="Data"><input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        <Field label="Descrição (opcional)"><input value={description} maxLength={160} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
      <p className="note">Transferência muda o saldo das contas, mas não entra em receitas nem despesas.</p>
      <div className="actions">
        {editing && <button className="btn ghost danger" disabled={busy} onClick={remove}><Trash2 size={18} />Apagar</button>}
        <button className="btn primary grow" disabled={busy} onClick={save}>{busy ? 'Salvando...' : 'Salvar'}</button>
      </div>
    </Sheet>
  )
}
