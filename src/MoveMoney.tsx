import { useState } from 'react'
import { useStore } from './store'
import { BankLogo, BANKS, Field, Money, MoneyInput, Seg, Sheet } from './ui'
import { accountBalance, brl, investmentStats, parseMoney, todayISO, type Account, type Goal, type Investment, type Tx } from './rules'

const PRODUCTS = {
  fixo: ['CDB', 'Tesouro Selic', 'Tesouro IPCA+', 'LCI', 'LCA', 'Poupança', 'Conta remunerada', 'Fundo DI'],
  variavel: ['Ações', 'FII', 'ETF', 'Fundo multimercado', 'Cripto'],
}

/** Contas de onde o dinheiro pode sair ou para onde pode voltar (sem cartão), maior saldo primeiro. */
export function cashAccounts(accounts: Account[], txs: Tx[]) {
  return accounts.filter((a) => a.type !== 'cartao' && !a.archived).map((a) => ({ a, bal: accountBalance(a, txs) })).sort((x, y) => y.bal - x.bal)
}

export function AccountSelect({ label, value, onChange, accounts, none }: { label: string; value: string; onChange: (v: string) => void; accounts: { a: Account; bal: number }[]; none: string }) {
  return (
    <Field label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {accounts.map(({ a, bal }) => <option key={a.id} value={a.id}>{a.name} · {brl(bal)}</option>)}
        <option value="">{none}</option>
      </select>
    </Field>
  )
}

export type InvDraft = { bank: string; institution: string; yield_type: 'fixo' | 'variavel'; type: string; rate: string; maturity_date: string; name: string }
export const invDraft = (i?: Partial<Investment>): InvDraft => ({
  bank: i?.bank ?? '', institution: i?.institution ?? '', yield_type: i?.yield_type ?? 'fixo', type: i?.type ?? '', rate: i?.rate ?? '', maturity_date: i?.maturity_date ?? '', name: i?.name ?? '',
})
export const autoName = (d: InvDraft) => [d.type, BANKS[d.bank]?.name ?? d.institution].filter(Boolean).join(' ') || 'Investimento'
export const invRow = (d: InvDraft) => ({
  name: d.name.trim() || autoName(d), bank: d.bank || null, institution: (BANKS[d.bank]?.name ?? d.institution.trim()) || null,
  yield_type: d.yield_type, type: d.type.trim() || null, rate: d.rate.trim() || null, maturity_date: d.maturity_date || null,
})

/** Onde o dinheiro fica: banco, renda fixa ou variável, produto, taxa e vencimento. */
export function InvFields({ d, set }: { d: InvDraft; set: (d: InvDraft) => void }) {
  const up = (p: Partial<InvDraft>) => set({ ...d, ...p })
  return (
    <>
      <div className="field"><span className="field-label">Banco ou corretora</span>
        <div className="bank-picker">
          {[...Object.entries(BANKS), ['', { name: 'Outro' }] as const].map(([id, b]) => (
            <button key={id || 'outro'} type="button" className={d.bank === id ? 'on' : ''} aria-pressed={d.bank === id} onClick={() => up({ bank: id })}>
              <BankLogo bank={id || null} name={b.name} size={32} />{b.name}
            </button>
          ))}
        </div>
      </div>
      {!d.bank && <Field label="Nome da instituição"><input value={d.institution} maxLength={60} placeholder="Ex.: Nubank, BTG, Rico" onChange={(e) => up({ institution: e.target.value })} /></Field>}
      <div className="field"><span className="field-label">Rendimento</span><Seg value={d.yield_type} onChange={(v) => up({ yield_type: v, type: '' })} options={[['fixo', 'Renda fixa'], ['variavel', 'Renda variável']]} /></div>
      <div className="field"><span className="field-label">Produto</span>
        <div className="chips pick">{PRODUCTS[d.yield_type].map((p) => <button key={p} type="button" className={d.type === p ? 'on' : ''} aria-pressed={d.type === p} onClick={() => up({ type: p })}>{p}</button>)}</div>
        <input value={d.type} maxLength={40} placeholder="Ou escreva outro" aria-label="Produto" onChange={(e) => up({ type: e.target.value })} />
      </div>
      <div className="row">
        <Field label={d.yield_type === 'fixo' ? 'Taxa (opcional)' : 'Ativo (opcional)'}><input value={d.rate} maxLength={40} placeholder={d.yield_type === 'fixo' ? 'Ex.: 102% do CDI' : 'Ex.: BOVA11'} onChange={(e) => up({ rate: e.target.value })} /></Field>
        <Field label="Vencimento ou carência (opcional)"><input type="date" value={d.maturity_date} onChange={(e) => up({ maturity_date: e.target.value })} /></Field>
      </div>
      <Field label="Nome"><input value={d.name} maxLength={80} placeholder={autoName(d)} onChange={(e) => up({ name: e.target.value })} /></Field>
    </>
  )
}

/**
 * Guardar (aporte) ou retirar (resgate) dinheiro de um investimento, opcionalmente dentro de uma meta.
 * O dinheiro sai de (ou volta para) uma conta como transferência ligada ao lançamento do investimento:
 * apagar o lançamento apaga a transferência e o saldo da conta volta.
 */
export function MoveMoney({ mode, goal, investment, onClose }: { mode: 'aporte' | 'resgate'; goal?: Goal; investment?: Investment; onClose: () => void }) {
  const { data, write, notify } = useStore()
  const today = todayISO()
  const valueOf = (i: Investment) => investmentStats(data.entries.filter((e) => e.investment_id === i.id)).value
  const live = data.investments.filter((i) => !i.archived)
  const linked = investment ? [investment] : live.filter((i) => goal && i.goal_id === goal.id)
  const loose = investment || mode === 'resgate' ? [] : live.filter((i) => !i.goal_id)
  const options = mode === 'resgate' ? linked.filter((i) => valueOf(i) > 0) : linked
  const [invId, setInvId] = useState(options[0]?.id ?? (mode === 'aporte' ? 'new' : ''))
  const [d, setD] = useState<InvDraft>(invDraft())
  const inv = data.investments.find((i) => i.id === invId)
  const accounts = cashAccounts(data.accounts, data.txs)
  const pickAccount = (i?: Investment) => (mode === 'resgate' && i?.bank ? accounts.find((x) => x.a.bank === i.bank) : undefined)?.a.id ?? accounts[0]?.a.id ?? ''
  const [account, setAccount] = useState(pickAccount(inv))
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [busy, setBusy] = useState(false)
  const v = parseMoney(amount)
  const available = inv ? valueOf(inv) : 0
  const accBal = accounts.find((x) => x.a.id === account)?.bal ?? 0

  async function save() {
    if (v <= 0) return notify('Informe o valor.')
    if (!invId) return notify('Escolha o investimento.')
    if (mode === 'resgate' && v > available + 0.005) return notify(`Esse investimento tem ${brl(available)}.`)
    setBusy(true)
    let id = invId, name = inv?.name ?? ''
    if (invId === 'new') {
      id = crypto.randomUUID(); const row = invRow(d); name = row.name
      if (!(await write('investments', (t) => t.insert({ id, ...row, goal_id: goal?.id ?? null })))) return setBusy(false)
    } else if (goal && !inv?.goal_id) await write('investments', (t) => t.update({ goal_id: goal.id }).eq('id', id))
    const entry = crypto.randomUUID()
    if (!(await write('entries', (t) => t.insert({ id: entry, investment_id: id, kind: mode, amount: v, entry_date: date })))) return setBusy(false)
    if (account) {
      const label = `${mode === 'aporte' ? 'Aporte' : 'Resgate'} · ${name}${goal ? ` (${goal.name})` : ''}`
      const ok = await write('txs', (t) => t.insert({ kind: 'transferencia', description: label.slice(0, 120), amount: v, due_date: date, paid_date: date, entry_id: entry,
        account_id: mode === 'aporte' ? account : null, to_account_id: mode === 'resgate' ? account : null }))
      // Sem a transferência o dinheiro "apareceria" no investimento sem sair da conta: desfaz o lançamento.
      if (!ok) { await write('entries', (t) => t.delete().eq('id', entry)); return setBusy(false) }
    }
    setBusy(false)
    notify(mode === 'aporte' ? `${brl(v)} guardados em ${name}.` : `${brl(v)} retirados de ${name}.`)
    onClose()
  }

  const title = mode === 'aporte' ? (goal ? `Guardar · ${goal.name}` : investment ? `Aportar · ${investment.name}` : 'Novo investimento') : (goal ? `Retirar · ${goal.name}` : `Resgatar · ${investment?.name}`)
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="row">
        <Field label="Valor"><MoneyInput value={amount} onChange={setAmount} label="Valor" /></Field>
        <Field label="Data"><input type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Field>
      </div>
      {mode === 'aporte'
        ? <AccountSelect label="Sai de qual conta" value={account} onChange={setAccount} accounts={accounts} none="Nenhuma conta (já estava guardado)" />
        : <AccountSelect label="Volta para qual conta" value={account} onChange={setAccount} accounts={accounts} none="Nenhuma conta do app" />}
      {mode === 'aporte' && account && v > accBal && <p className="note warn">A conta fica negativa: o saldo dela é {brl(accBal)}.</p>}

      {!investment && (
        <Field label={mode === 'aporte' ? 'Vai para' : 'Sai de'}>
          <select value={invId} onChange={(e) => { setInvId(e.target.value); if (mode === 'resgate') setAccount(pickAccount(data.investments.find((i) => i.id === e.target.value))) }}>
            {options.map((i) => <option key={i.id} value={i.id}>{i.name} · {brl(valueOf(i))}</option>)}
            {loose.length > 0 && <optgroup label="Outros investimentos (sem meta)">{loose.map((i) => <option key={i.id} value={i.id}>{i.name} · {brl(valueOf(i))}</option>)}</optgroup>}
            {mode === 'aporte' && <option value="new">+ Novo investimento</option>}
            {!options.length && mode === 'resgate' && <option value="">Nada guardado nesta meta</option>}
          </select>
        </Field>
      )}
      {invId === 'new' && <section className="card inset"><InvFields d={d} set={setD} /></section>}
      {mode === 'resgate' && inv && <p className="note">Disponível em {inv.name}: <Money value={available} /></p>}

      <div className="actions"><button className="btn primary grow" disabled={busy} onClick={save}>{busy ? 'Salvando...' : mode === 'aporte' ? 'Guardar' : 'Retirar'}</button></div>
    </Sheet>
  )
}
