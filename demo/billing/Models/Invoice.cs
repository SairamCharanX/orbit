namespace Demo.Billing.Models
{
    public class Invoice
    {
        public string Id { get; set; }
        public string CustomerId { get; set; }
        public decimal Amount { get; set; }
        public bool Paid { get; set; }
    }
}
