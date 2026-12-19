import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useStore } from '../store'
import { BankLogo, BANKS, catColor, Empty, Field, Money, MoneyInput, Seg, Sheet } from '../ui'
import { accountBalance, parseMoney, plain, type Account, type Category, type Kind } from '../rules'

const TYPE_LABEL: Record<Account['type'], string> = { corrente: 'Conta corrente', poupanca: 'Poupança', carteira: 'Dinheiro', cartao: 'Cartão de crédito', outro: 'Outro' }
const COLORS = ['#5fbf93', '#a8cf8e', '#6fb7b3', '#7aa7c7', '#9b8fd1', '#c99ad6', '#d97f8e', '#d9a05b', '#cdbb6a', '#8a9a91']

export function Accounts() {
  const { data, write, notify } = useStore()
  const [form, setForm] = useState<Partial<Account> | null>(null)
  return (
    <div className="page">
      <header className="page-head"><h1>Contas</h1><button className="btn primary" onClick={() => setForm({})}><Plus size={18} />Nova conta</button></header>
      {!data.accounts.length && <Empty title="Cadastre suas contas" hint="Banco, dinheiro e cartões. Cada lançamento pode dizer de onde o dinheiro saiu ou onde entrou." />}
      <ul className="list card">
        {data.accounts.map((a) => (
          <li key={a.id} onClick={() => setForm(a)} className={a.archived ? 'open' : ''}>
            <BankLogo bank={a.bank} name={a.name} size={36} />
            <div><b>{a.name}</b><small>{TYPE_LABEL[a.type]}{a.type === 'cartao' ? ' · fatura em aberto' : ''}{a.archived ? ' · arquivada' : ''}</small></div>
            <Money value={accountBalance(a, data.txs)} className={accountBalance(a, data.txs) < 0 ? 'neg' : ''} />
          </li>
        ))}
      </ul>
      {form && <AccountForm account={form} onClose={() => setForm(null)} write={write} notify={notify} />}
    </div>
  )
}

function AccountForm({ account, onClose, write, notify }: { account: Partial<Account>; onClose: () => void } & Pick<ReturnType<typeof useStore>, 'write' | 'notify'>) {
  const [name, setName] = useState(account.name ?? '')
  const [bank, setBank] = useState(account.bank ?? '')
  const [type, setType] = useState<Account['type']>(account.type ?? 'corrente')
  const [initial, setInitial] = useState(account.initial_balance ? plain(account.initial_balance) : '')
  const [due, setDue] = useState(account.due_day ? String(account.due_day) : '')
  const [archived, setArchived] = useState(account.archived ?? false)
  async function save() {
    if (!name.trim()) return notify('Dê um nome à conta.')
    const day = Number(due)
    const row = { name: name.trim(), bank: bank || null, type, initial_balance: type === 'cartao' ? 0 : parseMoney(initial), due_day: type === 'cartao' && day >= 1 && day <= 31 ? day : null, archived }
    if (await write('accounts', (t) => (account.id ? t.update(row).eq('id', account.id) : t.insert(row)))) onClose()
  }
  async function remove() { if (confirm('Apagar a conta? Os lançamentos dela ficam sem conta.') && (await write('accounts', (t) => t.delete().eq('id', account.id!), ['txs']))) onClose() }
  return (
    <Sheet title={account.id ? 'Editar conta' : 'Nova conta'} onClose={onClose}>
      <div className="field"><span className="field-label">Banco</span>
        <div className="bank-picker">
          {[...Object.entries(BANKS), ['', { name: 'Outro' }] as const].map(([id, b]) => (
            <button key={id} type="button" className={bank === id ? 'on' : ''} aria-pressed={bank === id}
              onClick={() => { const prev = BANKS[bank]?.name; setBank(id); if (id && (!name.trim() || name === prev || name === `Cartão ${prev}`)) setName(type === 'cartao' ? `Cartão ${b.name}` : b.name) }}>
              <BankLogo bank={id || null} name={b.name} size={32} />{b.name}
            </button>
          ))}
        </div>
      </div>
      <Field label="Nome"><input value={name} maxLength={80} placeholder="Ex.: Itaú, Cartão Inter" onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Tipo"><select value={type} onChange={(e) => setType(e.target.value as Account['type'])}>{Object.entries(TYPE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      {type === 'cartao'
        ? <Field label="Dia de vencimento da fatura"><input inputMode="numeric" value={due} onChange={(e) => setDue(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Field>
        : <Field label="Saldo inicial" hint="Quanto tinha na conta antes do primeiro lançamento no app."><MoneyInput value={initial} onChange={setInitial} label="Saldo inicial" /></Field>}
      {account.id && <label className="check"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /><span>Arquivar</span><small>Some das listas de escolha.</small></label>}
      <div className="actions">
        {account.id && <button className="btn ghost danger" onClick={remove}>Apagar</button>}
        <button className="btn primary grow" onClick={save}>Salvar</button>
      </div>
    </Sheet>
  )
}

export function Categories() {
  const { data, write, notify } = useStore()
  const [kind, setKind] = useState<Kind>('despesa')
  const [form, setForm] = useState<Partial<Category> | null>(null)
  return (
    <div className="page">
      <header className="page-head"><h1>Categorias</h1><button className="btn primary" onClick={() => setForm({ kind })}><Plus size={18} />Nova</button></header>
      <Seg value={kind} onChange={setKind} options={[['despesa', 'Despesas'], ['receita', 'Receitas']]} />
      <ul className="list card">
        {data.categories.filter((c) => c.kind === kind).map((c) => (
          <li key={c.id} onClick={() => setForm(c)}><div><b><i className="dot" style={{ background: catColor(c.color) }} />{c.name}</b></div><small>{data.txs.filter((t) => t.category_id === c.id).length} lançamentos</small></li>
        ))}
      </ul>
      {form && <CategoryForm category={form} onClose={() => setForm(null)} write={write} notify={notify} />}
    </div>
  )
}

function CategoryForm({ category, onClose, write, notify }: { category: Partial<Category>; onClose: () => void } & Pick<ReturnType<typeof useStore>, 'write' | 'notify'>) {
  const [name, setName] = useState(category.name ?? '')
  const [color, setColor] = useState(category.color ?? COLORS[0])
  async function save() {
    if (!name.trim()) return notify('Dê um nome à categoria.')
    const row = { name: name.trim(), color, kind: category.kind }
    if (await write('categories', (t) => (category.id ? t.update(row).eq('id', category.id) : t.insert(row)))) onClose()
  }
  async function remove() { if (confirm('Apagar a categoria? Os lançamentos dela ficam sem categoria.') && (await write('categories', (t) => t.delete().eq('id', category.id!), ['txs']))) onClose() }
  return (
    <Sheet title={category.id ? 'Editar categoria' : `Nova categoria de ${category.kind}`} onClose={onClose}>
      <Field label="Nome"><input value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} /></Field>
      <div className="field"><span className="field-label">Cor</span><div className="swatches">{COLORS.map((c) => <button key={c} type="button" aria-label={`Cor ${c}`} className={c === color ? 'on' : ''} style={{ background: catColor(c) }} onClick={() => setColor(c)} />)}</div></div>
      <div className="actions">
        {category.id && <button className="btn ghost danger" onClick={remove}>Apagar</button>}
        <button className="btn primary grow" onClick={save}>Salvar</button>
      </div>
    </Sheet>
  )
}
