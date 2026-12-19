import { useEffect, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { ArrowLeftRight, ChevronRight, CreditCard, Home, Landmark, LogOut, Menu, Plus, Tags, Target, TrendingUp, Wallet } from 'lucide-react'
import { supabase } from './supabase'
import { clearCache, StoreProvider, useStore } from './store'
import { Seg } from './ui'
import { TxSheet } from './TxSheet'
import { ImportSheet } from './ImportSheet'
import { Dashboard } from './pages/Dashboard'
import { Transactions } from './pages/Transactions'
import { Debts, Goals, Installments } from './pages/Planning'
import { Investments } from './pages/Investments'
import { Accounts, Categories } from './pages/Settings'

const NAV = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'lancamentos', label: 'Lançamentos', icon: ArrowLeftRight },
  { id: 'parcelas', label: 'Parcelas', icon: CreditCard },
  { id: 'dividas', label: 'Dívidas', icon: Landmark },
  { id: 'metas', label: 'Metas', icon: Target },
  { id: 'investimentos', label: 'Investimentos', icon: TrendingUp },
  { id: 'contas', label: 'Contas e cartões', icon: Wallet },
  { id: 'categorias', label: 'Categorias', icon: Tags },
] as const
type Theme = 'dark' | 'light'
function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
  const apply = (t: Theme) => {
    if (t === 'light') document.documentElement.dataset.theme = 'light'
    else delete document.documentElement.dataset.theme
    document.querySelector<HTMLMetaElement>('meta[name=theme-color]')?.setAttribute('content', t === 'light' ? '#f2f4f3' : '#0f1312')
    try { localStorage.setItem('theme', t) } catch { /* navegação privada: vale só nesta sessão */ }
    setTheme(t)
  }
  return [theme, apply]
}
const THEMES: [Theme, string][] = [['dark', 'Escuro'], ['light', 'Claro']]

const pageFromHash = () => { const p = location.hash.replace('#/', ''); return NAV.some((n) => n.id === p) || p === 'mais' || p === 'cartoes' ? p : 'inicio' }

export function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [recovery, setRecovery] = useState(false)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((event, s) => { setSession(s); if (event === 'PASSWORD_RECOVERY') setRecovery(true) })
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return <div className="splash" />
  if (recovery) return <NewPassword onDone={() => setRecovery(false)} />
  if (!session) return <Login />
  return <StoreProvider key={session.user.id} userId={session.user.id}><Shell email={session.user.email ?? ''} /></StoreProvider>
}

function Shell({ email }: { email: string }) {
  const { loading, txDraft, openTx, importing } = useStore()
  const [page, setPage] = useState(pageFromHash)
  const [theme, setTheme] = useTheme()
  useEffect(() => { const on = () => setPage(pageFromHash()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on) }, [])
  const go = (p: string) => { location.hash = `#/${p}`; scrollTo(0, 0) }
  const logout = () => { if (confirm('Sair da conta neste aparelho?')) { clearCache(); supabase.auth.signOut() } }
  const tab = (id: string, label: string, Icon: typeof Home) => (
    <button key={id} className={page === id ? 'on' : ''} aria-current={page === id ? 'page' : undefined} onClick={() => go(id)}><Icon size={22} /><span>{label}</span></button>
  )

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><i /><b>Minhas Finanças</b></div>
        <button className="btn primary" onClick={() => openTx()}><Plus size={18} />Novo lançamento</button>
        <nav>{NAV.map((n) => tab(n.id, n.label, n.icon))}</nav>
        <div className="sidebar-foot">
          <Seg value={theme} onChange={setTheme} options={THEMES} />
          <button className="logout" onClick={logout}><LogOut size={18} /><span>{email}</span></button>
        </div>
      </aside>

      <main>
        {loading ? <div className="page"><div className="skeleton hero" /><div className="skeleton" /><div className="skeleton" /></div>
          : page === 'inicio' ? <Dashboard go={go} />
          : page === 'lancamentos' ? <Transactions />
          : page === 'parcelas' ? <Installments />
          : page === 'dividas' ? <Debts />
          : page === 'metas' ? <Goals />
          : page === 'investimentos' ? <Investments />
          : page === 'contas' || page === 'cartoes' ? <Accounts key={page} initialTab={page === 'cartoes' ? 'cartoes' : 'contas'} />
          : page === 'categorias' ? <Categories />
          : (
            <div className="page">
              <header className="page-head"><h1>Mais</h1></header>
              <ul className="list card">
                {NAV.slice(2).filter((n) => n.id !== 'investimentos').map((n) => <li key={n.id} onClick={() => go(n.id)}><n.icon size={20} /><div><b>{n.label}</b></div><ChevronRight size={18} /></li>)}
              </ul>
              <section className="card"><h3>Aparência</h3><Seg value={theme} onChange={setTheme} options={THEMES} /></section>
              <ul className="list card"><li onClick={logout}><LogOut size={20} /><div><b>Sair</b><small>{email}</small></div></li></ul>
            </div>
          )}
      </main>

      <nav className="tabbar">
        {tab('inicio', 'Início', Home)}
        {tab('lancamentos', 'Lançamentos', ArrowLeftRight)}
        <button className="fab" aria-label="Novo lançamento" onClick={() => openTx()}><Plus size={26} /></button>
        {tab('investimentos', 'Investir', TrendingUp)}
        {tab('mais', 'Mais', Menu)}
      </nav>

      {txDraft && <TxSheet key={txDraft.id ?? 'new'} draft={txDraft} />}
      {importing && <ImportSheet />}
    </div>
  )
}

const redirectTo = () => location.origin + location.pathname

function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg('')
    const { data, error } = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirectTo() } })
    setBusy(false)
    if (error) setMsg(error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : error.message)
    else if (mode === 'up' && !data.session) setMsg('Conta criada. Confirme pelo link que chegou no seu e-mail e depois entre.')
  }
  async function forgot() {
    if (!email) return setMsg('Digite seu e-mail acima e toque de novo em "Esqueci a senha".')
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() })
    setMsg(error ? error.message : 'Se o e-mail estiver cadastrado, o link para trocar a senha foi enviado.')
  }
  return (
    <form className="auth" onSubmit={submit}>
      <div className="brand big"><i /><b>Minhas Finanças</b></div>
      <p>{mode === 'in' ? 'Entre para ver suas finanças.' : 'Crie sua conta.'}</p>
      <input type="email" required autoComplete="email" placeholder="E-mail" aria-label="E-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="password" required minLength={8} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} placeholder="Senha" aria-label="Senha" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button className="btn primary" disabled={busy}>{busy ? 'Aguarde...' : mode === 'in' ? 'Entrar' : 'Criar conta'}</button>
      {msg && <p className="note" role="alert">{msg}</p>}
      <div className="auth-links">
        <button type="button" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setMsg('') }}>{mode === 'in' ? 'Criar conta' : 'Já tenho conta'}</button>
        {mode === 'in' && <button type="button" onClick={forgot}>Esqueci a senha</button>}
      </div>
    </form>
  )
}

function NewPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.updateUser({ password })
    if (error) setMsg(error.message); else onDone()
  }
  return (
    <form className="auth" onSubmit={submit}>
      <div className="brand big"><i /><b>Nova senha</b></div>
      <input type="password" required minLength={8} autoComplete="new-password" placeholder="Nova senha" aria-label="Nova senha" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button className="btn primary">Salvar senha</button>
      {msg && <p className="note" role="alert">{msg}</p>}
    </form>
  )
}
