import { useState } from 'react'
import { ChevronDown, Plus, Upload } from 'lucide-react'
import { useStore } from '../store'
import { BankLogo, BANKS, catColor, Empty, Field, Money, MoneyInput, RowActions, Seg, Sheet } from '../ui'
import { accountBalance, addMonths, brl, isoBR, parseMoney, plain, shareNote, todayISO, type Account, type Category, type Kind, type Tx } from '../rules'

const TYPE_LABEL: Record<Account['type'], string> = { corrente: 'Conta corrente', poupanca: 'Poupança', carteira: 'Dinheiro', cartao: 'Cartão de crédito', outro: 'Outro' }
const CARD_LABEL = { debito: 'Cartão de débito', credito: 'Cartão de crédito', multi: 'Cartão múltiplo (débito e crédito)' }
type CardMode = '' | 'debito' | 'credito' | 'multi'
const COLORS = ['#5fbf93', '#a8cf8e', '#6fb7b3', '#7aa7c7', '#9b8fd1', '#c99ad6', '#d97f8e', '#d9a05b', '#cdbb6a', '#8a9a91']

export function Accounts({ initialTab = 'contas' }: { initialTab?: 'contas' | 'cartoes' }) {
  const { data, write, notify, openTx, setImporting } = useStore()
  const today = todayISO()
  const [tab, setTab] = useState<'contas' | 'cartoes'>(initialTab)
  const [form, setForm] = useState<Partial<Account> | null>(null)
  const [openBill, setOpenBill] = useState('')
  const accounts = data.accounts.filter((a) => a.type !== 'cartao')
  const cards = data.accounts.filter((a) => a.type === 'cartao')

  const [slide, setSlide] = useState(0)
  const [hint, setHint] = useState(() => !localStorage.getItem('cards-swiped'))
  // No celular os cartões viram um carrossel; o índice sai da posição da rolagem.
  const onSlide = (el: HTMLDivElement) => {
    const i = Math.round(el.scrollLeft / ((el.firstElementChild as HTMLElement | null)?.offsetWidth || 1))
    if (i !== slide) setSlide(i)
    if (i > 0 && hint) { setHint(false); localStorage.setItem('cards-swiped', '1') }
  }
  const goSlide = (i: number) => { const el = document.querySelector<HTMLElement>('.wide-cards'); const c = el?.children[i] as HTMLElement | undefined; if (el && c) el.scrollTo({ left: c.offsetLeft - el.offsetLeft, behavior: 'smooth' }) }
  const removeAccount = (a: Account) => confirm(`Apagar ${a.type === 'cartao' ? 'o cartão' : 'a conta'} ${a.name}? Os lançamentos ficam sem conta.`) && write('accounts', (t) => t.delete().eq('id', a.id), ['txs'])
  const [paying, setPaying] = useState<{ card: Account; due: string; items: Tx[] } | null>(null)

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
                <RowActions onEdit={() => setForm(a)} onDelete={() => removeAccount(a)} />
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === 'cartoes' && (
        <>
          {!cards.length && <Empty title="Nenhum cartão de crédito" hint="Cadastre o cartão para acompanhar as faturas. As compras importadas da fatura aparecem aqui." />}
          {cards.length > 1 && hint && <p className="swipe-hint">Arraste para o lado para ver os outros cartões →</p>}
          <div className="grid wide-cards" onScroll={(e) => onSlide(e.currentTarget)}>
            {cards.map((c) => {
              const open = data.txs.filter((t) => t.account_id === c.id && !t.paid_date && t.kind === 'despesa')
              const bills = [...new Set(open.map((t) => t.due_date))].sort()
              return (
                <section key={c.id} className="card static">
                  <div className="card-top" onClick={() => setForm(c)}>
                    <b className="with-logo"><BankLogo bank={c.bank} name={c.name} size={32} />{c.name}</b>
                    <Money value={-open.reduce((s, t) => s + t.amount, 0)} className={open.length ? 'neg' : ''} />
                  </div>
                  <div className="card-sub"><small>{c.due_day ? `Vence todo dia ${c.due_day}` : 'Sem dia de vencimento'}{c.archived ? ' · arquivado' : ''}</small><RowActions onEdit={() => setForm(c)} onDelete={() => removeAccount(c)} /></div>
                  {!bills.length && <p className="note">Nenhuma fatura em aberto.</p>}
                  {bills.length > 0 && <div className="bills">
                  {bills.map((due, i) => {
                    const items = open.filter((t) => t.due_date === due)
                    const total = items.reduce((s, t) => s + t.amount, 0)
                    const key = `${c.id}|${due}`
                    return (
                      <div key={due} className={i === 0 ? 'bill current' : 'bill'}>
                        <div className="bill-row">
                          <button className="bill-head" aria-expanded={openBill === key} onClick={() => setOpenBill(openBill === key ? '' : key)}>
                            <div><b>Fatura de {isoBR(due)}</b><small className={due < today ? 'neg' : ''}>{due < today ? 'Vencida' : due === today ? 'Vence hoje' : i === 0 ? 'Fatura atual' : 'Futura'} · {items.length} {items.length === 1 ? 'lançamento' : 'lançamentos'}</small></div>
                            <span className="num">{brl(total)}</span>
                            <ChevronDown size={18} className={openBill === key ? 'flip' : ''} />
                          </button>
                          {i === 0 && <button className="btn primary pay-btn" onClick={() => setPaying({ card: c, due, items })}>Pagar</button>}
                        </div>
                        {openBill === key && (
                          <ul className="list compact bill-items">
                            {items.map((t) => <li key={t.id} onClick={() => openTx(t)}><div><b>{t.description}</b><small>{[shareNote(t, data.categories), t.notes].filter(Boolean).join(' · ')}</small></div><span className="num">{brl(t.amount)}</span></li>)}
                          </ul>
                        )}
                      </div>
                    )
                  })}
                  </div>}
                  <div className="actions"><button className="btn ghost grow" onClick={() => setImporting(true)}><Upload size={16} />Importar fatura</button></div>
                </section>
              )
            })}
          </div>
          {cards.length > 1 && <div className="dots" role="tablist" aria-label="Cartões">
            {cards.map((c, i) => <button key={c.id} role="tab" aria-selected={i === slide} aria-label={c.name} className={i === slide ? 'on' : ''} onClick={() => goSlide(i)} />)}
          </div>}
        </>
      )}
      {paying && <PayBill {...paying} accounts={accounts} onClose={() => setPaying(null)} />}
      {form && <AccountForm account={form} onClose={() => setForm(null)} write={write} notify={notify} cards={cards} />}
    </div>
  )
}

export function PayBill({ card, due, items, accounts, onClose }: { card: Account; due: string; items: Tx[]; accounts: Account[]; onClose: () => void }) {
  const { write, notify } = useStore()
  const today = todayISO()
  const total = Math.round(items.reduce((s, t) => s + t.amount, 0) * 100) / 100
  const [amount, setAmount] = useState(plain(total))
  const [date, setDate] = useState(today)
  const [from, setFrom] = useState((accounts.find((a) => a.bank === card.bank && !a.archived) ?? accounts.find((a) => !a.archived))?.id ?? '')
  const [busy, setBusy] = useState(false)
  const paid = parseMoney(amount)
  const rest = Math.round((total - paid) * 100) / 100
  const nextDue = addMonths(due, 1)
  async function save() {
    if (paid <= 0) return notify('Informe quanto você pagou.')
    if (rest < 0) return notify(`O valor é maior que a fatura (${brl(total)}).`)
    setBusy(true)
    const ids = items.map((t) => t.id)
    // As compras desta fatura ficam quitadas; o dinheiro sai da conta como transferência; o que faltou segue em aberto no cartão.
    const ok = await write('txs', (q) => q.update({ paid_date: date }).in('id', ids))
    if (ok && from) await write('txs', (q) => q.insert({ kind: 'transferencia', description: `Pagamento da fatura de ${isoBR(due)} · ${card.name}`, amount: paid, due_date: date, paid_date: date, account_id: from, to_account_id: card.id }))
    if (ok && rest > 0) await write('txs', (q) => q.insert({ kind: 'despesa', description: `Saldo restante da fatura de ${isoBR(due)}`, amount: rest, due_date: nextDue, account_id: card.id, carryover: true, notes: `Fatura de ${brl(total)}, pago ${brl(paid)} em ${isoBR(date)}` }))
    setBusy(false)
    if (ok) { notify(rest > 0 ? `Pagamento registrado. ${brl(rest)} seguem em aberto.` : 'Fatura paga.'); onClose() }
  }
  return (
    <Sheet title={`Pagar fatura · ${card.name}`} onClose={onClose}>
      <p className="note">Fatura de {isoBR(due)} · {items.length} {items.length === 1 ? 'lançamento' : 'lançamentos'} · total {brl(total)}</p>
      <Field label="Quanto você pagou"><MoneyInput value={amount} onChange={setAmount} label="Quanto você pagou" /></Field>
      <div className="row">
        <Field label="Dia do pagamento"><input type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
        <Field label="Saiu de"><select value={from} onChange={(e) => setFrom(e.target.value)}>{accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}<option value="">Nenhuma conta</option></select></Field>
      </div>
      {rest > 0 && <p className="note warn">Ficam {brl(rest)} em aberto, na fatura de {isoBR(nextDue)}. Juros e encargos aparecem quando você importar a próxima fatura.</p>}
      <div className="actions"><button className="btn primary grow" disabled={busy} onClick={save}>{busy ? 'Salvando...' : rest > 0 ? 'Registrar pagamento parcial' : 'Confirmar pagamento'}</button></div>
    </Sheet>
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
          <li key={c.id} onClick={() => setForm(c)}><div><b><i className="dot" style={{ background: catColor(c.color) }} />{c.name}{(c.my_share ?? 100) < 100 && <em className="tag">{c.my_share ? `${c.my_share}% meu` : 'não conta'}</em>}</b></div><small>{data.txs.filter((t) => t.category_id === c.id).length} lançamentos</small>
            <RowActions onEdit={() => setForm(c)} onDelete={() => confirm('Apagar a categoria? Os lançamentos dela ficam sem categoria.') && write('categories', (t) => t.delete().eq('id', c.id), ['txs'])} /></li>
        ))}
      </ul>
      {form && <CategoryForm category={form} onClose={() => setForm(null)} write={write} notify={notify} />}
    </div>
  )
}

function CategoryForm({ category, onClose, write, notify }: { category: Partial<Category>; onClose: () => void } & Pick<ReturnType<typeof useStore>, 'write' | 'notify'>) {
  const [name, setName] = useState(category.name ?? '')
  const [color, setColor] = useState(category.color ?? COLORS[0])
  const [share, setShare] = useState(String(category.my_share ?? 100))
  async function save() {
    if (!name.trim()) return notify('Dê um nome à categoria.')
    const my_share = Number(share.replace(',', '.'))
    if (!share.trim() || !(my_share >= 0 && my_share <= 100)) return notify('Sua parte vai de 0 a 100%.')
    const row = { name: name.trim(), color, kind: category.kind, my_share }
    if (await write('categories', (t) => (category.id ? t.update(row).eq('id', category.id) : t.insert(row)))) onClose()
  }
  async function remove() { if (confirm('Apagar a categoria? Os lançamentos dela ficam sem categoria.') && (await write('categories', (t) => t.delete().eq('id', category.id!), ['txs']))) onClose() }
  return (
    <Sheet title={category.id ? 'Editar categoria' : `Nova categoria de ${category.kind}`} onClose={onClose}>
      <Field label="Nome"><input value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Minha parte (%)" hint="Deixe 100 se for só seu. Numa conta dividida, os totais contam só a sua parte; a fatura e o saldo usam o valor cheio."><input inputMode="decimal" value={share} maxLength={6} onChange={(e) => setShare(e.target.value)} /></Field>
      <div className="field"><span className="field-label">Cor</span><div className="swatches">{COLORS.map((c) => <button key={c} type="button" aria-label={`Cor ${c}`} className={c === color ? 'on' : ''} style={{ background: catColor(c) }} onClick={() => setColor(c)} />)}</div></div>
      <div className="actions">
        {category.id && <button className="btn ghost danger" onClick={remove}>Apagar</button>}
        <button className="btn primary grow" onClick={save}>Salvar</button>
      </div>
    </Sheet>
  )
}
