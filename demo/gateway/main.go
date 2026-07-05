package main

import (
	"log"
	"net/http"

	"demo/gateway/config"
	"demo/gateway/routes"
)

func main() {
	cfg := config.Load()
	mux := routes.Build(cfg)
	log.Printf("gateway listening on %s", cfg.Addr)
	log.Fatal(http.ListenAndServe(cfg.Addr, mux))
}
