package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os/signal"
	"syscall"
	"time"
	"webscrcpy/webservice"
)

//go:embed public
var publicFS embed.FS

func main() {
	host := flag.String("host", "0.0.0.0", "host to bind the server to")
	port := flag.String("port", "8079", "server port")
	pin := flag.String("pin", "", "initial PIN for web access")
	flag.Parse()
	// pin should be 6 digits and only digits
	if *pin != "" {
		if len(*pin) != 6 {
			log.Fatal("PIN must be exactly 6 digits")
		}
		for _, ch := range *pin {
			if ch < '0' || ch > '9' {
				log.Fatal("PIN must contain only digits")
			}
		}
	}

	if *pin == "" {
		log.Println("Warning: no PIN is configured; web access is unauthenticated.")
	}

	log.Println("WebScrcpy: local Android mode (root, no adb)")

	pub, err := fs.Sub(publicFS, "public")
	if err != nil {
		log.Fatal(err)
	}
	handler := webservice.New(pub, *pin)
	server := &http.Server{
		Addr: net.JoinHostPort(*host, *port), Handler: handler,
		ReadHeaderTimeout: 5 * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	stopped := make(chan struct{})
	go func() {
		<-ctx.Done()
		defer close(stopped)
		server.Close()
		handler.Close()
	}()
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
	<-stopped
}
