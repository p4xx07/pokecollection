package main

import (
	"bytes"
	"encoding/json"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

// fakeTCG serves the few TCGdex answers the tests need.
func fakeTCG(t *testing.T) *httptest.Server {
	t.Helper()
	routes := map[string]string{
		"/it/sets": `[
			{"id":"sv04","name":"Paradosso Temporale","cardCount":{"total":266,"official":182}},
			{"id":"me06","name":"Dominio Delta ","cardCount":{"total":141,"official":103}}]`,
		"/it/sets/sv04": `{"id":"sv04","name":"Paradosso Temporale","releaseDate":"2023-11-03",
			"cardCount":{"official":182,"total":266},"abbreviation":{"official":"PAR"},
			"cards":[{"id":"sv04-001","localId":"001","name":"Surskit","image":"https://assets.tcgdex.net/it/sv/sv04/001"},
			         {"id":"sv04-125","localId":"125","name":"Steelix","image":"https://assets.tcgdex.net/it/sv/sv04/125"}]}`,
		"/it/sets/me06": `{"id":"me06","name":"Dominio Delta ","releaseDate":"2026-11-01",
			"cardCount":{"official":103,"total":141},"abbreviation":{"official":"DDE"},"cards":[]}`,
		"/it/cards/sv04-125": `{"id":"sv04-125","localId":"125","name":"Steelix","rarity":"Rara",
			"image":"https://assets.tcgdex.net/it/sv/sv04/125",
			"set":{"id":"sv04","name":"Paradosso Temporale","cardCount":{"official":182,"total":266}},
			"category":"Pokémon","types":["Metallo"],"stage":"Livello 1",
			"variants":{"firstEdition":false,"holo":true,"normal":false,"reverse":true},
			"pricing":{"cardmarket":{"unit":"EUR","trend":0.1,"avg30":0.11,"trend-holo":0.19,"avg-holo":null},"tcgplayer":null}}`,
		"/it/cards/sv04-001": `{"id":"sv04-001","localId":"001","name":"Surskit","rarity":"Comune",
			"image":"https://assets.tcgdex.net/it/sv/sv04/001",
			"set":{"id":"sv04","name":"Paradosso Temporale","cardCount":{"official":182,"total":266}},
			"variants":{"holo":false,"normal":true,"reverse":true},
			"pricing":{"cardmarket":{"trend":0.03,"trend-holo":0.12}}}`,
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, ok := routes[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(srv.Close)
	return srv
}

type harness struct {
	t      *testing.T
	app    *App
	public http.Handler
	admin  http.Handler
}

func newHarness(t *testing.T, minPrice float64) *harness {
	t.Helper()
	dir := t.TempDir()
	store, err := OpenStore(filepath.Join(dir, "collection.json"))
	if err != nil {
		t.Fatal(err)
	}
	cfg := Config{Owner: "Ash", Lang: "it", Password: "secret", MinPrice: minPrice}
	app := &App{cfg: cfg, store: store, tcg: NewTCG(fakeTCG(t).URL, "it", filepath.Join(dir, "cache"))}
	var static fs.FS = fstest.MapFS{"index.html": {Data: []byte("hi")}, "binder.html": {Data: []byte("binder.js")}}
	return &harness{t: t, app: app, public: app.publicHandler(static), admin: app.adminHandler(static, static)}
}

// call sends an authenticated admin request and decodes the JSON answer into out.
func (h *harness) call(method, path string, body, out any) int {
	h.t.Helper()
	return h.do(h.admin, method, path, "secret", body, out)
}

func (h *harness) do(handler http.Handler, method, path, password string, body, out any) int {
	h.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			h.t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	if password != "" {
		req.Header.Set("Authorization", "Bearer "+password)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			h.t.Fatalf("%s %s: cannot decode %q: %v", method, path, rec.Body.String(), err)
		}
	}
	return rec.Code
}

type importAnswer struct {
	OK      int            `json:"ok"`
	Failed  int            `json:"failed"`
	Results []importResult `json:"results"`
}

func (h *harness) mustImport(items ...map[string]any) importAnswer {
	h.t.Helper()
	var out importAnswer
	if code := h.call("POST", "/api/admin/import", map[string]any{"items": items}, &out); code != 200 {
		h.t.Fatalf("import answered %d", code)
	}
	return out
}

func (h *harness) cards() []Card {
	var out []Card
	h.app.store.View(func(d *Data) { out = append(out, d.Cards...) })
	return out
}

func TestAdminNeedsPassword(t *testing.T) {
	h := newHarness(t, 0)
	for _, pw := range []string{"", "wrong"} {
		if code := h.do(h.admin, "GET", "/api/admin/state", pw, nil, nil); code != http.StatusUnauthorized {
			t.Errorf("password %q: got %d, want 401", pw, code)
		}
	}
	if code := h.call("GET", "/api/admin/state", nil, nil); code != 200 {
		t.Errorf("right password: got %d", code)
	}
	// The public port has no admin routes at all.
	if code := h.do(h.public, "POST", "/api/admin/import", "secret", map[string]any{}, nil); code == 200 {
		t.Error("public handler answered an admin route")
	}
}

func TestLoginCookie(t *testing.T) {
	h := newHarness(t, 0)
	body := strings.NewReader(`{"password":"secret"}`)
	rec := httptest.NewRecorder()
	h.admin.ServeHTTP(rec, httptest.NewRequest("POST", "/api/admin/login", body))
	if rec.Code != 200 || len(rec.Result().Cookies()) != 1 {
		t.Fatalf("login: code %d, cookies %d", rec.Code, len(rec.Result().Cookies()))
	}
	req := httptest.NewRequest("GET", "/api/admin/state", nil)
	req.AddCookie(rec.Result().Cookies()[0])
	rec2 := httptest.NewRecorder()
	h.admin.ServeHTTP(rec2, req)
	if rec2.Code != 200 {
		t.Errorf("cookie session: got %d", rec2.Code)
	}
}

func TestImportResolvesSetNumberAndVariant(t *testing.T) {
	h := newHarness(t, 0)
	out := h.mustImport(
		map[string]any{"set": "PAR", "number": "125/182", "name": "Steelix", "variant": "reverse", "qty": 2}, // printed code
		map[string]any{"set": "paradosso temporale", "number": 125},                                          // name, numeric number, default variant
		map[string]any{"set": "sv04", "number": "1", "name": "Pikachu"},                                      // id, no leading zeros, wrong name
		map[string]any{"set": "sv04", "number": "999"},                                                       // no such card
		map[string]any{"set": "Nonexistent", "number": "1"},                                                  // no such set
	)
	if out.OK != 3 || out.Failed != 2 {
		t.Fatalf("ok=%d failed=%d, want 3 and 2: %+v", out.OK, out.Failed, out.Results)
	}
	r := out.Results
	if r[0].Card.ID != "sv04-125_reverse" || r[0].NewQty != 2 || *r[0].Card.Market != 0.19 {
		t.Errorf("reverse row: %+v market %v", r[0].Card, r[0].Card.Market)
	}
	// Steelix has no normal print, so the default is holo, priced from the base column.
	if r[1].Card.Variant != "holo" || *r[1].Card.Market != 0.1 {
		t.Errorf("default variant row: %+v", r[1].Card)
	}
	if r[2].Card.Number != "001" || r[2].Card.Variant != "normal" || len(r[2].Warnings) != 1 {
		t.Errorf("leading zero row: %+v warnings %v", r[2].Card, r[2].Warnings)
	}
	if r[3].Error == "" || r[4].Error == "" {
		t.Errorf("bad rows must explain themselves: %q %q", r[3].Error, r[4].Error)
	}
	if n := len(h.cards()); n != 3 {
		t.Errorf("stored %d cards, want 3", n)
	}
	// Importing the same card again adds to the quantity.
	if again := h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse"}); again.Results[0].NewQty != 3 {
		t.Errorf("second import: newQty %d, want 3", again.Results[0].NewQty)
	}
}

func TestDryRunSavesNothing(t *testing.T) {
	h := newHarness(t, 0)
	var out importAnswer
	h.call("POST", "/api/admin/import", map[string]any{"dryRun": true, "items": []map[string]any{{"set": "sv04", "number": "125"}}}, &out)
	if out.OK != 1 || len(h.cards()) != 0 {
		t.Errorf("dry run: ok=%d stored=%d", out.OK, len(h.cards()))
	}
}

func TestPublicViewHidesPrivateData(t *testing.T) {
	h := newHarness(t, 0.5)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse", "qty": 3})
	h.call("POST", "/api/admin/reserve", map[string]any{"items": []map[string]any{{"id": "sv04-125_reverse", "qty": 1}}}, nil)
	h.call("POST", "/api/admin/sell", map[string]any{"items": []map[string]any{{"id": "sv04-125_reverse"}}, "buyer": "misty", "total": 4}, nil)

	rec := httptest.NewRecorder()
	h.public.ServeHTTP(rec, httptest.NewRequest("GET", "/api/collection", nil))
	raw := rec.Body.String()
	for _, secret := range []string{"misty", "sales", "market", "secret"} {
		if strings.Contains(raw, secret) {
			t.Errorf("public answer leaks %q: %s", secret, raw)
		}
	}
	var pub struct {
		Owner string       `json:"owner"`
		Cards []publicCard `json:"cards"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &pub); err != nil {
		t.Fatal(err)
	}
	// 3 owned, 1 sold (which used up the reservation) leaves 2 on offer.
	c := pub.Cards[0]
	if pub.Owner != "Ash" || c.Qty != 2 || c.Reserved || *c.Price != 0.5 {
		t.Errorf("public card: %+v price %v", c, *c.Price)
	}
}

func TestReserveSellAndUndo(t *testing.T) {
	h := newHarness(t, 0)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse", "qty": 2})
	items := map[string]any{"items": []map[string]any{{"id": "sv04-125_reverse", "qty": 2}}}

	if code := h.call("POST", "/api/admin/reserve", items, nil); code != 200 || h.cards()[0].Reserved != 2 {
		t.Fatalf("reserve: code %d, cards %+v", code, h.cards())
	}
	if code := h.call("POST", "/api/admin/reserve", items, nil); code != 400 {
		t.Errorf("reserving more than owned: got %d, want 400", code)
	}
	if h.call("POST", "/api/admin/release", items, nil); h.cards()[0].Reserved != 0 {
		t.Errorf("release left %d reserved", h.cards()[0].Reserved)
	}
	too := map[string]any{"items": []map[string]any{{"id": "sv04-125_reverse", "qty": 3}}}
	if code := h.call("POST", "/api/admin/sell", too, nil); code != 400 || h.cards()[0].Qty != 2 {
		t.Errorf("overselling: code %d qty %d", code, h.cards()[0].Qty)
	}
	var sale Sale
	if code := h.call("POST", "/api/admin/sell", items, &sale); code != 200 {
		t.Fatalf("sell: %d", code)
	}
	if sale.Total != 0.38 || len(h.cards()) != 0 {
		t.Errorf("sale total %v, cards left %d", sale.Total, len(h.cards()))
	}
	if code := h.call("DELETE", "/api/admin/sales/"+sale.ID+"?restore=1", nil, nil); code != 200 {
		t.Fatalf("undo: %d", code)
	}
	if c := h.cards(); len(c) != 1 || c[0].Qty != 2 {
		t.Errorf("after undo: %+v", c)
	}
}

func TestPatchCard(t *testing.T) {
	h := newHarness(t, 0)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse", "qty": 2})
	path := "/api/admin/cards/sv04-125_reverse"

	h.call("PATCH", path, map[string]any{"price": 3.5, "keep": true}, nil)
	if c := h.cards()[0]; c.Price == nil || *c.Price != 3.5 || !c.Keep {
		t.Errorf("after price patch: %+v", c)
	}
	h.call("PATCH", path, json.RawMessage(`{"price":null}`), nil)
	if c := h.cards()[0]; c.Price != nil {
		t.Errorf("price not cleared: %v", *c.Price)
	}
	// Changing the variant renames the entry and reprices it.
	h.call("PATCH", path, map[string]any{"variant": "holo"}, nil)
	if c := h.cards()[0]; c.ID != "sv04-125_holo" || *c.Market != 0.1 {
		t.Errorf("after variant patch: %+v market %v", c, *c.Market)
	}
	if code := h.call("PATCH", "/api/admin/cards/nope", map[string]any{"qty": 1}, nil); code != 404 {
		t.Errorf("unknown card: got %d", code)
	}
}

func TestSyncPrices(t *testing.T) {
	h := newHarness(t, 0)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse"})
	stale := 9.99
	_ = h.app.store.Update(func(d *Data) error { d.Cards[0].Market = &stale; return nil })
	n, err := h.app.SyncPrices(t.Context())
	if err != nil || n != 1 || *h.cards()[0].Market != 0.19 {
		t.Errorf("sync: n=%d err=%v market=%v", n, err, *h.cards()[0].Market)
	}
}

func TestWanted(t *testing.T) {
	h := newHarness(t, 0)
	var w Wanted
	if code := h.call("POST", "/api/admin/wanted", map[string]any{"set": "PAR", "number": "1", "note": "any condition"}, &w); code != 200 || w.Name != "Surskit" {
		t.Fatalf("add wanted: %d %+v", code, w)
	}
	if code := h.call("DELETE", "/api/admin/wanted/sv04-001", nil, nil); code != 200 {
		t.Errorf("delete wanted: %d", code)
	}
}

func TestStoreSurvivesRestart(t *testing.T) {
	path := filepath.Join(t.TempDir(), "collection.json")
	s, _ := OpenStore(path)
	if err := s.Update(func(d *Data) error { d.Cards = append(d.Cards, Card{ID: "a_normal", Qty: 1}); return nil }); err != nil {
		t.Fatal(err)
	}
	again, err := OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	again.View(func(d *Data) {
		if len(d.Cards) != 1 || d.Cards[0].ID != "a_normal" {
			t.Errorf("reloaded %+v", d.Cards)
		}
	})
}

func TestPublicSetList(t *testing.T) {
	h := newHarness(t, 0)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse"})

	rec := httptest.NewRecorder()
	h.public.ServeHTTP(rec, httptest.NewRequest("GET", "/api/sets/sv04", nil))
	var set struct {
		Cards []struct{ Number, Name string } `json:"cards"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &set); err != nil || rec.Code != 200 {
		t.Fatalf("status %d, %v: %s", rec.Code, err, rec.Body)
	}
	if len(set.Cards) != 2 || set.Cards[0].Number != "001" || set.Cards[0].Name != "Surskit" {
		t.Errorf("set cards: %+v", set.Cards)
	}

	// A set with no card in the collection is not served.
	rec = httptest.NewRecorder()
	h.public.ServeHTTP(rec, httptest.NewRequest("GET", "/api/sets/me06", nil))
	if rec.Code != 404 {
		t.Errorf("unowned set: status %d", rec.Code)
	}
}

func TestShowcase(t *testing.T) {
	h := newHarness(t, 0)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse"}, map[string]any{"set": "sv04", "number": "1"})
	ids := h.cards()[1].ID
	put := func(list ...string) int {
		return h.call("PUT", "/api/admin/showcase", map[string]any{"ids": list}, nil)
	}
	if code := put("sv04-125_reverse", "nope"); code != 400 {
		t.Errorf("unknown card: status %d", code)
	}
	if code := put(ids, "sv04-125_reverse", ids); code != 200 {
		t.Fatalf("set showcase: status %d", code)
	}
	public := func() []string {
		rec := httptest.NewRecorder()
		h.public.ServeHTTP(rec, httptest.NewRequest("GET", "/api/collection", nil))
		var out struct {
			Showcase []string `json:"showcase"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out.Showcase
	}
	if got := public(); len(got) != 2 || got[0] != ids || got[1] != "sv04-125_reverse" {
		t.Errorf("showcase order: %v", got)
	}
	// Deleting a card takes it out of the showcase.
	h.call("DELETE", "/api/admin/cards/sv04-125_reverse", nil, nil)
	if got := public(); len(got) != 1 || got[0] != ids {
		t.Errorf("after delete: %v", got)
	}
	rec := httptest.NewRecorder()
	h.public.ServeHTTP(rec, httptest.NewRequest("GET", "/vetrina", nil))
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "binder.js") {
		t.Errorf("showcase page: status %d", rec.Code)
	}
}

func TestFrames(t *testing.T) {
	h := newHarness(t, 0)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse"}, map[string]any{"set": "sv04", "number": "1"})
	put := func(frames ...map[string]any) int {
		return h.call("PUT", "/api/admin/frames", map[string]any{"frames": frames}, nil)
	}
	if code := put(map[string]any{"style": "star"}); code != 400 {
		t.Errorf("unknown shape: status %d", code)
	}
	if code := put(map[string]any{"style": "trio", "pattern": "skulls"}); code != 400 {
		t.Errorf("unknown pattern: status %d", code)
	}
	if code := put(map[string]any{"style": "trio", "cards": []string{"nope"}}); code != 400 {
		t.Errorf("unknown card: status %d", code)
	}
	if code := put(map[string]any{"style": "trio", "color": "violet", "name": " I miei preferiti ", "cards": []string{"sv04-125_reverse", "", "sv04-001_normal", "sv04-001_normal"}}); code != 200 {
		t.Fatalf("set frames: status %d", code)
	}
	public := func() []Frame {
		rec := httptest.NewRecorder()
		h.public.ServeHTTP(rec, httptest.NewRequest("GET", "/api/collection", nil))
		var out struct {
			Frames []Frame `json:"frames"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out.Frames
	}
	f := public()[0]
	if f.Name != "I miei preferiti" || f.Color != "violet" || f.ID == "" || len(f.Cards) != 3 || f.Cards[0] != "sv04-125_reverse" || f.Cards[1] != "" || f.Cards[2] != "sv04-001_normal" {
		t.Errorf("frame: %+v", f)
	}
	// Deleting a card empties its slot and keeps the others in place.
	h.call("DELETE", "/api/admin/cards/sv04-125_reverse", nil, nil)
	if f := public()[0]; f.Cards[0] != "" || f.Cards[2] != "sv04-001_normal" {
		t.Errorf("after delete: %+v", f)
	}
}

func TestAdminRefusesOtherSites(t *testing.T) {
	h := newHarness(t, 0)
	try := func(header, value string) int {
		req := httptest.NewRequest("POST", "/api/admin/sync-prices", nil)
		req.Header.Set("Authorization", "Bearer secret")
		req.Header.Set(header, value)
		rec := httptest.NewRecorder()
		h.admin.ServeHTTP(rec, req)
		return rec.Code
	}
	if code := try("Origin", "http://evil.example"); code != 403 {
		t.Errorf("foreign origin: got %d", code)
	}
	if code := try("Sec-Fetch-Site", "cross-site"); code != 403 {
		t.Errorf("cross-site fetch: got %d", code)
	}
	if code := try("Origin", "http://example.com"); code != 200 {
		t.Errorf("own origin: got %d", code)
	}
}

func TestLockout(t *testing.T) {
	h := newHarness(t, 0)
	for i := 0; i < freeTries; i++ {
		if code := h.do(h.admin, "GET", "/api/admin/state", "wrong", nil, nil); code != 401 {
			t.Fatalf("try %d: got %d", i+1, code)
		}
	}
	// Locked out now, even with the right password.
	if code := h.call("GET", "/api/admin/state", nil, nil); code != 429 {
		t.Errorf("after %d wrong passwords: got %d, want 429", freeTries, code)
	}
	// A request without a password is not a guess.
	h2 := newHarness(t, 0)
	for i := 0; i < freeTries+2; i++ {
		h2.do(h2.admin, "GET", "/api/admin/state", "", nil, nil)
	}
	if code := h2.call("GET", "/api/admin/state", nil, nil); code != 200 {
		t.Errorf("after requests without a password: got %d", code)
	}
}

func TestExport(t *testing.T) {
	h := newHarness(t, 0)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse", "qty": 3},
		map[string]any{"set": "sv04", "number": "001", "qty": 1})
	h.call("PATCH", "/api/admin/cards/sv04-125_reverse", map[string]any{"reserved": 1, "condition": "ex", "lang": "en", "price": 2.5}, nil)
	h.call("PATCH", "/api/admin/cards/sv04-001_normal", map[string]any{"keep": true}, nil)
	if code := h.call("PATCH", "/api/admin/cards/sv04-001_normal", map[string]any{"condition": "shiny"}, nil); code != 400 {
		t.Errorf("unknown condition: got %d", code)
	}
	get := func(market string) (int, string) {
		req := httptest.NewRequest("GET", "/api/admin/export?market="+market, nil)
		req.Header.Set("Authorization", "Bearer secret")
		rec := httptest.NewRecorder()
		h.admin.ServeHTTP(rec, req)
		return rec.Code, rec.Body.String()
	}
	code, body := get("cardtrader")
	want := "sv04,Paradosso Temporale,125,Steelix,2,en,Slightly Played,,true,2.50,\n"
	if code != 200 || !strings.HasSuffix(body, want) || strings.Count(body, "\n") != 2 {
		t.Errorf("cardtrader: %d %q", code, body)
	}
	if _, body := get("cardmarket"); !strings.HasSuffix(body, "Steelix,Paradosso Temporale,125,2,English,EX,,true,2.50,\n") {
		t.Errorf("cardmarket: %q", body)
	}
	if code, _ := get("ebay"); code != 400 {
		t.Errorf("unknown market: got %d", code)
	}
}

func TestClassify(t *testing.T) {
	h := newHarness(t, 0)
	h.mustImport(map[string]any{"set": "sv04", "number": "125", "variant": "reverse"})
	if c := h.cards()[0]; c.Category != "pokemon" || len(c.Types) != 1 || c.Types[0] != "metal" {
		t.Errorf("imported card: category %q types %v", c.Category, c.Types)
	}
	for _, tc := range []struct {
		card           tcgCard
		category, kind string
	}{
		{tcgCard{Category: "Allenatore", TrainerType: "Strumento"}, "trainer", "item"},
		{tcgCard{Category: "Allenatore", TrainerType: "Oggetto"}, "trainer", "tool"},
		{tcgCard{Category: "Trainer", TrainerType: "Supporter"}, "trainer", "supporter"},
		{tcgCard{Category: "Energia", Name: "Energia base Erba"}, "energy", "basic"},
		{tcgCard{Category: "Energia", Name: "Energia Lightning Voltaica"}, "energy", "special"},
	} {
		if cat, _, kind := tc.card.classify(); cat != tc.category || kind != tc.kind {
			t.Errorf("%+v: got %q %q", tc.card, cat, kind)
		}
	}
	// A card saved before the filters existed is filled in by the price sync.
	_ = h.app.store.Update(func(d *Data) error { d.Cards[0].Category, d.Cards[0].Types = "", nil; return nil })
	if _, err := h.app.SyncPrices(t.Context()); err != nil {
		t.Fatal(err)
	}
	if c := h.cards()[0]; c.Category != "pokemon" {
		t.Errorf("after sync: category %q", c.Category)
	}
}

func TestVisits(t *testing.T) {
	h := newHarness(t, 0)
	h.app.visits = OpenVisits(filepath.Join(t.TempDir(), "visits.json"))
	post := func(ua, remote, fwd, body string) {
		req := httptest.NewRequest("POST", "/api/visit", strings.NewReader(body))
		req.Header.Set("User-Agent", ua)
		req.RemoteAddr = remote
		if fwd != "" {
			req.Header.Set("X-Forwarded-For", fwd)
		}
		rec := httptest.NewRecorder()
		h.public.ServeHTTP(rec, req)
		if rec.Code != http.StatusNoContent {
			t.Fatalf("visit answered %d", rec.Code)
		}
	}
	phone := "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile/15E148"
	post(phone, "10.0.0.2:1234", "93.40.1.1, 10.0.0.2", `{"kind":"view","page":"/","src":"Vinted"}`)
	post(phone, "10.0.0.2:1234", "93.40.1.1", `{"kind":"copy","page":"/","n":3}`)
	post(phone, "192.168.1.5:1234", "", `{"kind":"view","page":"/vetrina","ref":"https://www.vinted.it/member/1"}`)
	post("Googlebot/2.1", "8.8.8.8:1", "", `{"kind":"view","page":"/"}`)
	post(phone, "8.8.8.8:1", "", `{"kind":"steal","page":"/"}`)
	post(phone, "8.8.8.8:1", "", `{"kind":"view","page":"<script>"}`)

	var out struct{ Visits []Visit }
	if code := h.call("GET", "/api/admin/visits", nil, &out); code != 200 {
		t.Fatalf("visits answered %d", code)
	}
	v := out.Visits
	if len(v) != 4 {
		t.Fatalf("want 4 visits (bot and unknown kind dropped), got %d: %+v", len(v), v)
	}
	if v[0].Src != "vinted" || v[0].Dev != "phone" || v[0].LAN || v[0].Who != v[1].Who || v[1].N != 3 {
		t.Errorf("first visitor wrong: %+v %+v", v[0], v[1])
	}
	if !v[2].LAN || v[2].Src != "vinted" || v[2].Ref != "vinted.it" || v[2].Who == v[0].Who {
		t.Errorf("LAN visitor wrong: %+v", v[2])
	}
	if v[3].Page != "" {
		t.Errorf("bad page kept: %+v", v[3])
	}
	if code := h.do(h.admin, "GET", "/api/admin/visits", "", nil, nil); code != 401 {
		t.Errorf("visits without password answered %d", code)
	}
	if err := h.app.visits.Save(); err != nil {
		t.Fatal(err)
	}
	if again := OpenVisits(h.app.visits.path); len(again.List()) != 4 {
		t.Errorf("visits not kept on disk")
	}
	for i := 0; i < visitsPerTurn+20; i++ {
		post(phone, "9.9.9.9:1", "", `{"kind":"view","page":"/"}`)
	}
	if n := len(h.app.visits.List()); n != 4+visitsPerTurn {
		t.Errorf("one visitor logged %d events, limit is %d", n-4, visitsPerTurn)
	}
}
