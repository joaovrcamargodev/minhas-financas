import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, MoreVertical, Pencil, Trash2, X } from 'lucide-react'
import { brl, monthEnd, monthOf, periodLabel, preset, PRESETS, shiftPeriod, todayISO, type Period } from './rules'

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.classList.add('locked')
    return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('locked') }
  }, [onClose])
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <header className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function MoneyInput({ value, onChange, big, autoFocus, label = 'Valor' }: { value: string; onChange: (v: string) => void; big?: boolean; autoFocus?: boolean; label?: string }) {
  return (
    <div className={big ? 'money big' : 'money'}>
      <span>R$</span>
      <input inputMode="decimal" placeholder="0,00" aria-label={label} value={value} autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ''))} />
    </div>
  )
}

export function Seg<T extends string>({ value, onChange, options, tone, small }: { value: T; onChange: (v: T) => void; options: [T, string][]; tone?: (v: T) => string; small?: boolean }) {
  return (
    <div className={small ? 'seg small' : 'seg'} role="tablist">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} className={v === value ? `on ${tone?.(v) ?? ''}` : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  )
}

const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
const same = (a: Period, b: Period) => a.from === b.from && a.to === b.to

/** Filtro de período: setas andam no tamanho do período; tocar no nome abre atalhos, meses e datas livres. */
export function PeriodNav({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const today = todayISO()
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(Number(value.from.slice(0, 4)))
  const [from, setFrom] = useState(value.from)
  const [to, setTo] = useState(value.to)
  const pick = (p: Period) => { onChange(p); setOpen(false) }
  const show = () => { setYear(Number(value.from.slice(0, 4))); setFrom(value.from); setTo(value.to); setOpen(true) }
  return (
    <>
      <div className="month-nav">
        <button className="icon-btn" onClick={() => onChange(shiftPeriod(value, -1))} aria-label="Período anterior"><ChevronLeft size={20} /></button>
        <button className="period-label" onClick={show} aria-haspopup="dialog"><CalendarDays size={15} />{periodLabel(value, today)}</button>
        <button className="icon-btn" onClick={() => onChange(shiftPeriod(value, 1))} aria-label="Próximo período"><ChevronRight size={20} /></button>
      </div>
      {open && (
        <Sheet title="Período" onClose={() => setOpen(false)}>
          <div className="chip-grid">
            {PRESETS.map(([id, label]) => { const p = preset(id, today); return <button key={id} className={same(p, value) ? 'on' : ''} aria-pressed={same(p, value)} onClick={() => pick(p)}>{label}</button> })}
          </div>
          <div className="period-section">
            <div className="period-row"><span className="field-label">Meses</span>
              <div className="year-nav">
                <button className="icon-btn" aria-label="Ano anterior" onClick={() => setYear(year - 1)}><ChevronLeft size={18} /></button>
                <strong>{year}</strong>
                <button className="icon-btn" aria-label="Próximo ano" onClick={() => setYear(year + 1)}><ChevronRight size={18} /></button>
              </div>
            </div>
            <div className="month-grid">
              {MONTHS.map((m, i) => {
                const month = `${year}-${String(i + 1).padStart(2, '0')}`
                const p = { from: `${month}-01`, to: monthEnd(month) }
                return <button key={m} className={`${same(p, value) ? 'on' : ''}${month === monthOf(today) ? ' now' : ''}`} aria-pressed={same(p, value)} onClick={() => pick(p)}>{m}</button>
              })}
            </div>
          </div>
          <div className="period-section">
            <span className="field-label">Personalizado</span>
            <div className="row">
              <Field label="De"><input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
              <Field label="Até"><input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
            </div>
            <button className="btn primary" disabled={from > to} onClick={() => pick({ from, to })}>{from > to ? 'A data inicial é depois da final' : 'Aplicar período'}</button>
          </div>
          <button className="btn ghost" onClick={() => pick(preset('mes', today))}>Voltar para este mês</button>
        </Sheet>
      )}
    </>
  )
}

// ---------- Bancos ----------
export const BANKS: Record<string, { name: string; domain: string; color: string }> = {
  itau: { name: 'Itaú', domain: 'itau.com.br', color: '#ec7000' },
  inter: { name: 'Inter', domain: 'inter.co', color: '#ff7a00' },
  sicoob: { name: 'Sicoob', domain: 'sicoob.com.br', color: '#003641' },
  xp: { name: 'XP', domain: 'xpi.com.br', color: '#1a1a1a' },
  mercadopago: { name: 'Mercado Pago', domain: 'mercadopago.com.br', color: '#009ee3' },
}
/** Logo do banco (ícone do site oficial). Sem banco ou sem internet: iniciais da conta. */
export function BankLogo({ bank, name, size = 28 }: { bank?: string | null; name: string; size?: number }) {
  const [failed, setFailed] = useState(false)
  const b = bank ? BANKS[bank] : undefined
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
  return (
    <span className="bank-logo" style={{ width: size, height: size, background: b && !failed ? '#fff' : b?.color ?? 'var(--field)', color: b ? '#fff' : 'var(--muted)', fontSize: size * 0.38 }} aria-hidden="true">
      {b && !failed ? <img src={`https://www.google.com/s2/favicons?domain=${b.domain}&sz=64`} alt="" width={size - 6} height={size - 6} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : initials}
    </span>
  )
}

export function Progress({ value, tone = '' }: { value: number; tone?: string }) {
  return <div className="progress" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}><i className={tone} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{hint && <p>{hint}</p>}{action}</div>
}

export function Money({ value, signed, className = '' }: { value: number; signed?: boolean; className?: string }) {
  const tone = signed ? (value > 0 ? 'pos' : value < 0 ? 'neg' : '') : ''
  return <span className={`num ${tone} ${className}`}>{signed && value > 0 ? '+' : ''}{brl(value)}</span>
}

export function Donut({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0)
  const C = 2 * Math.PI * 42
  let offset = 0
  return (
    <div className="donut">
      <svg viewBox="0 0 100 100" role="img" aria-label="Despesas por categoria">
        <circle cx="50" cy="50" r="42" fill="none" style={{ stroke: 'var(--field)' }} strokeWidth="11" />
        {parts.map((p) => {
          const len = (p.value / total) * C
          const el = <circle key={p.label} cx="50" cy="50" r="42" fill="none" style={{ stroke: p.color }} strokeWidth="11" strokeDasharray={`${Math.max(0, len - 1.2)} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 50 50)" />
          offset += len
          return el
        })}
      </svg>
      <ul>
        {parts.map((p) => (
          <li key={p.label}><i style={{ background: p.color }} /><span>{p.label}</span><b className="num">{brl(p.value)}</b><em>{Math.round((p.value / total) * 100)}%</em></li>
        ))}
      </ul>
    </div>
  )
}

/** Cor de categoria ajustada ao tema (no claro escurece para manter contraste). */
export const catColor = (c?: string | null) => (c ? `color-mix(in srgb, ${c} var(--cat-mix), #000)` : 'var(--subtle)')

export const pct = (n: number | null) => (n === null ? '-' : `${n >= 0 ? '+' : ''}${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`)

/** Menu de três pontinhos com Editar e Apagar em cada item. */
export function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    // Captura: fecha mesmo quando o toque cai em outro item que para a propagação (outro menu, um card clicável).
    document.addEventListener('click', close, true)
    return () => document.removeEventListener('click', close, true)
  }, [open])
  const pick = (fn: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); setOpen(false); fn() }
  return (
    <span className="row-menu" ref={box} onClick={(e) => e.stopPropagation()}>
      <button className="icon-btn" aria-label="Opções" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><MoreVertical size={18} /></button>
      {open && <span className="menu" role="menu">
        <button role="menuitem" onClick={pick(onEdit)}><Pencil size={16} />Editar</button>
        <button role="menuitem" className="danger" onClick={pick(onDelete)}><Trash2 size={16} />Apagar</button>
      </span>}
    </span>
  )
}
