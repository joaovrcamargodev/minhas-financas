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
