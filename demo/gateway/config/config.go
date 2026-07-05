package config

import "os"

type Config struct {
	Addr       string
	AuthURL    string
	BillingURL string
}

func Load() *Config {
	return &Config{
		Addr:       getenv("GATEWAY_ADDR", ":8080"),
		AuthURL:    getenv("AUTH_URL", "http://localhost:8081"),
		BillingURL: getenv("BILLING_URL", "http://localhost:8082"),
	}
}

func getenv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
