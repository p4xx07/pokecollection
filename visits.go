package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Visit is one thing a visitor did on the public site. No address is kept: Who is a hash that changes every day.
type Visit struct {
	T    time.Time `json:"t"`
	Kind string    `json:"kind"` // view, copy (copied the request message), vinted (opened the Vinted profile)
	Page string    `json:"page,omitempty"`
	Src  string    `json:"src,omitempty"` // tag on the link, e.g. ?da=vinted
	Ref  string    `json:"ref,omitempty"` // site the visitor came from
	Dev  string    `json:"dev,omitempty"` // phone, tablet, desktop
	Who  string    `json:"who"`
	LAN  bool      `json:"lan,omitempty"` // from the owner's own network
	N    int       `json:"n,omitempty"`   // cards in the copied request
}

const (
	maxVisits     = 20000 // oldest entries are dropped beyond this
	visitsPerTurn = 60    // events one visitor may log in ten minutes
)

type visitFile struct {
	Salt   string  `json:"salt"`
	Day    string  `json:"day"`
	Visits []Visit `json:"visits"`
}

type Visits struct {
	mu     sync.Mutex
	path   string
	f      visitFile
	dirty  bool
	counts map[string]int
	turn   time.Time
}

func OpenVisits(path string) *Visits {
	v := &Visits{path: path, counts: map[string]int{}}
	if b, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(b, &v.f)
	}
	return v
}

// who hashes address and browser with a salt that is replaced every day, so a visitor cannot be followed across days.
func (v *Visits) who(now time.Time, ip, ua string) string {
	if day := now.Format("2006-01-02"); v.f.Day != day || v.f.Salt == "" {
		b := make([]byte, 16)
		_, _ = rand.Read(b)
		v.f.Salt, v.f.Day = hex.EncodeToString(b), day
	}
	sum := sha256.Sum256([]byte(v.f.Salt + "|" + ip + "|" + ua))
	return hex.EncodeToString(sum[:6])
}

func (v *Visits) Add(now time.Time, ip, ua string, e Visit) {
	v.mu.Lock()
	defer v.mu.Unlock()
	e.T, e.Who = now.UTC().Truncate(time.Second), v.who(now, ip, ua)
	if now.Sub(v.turn) > 10*time.Minute {
		v.turn, v.counts = now, map[string]int{}
	}
	if v.counts[e.Who]++; v.counts[e.Who] > visitsPerTurn {
		return
	}
	v.f.Visits = append(v.f.Visits, e)
	if extra := len(v.f.Visits) - maxVisits; extra > 0 {
		v.f.Visits = append([]Visit(nil), v.f.Visits[extra:]...)
	}
	v.dirty = true
}

func (v *Visits) List() []Visit {
	v.mu.Lock()
	defer v.mu.Unlock()
	return append([]Visit{}, v.f.Visits...)
}

func (v *Visits) Save() error {
	v.mu.Lock()
	defer v.mu.Unlock()
	if !v.dirty {
		return nil
	}
	b, err := json.Marshal(v.f)
	if err != nil {
		return err
	}
	tmp := v.path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, v.path); err != nil {
		return err
	}
	v.dirty = false
	return nil
}

// Loop writes new visits to disk every few seconds instead of on every request.
func (v *Visits) Loop(ctx context.Context) {
	t := time.NewTicker(10 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			_ = v.Save()
			return
		case <-t.C:
			_ = v.Save()
		}
	}
}

// visitorIP is the visitor's address. Behind a reverse proxy the connection comes from a private address and the real one is in a header.
func visitorIP(r *http.Request) string {
	ip := clientIP(r)
	if p := net.ParseIP(ip); p == nil || !(p.IsLoopback() || p.IsPrivate()) {
		return ip
	}
	for _, h := range []string{"CF-Connecting-IP", "X-Real-IP", "X-Forwarded-For"} {
		first := strings.TrimSpace(strings.Split(r.Header.Get(h), ",")[0])
		if net.ParseIP(first) != nil {
			return first
		}
	}
	return ip
}

var (
	srcTag  = regexp.MustCompile(`^[a-z0-9_-]{1,24}$`)
	botUA   = regexp.MustCompile(`(?i)bot|crawl|spider|preview|headless|monitor|curl|wget|python|scrapy|lighthouse`)
	pageOK  = regexp.MustCompile(`^/[a-zA-Z0-9/_.-]{0,60}$`)
	visitOK = map[string]bool{"view": true, "copy": true, "vinted": true}
)

func device(ua string) string {
	switch {
	case strings.Contains(ua, "iPad") || strings.Contains(ua, "Tablet"):
		return "tablet"
	case strings.Contains(ua, "Mobi") || strings.Contains(ua, "Android") || strings.Contains(ua, "iPhone"):
		return "phone"
	}
	return "desktop"
}

// visit records a page view or an action. The pages call it themselves, so most crawlers never get here.
func (a *App) visit(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusNoContent)
	ua := r.UserAgent()
	if a.visits == nil || ua == "" || botUA.MatchString(ua) {
		return
	}
	var in struct {
		Kind, Page, Ref, Src string
		N                    int
	}
	if json.NewDecoder(http.MaxBytesReader(nil, r.Body, 2048)).Decode(&in) != nil || !visitOK[in.Kind] {
		return
	}
	e := Visit{Kind: in.Kind, Dev: device(ua)}
	if pageOK.MatchString(in.Page) {
		e.Page = in.Page
	}
	if s := strings.ToLower(in.Src); srcTag.MatchString(s) {
		e.Src = s
	}
	if u, err := url.Parse(in.Ref); err == nil && u.Hostname() != "" && u.Host != r.Host && len(u.Hostname()) <= 64 {
		e.Ref = strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
		if e.Src == "" && strings.Contains(e.Ref, "vinted") {
			e.Src = "vinted"
		}
	}
	if in.Kind == "copy" && in.N > 0 && in.N < 10000 {
		e.N = in.N
	}
	ip := visitorIP(r)
	if p := net.ParseIP(ip); p != nil {
		e.LAN = p.IsLoopback() || p.IsPrivate()
	}
	a.visits.Add(time.Now(), ip, ua, e)
}
