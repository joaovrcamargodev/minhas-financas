import { useState } from 'react'
import { FileUp } from 'lucide-react'
import { useStore } from './store'
import { Field, Seg, Sheet } from './ui'
import { brl, dayMonth, isoBR, todayISO, type Account } from './rules'
import { guessCategory, isDuplicate, parseCSV, tableToItems, textToItems, type Cell, type ImportItem } from './importer'

type Mode = 'extrato' | 'cartao'
type Row = ImportItem & { selected: boolean; duplicate: boolean; category_id: string }

/** Print de app em tema escuro: o OCR lê melhor preto no branco, então inverte quando a imagem é escura. */
async function prepareImage(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width; canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0)
  const sample = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  let light = 0
  for (let i = 0; i < sample.length; i += 4 * 97) light += sample[i] * 0.3 + sample[i + 1] * 0.59 + sample[i + 2] * 0.11
  const dark = light / (sample.length / (4 * 97)) < 110
  ctx.filter = dark ? 'grayscale(1) invert(1) contrast(1.3)' : 'grayscale(1) contrast(1.2)'
  ctx.drawImage(bitmap, 0, 0)
  return canvas
}

function nextDue(account: Account | undefined, today: string): string {
  if (!account?.due_day) return today
  const [y, m, d] = today.split('-').map(Number)
  const date = new Date(y, m - 1 + (d > account.due_day ? 1 : 0), 1, 12)
  date.setDate(Math.min(account.due_day, new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()))
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function ImportSheet() {
  const { data, write, notify, setImporting } = useStore()
  const today = todayISO()
  const [status, setStatus] = useState('')
  const [raw, setRaw] = useState<{ items: ImportItem[]; fromTable: boolean } | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [mode, setMode] = useState<Mode>('extrato')
  const [accountId, setAccountId] = useState('')
  const [billDate, setBillDate] = useState(today)
  const [busy, setBusy] = useState(false)
  const close = () => setImporting(false)

  // No arquivo da fatura as compras vêm positivas; no extrato, saída vem negativa. Em fatura o sinal inverte.
  function build(src: { items: ImportItem[]; fromTable: boolean }, m: Mode) {
    setRows(src.items.map((i) => {
      const item: ImportItem = m === 'cartao' && src.fromTable ? { ...i, kind: i.kind === 'receita' ? 'despesa' : 'receita' } : i
      const duplicate = isDuplicate(item, data.txs)
      return { ...item, duplicate, selected: !duplicate && !(m === 'cartao' && item.kind === 'receita'), category_id: guessCategory(item, data.txs) }
    }))
  }
  function changeMode(m: Mode) {
    setMode(m)
    const account = data.accounts.find((a) => !a.archived && (m === 'cartao') === (a.type === 'cartao'))
    setAccountId(account?.id ?? '')
    if (m === 'cartao') setBillDate(nextDue(account, today))
    if (raw) build(raw, m)
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    const items: ImportItem[] = []
    let fromTable = false
    try {
      for (const f of Array.from(files)) {
        if (f.type.startsWith('image/')) {
          setStatus('Preparando a leitura do print...')
          const { recognize } = await import('tesseract.js')
          const result = await recognize(await prepareImage(f), 'por', { logger: (m: { status: string; progress: number }) => m.status === 'recognizing text' && setStatus(`Lendo o print... ${Math.round(m.progress * 100)}%`) })
          items.push(...textToItems(result.data.text, today))
        } else if (/\.xlsx$/i.test(f.name)) {
          setStatus('Lendo a planilha...')
          const { readSheet } = await import('read-excel-file/universal-single-thread')
          items.push(...tableToItems((await readSheet(f)) as Cell[][], today)); fromTable = true
        } else if (/\.(xls|pdf|ofx)$/i.test(f.name)) {
          notify('Esse formato ainda não é aceito. Use CSV, Excel (.xlsx) ou um print.')
        } else {
          const buffer = await f.arrayBuffer()
          let text = new TextDecoder('utf-8').decode(buffer)
          if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buffer) // extrato de banco costuma vir em Latin-1
          items.push(...tableToItems(parseCSV(text), today)); fromTable = true
        }
      }
    } catch (e) {
      setStatus('')
      return notify(`Não consegui ler o arquivo: ${(e as Error).message}`)
    }
    setStatus('')
    if (!items.length) return notify('Não encontrei lançamentos nesse arquivo.')
    const src = { items, fromTable }
    // Fatura quase só tem valor positivo (compras); extrato mistura entradas e saídas.
    const guess: Mode = fromTable && items.filter((i) => i.kind === 'receita').length >= items.length * 0.7 ? 'cartao' : 'extrato'
    setRaw(src); setMode(guess)
    const account = data.accounts.find((a) => !a.archived && (guess === 'cartao') === (a.type === 'cartao'))
    setAccountId(account?.id ?? '')
    if (guess === 'cartao') setBillDate(nextDue(account, today))
    build(src, guess)
  }

  const patch = (index: number, p: Partial<Row>) => setRows((rs) => rs.map((r, i) => (i === index ? { ...r, ...p } : r)))
  const chosen = rows.filter((r) => r.selected)
  const net = chosen.reduce((s, r) => s + (r.kind === 'receita' ? r.amount : -r.amount), 0)

  async function save() {
    setBusy(true)
    const ok = await write('txs', (t) => t.insert(chosen.map((r) => ({
      kind: r.kind, description: r.description.trim() || 'Sem descrição', amount: r.amount, category_id: r.category_id || null, account_id: accountId || null,
      ...(mode === 'cartao' ? { due_date: billDate, paid_date: null, notes: `Compra em ${isoBR(r.date)}` } : { due_date: r.date, paid_date: r.date }),
    }))))
    setBusy(false)
    if (ok) { notify(`${chosen.length} lançamentos importados.`); close() }
  }

  return (
    <Sheet title="Importar" onClose={close}>
      {!raw ? (
        <>
          <label className="drop">
            <FileUp size={28} />
            <b>{status || 'Escolher arquivo ou print'}</b>
            <small>Extrato ou fatura em CSV ou Excel (.xlsx), ou print da tela do banco. Você revisa tudo antes de lançar.</small>
            <input type="file" multiple accept=".csv,.txt,.xlsx,image/*" disabled={Boolean(status)} onChange={(e) => onFiles(e.target.files)} />
          </label>
          <p className="note">A leitura é feita no seu aparelho. O arquivo não é enviado para lugar nenhum.</p>
        </>
      ) : (
        <>
          <Seg value={mode} onChange={changeMode} options={[['extrato', 'Extrato bancário'], ['cartao', 'Fatura do cartão']]} />
          <div className="row">
            <Field label={mode === 'cartao' ? 'Cartão' : 'Conta'}>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Sem conta</option>{data.accounts.filter((a) => !a.archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            </Field>
            {mode === 'cartao' && <Field label="Vencimento da fatura"><input type="date" value={billDate} onChange={(e) => e.target.value && setBillDate(e.target.value)} /></Field>}
          </div>
          <p className="note">{mode === 'cartao' ? 'As compras entram em aberto, na data da fatura. Quando pagar a fatura, dê baixa nelas.' : 'Entram como já pagas e recebidas, na data de cada uma.'}</p>
          <div className="actions between">
            <small>{chosen.length} de {rows.length} selecionados</small>
            <button className="link" onClick={() => { const all = chosen.length < rows.length; setRows((rs) => rs.map((r) => ({ ...r, selected: all }))) }}>{chosen.length < rows.length ? 'Marcar todos' : 'Desmarcar todos'}</button>
          </div>
          <ul className="import-list">
            {rows.map((r, i) => (
              <li key={i} className={r.selected ? '' : 'off'}>
                <input type="checkbox" checked={r.selected} aria-label={`Importar ${r.description}`} onChange={(e) => patch(i, { selected: e.target.checked })} />
                <div>
                  <input value={r.description} maxLength={160} aria-label="Descrição" onChange={(e) => patch(i, { description: e.target.value })} />
                  <div className="import-meta">
                    <small>{dayMonth(r.date)}</small>
                    <select value={r.category_id} aria-label="Categoria" onChange={(e) => patch(i, { category_id: e.target.value })}><option value="">Sem categoria</option>{data.categories.filter((c) => c.kind === r.kind).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                    {r.duplicate && <em className="tag">já lançado?</em>}
                  </div>
                </div>
                <button className={`num ${r.kind === 'receita' ? 'pos' : 'neg'}`} title="Trocar entre entrada e saída" onClick={() => patch(i, { kind: r.kind === 'receita' ? 'despesa' : 'receita', category_id: '' })}>{r.kind === 'receita' ? '+' : '-'}{brl(r.amount)}</button>
              </li>
            ))}
          </ul>
          <div className="actions sticky">
            <button className="btn ghost" onClick={() => { setRaw(null); setRows([]) }}>Outro arquivo</button>
            <button className="btn primary grow" disabled={busy || !chosen.length} onClick={save}>{busy ? 'Importando...' : `Importar ${chosen.length} (${net >= 0 ? '+' : ''}${brl(net)})`}</button>
          </div>
        </>
      )}
    </Sheet>
  )
}
