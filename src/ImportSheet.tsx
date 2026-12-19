import { useState } from 'react'
import { FileUp } from 'lucide-react'
import { useStore } from './store'
import { Field, Seg, Sheet } from './ui'
import { brl, dayMonth, fromISO, isoBR, todayISO, type Account } from './rules'
import { cleanMerchant, detectBank, guessCategory, isDuplicate, ofxToItems, parseCSV, pdfToItems, tableInfo, tableToItems, textToItems, type Cell, type ImportItem } from './importer'

type Mode = 'extrato' | 'cartao'
type Row = ImportItem & { selected: boolean; duplicate: boolean; cardPayment: boolean; category_id: string }

/** Print de app em tema escuro: o OCR lê melhor preto no branco, então inverte quando a imagem é escura. */
async function prepareImage(source: ImageBitmapSource): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(source)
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
  const [printedTotal, setPrintedTotal] = useState<number | null>(null)
  const [pw, setPw] = useState<{ wrong: boolean; resolve: (v: string | null) => void } | null>(null)
  const [pwValue, setPwValue] = useState('')
  const close = () => { pw?.resolve(null); setImporting(false) }
  const askPassword = (wrong: boolean) => new Promise<string | null>((resolve) => { setPwValue(''); setPw({ wrong, resolve }) })
  const answerPassword = (value: string | null) => { pw?.resolve(value); setPw(null); setPwValue('') }
  async function ocrText(source: ImageBitmapSource) {
    const { recognize } = await import('tesseract.js')
    const result = await recognize(await prepareImage(source), 'por', { logger: (m: { status: string; progress: number }) => m.status === 'recognizing text' && setStatus(`Lendo o texto... ${Math.round(m.progress * 100)}%`) })
    return result.data.text
  }

  // No arquivo da fatura as compras vêm positivas; no extrato, saída vem negativa. Em fatura o sinal inverte.
  function build(src: { items: ImportItem[]; fromTable: boolean }, m: Mode, cardId = '', due = '') {
    setRows(src.items.map((i) => {
      const flipped: ImportItem = m === 'cartao' && src.fromTable ? { ...i, kind: i.kind === 'receita' ? 'despesa' : 'receita' } : i
      const item = { ...flipped, description: cleanMerchant(flipped.description) }
      const duplicate = isDuplicate(item, data.txs)
      // Na fatura, só o pagamento da fatura anterior fica de fora; estorno é crédito de verdade.
      // Fatura: o pagamento da fatura anterior fica de fora. Extrato: pagar a fatura é mandar dinheiro para o cartão; as compras do cartão já contam a despesa.
      const cardPayment = m === 'cartao' ? item.kind === 'receita' && /pagamento|d[eé]b(ito)? aut/i.test(item.description) : item.kind === 'despesa' && /fatura/i.test(item.description)
      // Pagamento de fatura no extrato entra como transferência, a não ser que a fatura já tenha sido paga pelo app (mesmo valor, até 5 dias de diferença).
      const paidInApp = m === 'extrato' && cardPayment && data.txs.some((t) => t.kind === 'transferencia' && t.amount === item.amount && Math.abs(fromISO(t.due_date).getTime() - fromISO(item.date).getTime()) <= 5 * 86400000)
      // Fatura: parcela já lançada para este cartão e vencimento (ex.: parcelas futuras criadas antes) não entra de novo.
      const inBill = m === 'cartao' && !!cardId && data.txs.some((t) => t.account_id === cardId && t.kind === 'despesa' && t.amount === item.amount && t.due_date === due)
      return { ...item, duplicate: duplicate || paidInApp || inBill, cardPayment, selected: !duplicate && !paidInApp && !inBill && !(m === 'cartao' && cardPayment), category_id: guessCategory(item, data.txs) }
    }))
  }
  function changeMode(m: Mode) {
    setMode(m)
    const account = data.accounts.find((a) => !a.archived && (m === 'cartao') === (a.type === 'cartao'))
    setAccountId(account?.id ?? '')
    const d = nextDue(account, today)
    if (m === 'cartao') setBillDate(d)
    if (raw) build(raw, m, account?.id, d)
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    const items: ImportItem[] = []
    let fromTable = false
    let forced: Mode | null = null
    let due: string | null = null
    let hint = ''
    setPrintedTotal(null)
    try {
      for (const f of Array.from(files)) {
        if (f.type.startsWith('image/')) {
          setStatus('Preparando a leitura do print...')
          items.push(...textToItems(await ocrText(f), today))
        } else if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
          setStatus('Abrindo o PDF...')
          const { readPdf, PdfCancelled } = await import('./pdf')
          try {
            const pages = await readPdf(f, askPassword, ocrText, setStatus)
            const res = pdfToItems(pages, today)
            items.push(...res.items)
            forced = res.style === 'fatura' ? 'cartao' : 'extrato'
            due = res.dueDate
            hint += ` ${f.name} ${pages.flat().join(' ')}`
            setPrintedTotal(res.printedTotal)
          } catch (e) {
            if (e instanceof PdfCancelled) { setStatus(''); return }
            throw e
          }
        } else if (/\.ofx$/i.test(f.name)) {
          const buffer = await f.arrayBuffer()
          let text = new TextDecoder('utf-8').decode(buffer)
          if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buffer)
          const res = ofxToItems(text)
          items.push(...res.items)
          if (res.card) forced = 'cartao'
          hint += ` ${f.name} ${text.slice(0, 5000)}`
        } else if (/\.xlsx$/i.test(f.name)) {
          setStatus('Lendo a planilha...')
          const { readSheet } = await import('read-excel-file/universal-single-thread')
          const sheet = (await readSheet(f)) as Cell[][]
          const info = tableInfo(sheet, today)
          if (info.bill) forced = 'cartao'
          due = info.dueDate
          hint += ` ${f.name} ${sheet.flat().filter((c) => typeof c === 'string').join(' ')}`
          items.push(...tableToItems(sheet, today)); fromTable = true
        } else if (/\.xls$/i.test(f.name)) {
          notify('Excel antigo (.xls) não é aceito. Salve como .xlsx ou CSV.')
        } else {
          const buffer = await f.arrayBuffer()
          let text = new TextDecoder('utf-8').decode(buffer)
          if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buffer) // extrato de banco costuma vir em Latin-1
          const sheet = parseCSV(text)
          const info = tableInfo(sheet, today)
          if (info.bill) forced = 'cartao'
          due = info.dueDate
          hint += ` ${f.name} ${text.slice(0, 5000)}`
          items.push(...tableToItems(sheet, today)); fromTable = true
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
    const guess: Mode = forced ?? (fromTable && items.filter((i) => i.kind === 'receita').length >= items.length * 0.7 ? 'cartao' : 'extrato')
    setRaw(src); setMode(guess)
    // Conta do mesmo banco do arquivo: na fatura, o cartão desse banco; senão a conta; senão a primeira do tipo certo.
    const bank = detectBank(hint)
    const active = data.accounts.filter((a) => !a.archived)
    const isCard = (a: (typeof active)[number]) => (guess === 'cartao') === (a.type === 'cartao')
    const account = active.find((a) => a.bank === bank && isCard(a)) ?? active.find((a) => a.bank === bank) ?? active.find(isCard)
    setAccountId(account?.id ?? '')
    const billDue = due ?? nextDue(account, today)
    if (guess === 'cartao') setBillDate(billDue)
    build(src, guess, account?.id, billDue)
  }

  const patch = (index: number, p: Partial<Row>) => setRows((rs) => rs.map((r, i) => (i === index ? { ...r, ...p } : r)))
  const chosen = rows.filter((r) => r.selected)
  // Extrato: "pagamento de fatura" é transferência para o cartão do mesmo banco da conta (se ele existir).
  const bankOf = data.accounts.find((a) => a.id === accountId)?.bank
  const payCard = bankOf ? data.accounts.find((a) => a.type === 'cartao' && a.bank === bankOf && !a.archived) : undefined
  const net = chosen.reduce((s, r) => s + (r.kind === 'receita' ? r.amount : -r.amount), 0)

  async function save() {
    setBusy(true)
    const ok = await write('txs', (t) => t.insert(chosen.map((r) => ({
      kind: r.kind, description: r.description.trim() || 'Sem descrição', amount: r.amount, category_id: r.category_id || null, account_id: accountId || null,
      ...(mode === 'cartao' ? { due_date: billDate, paid_date: null, notes: `Compra em ${isoBR(r.date)}` } : { due_date: r.date, paid_date: r.date <= today ? r.date : null }),
      ...(mode === 'extrato' && r.cardPayment && payCard ? { kind: 'transferencia', to_account_id: payCard.id, category_id: null } : {}),
    }))))
    setBusy(false)
    if (ok) { notify(`${chosen.length} lançamentos importados.`); close() }
  }

  return (
    <Sheet title="Importar" onClose={close}>
      {pw && (
        <form className="card inset" onSubmit={(e) => { e.preventDefault(); answerPassword(pwValue) }}>
          <b>{pw.wrong ? 'Senha incorreta. Tente de novo.' : 'Este PDF tem senha'}</b>
          <small>Itaú e XP costumam usar os 5 primeiros dígitos do CPF; Inter, os 6. A senha não fica salva.</small>
          <input type="password" inputMode="numeric" autoComplete="off" autoFocus aria-label="Senha do PDF" value={pwValue} onChange={(e) => setPwValue(e.target.value)} />
          <div className="actions"><button type="button" className="btn ghost" onClick={() => answerPassword(null)}>Cancelar</button><button className="btn primary grow" disabled={!pwValue}>Abrir PDF</button></div>
        </form>
      )}
      {!raw ? (
        <>
          <label className="drop">
            <FileUp size={28} />
            <b>{status || 'Escolher arquivo ou print'}</b>
            <small>Extrato ou fatura em PDF, OFX, CSV ou Excel (.xlsx), ou print da tela do banco. Você revisa tudo antes de lançar.</small>
            <input type="file" multiple accept=".pdf,application/pdf,.ofx,.csv,.txt,.xlsx,image/*" disabled={Boolean(status)} onChange={(e) => onFiles(e.target.files)} />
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
          <p className="note">{mode === 'cartao' ? 'As compras entram em aberto, na data da fatura. Quando pagar a fatura, dê baixa nelas.' : 'Entram como já pagas e recebidas, na data de cada uma (as de data futura entram como previstas). Pagamento de fatura entra como transferência para o cartão, sem contar como despesa de novo.'}</p>
          {printedTotal !== null && mode === 'cartao' && (() => {
            const found = Math.round((rows.filter((r) => r.kind === 'despesa').reduce((s, r) => s + r.amount, 0) - rows.filter((r) => r.kind === 'receita' && !/pagamento/i.test(r.description)).reduce((s, r) => s + r.amount, 0)) * 100) / 100
            const ok = Math.abs(found - printedTotal) < 0.05
            return <p className={ok ? 'note' : 'note warn'}>{ok ? `Confere com o total da fatura: ${brl(printedTotal)}.` : `Total impresso na fatura: ${brl(printedTotal)}. Soma do que encontrei: ${brl(found)}. Confira se faltou ou sobrou alguma linha.`}</p>
          })()}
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
                    {r.cardPayment && mode === 'extrato' && <em className="tag">{payCard ? `transferência → ${payCard.name}` : 'pagamento de cartão'}</em>}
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
