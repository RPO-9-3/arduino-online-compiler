package main

import (
"log"
"os"
"os/signal"
"syscall"

"github.com/a7eul/arduino-cloud-compiler/worker/internal/worker"
)

func main() {
log.Println("Starting Arduino Cloud Compiler Worker...")

w, err := worker.New()
if err != nil {
log.Fatalf("Failed to create worker: %v", err)
}

go w.Start()

sigCh := make(chan os.Signal, 1)
signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
<-sigCh

log.Println("Shutting down worker...")
w.Stop()
}