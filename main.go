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
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"webscrcpy/scrcpy"
	"webscrcpy/webservice"
)

//go:embed public
var publicFS embed.FS

func main() {
	port := flag.Int("port", 0, "server port (required)")
	pin := flag.String("pin", "", "initial PIN for web access")
	theme := flag.String("theme", "", "Android theme palette (RGB hex values)")
	flag.Parse()
	if os.Geteuid() != 0 {
		log.Fatal("WebScrcpy requires root")
	}
	if *port < 1 || *port > 65535 {
		log.Fatal("A valid -port is required")
	}
	if len(*pin) != 6 {
		log.Fatal("PIN must be exactly 6 digits")
	}
	for _, ch := range *pin {
		if ch < '0' || ch > '9' {
			log.Fatal("PIN must contain only digits")
		}
	}

	log.Println("WebScrcpy: local Android mode (root, no adb)")

	pub, err := fs.Sub(publicFS, "public")
	if err != nil {
		log.Fatal(err)
	}
	handler := webservice.New(pub, *pin, *theme)
	if err := scrcpy.Install(); err != nil {
		log.Fatal(err)
	}
	server := &http.Server{
		Addr: net.JoinHostPort("0.0.0.0", strconv.Itoa(*port)), Handler: handler,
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
