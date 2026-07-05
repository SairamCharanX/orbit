import { formatMoney } from '../utils/format.js';

export class InvoiceTable {
  render(invoices) {
    const table = document.createElement('table');
    for (const inv of invoices) {
      const row = table.insertRow();
      row.insertCell().textContent = inv.id;
      row.insertCell().textContent = formatMoney(inv.amount);
      row.insertCell().textContent = inv.paid ? 'paid' : 'due';
    }
    return table;
  }
}
