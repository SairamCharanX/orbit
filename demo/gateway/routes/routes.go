package routes

import (
	"net/http"

	"demo/gateway/clients"
	"demo/gateway/config"
)

// Build wires every upstream service behind the public API surface.
func Build(cfg *config.Config) *http.ServeMux {
	mux := http.NewServeMux()
	auth := clients.NewAuthClient(cfg.AuthURL)
	billing := clients.NewBillingClient(cfg.BillingURL)

	mux.HandleFunc("/api/login", auth.Login)
	mux.HandleFunc("/api/invoices", billing.ListInvoices)
	return mux
}
