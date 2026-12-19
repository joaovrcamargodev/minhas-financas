// Leitura de PDF no aparelho (pdf.js). Carregado só quando o usuário escolhe um PDF.
import { getDocument, GlobalWorkerOptions, PasswordResponses } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { pageLines, type PdfText } from './importer'

GlobalWorkerOptions.workerSrc = workerUrl

export class PdfCancelled extends Error {}

/**
 * Devolve as linhas de cada página. Página sem texto (PDF que é só imagem) vai para o OCR.
 * shortcut: sem as fontes padrão do pdf.js no render; PDF-imagem não precisa delas. Se algum PDF renderizar em branco no OCR, incluir standardFontDataUrl.
 */
export async function readPdf(
  file: File,
  askPassword: (wrong: boolean) => Promise<string | null>,
  ocr: (canvas: HTMLCanvasElement) => Promise<string>,
  progress: (msg: string) => void,
): Promise<string[][]> {
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  let cancelled = false
  task.onPassword = (update: (pw: string) => void, reason: number) => {
    askPassword(reason === PasswordResponses.INCORRECT_PASSWORD).then((pw) => {
      if (pw === null) { cancelled = true; task.destroy() } else update(pw)
    })
  }
  let doc
  try { doc = await task.promise } catch (e) { if (cancelled) throw new PdfCancelled(); throw e }
  const pages: string[][] = []
  for (let n = 1; n <= doc.numPages; n++) {
    progress(`Lendo o PDF... página ${n} de ${doc.numPages}`)
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    const items: PdfText[] = content.items.flatMap((i) => ('str' in i ? [{ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width }] : []))
    if (items.reduce((s, i) => s + i.str.trim().length, 0) >= 20) {
      pages.push(pageLines(items, page.getViewport({ scale: 1 }).width))
      continue
    }
    progress(`Página ${n} é imagem, lendo o texto...`)
    const viewport = page.getViewport({ scale: 2 })
    const canvas = document.createElement('canvas')
    canvas.width = viewport.width; canvas.height = viewport.height
    await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise
    pages.push((await ocr(canvas)).split(/\r?\n/))
  }
  await task.destroy()
  return pages
}
