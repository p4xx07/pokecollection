package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type App struct {
	cfg     Config
	store   *Store
	tcg     *TCG
	syncing atomic.Bool
	lim     limiter
	visits  *Visits
}

func nowStamp() string { return time.Now().UTC().Format(time.RFC3339) }

type apiError struct {
	status int
	msg    string
}

func (e *apiError) Error() string { return e.msg }

func badRequest(format string, a ...any) error {
	return &apiError{http.StatusBadRequest, fmt.Sprintf(format, a...)}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, err error) {
	var ae *apiError
	status := http.StatusInternalServerError
	if errors.As(err, &ae) {
		status = ae.status
	} else if errors.Is(err, errNotFound) {
		status = http.StatusNotFound
	}
	writeJSON(w, status, map[string]string{"error": err.Error()})
}

func readJSON(w http.ResponseWriter, r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 4<<20)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		return badRequest("invalid JSON body: %v", err)
	}
	return nil
}

func secure(csp string, h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", csp)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "no-cache")
		}
		h.ServeHTTP(w, r)
	})
}

const csp = "default-src 'self'; img-src 'self' https://assets.tcgdex.net data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'"

/* ── public site: read-only ─────────────────────────────────────────── */

type publicCard struct {
	ID       string   `json:"id"`
	Set      string   `json:"set"`
	SetName  string   `json:"setName"`
	SetTotal int      `json:"setTotal,omitempty"`
	SetDate  string   `json:"setDate,omitempty"`
	Number   string   `json:"number"`
	Name     string   `json:"name"`
	Rarity   string   `json:"rarity,omitempty"`
	Category string   `json:"category,omitempty"`
	Types    []string `json:"types,omitempty"`
	Kind     string   `json:"kind,omitempty"`
	Image    string   `json:"image,omitempty"`
	Variant  string   `json:"variant"`
	Qty      int      `json:"qty"` // copies a visitor can still ask for
	Reserved bool     `json:"reserved,omitempty"`
	Keep     bool     `json:"keep,omitempty"`
	Price    *float64 `json:"price,omitempty"`
	Note     string   `json:"note,omitempty"`
}

func (a *App) publicHandler(static fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("GET /api/collection", func(w http.ResponseWriter, r *http.Request) {
		out := struct {
			Owner     string       `json:"owner"`
			Vinted    string       `json:"vinted,omitempty"`
			Lang      string       `json:"lang"`
			Note      string       `json:"note,omitempty"`
			UpdatedAt string       `json:"updatedAt,omitempty"`
			Cards     []publicCard `json:"cards"`
			Wanted    []Wanted     `json:"wanted"`
			Showcase  []string     `json:"showcase"`
			Frames    []Frame      `json:"frames"`
		}{Showcase: []string{}, Frames: []Frame{}, Owner: a.cfg.Owner, Vinted: a.cfg.Vinted, Lang: a.cfg.Lang, Note: a.cfg.Note, Cards: []publicCard{}, Wanted: []Wanted{}}
		a.store.View(func(d *Data) {
			out.UpdatedAt = d.UpdatedAt
			for i := range d.Cards {
				c := &d.Cards[i]
				out.Cards = append(out.Cards, publicCard{
					ID: c.ID, Set: c.Set, SetName: c.SetName, SetTotal: c.SetTotal, SetDate: c.SetDate,
					Number: c.Number, Name: c.Name, Rarity: c.Rarity, Image: c.Image, Variant: c.Variant,
					Category: c.Category, Types: c.Types, Kind: c.Kind,
					Qty: max(0, c.Qty-c.Reserved), Reserved: c.Reserved > 0, Keep: c.Keep,
					Price: effPrice(c, a.cfg.MinPrice), Note: c.Note,
				})
			}
			out.Wanted = append(out.Wanted, d.Wanted...)
			for _, id := range d.Showcase {
				if d.card(id) != nil {
					out.Showcase = append(out.Showcase, id)
				}
			}
			for _, f := range d.Frames {
				f.Cards = append([]string{}, f.Cards...)
				for k, id := range f.Cards {
					if d.card(id) == nil {
						f.Cards[k] = ""
					}
				}
				out.Frames = append(out.Frames, f)
			}
		})
		writeJSON(w, http.StatusOK, out)
	})
	// The card list of a set in the collection, so the page can show what is missing from it.
	mux.HandleFunc("GET /api/sets/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, owned := r.PathValue("id"), false
		a.store.View(func(d *Data) {
			for i := range d.Cards {
				if d.Cards[i].Set == id {
					owned = true
					return
				}
			}
		})
		if !owned {
			writeErr(w, errNotFound)
			return
		}
		set, err := a.tcg.SetDetail(r.Context(), id)
		if err != nil {
			writeErr(w, err)
			return
		}
		type brief struct {
			Number string `json:"number"`
			Name   string `json:"name"`
			Image  string `json:"image,omitempty"`
		}
		out := struct {
			ID    string  `json:"id"`
			Cards []brief `json:"cards"`
		}{ID: set.ID, Cards: []brief{}}
		for _, c := range set.Cards {
			out.Cards = append(out.Cards, brief{Number: c.LocalID, Name: c.Name, Image: c.Image})
		}
		writeJSON(w, http.StatusOK, out)
	})
	mux.HandleFunc("POST /api/visit", a.visit)
	// The showcase has its own address so it can be linked on its own.
	for _, path := range []string{"GET /vetrina", "GET /showcase"} {
		mux.HandleFunc(path, func(w http.ResponseWriter, r *http.Request) { http.ServeFileFS(w, r, static, "binder.html") })
	}
	mux.Handle("/", http.FileServerFS(static))
	return secure(csp, mux)
}

/* ── admin: password protected, meant for the LAN only ──────────────── */

const sessionCookie = "pc_session"

func (a *App) sessionToken() string {
	m := hmac.New(sha256.New, []byte(a.cfg.Password))
	m.Write([]byte("pokecollection-admin-session"))
	return hex.EncodeToString(m.Sum(nil))
}

func same(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func (a *App) authed(r *http.Request) bool {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
		if same(strings.TrimPrefix(h, "Bearer "), a.cfg.Password) {
			return true
		}
		a.lim.fail(clientIP(r))
		return false
	}
	if c, err := r.Cookie(sessionCookie); err == nil {
		return same(c.Value, a.sessionToken())
	}
	return false
}

func (a *App) adminHandler(static, public fs.FS) http.Handler {
	mux := http.NewServeMux()
	auth := func(h func(w http.ResponseWriter, r *http.Request) error) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if a.locked(w, r) {
				return
			}
			if !a.authed(r) {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "not signed in"})
				return
			}
			if err := h(w, r); err != nil {
				writeErr(w, err)
			}
		})
	}
	mux.HandleFunc("POST /api/admin/login", a.login)
	mux.HandleFunc("POST /api/admin/logout", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: sessionCookie, Path: "/", MaxAge: -1})
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	})
	mux.Handle("GET /api/admin/state", auth(a.state))
	mux.Handle("GET /api/admin/sets", auth(a.sets))
	mux.Handle("GET /api/admin/lookup", auth(a.lookup))
	mux.Handle("GET /api/admin/sets/{id}", auth(func(w http.ResponseWriter, r *http.Request) error {
		set, err := a.tcg.SetDetail(r.Context(), r.PathValue("id"))
		if err != nil {
			return err
		}
		type brief struct {
			Number string `json:"number"`
			Name   string `json:"name"`
		}
		out := []brief{}
		for _, c := range set.Cards {
			out = append(out, brief{c.LocalID, c.Name})
		}
		writeJSON(w, http.StatusOK, out)
		return nil
	}))
	mux.Handle("POST /api/admin/import", auth(a.importCards))
	mux.Handle("PATCH /api/admin/cards/{id}", auth(a.patchCard))
	mux.Handle("DELETE /api/admin/cards/{id}", auth(a.deleteCard))
	mux.Handle("POST /api/admin/reserve", auth(a.reserve(+1)))
	mux.Handle("POST /api/admin/release", auth(a.reserve(-1)))
	mux.Handle("POST /api/admin/sell", auth(a.sell))
	mux.Handle("DELETE /api/admin/sales/{id}", auth(a.deleteSale))
	mux.Handle("POST /api/admin/wanted", auth(a.addWanted))
	mux.Handle("DELETE /api/admin/wanted/{id}", auth(a.deleteWanted))
	mux.Handle("PUT /api/admin/showcase", auth(a.setShowcase))
	mux.Handle("PUT /api/admin/frames", auth(a.setFrames))
	mux.Handle("GET /api/admin/export", auth(a.export))
	mux.Handle("GET /api/admin/visits", auth(func(w http.ResponseWriter, r *http.Request) error {
		out := []Visit{}
		if a.visits != nil {
			out = a.visits.List()
		}
		writeJSON(w, http.StatusOK, map[string]any{"visits": out})
		return nil
	}))
	mux.Handle("POST /api/admin/sync-prices", auth(func(w http.ResponseWriter, r *http.Request) error {
		n, err := a.SyncPrices(r.Context())
		if err != nil {
			return err
		}
		writeJSON(w, http.StatusOK, map[string]int{"updated": n})
		return nil
	}))
	mux.Handle("/pub/", http.StripPrefix("/pub/", http.FileServerFS(public)))
	mux.Handle("/", http.FileServerFS(static))
	return secure(csp, sameOrigin(mux))
}

func (a *App) login(w http.ResponseWriter, r *http.Request) {
	if a.locked(w, r) {
		return
	}
	var in struct {
		Password string `json:"password"`
	}
	if err := readJSON(w, r, &in); err != nil {
		writeErr(w, err)
		return
	}
	if !same(in.Password, a.cfg.Password) {
		a.lim.fail(clientIP(r))
		time.Sleep(700 * time.Millisecond) // slows down guessing
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "wrong password"})
		return
	}
	a.lim.ok(clientIP(r))
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: a.sessionToken(), Path: "/", HttpOnly: true,
		SameSite: http.SameSiteStrictMode, MaxAge: 60 * 60 * 24 * 90,
	})
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (a *App) state(w http.ResponseWriter, r *http.Request) error {
	var d Data
	a.store.View(func(src *Data) {
		d = *src
		d.Cards = append([]Card{}, src.Cards...)
		d.Wanted = append([]Wanted{}, src.Wanted...)
		d.Sales = append([]Sale{}, src.Sales...)
		d.Showcase = append([]string{}, src.Showcase...)
		d.Frames = append([]Frame{}, src.Frames...)
	})
	writeJSON(w, http.StatusOK, map[string]any{
		"owner": a.cfg.Owner, "vinted": a.cfg.Vinted, "lang": a.cfg.Lang,
		"minPrice": a.cfg.MinPrice, "syncHours": a.cfg.SyncHours, "syncing": a.syncing.Load(),
		"data": d,
	})
	return nil
}

func (a *App) sets(w http.ResponseWriter, r *http.Request) error {
	if r.URL.Query().Get("full") != "" {
		if err := a.tcg.Enrich(r.Context()); err != nil {
			return err
		}
	}
	sets, err := a.tcg.Sets(r.Context())
	if err != nil {
		return err
	}
	if q := norm(r.URL.Query().Get("q")); q != "" {
		var f []SetInfo
		for _, s := range sets {
			if strings.Contains(norm(s.Name), q) || strings.Contains(norm(s.ID), q) || norm(s.Abbr) == q {
				f = append(f, s)
			}
		}
		sets = f
	}
	if sets == nil {
		sets = []SetInfo{}
	}
	writeJSON(w, http.StatusOK, sets)
	return nil
}

/* ── adding cards ───────────────────────────────────────────────────── */

// flex accepts a JSON string or number, because LLMs write card numbers both ways.
type flex string

func (f *flex) UnmarshalJSON(b []byte) error {
	var s string
	if json.Unmarshal(b, &s) == nil {
		*f = flex(s)
		return nil
	}
	var n json.Number
	if err := json.Unmarshal(b, &n); err != nil {
		return err
	}
	*f = flex(n.String())
	return nil
}

type importItem struct {
	Set     string   `json:"set"`     // TCGdex id, printed abbreviation or set name
	Number  flex     `json:"number"`  // "125", "125/182", "TG05"
	Total   int      `json:"total"`   // printed set size, optional
	Name    string   `json:"name"`    // name as read from the card, optional, used as a check
	Variant string   `json:"variant"` // normal | holo | reverse, optional
	Qty     int      `json:"qty"`     // default 1
	Price   *float64 `json:"price"`   // manual price, optional
	Note    string   `json:"note"`
	Keep    bool     `json:"keep"`
}

type importResult struct {
	Index    int      `json:"index"`
	OK       bool     `json:"ok"`
	Error    string   `json:"error,omitempty"`
	Warnings []string `json:"warnings,omitempty"`
	Card     *Card    `json:"card,omitempty"`
	Variants []string `json:"variants,omitempty"`
	Added    int      `json:"added,omitempty"`
	NewQty   int      `json:"newQty,omitempty"`
}

// resolve turns what was read from a card into a full Card using TCGdex.
func (a *App) resolve(ctx context.Context, it importItem) (res importResult) {
	number, total := splitNumber(string(it.Number))
	if it.Total > 0 {
		total = it.Total
	}
	if number == "" || strings.Contains(number, "?") {
		res.Error = "the card number could not be read"
		return
	}
	set, err := a.tcg.ResolveSet(ctx, it.Set, total)
	if err != nil {
		res.Error = err.Error()
		return
	}
	tc, det, err := a.tcg.Card(ctx, set.ID, number)
	if err != nil {
		res.Error = err.Error()
		if errors.Is(err, errNotFound) {
			res.Error = fmt.Sprintf("card %s of %s is not on TCGdex", number, set.Name)
		}
		return
	}
	for _, v := range []string{"normal", "holo", "reverse"} {
		if tc.has(v) {
			res.Variants = append(res.Variants, v)
		}
	}
	variant := normVariant(it.Variant)
	switch {
	case strings.TrimSpace(it.Variant) == "":
		variant = tc.defaultVariant()
	case variant == "":
		res.Error = fmt.Sprintf("unknown variant %q (use normal, holo or reverse)", it.Variant)
		return
	case len(res.Variants) > 0 && !tc.has(variant):
		res.Warnings = append(res.Warnings, fmt.Sprintf("TCGdex lists this card only as %s, not %s", strings.Join(res.Variants, "/"), variant))
	}
	if it.Name != "" {
		got, want := norm(it.Name), norm(tc.Name)
		if !strings.Contains(got, want) && !strings.Contains(want, got) {
			res.Warnings = append(res.Warnings, fmt.Sprintf("name read as %q but %s %s is %q", it.Name, set.Name, tc.LocalID, tc.Name))
		}
	}
	if total > 0 && det.Official > 0 && total != det.Official {
		res.Warnings = append(res.Warnings, fmt.Sprintf("printed set size %d but %s has %d", total, det.Name, det.Official))
	}
	qty := it.Qty
	if qty == 0 {
		qty = 1
	}
	if qty < 0 {
		res.Error = "qty must be positive"
		return
	}
	if it.Price != nil && *it.Price < 0 {
		res.Error = "price must not be negative"
		return
	}
	res.OK = true
	res.Added = qty
	res.Card = &Card{
		ID: cardID(tc.ID, variant), TCGID: tc.ID, Set: det.ID, SetName: det.Name, SetTotal: det.Official,
		SetDate: det.Released, Number: tc.LocalID, Name: tc.Name, Rarity: tc.Rarity, Image: tc.Image,
		Variant: variant, Qty: qty, Keep: it.Keep, Price: it.Price, Market: tc.market(variant),
		Note: strings.TrimSpace(it.Note), Added: nowStamp(),
	}
	res.Card.Category, res.Card.Types, res.Card.Kind = tc.classify()
	return
}

func (a *App) resolveAll(ctx context.Context, items []importItem) []importResult {
	out := make([]importResult, len(items))
	sem := make(chan struct{}, 6)
	var wg sync.WaitGroup
	for i := range items {
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			out[i] = a.resolve(ctx, items[i])
			out[i].Index = i
		}()
	}
	wg.Wait()
	return out
}

// importCards adds cards. With dryRun nothing is saved, and the answer shows
// what would happen. Without it, only rows that resolved are saved.
func (a *App) importCards(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Items  []importItem `json:"items"`
		DryRun bool         `json:"dryRun"`
	}
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	if len(in.Items) == 0 {
		return badRequest("items is empty")
	}
	if len(in.Items) > 2000 {
		return badRequest("at most 2000 items per import")
	}
	results := a.resolveAll(r.Context(), in.Items)
	apply := func(d *Data) error {
		for i := range results {
			res := &results[i]
			if !res.OK {
				continue
			}
			if cur := d.card(res.Card.ID); cur != nil {
				cur.Qty += res.Added
				cur.Market = res.Card.Market
				if res.Card.Price != nil {
					cur.Price = res.Card.Price
				}
				if res.Card.Note != "" {
					cur.Note = res.Card.Note
				}
				res.NewQty = cur.Qty
			} else {
				d.Cards = append(d.Cards, *res.Card)
				res.NewQty = res.Added
			}
		}
		return nil
	}
	if in.DryRun {
		var scratch Data
		a.store.View(func(d *Data) { scratch.Cards = append([]Card{}, d.Cards...) })
		_ = apply(&scratch)
	} else if err := a.store.Update(apply); err != nil {
		return err
	}
	ok := 0
	for _, res := range results {
		if res.OK {
			ok++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"dryRun": in.DryRun, "ok": ok, "failed": len(results) - ok, "results": results})
	return nil
}

// lookup previews one card without saving anything.
func (a *App) lookup(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	res := a.resolve(r.Context(), importItem{Set: q.Get("set"), Number: flex(q.Get("number")), Variant: q.Get("variant")})
	if !res.OK {
		return badRequest("%s", res.Error)
	}
	writeJSON(w, http.StatusOK, res)
	return nil
}

func (a *App) patchCard(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	var in struct {
		Qty       *int            `json:"qty"`
		Reserved  *int            `json:"reserved"`
		Keep      *bool           `json:"keep"`
		Note      *string         `json:"note"`
		Variant   *string         `json:"variant"`
		Condition *string         `json:"condition"`
		Lang      *string         `json:"lang"`
		Price     json.RawMessage `json:"price"` // number sets it, null clears it
	}
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	if in.Condition != nil {
		if _, ok := conditionNames[*in.Condition]; !ok {
			return badRequest("unknown condition %q (mt, nm, ex, gd, lp, pl, po)", *in.Condition)
		}
	}
	if in.Lang != nil {
		if _, ok := languageNames[*in.Lang]; !ok {
			return badRequest("unknown language %q (it, en, fr, de, es, pt, ja, ko, zh)", *in.Lang)
		}
	}
	var newVariant string
	var market *float64
	if in.Variant != nil {
		if newVariant = normVariant(*in.Variant); newVariant == "" {
			return badRequest("unknown variant %q", *in.Variant)
		}
		var tcgID string
		a.store.View(func(d *Data) {
			if c := d.card(id); c != nil {
				tcgID = c.TCGID
			}
		})
		if tcgID != "" {
			if tc, err := a.tcg.CardByID(r.Context(), tcgID); err == nil {
				market = tc.market(newVariant)
			}
		}
	}
	var out Card
	err := a.store.Update(func(d *Data) error {
		c := d.card(id)
		if c == nil {
			return errNotFound
		}
		if in.Qty != nil {
			if *in.Qty < 0 {
				return badRequest("qty must not be negative")
			}
			c.Qty = *in.Qty
		}
		if in.Reserved != nil {
			c.Reserved = *in.Reserved
		}
		c.Reserved = max(0, min(c.Reserved, c.Qty))
		if in.Keep != nil {
			c.Keep = *in.Keep
		}
		if in.Note != nil {
			c.Note = strings.TrimSpace(*in.Note)
		}
		if in.Condition != nil {
			c.Condition = *in.Condition
		}
		if in.Lang != nil {
			c.Lang = *in.Lang
		}
		if len(in.Price) > 0 {
			if string(in.Price) == "null" {
				c.Price = nil
			} else {
				var p float64
				if err := json.Unmarshal(in.Price, &p); err != nil || p < 0 {
					return badRequest("price must be a non-negative number or null")
				}
				c.Price = &p
			}
		}
		if newVariant != "" && newVariant != c.Variant {
			nid := cardID(c.TCGID, newVariant)
			if d.card(nid) != nil {
				return badRequest("you already have this card as %s; change that entry instead", newVariant)
			}
			c.ID, c.Variant, c.Market = nid, newVariant, market
		}
		out = *c
		if c.Qty == 0 {
			d.removeCard(c.ID)
		}
		return nil
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, out)
	return nil
}

func (a *App) deleteCard(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	err := a.store.Update(func(d *Data) error {
		if d.card(id) == nil {
			return errNotFound
		}
		d.removeCard(id)
		return nil
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	return nil
}

/* ── requests: reserve, release, sell ───────────────────────────────── */

type lineItem struct {
	ID    string   `json:"id"`
	Qty   int      `json:"qty"`
	Price *float64 `json:"price"` // unit price, sell only
}

func checkItems(d *Data, items []lineItem) error {
	if len(items) == 0 {
		return badRequest("items is empty")
	}
	for i := range items {
		if items[i].Qty == 0 {
			items[i].Qty = 1
		}
		if items[i].Qty < 0 {
			return badRequest("qty must be positive")
		}
		if d.card(items[i].ID) == nil {
			return badRequest("no card with id %q in the collection", items[i].ID)
		}
	}
	return nil
}

func (a *App) reserve(sign int) func(w http.ResponseWriter, r *http.Request) error {
	return func(w http.ResponseWriter, r *http.Request) error {
		var in struct {
			Items []lineItem `json:"items"`
		}
		if err := readJSON(w, r, &in); err != nil {
			return err
		}
		err := a.store.Update(func(d *Data) error {
			if err := checkItems(d, in.Items); err != nil {
				return err
			}
			for _, it := range in.Items {
				c := d.card(it.ID)
				if sign > 0 && c.Reserved+it.Qty > c.Qty {
					return badRequest("%s: only %d of %d not yet reserved", c.Name, c.Qty-c.Reserved, c.Qty)
				}
				c.Reserved = max(0, c.Reserved+sign*it.Qty)
			}
			return nil
		})
		if err != nil {
			return err
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return nil
	}
}

func (a *App) sell(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Items []lineItem `json:"items"`
		Total *float64   `json:"total"`
		Buyer string     `json:"buyer"`
		Note  string     `json:"note"`
		Kind  string     `json:"kind"`
	}
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	kind := strings.ToLower(strings.TrimSpace(in.Kind))
	if kind == "" {
		kind = "sold"
	}
	if kind != "sold" && kind != "traded" {
		return badRequest("kind must be sold or traded")
	}
	var sale Sale
	err := a.store.Update(func(d *Data) error {
		if err := checkItems(d, in.Items); err != nil {
			return err
		}
		sale = Sale{
			ID: strconv.FormatInt(time.Now().UnixNano(), 36), Date: nowStamp(), Kind: kind,
			Buyer: strings.TrimSpace(in.Buyer), Note: strings.TrimSpace(in.Note),
		}
		sum := 0.0
		for _, it := range in.Items {
			c := d.card(it.ID)
			if c == nil || it.Qty > c.Qty {
				have := 0
				if c != nil {
					have = c.Qty
				}
				return badRequest("%s: selling %d but you own %d", it.ID, it.Qty, have)
			}
			price := 0.0
			if it.Price != nil {
				price = *it.Price
			} else if p := effPrice(c, a.cfg.MinPrice); p != nil {
				price = *p
			}
			snap := *c
			snap.Reserved = 0
			sale.Items = append(sale.Items, SaleItem{Card: snap, Qty: it.Qty, Price: round2(price)})
			sum += price * float64(it.Qty)
			c.Qty -= it.Qty
			c.Reserved = max(0, min(c.Reserved-it.Qty, c.Qty))
			if c.Qty == 0 {
				d.removeCard(c.ID)
			}
		}
		sale.Total = round2(sum)
		if in.Total != nil {
			sale.Total = round2(*in.Total)
		}
		d.Sales = append(d.Sales, sale)
		return nil
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, sale)
	return nil
}

// deleteSale removes a history entry. With ?restore=1 the cards go back
// into the collection, which undoes a sale recorded by mistake.
func (a *App) deleteSale(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	restore := r.URL.Query().Get("restore") != ""
	err := a.store.Update(func(d *Data) error {
		for i, s := range d.Sales {
			if s.ID != id {
				continue
			}
			if restore {
				for _, it := range s.Items {
					if c := d.card(it.Card.ID); c != nil {
						c.Qty += it.Qty
					} else {
						c := it.Card
						c.Qty, c.Reserved = it.Qty, 0
						d.Cards = append(d.Cards, c)
					}
				}
			}
			d.Sales = append(d.Sales[:i], d.Sales[i+1:]...)
			return nil
		}
		return errNotFound
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	return nil
}

/* ── wanted list ────────────────────────────────────────────────────── */

func (a *App) addWanted(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Set    string `json:"set"`
		Number flex   `json:"number"`
		Note   string `json:"note"`
	}
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	res := a.resolve(r.Context(), importItem{Set: in.Set, Number: in.Number})
	if !res.OK {
		return badRequest("%s", res.Error)
	}
	c := res.Card
	want := Wanted{ID: c.TCGID, Set: c.Set, SetName: c.SetName, SetTotal: c.SetTotal, Number: c.Number, Name: c.Name, Image: c.Image, Note: strings.TrimSpace(in.Note)}
	err := a.store.Update(func(d *Data) error {
		for i := range d.Wanted {
			if d.Wanted[i].ID == want.ID {
				d.Wanted[i] = want
				return nil
			}
		}
		d.Wanted = append(d.Wanted, want)
		return nil
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, want)
	return nil
}

// setShowcase replaces the list of cards on the showcase page, in binder order.
func (a *App) setShowcase(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		IDs []string `json:"ids"`
	}
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	if len(in.IDs) > 360 {
		return badRequest("the showcase holds at most 360 cards")
	}
	ids := []string{}
	err := a.store.Update(func(d *Data) error {
		seen := map[string]bool{}
		for _, id := range in.IDs {
			if seen[id] {
				continue
			}
			if d.card(id) == nil {
				return badRequest("no card with id %q in the collection", id)
			}
			seen[id] = true
			ids = append(ids, id)
		}
		d.Showcase = ids
		return nil
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]any{"ids": ids})
	return nil
}

// setFrames replaces the frames on the showcase page, in display order.
func (a *App) setFrames(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Frames []Frame `json:"frames"`
	}
	if err := readJSON(w, r, &in); err != nil {
		return err
	}
	if len(in.Frames) > 60 {
		return badRequest("at most 60 frames")
	}
	frames := []Frame{}
	err := a.store.Update(func(d *Data) error {
		used := map[string]bool{}
		for i, f := range in.Frames {
			slots, ok := frameSlots[f.Style]
			if !ok {
				return badRequest("frame %d: unknown shape %q (single, trio, diamond, ball, shield, poster)", i+1, f.Style)
			}
			if f.Color == "" {
				f.Color = "gold"
			}
			if !frameColors[f.Color] {
				return badRequest("frame %d: unknown colour %q (gold, silver, crimson, emerald, violet, azure, rose, night)", i+1, f.Color)
			}
			if !framePatterns[f.Pattern] {
				return badRequest("frame %d: unknown pattern %q (stars, sparkles, bolts, flames, drops, leaves, hearts, moons, rings)", i+1, f.Pattern)
			}
			cards := make([]string, slots)
			for k := 0; k < slots && k < len(f.Cards); k++ {
				if id := f.Cards[k]; id != "" {
					if d.card(id) == nil {
						return badRequest("frame %d: no card with id %q in the collection", i+1, id)
					}
					cards[k] = id
				}
			}
			f.Cards = cards
			f.Name = strings.TrimSpace(f.Name)
			if len([]rune(f.Name)) > 60 {
				f.Name = string([]rune(f.Name)[:60])
			}
			if f.ID == "" || used[f.ID] {
				f.ID = fmt.Sprintf("f%d-%d", time.Now().UnixMilli(), i)
			}
			used[f.ID] = true
			frames = append(frames, f)
		}
		d.Frames = frames
		return nil
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]any{"frames": frames})
	return nil
}

func (a *App) deleteWanted(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	err := a.store.Update(func(d *Data) error {
		for i := range d.Wanted {
			if d.Wanted[i].ID == id {
				d.Wanted = append(d.Wanted[:i], d.Wanted[i+1:]...)
				return nil
			}
		}
		return errNotFound
	})
	if err != nil {
		return err
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
	return nil
}

/* ── price sync ─────────────────────────────────────────────────────── */

// SyncPrices refreshes the market price of every card from TCGdex and
// returns how many entries changed.
func (a *App) SyncPrices(ctx context.Context) (int, error) {
	if !a.syncing.CompareAndSwap(false, true) {
		return 0, &apiError{http.StatusConflict, "a price sync is already running"}
	}
	defer a.syncing.Store(false)

	seen := map[string]bool{}
	var ids []string
	a.store.View(func(d *Data) {
		for _, c := range d.Cards {
			if !seen[c.TCGID] {
				seen[c.TCGID] = true
				ids = append(ids, c.TCGID)
			}
		}
	})
	sort.Strings(ids)
	fresh := map[string]*tcgCard{}
	var mu sync.Mutex
	var firstErr error
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	for _, id := range ids {
		if ctx.Err() != nil {
			break
		}
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			tc, err := a.tcg.CardByID(ctx, id)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				if firstErr == nil && !errors.Is(err, errNotFound) {
					firstErr = err
				}
				return
			}
			fresh[id] = tc
		}()
	}
	wg.Wait()
	if len(fresh) == 0 && firstErr != nil {
		return 0, firstErr
	}
	changed := 0
	err := a.store.Update(func(d *Data) error {
		for i := range d.Cards {
			c := &d.Cards[i]
			tc := fresh[c.TCGID]
			if tc == nil {
				continue
			}
			m := tc.market(c.Variant)
			if m != nil && (c.Market == nil || *c.Market != *m) {
				c.Market = m
				changed++
			}
			if c.Image == "" && tc.Image != "" {
				c.Image = tc.Image
			}
			if c.Category == "" { // cards saved before the filters existed
				c.Category, c.Types, c.Kind = tc.classify()
			}
		}
		d.PricesSyncedAt = nowStamp()
		return nil
	})
	return changed, err
}

// syncLoop keeps prices fresh for as long as the server runs.
func (a *App) syncLoop(ctx context.Context) {
	every := time.Duration(a.cfg.SyncHours * float64(time.Hour))
	if every <= 0 {
		return
	}
	for {
		var last time.Time
		a.store.View(func(d *Data) { last, _ = time.Parse(time.RFC3339, d.PricesSyncedAt) })
		wait := max(0, time.Until(last.Add(every)))
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait + 5*time.Second):
		}
		if n, err := a.SyncPrices(ctx); err != nil {
			log.Printf("price sync failed: %v", err)
			select { // do not hammer TCGdex while it is down
			case <-ctx.Done():
				return
			case <-time.After(15 * time.Minute):
			}
		} else {
			log.Printf("price sync done, %d prices changed", n)
		}
	}
}
