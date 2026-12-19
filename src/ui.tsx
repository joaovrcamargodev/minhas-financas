import { useEffect, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { brl, monthLabel, shiftMonth } from './rules'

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

export function Seg<T extends string>({ value, onChange, options, tone }: { value: T; onChange: (v: T) => void; options: [T, string][]; tone?: (v: T) => string }) {
  return (
    <div className="seg" role="tablist">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="tab" aria-selected={v === value} className={v === value ? `on ${tone?.(v) ?? ''}` : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  )
}

export function MonthNav({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div className="month-nav">
      <button className="icon-btn" onClick={() => onChange(shiftMonth(month, -1))} aria-label="Mês anterior"><ChevronLeft size={20} /></button>
      <strong>{monthLabel(month)}</strong>
      <button className="icon-btn" onClick={() => onChange(shiftMonth(month, 1))} aria-label="Próximo mês"><ChevronRight size={20} /></button>
    </div>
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
