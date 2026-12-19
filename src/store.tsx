import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { Account, Category, Debt, Goal, InvEntry, Investment, Tx } from './rules'

const TABLES = { accounts: 'fin_accounts', categories: 'fin_categories', debts: 'fin_debts', txs: 'fin_transactions', goals: 'fin_goals', investments: 'fin_investments', entries: 'fin_investment_entries' } as const
export type Key = keyof typeof TABLES
export interface Data { accounts: Account[]; categories: Category[]; debts: Debt[]; txs: Tx[]; goals: Goal[]; investments: Investment[]; entries: InvEntry[] }
const EMPTY: Data = { accounts: [], categories: [], debts: [], txs: [], goals: [], investments: [], entries: [] }
const KEYS = Object.keys(TABLES) as Key[]

type Table = ReturnType<typeof supabase.from>
type Result = PromiseLike<{ error: { message: string } | null }>
type Row = { id: string }

interface Store {
  data: Data
  loading: boolean
  /**
   * Grava no banco e atualiza só o que mudou na tela (sem baixar a tabela de novo).
   * `optimistic` muda a tela na hora, antes da resposta; se o banco recusar, volta ao que estava.
   */
  write: (key: Key, build: (t: Table) => Result, alsoReload?: Key[], optimistic?: (rows: Data[Key]) => Data[Key]) => Promise<boolean>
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

// Última cópia dos dados no aparelho: o app abre na hora e atualiza em segundo plano.
const cacheKey = (userId: string) => `fin-cache-v1-${userId}`
export const clearCache = () => { try { Object.keys(localStorage).filter((k) => k.startsWith('fin-cache')).forEach((k) => localStorage.removeItem(k)) } catch { /* sem armazenamento */ } }
function readCache(userId: string): Data | null {
  try { const raw = localStorage.getItem(cacheKey(userId)); return raw ? { ...EMPTY, ...JSON.parse(raw) } : null } catch { return null }
}

// O aviso tem estado próprio: aparecer e sumir não redesenha as telas.
let showToast: (msg: string) => void = () => {}
function Toast() {
  const [msg, setMsg] = useState('')
  const timer = useRef(0)
  useEffect(() => {
    showToast = (m) => { setMsg(m); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setMsg(''), 3000) }
    return () => { showToast = () => {} }
  }, [])
  return msg ? <div className="toast" role="status">{msg}</div> : null
}

export function StoreProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const cached = useMemo(() => readCache(userId), [userId])
  const [data, setData] = useState<Data>(cached ?? EMPTY)
  const [loading, setLoading] = useState(!cached)
  const [synced, setSynced] = useState(false)
  const [txDraft, setTxDraft] = useState<Partial<Tx> | null>(null)
  const [importing, setImporting] = useState(false)
  const seeded = useRef(false)
  const notify = useCallback((msg: string) => showToast(msg), [])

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
      setSynced(true)
    })()
  }, [reload])

  // Voltou para o app depois de um tempo: busca de novo (lançou em outro aparelho, ou os dados foram carregados por fora).
  useEffect(() => {
    let last = Date.now()
    const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - last > 30000) { last = Date.now(); reload(KEYS) } }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [reload])

  // Guarda a cópia local um instante depois de cada mudança.
  useEffect(() => {
    if (!synced) return
    const t = window.setTimeout(() => { try { localStorage.setItem(cacheKey(userId), JSON.stringify(data)) } catch { /* cheio ou privado: segue sem cópia */ } }, 400)
    return () => window.clearTimeout(t)
  }, [data, synced, userId])

  // Primeira vez: cria categorias de partida (o usuário pode editar ou apagar). Só depois de ler o banco, nunca pela cópia local.
  useEffect(() => {
    if (!synced || seeded.current || data.categories.length) return
    seeded.current = true
    supabase.from(TABLES.categories).insert(DEFAULT_CATEGORIES.map(([kind, name, color]) => ({ kind, name, color }))).then(() => reload(['categories']))
  }, [synced, data.categories.length, reload])

  const write: Store['write'] = useCallback(async (key, build, alsoReload = [], optimistic) => {
    if (optimistic) setData((d) => ({ ...d, [key]: optimistic(d[key]) }))
    const query = build(supabase.from(TABLES[key])) as Result & { method?: string; select?: () => PromiseLike<{ data: Row[] | null; error: { message: string } | null }> }
    // shortcut: lê o método da consulta (campo interno do supabase-js); se um dia sumir, cai no recarregar a tabela.
    const method = query.method
    const { data: rows, error } = await (query.select ? query.select() : (query as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>))
    if (error) {
      notify(`Não salvou: ${error.message}`)
      if (optimistic) reload([key])
      return false
    }
    if (rows && (method === 'POST' || method === 'PATCH' || method === 'DELETE')) {
      const byId = new Map(rows.map((r) => [r.id, r]))
      setData((d) => {
        const list = d[key] as Row[]
        const next = method === 'POST' ? [...list.filter((r) => !byId.has(r.id)), ...rows]
          : method === 'DELETE' ? list.filter((r) => !byId.has(r.id))
          : list.map((r) => byId.get(r.id) ?? r)
        return { ...d, [key]: next }
      })
    } else reload([key])
    // Efeitos em outras tabelas (ex.: apagar categoria limpa a dos lançamentos) chegam em segundo plano.
    if (alsoReload.length) reload(alsoReload)
    return true
  }, [notify, reload])

  const refresh = useCallback(() => reload(KEYS), [reload])
  const openTx = useCallback((d: Partial<Tx> = {}) => setTxDraft(d), [])
  const closeTx = useCallback(() => setTxDraft(null), [])
  const value = useMemo(() => ({ data, loading, write, notify, refresh, txDraft, openTx, closeTx, importing, setImporting }), [data, loading, write, notify, refresh, txDraft, openTx, closeTx, importing])

  return (
    <Ctx.Provider value={value}>
      {children}
      <Toast />
    </Ctx.Provider>
  )
}
