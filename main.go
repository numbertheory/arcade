package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "3000"
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var horStore HorPuzzleStore
	if dsn := os.Getenv("DATABASE_URL"); dsn != "" {
		pgStore, err := openPostgresHorStore(ctx, dsn)
		if err != nil {
			log.Fatalf("database init error: %v", err)
		}
		defer pgStore.Close()
		horStore = pgStore
		log.Println("Connected to PostgreSQL for Human or Robot!")
	} else {
		log.Println("DATABASE_URL not set; Human or Robot! puzzle API disabled")
	}

	addr := ":" + port
	srv := &http.Server{
		Addr:              addr,
		Handler:           newServerWithStore(defaultGames(), horStore),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("Arcade listening on http://localhost%s", addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			log.Fatalf("server error: %v", err)
		}
	case <-ctx.Done():
		log.Println("shutting down...")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Fatalf("shutdown error: %v", err)
		}
	}
}
