using System.Collections.Generic;
using System.Linq;
using Demo.Billing.Models;

namespace Demo.Billing.Data
{
    public class BillingContext
    {
        private readonly List<Invoice> _invoices = new List<Invoice>();

        public BillingContext(string connectionString)
        {
            ConnectionString = connectionString;
        }

        public string ConnectionString { get; }

        public IQueryable<Invoice> Invoices => _invoices.AsQueryable();
    }
}
