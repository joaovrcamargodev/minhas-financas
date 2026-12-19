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

import { ofxToItems, pageLines, pdfToItems, plainLine } from './importer'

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
    expect(pageLines(items, 595).map((l) => plainLine(l).replace(/\t/g, ' '))).toEqual(['Lançamentos', '03/12 UBER TRIP 23,90', '05/12 PADARIA 12,50', '06/12 FARMACIA 45,90', 'Lançamentos', '10/12 MERCADO BH 84,10', '11/12 LOJA X 02/05 150,00', '12/12 POSTO 200,00'])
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

import { cleanMerchant, detectBank, findDate as fd, tableInfo } from './importer'

describe('layouts reais (dados sintéticos)', () => {
  const today = '2026-12-19'
  it('data que aparece primeiro vence a parcela', () => {
    expect(fd('09 DEZ aliexpressV 12/12 SAO PAULO R$ 52,28', today)?.match).toBe('09 DEZ')
    expect(fd('24 de nov. 2026 PAGAMENTO ON LINE', today)?.iso).toBe('2026-11-24')
  })
  it('Inter: cabeçalho de página e opções de parcelamento fora, "-" do beneficiário não é sinal, "+" é crédito', () => {
    const r = pdfToItems([
      ['FULANO\t5555****2288\t20/12/2026\tR$1.135,45', '1 + 2 de R$ 425,22\tR$ 1.275,66', 'Despesas do mês\tR$ 129,51', 'Data de Vencimento', '20/12/2026'],
      ['Data\tMovimentação\tBeneficiário\tValor', '24 de nov. 2026\tPAGAMENTO ON LINE\t-\t+ R$ 491,07', '11 de dez. 2026\tROTATIVO SALDO FINANCIA\t-\tR$ 3,34',
        '30 de set. 2026\tMP *PAGTESOURO (Parcela 03 de 05)\t-\tR$ 102,87', '03 de dez. 2026\tAPPLE.COM/BILL\t-\tR$ 23,30', 'Total CARTÃO 5555****2288\tR$ 129,51'],
    ], today)
    expect(r.items.map((i) => [i.description, i.kind, i.amount])).toEqual([
      ['PAGAMENTO ON LINE', 'receita', 491.07], ['ROTATIVO SALDO FINANCIA', 'despesa', 3.34], ['MP *PAGTESOURO (Parcela 03 de 05)', 'despesa', 102.87], ['APPLE.COM/BILL', 'despesa', 23.3],
    ])
    expect(r.printedTotal).toBe(129.51)
    expect(r.dueDate).toBe('2026-12-20')
  })
  it('Sicoob: descrição e parcela em linhas separadas da data, compra em dólar, linha de saldo', () => {
    const r = pdfToItems([[
      'Esta é a fatura de dezembro', 'VENCIMENTO', ' 11 DEZ 2026', 'LANÇAMENTOS - SICOOB VISA GOLD', 'SALDO ANTERIOR\tR$ 3.063,75',
      'PAGAMENTO-BOLETO', '06 NOV\t-R$ 579,66', 'BANCARIO', '06 NOV\tIOF OPERACAO EXTERIOR\tR$ 5,25',
      '09 DEZ\taliexpressV 12/12\tSAO PAULO\tR$ 52,28', 'JIM.COM LOJA', '08 JUN\tBELO HORIZONT\tR$ 179,90', '06/10',
      '06 NOV\tANTHROPICV\tANTHROPIC.COM', 'R$ 150,00 U$ 27,65 V.DOL 5,4250\tR$ 150,00', 'TOTAL DE FULANO\tR$ 382,18',
    ]], today)
    expect(r.items.map((i) => [cleanMerchant(i.description), i.kind, i.amount])).toEqual([
      ['PAGAMENTO-BOLETO BANCARIO', 'receita', 579.66], ['IOF OPERACAO EXTERIOR', 'despesa', 5.25], ['aliexpressV 12/12', 'despesa', 52.28],
      ['JIM.COM LOJA 06/10', 'despesa', 179.9], ['ANTHROPICV ANTHROPIC.COM', 'despesa', 150],
    ])
    expect(r.dueDate).toBe('2026-12-11')
  })
  it('Itaú (planilha): cabeçalho acima de linha solta, parcela em coluna, vencimento, cidade colada no nome', () => {
    const rows = [
      [null, 'Fatura fechada - Dezembro/2026'], [null, null, null, null, 'Valor total', 'Vencimento'], [null, null, null, null, 267.94, new Date(Date.UTC(2026, 11, 22))],
      [null, 'Data', 'Lançamento', 'Parcelamento', 'Valor', 'Número final'], [null, null, 'Valor da fatura anterior', null, 928.11],
      [null, new Date(Date.UTC(2026, 11, 12)), 'PADARIA E CONFEITARIABelo HorizontBRA', '', 22.48, '****1111'],
      [null, new Date(Date.UTC(2026, 4, 26)), 'VERDE DISTRIBUIDORABELO HORIZONTBRA', 'Parcela 10 de 10', 161.97, '****1111'],
      [null, new Date(Date.UTC(2026, 11, 11)), 'PAGAMENTO COM SALDO', '', -460, '****1111'],
    ]
    expect(tableInfo(rows, today)).toEqual({ bill: true, dueDate: '2026-12-22' })
    expect(tableToItems(rows, today).map((i) => [cleanMerchant(i.description), i.amount])).toEqual([['PADARIA E CONFEITARIA', 22.48], ['VERDE DISTRIBUIDORA (10/10)', 161.97], ['PAGAMENTO COM SALDO', 460]])
  })
  it('banco pelo arquivo', () => {
    expect(detectBank('fatura-inter-2026-12.pdf www.bancointer.com.br')).toBe('inter')
    expect(detectBank('fatura.pdf SICOOB CARD')).toBe('sicoob')
    expect(detectBank('Fatura_Itau_20261219.xlsx')).toBe('itau')
    expect(detectBank('IOF internacional')).toBeNull()
  })
})
