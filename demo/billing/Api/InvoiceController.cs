using System;
using Demo.Billing.Services;
using Demo.Billing.Models;

namespace Demo.Billing.Api
{
    public class InvoiceController
    {
        private readonly InvoiceService _service;

        public InvoiceController(InvoiceService service)
        {
            _service = service;
        }

        public void Listen(int port)
        {
            Console.WriteLine($"listening on :{port}");
        }

        public Invoice[] List(string customerId)
        {
            return _service.ForCustomer(customerId);
        }
    }
}
