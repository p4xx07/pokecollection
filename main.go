// Pokecollection serves one person's Pokémon card collection.
//
// It listens on two ports. The public port is read-only and is the one to
// put behind a reverse proxy. The admin port changes data, asks for a
// password, and should stay on the local network.
package main

import (
	"context"
	"embed"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

//go:embed web
var webFS embed.FS

type Config struct {
	Owner      string
	Vinted     string
	Visits     bool
	Lang       string
	Note       string
	Password   string
	DataDir    string
	PublicAddr string
	AdminAddr  string
	TCGURL     string
	SyncHours  float64
	MinPrice   float64
}

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func envFloat(key string, def float64) float64 {
	v := env(key, "")
	if v == "" {
		return def
	}
	f, err := strconv.ParseFloat(strings.ReplaceAll(v, ",", "."), 64)
	if err != nil || f < 0 {
		log.Fatalf("%s must be a non-negative number, got %q", key, v)
	}
	return f
}

func loadConfig() Config {
	return Config{
		Owner:      env("OWNER_NAME", ""),
		Vinted:     env("VINTED_URL", ""),
		Lang:       strings.ToLower(env("SITE_LANG", "it")),
		Note:       env("SITE_NOTE", ""),
		Password:   env("ADMIN_PASSWORD", ""),
		DataDir:    env("DATA_DIR", "data"),
		PublicAddr: env("PUBLIC_ADDR", ":8080"),
		AdminAddr:  env("ADMIN_ADDR", ":8081"),
		TCGURL:     env("TCGDEX_URL", ""),
		SyncHours:  envFloat("PRICE_SYNC_HOURS", 6),
		MinPrice:   envFloat("MIN_PRICE", 0),
		Visits:     strings.ToLower(env("VISIT_STATS", "on")) != "off",
	}
}

func healthcheck(addr string) int {
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return 1
	}
	c := http.Client{Timeout: 3 * time.Second}
	res, err := c.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		return 1
	}
	res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

func main() {
	cfg := loadConfig()
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		os.Exit(healthcheck(cfg.PublicAddr))
	}
	log.SetFlags(log.LstdFlags)

	store, err := OpenStore(filepath.Join(cfg.DataDir, "collection.json"))
	if err != nil {
		log.Fatal(err)
	}
	app := &App{cfg: cfg, store: store, tcg: NewTCG(cfg.TCGURL, cfg.Lang, filepath.Join(cfg.DataDir, "cache"))}

	if cfg.Visits {
		app.visits = OpenVisits(filepath.Join(cfg.DataDir, "visits.json"))
	}

	public, _ := fs.Sub(webFS, "web/public")
	admin, _ := fs.Sub(webFS, "web/admin")

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// Timeouts keep slow or stalled connections from piling up. The admin one is long because a price sync answers when it is done.
	servers := []*http.Server{{Addr: cfg.PublicAddr, Handler: app.publicHandler(public), ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout: 30 * time.Second, WriteTimeout: time.Minute, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 64 << 10}}
	if cfg.Password == "" {
		log.Print("ADMIN_PASSWORD is not set: the admin page is disabled")
	} else {
		servers = append(servers, &http.Server{Addr: cfg.AdminAddr, Handler: app.adminHandler(admin, public), ReadHeaderTimeout: 10 * time.Second,
			ReadTimeout: time.Minute, WriteTimeout: 10 * time.Minute, IdleTimeout: 2 * time.Minute, MaxHeaderBytes: 64 << 10})
		log.Printf("admin on %s (keep this port off the internet)", cfg.AdminAddr)
	}
	log.Printf("public site on %s", cfg.PublicAddr)

	errc := make(chan error, len(servers))
	for _, s := range servers {
		go func() {
			if err := s.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
				errc <- err
			}
		}()
	}
	go app.syncLoop(ctx)
	if app.visits != nil {
		go app.visits.Loop(ctx)
	}

	select {
	case err := <-errc:
		log.Fatal(err)
	case <-ctx.Done():
	}
	shut, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, s := range servers {
		_ = s.Shutdown(shut)
	}
	if app.visits != nil {
		_ = app.visits.Save()
	}
}
