import { formatMoney } from '../utils/format.js';

export class ApiClient {
  constructor(base) {
    this.base = base;
  }

  async invoices(customerId) {
    const res = await fetch(`${this.base}/invoices?customer=${customerId}`);
    const rows = await res.json();
    return rows.map(r => ({ ...r, display: formatMoney(r.amount) }));
  }

  async login(email, password) {
    const res = await fetch(`${this.base}/login`, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    return res.json();
  }
}
