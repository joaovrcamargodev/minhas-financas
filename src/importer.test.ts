import { describe, expect, it } from 'vitest'
import { findDate, parseCSV, signedMoney, tableToItems, textToItems } from './importer'

const today = '2026-12-19'

describe('datas e valores', () => {
  it('reconhece os formatos comuns', () => {
    expect(findDate('2026-12-01', today)?.iso).toBe('2026-12-01')
    expect(findDate('01/12/2026', today)?.iso).toBe('2026-12-01')
    expect(findDate('01/12/26', today)?.iso).toBe('2026-12-01')
    expect(findDate('18 DEZ', today)?.iso).toBe('2026-12-18')
    expect(findDate('5 de janeiro', today)?.iso).toBe('2026-01-05') // extrato é passado: nunca joga para o futuro distante
    expect(findDate('20/02', today)?.iso).toBe('2026-02-20')
    expect(findDate('Mercado 12,50', today)).toBeNull()
  })
  it('lê o sinal', () => {
    expect(signedMoney('-1.234,56')).toBe(-1234.56)
    expect(signedMoney('R$ 50,00')).toBe(50)
    expect(signedMoney('(12,00)')).toBe(-12)
    expect(signedMoney('12,00 D')).toBe(-12)
    expect(signedMoney('-50.00')).toBe(-50)
    expect(signedMoney('Mercado')).toBeNull()
  })
})

describe('CSV', () => {
  it('fatura Nubank (vírgula, ponto decimal, tudo positivo)', () => {
    const items = tableToItems(parseCSV('date,title,amount\n2026-12-03,Uber *Trip,23.90\n2026-12-05,"Padaria, Pão & Cia",12.5\n2026-12-08,Pagamento recebido,-500.00\n'), today)
    expect(items).toEqual([
      { date: '2026-12-03', description: 'Uber *Trip', amount: 23.9, kind: 'receita' },
      { date: '2026-12-05', description: 'Padaria, Pão & Cia', amount: 12.5, kind: 'receita' },
      { date: '2026-12-08', description: 'Pagamento recebido', amount: 500, kind: 'despesa' },
    ])
  })
  it('extrato com ponto e vírgula, milhar, saldo e número de documento', () => {
    const csv = 'Extrato de conta\n\nData;Histórico;Docto;Valor;Saldo\n01/12/2026;PIX RECEBIDO NEXUS;123456;6.800,00;9.000,00\n02/12/2026;ALUGUEL;123457;-2.100,00;6.900,00\n'
    expect(tableToItems(parseCSV(csv), today)).toEqual([
      { date: '2026-12-01', description: 'PIX RECEBIDO NEXUS', amount: 6800, kind: 'receita' },
      { date: '2026-12-02', description: 'ALUGUEL', amount: 2100, kind: 'despesa' },
    ])
  })
  it('colunas separadas de crédito e débito, sem valor em uma delas', () => {
    const csv = 'Data,Descrição,Crédito,Débito\n01/12/2026,Salário,"1.000,00",\n02/12/2026,Mercado,,"150,25"\n'
    expect(tableToItems(parseCSV(csv), today).map((i) => [i.kind, i.amount])).toEqual([['receita', 1000], ['despesa', 150.25]])
  })
  it('Excel: datas como Date e valores como número', () => {
    const rows = [['Data', 'Lançamento', 'Valor'], [new Date(Date.UTC(2026, 11, 4)), 'Farmácia', -45.9], [new Date(Date.UTC(2026, 11, 5)), 'Pix recebido', 300]]
    expect(tableToItems(rows, today)).toEqual([
      { date: '2026-12-04', description: 'Farmácia', amount: 45.9, kind: 'despesa' },
      { date: '2026-12-05', description: 'Pix recebido', amount: 300, kind: 'receita' },
    ])
  })
  it('arquivo sem data não inventa nada', () => expect(tableToItems(parseCSV('a,b\nx,y\n'), today)).toEqual([]))
})

describe('texto de print', () => {
  it('descrição na mesma linha ou na linha de cima, data como cabeçalho, resumo ignorado', () => {
    const text = ['Saldo disponível', 'R$ 9.999,99', 'Saldo disponível R$ 3.210,00', '18 DEZ', 'Supermercado BH -R$ 152,30', 'Transferência recebida', 'Maria Silva', '+ R$ 500,00', 'Ontem', 'Posto Shell', 'R$ 200,00', 'Pix recebido João R$ 80,00'].join('\n')
    expect(textToItems(text, today)).toEqual([
      { date: '2026-12-18', description: 'Supermercado BH', amount: 152.3, kind: 'despesa' },
      { date: '2026-12-18', description: 'Maria Silva', amount: 500, kind: 'receita' },
      { date: '2026-12-18', description: 'Posto Shell', amount: 200, kind: 'despesa' },
      { date: '2026-12-18', description: 'Pix recebido João', amount: 80, kind: 'receita' },
    ])
  })
})

import { ofxToItems, pageLines, pdfToItems } from './importer'

describe('OFX', () => {
  it('extrato SGML (sem fechar tags) e vírgula decimal', () => {
    const ofx = `OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261201120000[-3:BRT]<TRNAMT>6800.00<FITID>1<MEMO>PIX RECEBIDO NEXUS
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261202<TRNAMT>-2.100,00<FITID>2<NAME>ALUGUEL
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`
    expect(ofxToItems(ofx)).toEqual({ card: false, items: [
      { date: '2026-12-01', description: 'PIX RECEBIDO NEXUS', amount: 6800, kind: 'receita' },
      { date: '2026-12-02', description: 'ALUGUEL', amount: 2100, kind: 'despesa' },
    ] })
  })
  it('cartão (XML, com tags fechadas)', () => {
    const r = ofxToItems('<OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><BANKTRANLIST><STMTTRN><DTPOSTED>20261205</DTPOSTED><TRNAMT>-89.90</TRNAMT><MEMO>IFOOD</MEMO></STMTTRN></BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>')
    expect(r.card).toBe(true)
    expect(r.items).toEqual([{ date: '2026-12-05', description: 'IFOOD', amount: 89.9, kind: 'despesa' }])
  })
})

describe('PDF', () => {
  const t = (str: string, x: number, y: number, w = str.length * 5) => ({ str, x, y, w })
  it('remonta linhas e lê duas colunas separadas', () => {
    const items = [
      t('Lançamentos', 40, 760), t('Lançamentos', 320, 760),
      t('03/12', 40, 740), t('UBER TRIP', 80, 740), t('23,90', 240, 740), t('10/12', 320, 740), t('MERCADO BH', 360, 740), t('84,10', 520, 740),
      t('05/12', 40, 725), t('PADARIA', 80, 725), t('12,50', 240, 725), t('11/12', 320, 725), t('LOJA X 02/05', 360, 725), t('150,00', 520, 725),
      t('06/12', 40, 710), t('FARMACIA', 80, 710), t('45,90', 240, 710), t('12/12', 320, 710), t('POSTO', 360, 710), t('200,00', 520, 710),
      t('Compras parceladas - próximas faturas', 40, 690), t('11/01', 40, 675), t('LOJA X 03/05', 80, 675), t('150,00', 240, 675),
    ]
    expect(pageLines(items, 595)).toEqual(['Lançamentos', '03/12 UBER TRIP 23,90', '05/12 PADARIA 12,50', '06/12 FARMACIA 45,90', 'Lançamentos', '10/12 MERCADO BH 84,10', '11/12 LOJA X 02/05 150,00', '12/12 POSTO 200,00'])
  })
  it('fatura: compras sem sinal, pagamento negativo, próximas faturas fora, total impresso', () => {
    const r = pdfToItems([[
      'Total desta fatura R$ 270,40', '03/12 UBER TRIP 23,90', '05/12 PADARIA 12,50', '08/12 PAGAMENTO EFETUADO -500,00', '11/12 LOJA X 02/05 150,00', '12/12 ESTORNO LOJA -10,00', '15/12 POSTO 94,00',
      'Compras parceladas - próximas faturas', '11/01 LOJA X 03/05 150,00',
    ]], '2026-12-19')
    expect(r.style).toBe('fatura')
    expect(r.printedTotal).toBe(270.4)
    expect(r.items.map((i) => [i.description, i.kind, i.amount])).toEqual([
      ['UBER TRIP', 'despesa', 23.9], ['PADARIA', 'despesa', 12.5], ['PAGAMENTO EFETUADO', 'receita', 500], ['LOJA X 02/05', 'despesa', 150], ['ESTORNO LOJA', 'receita', 10], ['POSTO', 'despesa', 94],
    ])
  })
  it('extrato: saída com "-" ou "D", entrada sem sinal, saldo ignorado', () => {
    const r = pdfToItems([['Data Lançamento Valor Saldo', '01/12/2026 PIX RECEBIDO NEXUS 6.800,00 9.000,00', '02/12/2026 ALUGUEL -2.100,00 6.900,00', '03/12/2026 TARIFA 12,90 D', '03/12/2026 SALDO DO DIA 6.887,10']], '2026-12-19')
    expect(r.style).toBe('extrato')
    expect(r.items.map((i) => [i.description, i.kind, i.amount])).toEqual([['PIX RECEBIDO NEXUS', 'receita', 6800], ['ALUGUEL', 'despesa', 2100], ['TARIFA', 'despesa', 12.9]])
  })
})
