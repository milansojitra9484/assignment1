import { formatINR, formatINRWhole } from './format.js'

/**
 * Builds a human-readable bill text for the current draft/saved bill.
 * @param {object} params
 * @param {string} [params.billId]
 * @param {string} [params.placeOfSupply]
 * @param {Array<object>} params.rows  cart rows (same shape as state.rowsById values)
 * @param {object} params.totals  output of calculateBill()
 * @param {Array<object>} [params.payments]
 * @param {string} [params.cashReceived]
 * @returns {string}
 */
export function buildBillText({
  billId,
  placeOfSupply = 'intra',
  rows = [],
  totals,
  payments = [],
  cashReceived = '',
}) {
  const lines = rows.map((row) => {
    const qty = Number(row.qty) || 0
    const rate = Number(row.rate) || 0
    const gross = qty * rate
    const discount = Number(row._discount || 0) || 0
    return {
      name: row.name,
      qty,
      unit: row.unit === 'secondary' ? row.secondaryUnit || row.primaryUnit : row.primaryUnit,
      rate,
      gross,
      discount,
      net: gross - discount,
      total: row._total ?? gross - discount,
    }
  })

  const paid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
  const cashTotal = payments
    .filter((p) => p.mode === 'cash')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
  const cashReceivedNum = Number(cashReceived) || 0

  const header = [
    '========================================',
    '            GST BILL / RECEIPT',
    '========================================',
    billId ? `Bill No: ${billId}` : 'Bill No: (draft)',
    `Place of Supply: ${placeOfSupply === 'inter' ? 'Inter-state' : 'Intra-state'}`,
    `Date: ${new Date().toLocaleString('en-IN')}`,
    '----------------------------------------',
  ]

  const lineItems = lines.map((l, i) => {
    const qtyUnit = `${l.qty} ${l.unit}`
    return [
      `${i + 1}. ${l.name}`,
      `   Qty: ${qtyUnit}  Rate: ₹${l.rate.toFixed(2)}`,
      `   Gross: ₹${l.gross.toFixed(2)}  Discount: ₹${l.discount.toFixed(2)}  Total: ₹${l.total.toFixed(2)}`,
    ].join('\n')
  })

  const totalsBlock = [
    '----------------------------------------',
    `Taxable:              ₹${totals.taxable.toFixed(2)}`,
  ]

  if (placeOfSupply === 'inter') {
    totalsBlock.push(`IGST:                 ₹${totals.igst.toFixed(2)}`)
  } else {
    totalsBlock.push(`CGST:                 ₹${totals.cgst.toFixed(2)}`)
    totalsBlock.push(`SGST:                 ₹${totals.sgst.toFixed(2)}`)
  }
  totalsBlock.push(`Cess:                 ₹${totals.cess.toFixed(2)}`)
  totalsBlock.push(`Round-off:            ₹${totals.roundOff.toFixed(2)}`)
  totalsBlock.push('----------------------------------------')
  totalsBlock.push(`Grand Total:          ₹${formatINRWhole(totals.grandTotal).replace('₹', '')}`)

  const paymentsBlock = [
    '----------------------------------------',
    `Payments:`,
    ...payments.map((p) => `  ${p.mode}: ₹${Number(p.amount).toFixed(2)}`),
    `Total Paid:           ₹${paid.toFixed(2)}`,
  ]

  if (cashTotal > 0 || cashReceivedNum > 0) {
    const change = Math.max(0, cashReceivedNum - cashTotal)
    const shortfall = Math.max(0, cashTotal - cashReceivedNum)
    paymentsBlock.push(`Cash Received:        ₹${cashReceivedNum.toFixed(2)}`)
    if (change > 0) paymentsBlock.push(`Change to Return:     ₹${change.toFixed(2)}`)
    if (shortfall > 0) paymentsBlock.push(`Cash Shortfall:       ₹${shortfall.toFixed(2)}`)
  }

  return [...header, ...lineItems, ...totalsBlock, ...paymentsBlock, '========================================'].join(
    '\n',
  )
}

/** Builds an HTML version of the bill for printing/downloading. */
export function buildBillHtml({
  billId,
  placeOfSupply = 'intra',
  rows = [],
  totals,
  payments = [],
  cashReceived = '',
}) {
  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')

  const lineRows = rows
    .map((row, i) => {
      const qty = Number(row.qty) || 0
      const rate = Number(row.rate) || 0
      const gross = qty * rate
      const unit = row.unit === 'secondary' ? row.secondaryUnit || row.primaryUnit : row.primaryUnit
      const total = row._total ?? gross
      return `<tr>
        <td>${i + 1}</td>
        <td style="text-align:left">${esc(row.name)}</td>
        <td>${esc(qty)} ${esc(unit)}</td>
        <td style="text-align:right">₹${rate.toFixed(2)}</td>
        <td style="text-align:right">₹${gross.toFixed(2)}</td>
        <td style="text-align:right">₹${total.toFixed(2)}</td>
      </tr>`
    })
    .join('')

  const taxLabel = placeOfSupply === 'inter' ? 'IGST' : 'CGST/SGST'
  const taxValue =
    placeOfSupply === 'inter'
      ? `₹${totals.igst.toFixed(2)}`
      : `₹${totals.cgst.toFixed(2)} + ₹${totals.sgst.toFixed(2)}`

  const paid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
  const cashTotal = payments
    .filter((p) => p.mode === 'cash')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
  const cashReceivedNum = Number(cashReceived) || 0
  const change = Math.max(0, cashReceivedNum - cashTotal)

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Bill ${esc(billId || 'draft')}</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 24px; color: #111; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .meta { font-size: 12px; color: #444; margin-bottom: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border: 1px solid #ccc; padding: 6px 8px; }
  th { background: #f1f5f9; }
  .totals { margin-top: 12px; font-size: 13px; }
  .totals div { display: flex; justify-content: space-between; padding: 2px 0; }
  .grand { font-size: 16px; font-weight: 700; border-top: 2px solid #111; margin-top: 6px; padding-top: 6px; }
</style>
</head>
<body>
  <h1>GST Bill / Receipt</h1>
  <div class="meta">
    ${billId ? `Bill No: ${esc(billId)}<br>` : ''}
    Place of Supply: ${esc(placeOfSupply === 'inter' ? 'Inter-state' : 'Intra-state')}<br>
    Date: ${new Date().toLocaleString('en-IN')}
  </div>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th style="text-align:left">Item</th>
        <th>Qty</th>
        <th style="text-align:right">Rate</th>
        <th style="text-align:right">Gross</th>
        <th style="text-align:right">Total</th>
      </tr>
    </thead>
    <tbody>${lineRows}</tbody>
  </table>
  <div class="totals">
    <div><span>Taxable</span><span>₹${totals.taxable.toFixed(2)}</span></div>
    <div><span>${esc(taxLabel)}</span><span>${esc(taxValue)}</span></div>
    <div><span>Cess</span><span>₹${totals.cess.toFixed(2)}</span></div>
    <div><span>Round-off</span><span>₹${totals.roundOff.toFixed(2)}</span></div>
    <div class="grand"><span>Grand Total</span><span>₹${formatINRWhole(totals.grandTotal).replace('₹', '')}</span></div>
    <div><span>Total Paid</span><span>₹${paid.toFixed(2)}</span></div>
    ${cashTotal > 0 || cashReceivedNum > 0
      ? `<div><span>Cash Received</span><span>₹${cashReceivedNum.toFixed(2)}</span></div>
         ${change > 0 ? `<div><span>Change to Return</span><span>₹${change.toFixed(2)}</span></div>` : ''}`
      : ''}
  </div>
</body>
</html>`
}

/** Opens the given HTML bill in a new window and triggers printing. */
export function printBillDocument(html) {
  if (typeof window === 'undefined') return false
  const w = window.open('', '_blank', 'width=800,height=1100')
  if (!w) return false
  w.document.write(html)
  w.document.close()
  const run = () => w.print()
  if (w.document.readyState === 'complete') run()
  else w.onload = run
  return true
}

/** Downloads content as a file. Returns true when a download was triggered. */
export function downloadBill(filename, content, mime = 'text/plain') {
  if (typeof window === 'undefined' || typeof Blob === 'undefined') return false
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return true
}