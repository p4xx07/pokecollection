package main

import (
	"encoding/csv"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"sync"
	"time"
)

/* ── marketplace export ─────────────────────────────────────────────── */

// Conditions use the Cardmarket scale; CardTrader names the same seven grades differently.
var conditionNames = map[string][2]string{ // code: {Cardmarket, CardTrader}
	"mt": {"MT", "Mint"}, "nm": {"NM", "Near Mint"}, "ex": {"EX", "Slightly Played"}, "gd": {"GD", "Moderately Played"},
	"lp": {"LP", "Played"}, "pl": {"PL", "Heavily Played"}, "po": {"PO", "Poor"},
}

var languageNames = map[string]string{
	"it": "Italian", "en": "English", "fr": "French", "de": "German", "es": "Spanish", "pt": "Portuguese",
	"ja": "Japanese", "ko": "Korean", "zh": "Chinese",
}

func (a *App) cardCondition(c *Card) string {
	if c.Condition != "" {
		return c.Condition
	}
	return "nm"
}

func (a *App) cardLang(c *Card) string {
	if c.Lang != "" {
		return c.Lang
	}
	if _, ok := languageNames[a.cfg.Lang]; ok {
		return a.cfg.Lang
	}
	return "en"
}

// export writes the cards that are for sale right now as a CSV file to upload
// to a marketplace: not kept, not reserved, and with a price.
func (a *App) export(w http.ResponseWriter, r *http.Request) error {
	market := r.URL.Query().Get("market")
	if market != "cardtrader" && market != "cardmarket" {
		return badRequest("market must be cardtrader or cardmarket")
	}
	var cards []Card
	a.store.View(func(d *Data) { cards = append(cards, d.Cards...) })
	sort.SliceStable(cards, func(i, j int) bool {
		if cards[i].SetName != cards[j].SetName {
			return cards[i].SetName < cards[j].SetName
		}
		return cards[i].Number < cards[j].Number
	})
	yes := func(b bool) string {
		if b {
			return "true"
		}
		return ""
	}
	header := []string{"Expansion Code", "Expansion Name", "Collector Number", "Name", "Quantity", "Language", "Condition", "Foil", "Reverse", "Price", "Description"}
	if market == "cardmarket" {
		header = []string{"Name", "Expansion", "Number", "Quantity", "Language", "Condition", "Foil", "Reverse Holo", "Price", "Comments"}
	}
	rows := [][]string{header}
	for i := range cards {
		c := &cards[i]
		price := effPrice(c, a.cfg.MinPrice)
		qty := c.Qty - c.Reserved
		if c.Keep || qty <= 0 || price == nil {
			continue
		}
		q, p := strconv.Itoa(qty), strconv.FormatFloat(*price, 'f', 2, 64)
		cond, lang := conditionNames[a.cardCondition(c)], a.cardLang(c)
		if market == "cardmarket" {
			rows = append(rows, []string{c.Name, c.SetName, c.Number, q, languageNames[lang], cond[0], yes(c.Variant == "holo"), yes(c.Variant == "reverse"), p, c.Note})
		} else {
			rows = append(rows, []string{c.Set, c.SetName, c.Number, c.Name, q, lang, cond[1], yes(c.Variant == "holo"), yes(c.Variant == "reverse"), p, c.Note})
		}
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="pokecollection-%s-%s.csv"`, market, time.Now().Format("2006-01-02")))
	return csv.NewWriter(w).WriteAll(rows)
}

/* ── admin hardening ────────────────────────────────────────────────── */

// sameOrigin refuses requests that change data when a browser says they come
// from another site. Clients that are not browsers send neither header.
func sameOrigin(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			site := r.Header.Get("Sec-Fetch-Site")
			bad := site != "" && site != "same-origin" && site != "none"
			if o := r.Header.Get("Origin"); o != "" {
				if u, err := url.Parse(o); err != nil || u.Host != r.Host {
					bad = true
				}
			}
			if bad {
				writeJSON(w, http.StatusForbidden, map[string]string{"error": "request from another site refused"})
				return
			}
		}
		h.ServeHTTP(w, r)
	})
}

// limiter locks an address out after repeated wrong passwords: five tries are
// free, then each further failure blocks it for a minute, doubling up to an hour.
type limiter struct {
	mu  sync.Mutex
	ips map[string]*attempts
}

type attempts struct {
	fails int
	until time.Time
	last  time.Time
}

const freeTries = 5

func clientIP(r *http.Request) string {
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}

// wait is how long the address still has to wait, zero if it may try.
func (l *limiter) wait(ip string) time.Duration {
	l.mu.Lock()
	defer l.mu.Unlock()
	if at := l.ips[ip]; at != nil {
		return max(0, time.Until(at.until))
	}
	return 0
}

func (l *limiter) fail(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if l.ips == nil {
		l.ips = map[string]*attempts{}
	}
	if len(l.ips) > 10000 { // forget old entries before the map grows without bound
		for k, at := range l.ips {
			if now.Sub(at.last) > time.Hour {
				delete(l.ips, k)
			}
		}
	}
	at := l.ips[ip]
	if at == nil || now.Sub(at.last) > time.Hour {
		at = &attempts{}
		l.ips[ip] = at
	}
	at.fails++
	at.last = now
	if over := at.fails - freeTries; over >= 0 {
		at.until = now.Add(min(time.Hour, time.Minute<<min(over, 6)))
	}
}

func (l *limiter) ok(ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.ips, ip)
}

// locked answers 429 and reports true while the address is locked out.
func (a *App) locked(w http.ResponseWriter, r *http.Request) bool {
	d := a.lim.wait(clientIP(r))
	if d <= 0 {
		return false
	}
	w.Header().Set("Retry-After", strconv.Itoa(int(d.Seconds())+1))
	writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": fmt.Sprintf("too many wrong passwords, try again in %s", d.Round(time.Second))})
	return true
}
