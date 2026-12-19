import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { Account, Category, Debt, Goal, InvEntry, Investment, Tx } from './rules'

const TABLES = { accounts: 'fin_accounts', categories: 'fin_categories', debts: 'fin_debts', txs: 'fin_transactions', goals: 'fin_goals', investments: 'fin_investments', entries: 'fin_investment_entries' } as const
export type Key = keyof typeof TABLES
export interface Data { accounts: Account[]; categories: Category[]; debts: Debt[]; txs: Tx[]; goals: Goal[]; investments: Investment[]; entries: InvEntry[] }
const EMPTY: Data = { accounts: [], categories: [], debts: [], txs: [], goals: [], investments: [], entries: [] }
const KEYS = Object.keys(TABLES) as Key[]

type Table = ReturnType<typeof supabase.from>
type Result = PromiseLike<{ error: { message: string } | null }>

interface Store {
  data: Data
  loading: boolean
  /** Roda uma escrita na tabela e recarrega o que mudou. Devolve true se deu certo. */
  write: (key: Key, build: (t: Table) => Result, alsoReload?: Key[]) => Promise<boolean>
  notify: (msg: string) => void
  /** Busca tudo de novo no banco (ex.: lançou algo em outro aparelho). */
  refresh: () => Promise<void>
  txDraft: Partial<Tx> | null
  openTx: (draft?: Partial<Tx>) => void
  closeTx: () => void
  importing: boolean
  setImporting: (open: boolean) => void
}
const Ctx = createContext<Store>(null as unknown as Store)
export const useStore = () => useContext(Ctx)

// O PostgREST devolve no máximo 1000 linhas por chamada: busca em páginas.
async function fetchAll(table: string) {
  const rows: unknown[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').order('created_at').order('id').range(from, from + 999)
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

const DEFAULT_CATEGORIES: [Category['kind'], string, string][] = [
  ['despesa', 'Moradia', '#7aa7c7'], ['despesa', 'Alimentação', '#d9a05b'], ['despesa', 'Transporte', '#9b8fd1'], ['despesa', 'Saúde', '#d97f8e'],
  ['despesa', 'Lazer', '#c99ad6'], ['despesa', 'Assinaturas', '#6fb7b3'], ['despesa', 'Educação', '#cdbb6a'], ['despesa', 'Impostos e taxas', '#a3a89b'], ['despesa', 'Outros', '#8a9a91'],
  ['receita', 'Atendimentos', '#5fbf93'], ['receita', 'Pró-labore', '#7cc7a6'], ['receita', 'Rendimentos', '#a8cf8e'], ['receita', 'Outras receitas', '#8fb8a3'],
]

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(EMPTY)
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState('')
  const [txDraft, setTxDraft] = useState<Partial<Tx> | null>(null)
  const [importing, setImporting] = useState(false)
  const timer = useRef(0)
  const seeded = useRef(false)

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToast(''), 3500)
  }, [])

  const reload = useCallback(async (keys: Key[]) => {
    try {
      const loaded = await Promise.all(keys.map((k) => fetchAll(TABLES[k])))
      setData((d) => ({ ...d, ...Object.fromEntries(keys.map((k, i) => [k, loaded[i]])) }))
    } catch (e) {
      notify(`Não consegui carregar os dados: ${(e as Error).message}`)
    }
  }, [notify])

  useEffect(() => {
    (async () => {
      await reload(KEYS)
      setLoading(false)
    })()
  }, [reload])

  // Primeira vez: cria categorias de partida (o usuário pode editar ou apagar).
  useEffect(() => {
    if (loading || seeded.current || data.categories.length) return
    seeded.current = true
    supabase.from(TABLES.categories).insert(DEFAULT_CATEGORIES.map(([kind, name, color]) => ({ kind, name, color }))).then(() => reload(['categories']))
  }, [loading, data.categories.length, reload])

  const write: Store['write'] = useCallback(async (key, build, alsoReload = []) => {
    const { error } = await build(supabase.from(TABLES[key]))
    if (error) { notify(`Não salvou: ${error.message}`); return false }
    await reload([key, ...alsoReload])
    return true
  }, [notify, reload])

  return (
    <Ctx.Provider value={{ data, loading, write, notify, refresh: () => reload(KEYS), txDraft, openTx: (d = {}) => setTxDraft(d), closeTx: () => setTxDraft(null), importing, setImporting }}>
      {children}
      {toast && <div className="toast" role="status">{toast}</div>}
    </Ctx.Provider>
  )
}
