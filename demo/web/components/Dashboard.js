import { InvoiceTable } from './InvoiceTable.js';

export class Dashboard {
  constructor(client) {
    this.client = client;
    this.table = new InvoiceTable();
  }

  async mount(root) {
    const invoices = await this.client.invoices('cust-1');
    root.appendChild(this.table.render(invoices));
  }
}
