using System.Linq;
using Demo.Billing.Data;
using Demo.Billing.Models;

namespace Demo.Billing.Services
{
    public class InvoiceService
    {
        private readonly BillingContext _db;

        public InvoiceService(BillingContext db)
        {
            _db = db;
        }

        public Invoice[] ForCustomer(string customerId)
        {
            return _db.Invoices.Where(i => i.CustomerId == customerId).ToArray();
        }
    }
}

