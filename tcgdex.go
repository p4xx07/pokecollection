package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var errNotFound = errors.New("not found")

// SetInfo is what we know about a set. Abbr and Released are only filled
// once the set's detail page has been fetched.
type SetInfo struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Abbr     string `json:"abbr,omitempty"`
	Released string `json:"released,omitempty"`
	Official int    `json:"official"`
	Total    int    `json:"total"`
	Detailed bool   `json:"detailed,omitempty"`
}

type briefCard struct {
	ID      string `json:"id"`
	LocalID string `json:"localId"`
	Name    string `json:"name"`
	Image   string `json:"image"`
}

type setDetail struct {
	SetInfo
	Cards []briefCard
	at    time.Time
}

type tcgCard struct {
	ID          string   `json:"id"`
	LocalID     string   `json:"localId"`
	Name        string   `json:"name"`
	Rarity      string   `json:"rarity"`
	Image       string   `json:"image"`
	Category    string   `json:"category"`
	Types       []string `json:"types"`
	Stage       string   `json:"stage"`
	TrainerType string   `json:"trainerType"`
	EnergyType  string   `json:"energyType"`
	Set         struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		CardCount struct {
			Official int `json:"official"`
			Total    int `json:"total"`
		} `json:"cardCount"`
	} `json:"set"`
	Variants struct {
		Normal  bool `json:"normal"`
		Reverse bool `json:"reverse"`
		Holo    bool `json:"holo"`
	} `json:"variants"`
	Pricing struct {
		Cardmarket map[string]any `json:"cardmarket"`
	} `json:"pricing"`
}

// has reports whether the card is printed in the given variant.
func (c *tcgCard) has(variant string) bool {
	switch variant {
	case "normal":
		return c.Variants.Normal
	case "holo":
		return c.Variants.Holo
	case "reverse":
		return c.Variants.Reverse
	}
	return false
}

// defaultVariant is the variant assumed when none is given.
func (c *tcgCard) defaultVariant() string {
	switch {
	case c.Variants.Normal:
		return "normal"
	case c.Variants.Holo:
		return "holo"
	case c.Variants.Reverse:
		return "reverse"
	}
	return "normal"
}

// market returns the Cardmarket trend price in EUR for a variant.
// Cardmarket has two price columns: the base print ("trend") and the foil
// print ("trend-holo"). A reverse is always the foil print. A holo is the
// foil print only when the card also exists as a non-holo normal.
func (c *tcgCard) market(variant string) *float64 {
	cm := c.Pricing.Cardmarket
	if cm == nil {
		return nil
	}
	num := func(k string) *float64 {
		if f, ok := cm[k].(float64); ok && f > 0 {
			return &f
		}
		return nil
	}
	foil := variant == "reverse" || (variant == "holo" && c.Variants.Normal)
	order := []string{"trend", "avg30", "avg", "trend-holo", "avg30-holo", "avg-holo"}
	if foil {
		order = []string{"trend-holo", "avg30-holo", "avg-holo", "trend", "avg30", "avg"}
	}
	for _, k := range order {
		if v := num(k); v != nil {
			return v
		}
	}
	return nil
}

// TCG is a small caching client for the TCGdex REST API.
type TCG struct {
	base      string
	hc        *http.Client
	cachePath string

	mu      sync.Mutex
	sets    []SetInfo
	setsAt  time.Time
	details map[string]*setDetail

	enrichMu sync.Mutex
}

func NewTCG(base, lang, cacheDir string) *TCG {
	if base == "" {
		base = "https://api.tcgdex.net/v2"
	}
	t := &TCG{
		base:    strings.TrimRight(base, "/") + "/" + lang,
		hc:      &http.Client{Timeout: 20 * time.Second},
		details: map[string]*setDetail{},
	}
	if cacheDir != "" {
		t.cachePath = filepath.Join(cacheDir, "sets-"+lang+".json")
	}
	return t
}

func (t *TCG) get(ctx context.Context, path string, v any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, t.base+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "pokecollection")
	res, err := t.hc.Do(req)
	if err != nil {
		return fmt.Errorf("TCGdex unreachable: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusNotFound {
		return errNotFound
	}
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("TCGdex answered %d for %s", res.StatusCode, path)
	}
	return json.NewDecoder(res.Body).Decode(v)
}

type setsCache struct {
	At   time.Time `json:"at"`
	Sets []SetInfo `json:"sets"`
}

// Sets returns every set, from memory, the disk cache or the API.
func (t *TCG) Sets(ctx context.Context) ([]SetInfo, error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.sets != nil && time.Since(t.setsAt) < 24*time.Hour {
		return append([]SetInfo(nil), t.sets...), nil
	}
	var old []SetInfo
	if t.sets != nil {
		old = t.sets
	} else if t.cachePath != "" {
		if b, err := os.ReadFile(t.cachePath); err == nil {
			var c setsCache
			if json.Unmarshal(b, &c) == nil && len(c.Sets) > 0 {
				old = c.Sets
				if time.Since(c.At) < 24*time.Hour {
					t.sets, t.setsAt = c.Sets, c.At
					return append([]SetInfo(nil), t.sets...), nil
				}
			}
		}
	}
	var raw []struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		CardCount struct {
			Official int `json:"official"`
			Total    int `json:"total"`
		} `json:"cardCount"`
	}
	if err := t.get(ctx, "/sets", &raw); err != nil {
		if old != nil { // stale is better than nothing
			t.sets, t.setsAt = old, time.Now().Add(-23*time.Hour)
			return append([]SetInfo(nil), old...), nil
		}
		return nil, err
	}
	known := map[string]SetInfo{}
	for _, s := range old {
		known[s.ID] = s
	}
	sets := make([]SetInfo, 0, len(raw))
	for _, r := range raw {
		s := SetInfo{ID: r.ID, Name: strings.TrimSpace(r.Name), Official: r.CardCount.Official, Total: r.CardCount.Total}
		if k, ok := known[r.ID]; ok && k.Detailed {
			s.Abbr, s.Released, s.Detailed = k.Abbr, k.Released, true
		}
		sets = append(sets, s)
	}
	t.sets, t.setsAt = sets, time.Now()
	t.saveSetsLocked()
	return append([]SetInfo(nil), sets...), nil
}

func (t *TCG) saveSetsLocked() {
	if t.cachePath == "" {
		return
	}
	b, err := json.Marshal(setsCache{At: t.setsAt, Sets: t.sets})
	if err != nil {
		return
	}
	_ = os.MkdirAll(filepath.Dir(t.cachePath), 0o755)
	_ = os.WriteFile(t.cachePath, b, 0o644)
}

// SetDetail returns a set with its card list.
func (t *TCG) SetDetail(ctx context.Context, id string) (*setDetail, error) {
	t.mu.Lock()
	if d, ok := t.details[id]; ok && time.Since(d.at) < 12*time.Hour {
		t.mu.Unlock()
		return d, nil
	}
	t.mu.Unlock()

	var raw struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		Released  string `json:"releaseDate"`
		CardCount struct {
			Official int `json:"official"`
			Total    int `json:"total"`
		} `json:"cardCount"`
		Abbreviation struct {
			Official string `json:"official"`
		} `json:"abbreviation"`
		Cards []briefCard `json:"cards"`
	}
	if err := t.get(ctx, "/sets/"+url.PathEscape(id), &raw); err != nil {
		return nil, err
	}
	d := &setDetail{
		SetInfo: SetInfo{
			ID: raw.ID, Name: strings.TrimSpace(raw.Name), Abbr: raw.Abbreviation.Official, Released: raw.Released,
			Official: raw.CardCount.Official, Total: raw.CardCount.Total, Detailed: true,
		},
		Cards: raw.Cards,
		at:    time.Now(),
	}
	t.mu.Lock()
	t.details[id] = d
	for i := range t.sets {
		if t.sets[i].ID == d.ID {
			t.sets[i] = d.SetInfo
		}
	}
	t.mu.Unlock()
	return d, nil
}

// Enrich fetches the detail of every set that lacks one, so that sets can be
// found by the abbreviation printed on the card (for example "PAR").
func (t *TCG) Enrich(ctx context.Context) error {
	t.enrichMu.Lock()
	defer t.enrichMu.Unlock()
	sets, err := t.Sets(ctx)
	if err != nil {
		return err
	}
	jobs := make(chan string)
	var wg sync.WaitGroup
	for range 6 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for id := range jobs {
				_, _ = t.SetDetail(ctx, id)
			}
		}()
	}
	n := 0
	for _, s := range sets {
		if !s.Detailed {
			n++
			jobs <- s.ID
		}
	}
	close(jobs)
	wg.Wait()
	if n > 0 {
		t.mu.Lock()
		t.saveSetsLocked()
		t.mu.Unlock()
	}
	return ctx.Err()
}

// ResolveSet finds a set from its TCGdex id, its printed abbreviation or its
// name. total, when positive, is the printed card count ("/182") and is used
// to choose between several matches.
func (t *TCG) ResolveSet(ctx context.Context, q string, total int) (SetInfo, error) {
	nq := norm(q)
	if nq == "" {
		return SetInfo{}, errors.New("set is missing")
	}
	sets, err := t.Sets(ctx)
	if err != nil {
		return SetInfo{}, err
	}
	pick := func(match func(s SetInfo) bool) []SetInfo {
		var out []SetInfo
		for _, s := range sets {
			if match(s) {
				out = append(out, s)
			}
		}
		return out
	}
	narrow := func(c []SetInfo) []SetInfo {
		if len(c) > 1 && total > 0 {
			if f := pickTotal(c, total); len(f) > 0 {
				return f
			}
		}
		return c
	}
	for _, s := range sets {
		if strings.EqualFold(s.ID, strings.TrimSpace(q)) {
			return s, nil
		}
	}
	c := narrow(pick(func(s SetInfo) bool { return norm(s.Name) == nq }))
	if len(c) == 0 {
		// Abbreviations need the set details; fetch them only now.
		if err := t.Enrich(ctx); err != nil {
			return SetInfo{}, err
		}
		if sets, err = t.Sets(ctx); err != nil {
			return SetInfo{}, err
		}
		c = narrow(pick(func(s SetInfo) bool { return s.Abbr != "" && norm(s.Abbr) == nq }))
	}
	if len(c) == 0 && len(nq) >= 4 {
		c = narrow(pick(func(s SetInfo) bool {
			n := norm(s.Name)
			return strings.Contains(n, nq) || strings.Contains(nq, n)
		}))
	}
	switch len(c) {
	case 0:
		return SetInfo{}, fmt.Errorf("no set matches %q", q)
	case 1:
		return c[0], nil
	}
	names := make([]string, 0, len(c))
	for _, s := range c {
		names = append(names, fmt.Sprintf("%s (%s, %d cards)", s.ID, s.Name, s.Official))
	}
	sort.Strings(names)
	return SetInfo{}, fmt.Errorf("set %q is ambiguous: %s", q, strings.Join(names, "; "))
}

func pickTotal(c []SetInfo, total int) []SetInfo {
	var out []SetInfo
	for _, s := range c {
		if s.Official == total {
			out = append(out, s)
		}
	}
	return out
}

func normNumber(n string) string {
	n = strings.ToUpper(strings.TrimSpace(n))
	n = strings.TrimLeft(n, "0")
	return n
}

// splitNumber turns "125/182" into ("125", 182) and "TG05" into ("TG05", 0).
func splitNumber(s string) (string, int) {
	s = strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(s), "#"))
	num, tot, ok := strings.Cut(s, "/")
	if !ok {
		return s, 0
	}
	n, _ := strconv.Atoi(strings.TrimSpace(tot))
	return strings.TrimSpace(num), n
}

// Card finds a card by set id and printed number, ignoring leading zeros.
func (t *TCG) Card(ctx context.Context, setID, number string) (*tcgCard, *setDetail, error) {
	d, err := t.SetDetail(ctx, setID)
	if err != nil {
		return nil, nil, err
	}
	want := normNumber(number)
	if want == "" {
		return nil, d, errors.New("card number is missing")
	}
	for _, b := range d.Cards {
		if normNumber(b.LocalID) == want {
			c, err := t.CardByID(ctx, b.ID)
			return c, d, err
		}
	}
	return nil, d, fmt.Errorf("%s has no card number %s", d.Name, number)
}

func (t *TCG) CardByID(ctx context.Context, id string) (*tcgCard, error) {
	var c tcgCard
	if err := t.get(ctx, "/cards/"+url.PathEscape(id), &c); err != nil {
		return nil, err
	}
	c.Name = strings.TrimSpace(c.Name)
	c.Set.Name = strings.TrimSpace(c.Set.Name)
	return &c, nil
}

// TCGdex writes category, type and trainer type in the site language. These
// tables bring the common languages back to one set of keys for the filters.
var typeKeys = map[string]string{
	"grass": "grass", "erba": "grass", "plante": "grass", "pflanze": "grass", "planta": "grass",
	"fire": "fire", "fuoco": "fire", "feu": "fire", "feuer": "fire", "fuego": "fire", "fogo": "fire",
	"water": "water", "acqua": "water", "eau": "water", "wasser": "water", "agua": "water", "água": "water",
	"lightning": "lightning", "lampo": "lightning", "électrique": "lightning", "elektro": "lightning", "rayo": "lightning", "elétrico": "lightning", "raios": "lightning",
	"psychic": "psychic", "psico": "psychic", "psy": "psychic", "psycho": "psychic", "psíquico": "psychic",
	"fighting": "fighting", "lotta": "fighting", "combat": "fighting", "kampf": "fighting", "lucha": "fighting", "luta": "fighting",
	"darkness": "darkness", "oscurità": "darkness", "obscurité": "darkness", "finsternis": "darkness", "oscura": "darkness", "escuridão": "darkness",
	"metal": "metal", "metallo": "metal", "métal": "metal", "metall": "metal", "metálica": "metal",
	"dragon": "dragon", "drago": "dragon", "drache": "dragon", "dragón": "dragon", "dragão": "dragon",
	"colorless": "colorless", "incolore": "colorless", "farblos": "colorless", "incolora": "colorless", "incolor": "colorless",
	"fairy": "fairy", "folletto": "fairy", "fée": "fairy", "fee": "fairy", "hada": "fairy", "fada": "fairy",
}

// Italian calls an Item "Strumento" and a Pokémon Tool "Oggetto".
var kindKeys = map[string]string{
	"item": "item", "strumento": "item", "objet": "item", "objeto": "item",
	"tool": "tool", "oggetto": "tool", "outil": "tool", "ausrüstung": "tool", "herramienta": "tool", "ferramenta": "tool",
	"supporter": "supporter", "aiuto": "supporter", "unterstützer": "supporter", "partidario": "supporter", "apoiador": "supporter",
	"stadium": "stadium", "stadio": "stadium", "stade": "stadium", "stadion": "stadium", "estadio": "stadium", "estádio": "stadium",
}

// classify returns the card's category, energy types and kind as filter keys.
func (c *tcgCard) classify() (category string, types []string, kind string) {
	low := strings.ToLower(c.Category)
	switch {
	case strings.HasPrefix(low, "pok"):
		category = "pokemon"
		for _, t := range c.Types {
			if k := typeKeys[strings.ToLower(t)]; k != "" {
				types = append(types, k)
			}
		}
	case strings.HasPrefix(low, "energ"), strings.HasPrefix(low, "éner"):
		category = "energy"
		// TCGdex's own energy type is unreliable, so go by the name.
		kind = "special"
		if n := strings.ToLower(c.Name); strings.Contains(n, " base") || strings.HasPrefix(n, "basic ") || strings.Contains(n, "basis-") || strings.Contains(n, "básica") {
			kind = "basic"
		}
	case low != "":
		category = "trainer"
		kind = kindKeys[strings.ToLower(c.TrainerType)]
	}
	return
}
