using System;
using Demo.Billing.Api;
using Demo.Billing.Services;
using Demo.Billing.Data;

namespace Demo.Billing
{
    public static class Program
    {
        public static void Main(string[] args)
        {
            var context = new BillingContext("Server=localhost;Database=billing");
            var service = new InvoiceService(context);
            var controller = new InvoiceController(service);
            Console.WriteLine("billing service on :8082");
            controller.Listen(8082);
        }
    }
}
