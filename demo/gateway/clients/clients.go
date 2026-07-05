package clients

import (
	"io"
	"net/http"
)

type AuthClient struct{ base string }
type BillingClient struct{ base string }

func NewAuthClient(base string) *AuthClient       { return &AuthClient{base} }
func NewBillingClient(base string) *BillingClient { return &BillingClient{base} }

func (c *AuthClient) Login(w http.ResponseWriter, r *http.Request) {
	proxy(w, c.base+"/login")
}

func (c *BillingClient) ListInvoices(w http.ResponseWriter, r *http.Request) {
	proxy(w, c.base+"/invoices")
}

func proxy(w http.ResponseWriter, url string) {
	resp, err := http.Get(url)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	io.Copy(w, resp.Body)
}
