package main

import (
	"encoding/json"
	"errors"
	"math"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// Card is one owned card in one variant. The same printed card in two
// variants (for example normal and reverse) is two entries.
type Card struct {
	ID        string   `json:"id"`    // tcgId + "_" + variant
	TCGID     string   `json:"tcgId"` // TCGdex card id, e.g. "sv04-125"
	Set       string   `json:"set"`
	SetName   string   `json:"setName"`
	SetTotal  int      `json:"setTotal,omitempty"` // official card count, the "/182" printed on the card
	SetDate   string   `json:"setDate,omitempty"`
	Number    string   `json:"number"`
	Name      string   `json:"name"`
	Rarity    string   `json:"rarity,omitempty"`
	Category  string   `json:"category,omitempty"` // pokemon | trainer | energy
	Types     []string `json:"types,omitempty"`    // energy types of a Pokémon: grass, fire, water ...
	Kind      string   `json:"kind,omitempty"`     // trainer: item | tool | supporter | stadium; energy: basic | special
	Image     string   `json:"image,omitempty"`    // base URL; append /low.webp or /high.webp
	Variant   string   `json:"variant"`            // normal | holo | reverse
	Qty       int      `json:"qty"`
	Reserved  int      `json:"reserved,omitempty"`
	Keep      bool     `json:"keep,omitempty"`      // shown, but not for sale
	Price     *float64 `json:"price,omitempty"`     // manual override
	Market    *float64 `json:"market,omitempty"`    // Cardmarket trend, synced from TCGdex
	Note      string   `json:"note,omitempty"`      // public note
	Condition string   `json:"condition,omitempty"` // mt nm ex gd lp pl po; empty means nm
	Lang      string   `json:"lang,omitempty"`      // language of the printed card; empty means the site language
	Added     string   `json:"added,omitempty"`
}

// Wanted is a card the owner is looking for.
type Wanted struct {
	ID       string `json:"id"` // TCGdex card id
	Set      string `json:"set"`
	SetName  string `json:"setName"`
	SetTotal int    `json:"setTotal,omitempty"`
	Number   string `json:"number"`
	Name     string `json:"name"`
	Image    string `json:"image,omitempty"`
	Note     string `json:"note,omitempty"`
}

type SaleItem struct {
	Card  Card    `json:"card"` // snapshot at the time of the sale
	Qty   int     `json:"qty"`
	Price float64 `json:"price"` // unit list price at the time of the sale
}

// Sale is a private history entry.
type Sale struct {
	ID    string     `json:"id"`
	Date  string     `json:"date"`
	Kind  string     `json:"kind"` // sold | traded
	Buyer string     `json:"buyer,omitempty"`
	Note  string     `json:"note,omitempty"`
	Total float64    `json:"total"` // what was actually paid
	Items []SaleItem `json:"items"`
}

// Frame is a shaped board on the showcase page. Cards has one entry per slot
// of the shape; an empty string is an empty slot.
type Frame struct {
	ID      string   `json:"id"`
	Name    string   `json:"name,omitempty"`
	Style   string   `json:"style"`
	Color   string   `json:"color"`
	Pattern string   `json:"pattern,omitempty"` // motif on the mount; empty picks one to suit the colour
	Cards   []string `json:"cards"`
}

// frameSlots is how many cards each frame shape holds.
var frameSlots = map[string]int{"single": 1, "trio": 3, "diamond": 4, "ball": 3, "shield": 5, "poster": 4}
var frameColors = map[string]bool{"gold": true, "silver": true, "crimson": true, "emerald": true, "violet": true, "azure": true, "rose": true, "night": true}
var framePatterns = map[string]bool{"": true, "stars": true, "sparkles": true, "bolts": true, "flames": true, "drops": true, "leaves": true, "hearts": true, "moons": true, "rings": true}

type Data struct {
	Version        int      `json:"version"`
	Cards          []Card   `json:"cards"`
	Wanted         []Wanted `json:"wanted"`
	Sales          []Sale   `json:"sales"`
	Showcase       []string `json:"showcase,omitempty"` // card ids in binder order, for the showcase page
	Frames         []Frame  `json:"frames,omitempty"`   // shaped display frames on the showcase page
	PricesSyncedAt string   `json:"pricesSyncedAt,omitempty"`
	UpdatedAt      string   `json:"updatedAt,omitempty"`
}

func (d *Data) card(id string) *Card {
	for i := range d.Cards {
		if d.Cards[i].ID == id {
			return &d.Cards[i]
		}
	}
	return nil
}

func (d *Data) removeCard(id string) {
	for i := range d.Cards {
		if d.Cards[i].ID == id {
			d.Cards = append(d.Cards[:i], d.Cards[i+1:]...)
			break
		}
	}
	for i, x := range d.Showcase {
		if x == id {
			d.Showcase = append(d.Showcase[:i:i], d.Showcase[i+1:]...)
			break
		}
	}
	for _, f := range d.Frames {
		for k, x := range f.Cards {
			if x == id {
				f.Cards[k] = ""
			}
		}
	}
}

// Store keeps the whole collection in one JSON file.
type Store struct {
	mu   sync.RWMutex
	path string
	data Data
}

func OpenStore(path string) (*Store, error) {
	s := &Store{path: path, data: Data{Version: 1}}
	b, err := os.ReadFile(path)
	switch {
	case errors.Is(err, os.ErrNotExist):
		return s, nil
	case err != nil:
		return nil, err
	}
	if err := json.Unmarshal(b, &s.data); err != nil {
		return nil, errors.New("cannot parse " + path + ": " + err.Error())
	}
	return s, nil
}

// View runs fn with read access. fn must not keep references to d.
func (s *Store) View(fn func(d *Data)) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fn(&s.data)
}

// Update runs fn on a copy of the data and, if fn succeeds, saves the copy
// to disk and makes it current. A failed fn or a failed save changes nothing.
func (s *Store) Update(fn func(d *Data) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := json.Marshal(s.data)
	if err != nil {
		return err
	}
	var next Data
	if err := json.Unmarshal(raw, &next); err != nil {
		return err
	}
	if err := fn(&next); err != nil {
		return err
	}
	next.Version = 1
	next.UpdatedAt = nowStamp()
	out, err := json.MarshalIndent(next, "", " ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, out, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, s.path); err != nil {
		return err
	}
	s.data = next
	return nil
}

func round2(f float64) float64 { return math.Round(f*100) / 100 }

// effPrice is the price shown to visitors: the manual override if there is
// one, otherwise the market price raised to the configured minimum.
func effPrice(c *Card, minPrice float64) *float64 {
	if c.Price != nil {
		v := round2(*c.Price)
		return &v
	}
	if c.Market != nil {
		v := round2(math.Max(*c.Market, minPrice))
		return &v
	}
	return nil
}

func cardID(tcgID, variant string) string { return tcgID + "_" + variant }

// normVariant maps what people and LLMs write to normal | holo | reverse.
// It returns "" for an empty or unknown value.
func normVariant(v string) string {
	switch norm(v) {
	case "normal", "normale", "nonholo", "regular", "base", "n":
		return "normal"
	case "holo", "holofoil", "olografica", "olo", "foil", "h":
		return "holo"
	case "reverse", "reverseholo", "reverseholofoil", "rev", "reversefoil", "r":
		return "reverse"
	}
	return ""
}

var accents = strings.NewReplacer(
	"à", "a", "á", "a", "â", "a", "ä", "a", "è", "e", "é", "e", "ê", "e", "ë", "e",
	"ì", "i", "í", "i", "î", "i", "ï", "i", "ò", "o", "ó", "o", "ô", "o", "ö", "o",
	"ù", "u", "ú", "u", "û", "u", "ü", "u", "ç", "c", "ñ", "n",
)

// norm lowercases, strips accents and keeps only letters and digits, so that
// "Pokémon-ex" and "pokemon ex" compare equal.
func norm(s string) string {
	s = accents.Replace(strings.ToLower(s))
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
		}
	}
	return b.String()
}
