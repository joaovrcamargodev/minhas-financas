import { useState } from 'react'
import { ChevronDown, Plus, Upload } from 'lucide-react'
import { useStore } from '../store'
import { BankLogo, BANKS, catColor, Empty, Field, Money, MoneyInput, Seg, Sheet } from '../ui'
import { accountBalance, brl, isoBR, parseMoney, plain, todayISO, type Account, type Category, type Kind, type Tx } from '../rules'

const TYPE_LABEL: Record<Account['type'], string> = { corrente: 'Conta corrente', poupanca: 'Poupança', carteira: 'Dinheiro', cartao: 'Cartão de crédito', outro: 'Outro' }
const CARD_LABEL = { debito: 'Cartão de débito', credito: 'Cartão de crédito', multi: 'Cartão múltiplo (débito e crédito)' }
type CardMode = '' | 'debito' | 'credito' | 'multi'
const COLORS = ['#5fbf93', '#a8cf8e', '#6fb7b3', '#7aa7c7', '#9b8fd1', '#c99ad6', '#d97f8e', '#d9a05b', '#cdbb6a', '#8a9a91']

export function Accounts() {
  const { data, write, notify, openTx, setImporting } = useStore()
  const today = todayISO()
  const [tab, setTab] = useState<'contas' | 'cartoes'>('contas')
  const [form, setForm] = useState<Partial<Account> | null>(null)
  const [openBill, setOpenBill] = useState('')
  const accounts = data.accounts.filter((a) => a.type !== 'cartao')
  const cards = data.accounts.filter((a) => a.type === 'cartao')

  const [payFrom, setPayFrom] = useState('')
  // Conta que paga por padrão: a do mesmo banco do cartão; sem ela, a primeira conta.
  const defaultPayer = (c: Account) => (accounts.find((a) => a.bank === c.bank && !a.archived) ?? accounts.find((a) => !a.archived))?.id ?? 'none'
  async function payBill(card: Account, items: Tx[], label: string, fromId: string) {
    const from = accounts.find((a) => a.id === fromId)
    if (!confirm(`Marcar a ${label} como paga${from ? `, saindo de ${from.name}` : ''}?`)) return
    const ids = items.map((t) => t.id)
    const total = Math.round(items.reduce((s, t) => s + t.amount, 0) * 100) / 100
    const ok = await write('txs', (q) => q.update({ paid_date: today }).in('id', ids), [], (rows) => (rows as Tx[]).map((r) => (ids.includes(r.id) ? { ...r, paid_date: today } : r)))
    // O dinheiro sai da conta como transferência para o cartão: baixa o saldo sem contar a despesa duas vezes.
    if (ok && from) await write('txs', (q) => q.insert({ kind: 'transferencia', description: `Pagamento da ${label} · ${card.name}`, amount: total, due_date: today, paid_date: today, account_id: from.id, to_account_id: card.id }))
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Contas e cartões</h1>
        <button className="btn primary" onClick={() => setForm(tab === 'cartoes' ? { type: 'cartao' } : {})}><Plus size={18} />{tab === 'cartoes' ? 'Novo cartão' : 'Nova conta'}</button>
      </header>
      <div className="tabs-left"><Seg value={tab} onChange={setTab} options={[['contas', `Contas (${accounts.length})`], ['cartoes', `Cartões (${cards.length})`]]} /></div>

      {tab === 'contas' && (
        <>
          {!accounts.length && <Empty title="Cadastre suas contas" hint="Banco e dinheiro. Cada lançamento pode dizer de onde o dinheiro saiu ou onde entrou." />}
          <ul className="list card">
            {accounts.map((a) => (
              <li key={a.id} onClick={() => setForm(a)} className={a.archived ? 'open' : ''}>
                <BankLogo bank={a.bank} name={a.name} size={36} />
                <div><b>{a.name}</b><small>{TYPE_LABEL[a.type]}{a.card_mode ? ` · ${CARD_LABEL[a.card_mode]}` : ''}{a.archived ? ' · arquivada' : ''}</small></div>
                <Money value={accountBalance(a, data.txs)} className={accountBalance(a, data.txs) < 0 ? 'neg' : ''} />
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === 'cartoes' && (
        <>
          {!cards.length && <Empty title="Nenhum cartão de crédito" hint="Cadastre o cartão para acompanhar as faturas. As compras importadas da fatura aparecem aqui." />}
          <div className="grid wide-cards">
            {cards.map((c) => {
              const open = data.txs.filter((t) => t.account_id === c.id && !t.paid_date && t.kind === 'despesa')
              const bills = [...new Set(open.map((t) => t.due_date))].sort()
              return (
                <section key={c.id} className="card static">
                  <div className="card-top" onClick={() => setForm(c)}>
                    <b className="with-logo"><BankLogo bank={c.bank} name={c.name} size={32} />{c.name}</b>
                    <Money value={-open.reduce((s, t) => s + t.amount, 0)} className={open.length ? 'neg' : ''} />
                  </div>
                  <small>{c.due_day ? `Vence todo dia ${c.due_day}` : 'Sem dia de vencimento'}{c.archived ? ' · arquivado' : ''}</small>
                  {!bills.length && <p className="note">Nenhuma fatura em aberto.</p>}
                  {bills.map((due) => {
                    const items = open.filter((t) => t.due_date === due)
                    const total = items.reduce((s, t) => s + t.amount, 0)
                    const key = `${c.id}|${due}`
                    const label = `fatura de ${isoBR(due)}`
                    return (
                      <div key={due} className="bill">
                        <button className="bill-head" aria-expanded={openBill === key} onClick={() => setOpenBill(openBill === key ? '' : key)}>
                          <div><b>Fatura de {isoBR(due)}</b><small className={due < today ? 'neg' : ''}>{due < today ? 'Vencida' : due === today ? 'Vence hoje' : 'Em aberto'} · {items.length} {items.length === 1 ? 'lançamento' : 'lançamentos'}</small></div>
                          <span className="num">{brl(total)}</span>
                          <ChevronDown size={18} className={openBill === key ? 'flip' : ''} />
                        </button>
                        {openBill === key && (
                          <>
                            <ul className="list compact">
                              {items.map((t) => <li key={t.id} onClick={() => openTx(t)}><div><b>{t.description}</b><small>{t.notes ?? ''}</small></div><span className="num">{brl(t.amount)}</span></li>)}
                            </ul>
                            <Field label="Pagar com">
                              <select value={payFrom || defaultPayer(c)} onChange={(e) => setPayFrom(e.target.value)}>
                                {accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                                <option value="none">Não descontar de nenhuma conta</option>
                              </select>
                            </Field>
                            <div className="actions"><button className="btn primary grow" onClick={() => payBill(c, items, label, payFrom || defaultPayer(c))}>Marcar fatura como paga</button></div>
                          </>
                        )}
                      </div>
                    )
                  })}
                  <div className="actions"><button className="btn ghost grow" onClick={() => setImporting(true)}><Upload size={16} />Importar fatura</button></div>
                </section>
              )
            })}
          </div>
        </>
      )}
      {form && <AccountForm account={form} onClose={() => setForm(null)} write={write} notify={notify} cards={cards} />}
    </div>
  )
}

function AccountForm({ account, onClose, write, notify, cards }: { account: Partial<Account>; onClose: () => void; cards: Account[] } & Pick<ReturnType<typeof useStore>, 'write' | 'notify'>) {
  const isCard = account.type === 'cartao'
  const [name, setName] = useState(account.name ?? '')
  const [bank, setBank] = useState(account.bank ?? '')
  const [type, setType] = useState<Account['type']>(account.type ?? 'corrente')
  const [initial, setInitial] = useState(account.initial_balance ? plain(account.initial_balance) : '')
  const [due, setDue] = useState(account.due_day ? String(account.due_day) : '')
  const [cardMode, setCardMode] = useState<CardMode>(account.card_mode ?? '')
  const [archived, setArchived] = useState(account.archived ?? false)
  const hasCredit = cardMode === 'credito' || cardMode === 'multi'
  // Crédito ou múltiplo: o cartão vira um item próprio na aba Cartões (um por banco), onde ficam as faturas.
  const linked = bank ? cards.find((c) => c.bank === bank) : cards.find((c) => c.name === `Cartão ${name.trim()}`)
  const day = Number(due)
  const validDay = day >= 1 && day <= 31 ? day : null
  async function save() {
    if (!name.trim()) return notify(isCard ? 'Dê um nome ao cartão.' : 'Dê um nome à conta.')
    const row: Record<string, unknown> = isCard
      ? { name: name.trim(), bank: bank || null, type, initial_balance: 0, due_day: validDay, archived }
      : { name: name.trim(), bank: bank || null, type, initial_balance: parseMoney(initial), due_day: null, card_mode: cardMode || null, archived }
    if (!(await write('accounts', (t) => (account.id ? t.update(row).eq('id', account.id) : t.insert(row))))) return
    if (!isCard && hasCredit && !linked) await write('accounts', (t) => t.insert({ name: `Cartão ${name.trim()}`, bank: bank || null, type: 'cartao', initial_balance: 0, due_day: validDay }))
    onClose()
  }
  async function remove() { if (confirm(`Apagar ${isCard ? 'o cartão' : 'a conta'}? Os lançamentos ficam sem conta.`) && (await write('accounts', (t) => t.delete().eq('id', account.id!), ['txs']))) onClose() }
  return (
    <Sheet title={isCard ? (account.id ? 'Editar cartão' : 'Novo cartão de crédito') : account.id ? 'Editar conta' : 'Nova conta'} onClose={onClose}>
      <div className="field"><span className="field-label">Banco</span>
        <div className="bank-picker">
          {[...Object.entries(BANKS), ['', { name: 'Outro' }] as const].map(([id, b]) => (
            <button key={id} type="button" className={bank === id ? 'on' : ''} aria-pressed={bank === id}
              onClick={() => { const prev = BANKS[bank]?.name; setBank(id); if (id && (!name.trim() || name === prev || name === `Cartão ${prev}`)) setName(isCard ? `Cartão ${b.name}` : b.name) }}>
              <BankLogo bank={id || null} name={b.name} size={32} />{b.name}
            </button>
          ))}
        </div>
      </div>
      <Field label="Nome"><input value={name} maxLength={80} placeholder={isCard ? 'Ex.: Cartão Inter' : 'Ex.: Itaú'} onChange={(e) => setName(e.target.value)} /></Field>
      {isCard ? (
        <Field label="Dia de vencimento da fatura"><input inputMode="numeric" value={due} onChange={(e) => setDue(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Field>
      ) : (
        <>
          <Field label="Tipo"><select value={type} onChange={(e) => setType(e.target.value as Account['type'])}>{Object.entries(TYPE_LABEL).filter(([v]) => v !== 'cartao').map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Saldo inicial" hint="Quanto tinha na conta antes do primeiro lançamento no app."><MoneyInput value={initial} onChange={setInitial} label="Saldo inicial" /></Field>
          <Field label="Essa conta tem cartão?"><Seg value={cardMode} onChange={setCardMode} options={[['', 'Não'], ['debito', 'Débito'], ['credito', 'Crédito'], ['multi', 'Múltiplo']]} /></Field>
          {hasCredit && (linked
            ? <p className="note">As faturas ficam em "{linked.name}", na aba Cartões.</p>
            : <Field label="Dia de vencimento da fatura" hint={`Ao salvar, "Cartão ${name.trim() || '...'}" é criado na aba Cartões para acompanhar as faturas.`}><input inputMode="numeric" value={due} onChange={(e) => setDue(e.target.value.replace(/\D/g, '').slice(0, 2))} /></Field>)}
          {cardMode === 'debito' && <p className="note">Compras no débito saem direto do saldo desta conta.</p>}
        </>
      )}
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
