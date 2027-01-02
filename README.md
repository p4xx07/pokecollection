# Pokécollection

A self-hosted page for one person's Pokémon card collection. Link it from your Vinted profile: visitors browse your cards, pick the ones they want, and get a ready-made message to paste into the Vinted chat. You then create the order on Vinted.

![The public collection page](docs/collection.jpg)

- **One collection per instance.** No accounts, no sign-up. You host it, it shows your cards.
- **Cards are added by set and number.** Names, images and prices come from [TCGdex](https://tcgdex.dev).
- **Built to be filled by an LLM.** Film or photograph your cards, let any assistant read them, and import the list. The app checks every row against TCGdex before saving.
- **Prices follow Cardmarket.** The trend price is synced every few hours. You can override any card.
- **Two ports.** The public site is read-only. Everything that changes data lives on a second, password-protected port that you keep on your local network.

## Contents

- [What visitors see](#what-visitors-see)
- [Deploy](#deploy)
- [Adding cards](#adding-cards)
- [Selling](#selling)
- [Prices](#prices)
- [Command line](#command-line)
- [Admin API](#admin-api)
- [Data and backup](#data-and-backup)
- [Development](#development)

## What visitors see

Visitors add cards to a request. The site writes the message for the Vinted chat. The page address keeps the selection, so it survives a reload.

![A request with the generated message](docs/request.jpg)

| Card detail | On a phone |
| --- | --- |
| ![Card detail](docs/detail.jpg) | ![Request on a phone](docs/mobile-request.jpg) |

The page follows the visitor's light or dark setting.

![Dark mode](docs/collection-dark.jpg)

Each set shows how much of it you own. **Mostra mancanti** fills in the cards you do not have yet, in number order.

![A set with its missing cards](docs/missing.jpg)

There is also a **Cerco** (wanted) tab listing the cards you are looking for.

### Showcase

`/vetrina` (or `/showcase`) is a separate page that only shows off: your best cards in a binder, nine to a page, with pages that turn. It has its own address, so you can link it on its own. Click a card to hold it up to the light.

![The showcase binder](docs/showcase.jpg)

The same page has a second view, **Cornici**: frames that hold a few cards each, in six shapes (single card, trio, diamond, ball, shield, and a poster with four cards edge to edge beside its title), eight colours and nine patterns for the mount (stars, flames, leaves, drops and so on). Each frame gets a medallion with its motif, and its title on a ribbon. Link it directly as `/vetrina#cornici`.

![Frames](docs/frames.jpg)

Create frames, give them a title and fill their slots in the admin **Showcase** tab.

Pick the cards and their order in the admin **Showcase** tab, or with the star next to a card in the **Cards** tab. Until you pick some, the page shows your 18 most valuable cards.

## Filters

Visitors can narrow the collection with chips under the search field: Pokémon, Trainer or Energy; the energy type of a Pokémon; Items, Pokémon Tools, Supporters and Stadiums; holo, reverse and ex. Only the chips that match something in the collection are shown. The category and type of a card come from TCGdex when it is imported; cards saved by an older version get them at the next price sync.

## Visit statistics

The admin page has a **Visits** tab: visitors per day for the last 30 days, where they came from, which pages they opened, and whether they copied a request or opened your Vinted profile.

The pages report each view to `POST /api/visit`. Nothing is stored in the browser and no address is saved: a visitor is a hash of address and browser with a salt that is replaced every day, so the same person on two days counts as two visitors. Crawlers that do not run scripts are not counted. The log is `visits.json` in `DATA_DIR`, capped at 20,000 entries.

Apps such as Vinted do not tell a site where a visitor comes from. Add a tag to the link you publish, for example `https://your-site/?da=vinted`, and those visitors are listed as Vinted. Any short tag works (`?da=instagram`).

Behind a reverse proxy the visitor's address is read from `CF-Connecting-IP`, `X-Real-IP` or `X-Forwarded-For`. Visits from private addresses are treated as your own and hidden unless you tick the box. Set `VISIT_STATS=off` to turn the whole thing off.

## Selling on CardTrader and Cardmarket

The admin **Marketplaces** tab downloads a CSV file of everything that is for sale right now: cards not marked Keep, minus reserved copies, at the price the site shows. Set the condition and the language of each card there first (Near Mint and the site language unless you change them). From the command line: `node tools/pc.mjs export cardtrader stock.csv`.

The file has one row per card with expansion, collector number, name, quantity, language, condition, foil / reverse and price. Upload it with the marketplace's own CSV import and match the columns there. The export has not been tried against either marketplace's import yet, so check the first upload before you confirm it.

## Deploy

You need Docker. Save this as `compose.yaml`:

```yaml
services:
  pokecollection:
    image: ghcr.io/p4xx07/pokecollection:latest
    container_name: pokecollection
    restart: unless-stopped
    environment:
      ADMIN_PASSWORD: change-me          # required
      OWNER_NAME: Ash                    # "Le carte di Ash"
      VINTED_URL: https://www.vinted.it/member/your-profile
      SITE_LANG: it
      MIN_PRICE: "0.50"
      PRICE_SYNC_HOURS: "6"
      TZ: Europe/Rome
    ports:
      - "8080:8080"   # public site, read-only: point your reverse proxy here
      - "8081:8081"   # admin: do not expose this port to the internet
    volumes:
      - data:/data

volumes:
  data:
```

Then:

```sh
docker compose up -d
```

- Public site: `http://<host>:8080`
- Admin: `http://<host>:8081`

The [`compose.yaml`](compose.yaml) in this repository is the same stack, reading the values from environment variables. Use that one in Komodo, Portainer or Dockge and set the variables in their UI.

### Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| `ADMIN_PASSWORD` | none | Password for the admin page and API. Without it the admin port stays closed. |
| `OWNER_NAME` | empty | Your name in the page title. |
| `VINTED_URL` | empty | Your Vinted profile. Shown as a button. |
| `SITE_LANG` | `it` | Language of the card names (any TCGdex language: `it`, `en`, `fr`, `de`, `es`, `pt`). The interface is translated to Italian and English; other languages get English labels. |
| `SITE_NOTE` | empty | A line shown under the header, for example shipping terms. |
| `MIN_PRICE` | `0` | Cards whose market price is lower are listed at this price. |
| `PRICE_SYNC_HOURS` | `6` | How often prices are refreshed. `0` turns the sync off. |
| `VISIT_STATS` | `on` | `off` stops counting visits. |
| `PUBLIC_ADDR` | `:8080` | Listen address of the public site. |
| `ADMIN_ADDR` | `:8081` | Listen address of the admin page. |
| `DATA_DIR` | `/data` | Where `collection.json` is stored. |

### Keeping the admin private

The public port serves no route that can change data. The admin port asks for the password, but treat that as a second lock: only forward or proxy port 8080. To make the admin port listen on one LAN address only, set `ADMIN_BIND=192.168.1.10` for the compose stack.

The admin port also:

- locks an address out after five wrong passwords, for a minute at first and up to an hour if the guessing goes on;
- refuses requests that change data when the browser says they come from another site;
- drops connections that stall.

If you mount a host folder instead of the named volume, make it writable by user `1000`:

```sh
mkdir data && sudo chown 1000:1000 data
```

## Adding cards

### By hand

Open the admin page, type the set and the card number, and press **Add**. The set field accepts the name, the code printed on the card (`PAR`) or the TCGdex id (`sv04`). A preview shows the card before you save it.

![Admin: cards](docs/admin-cards.jpg)

### From photos or a video, with any assistant

The **Import** tab holds a prompt. Give it, with your photos or video, to an assistant that can read them (Gemini reads video directly; most others read photos). Paste its answer back and press **Check**. Each row is looked up on TCGdex: you see the card it resolved to, a warning when the name the assistant read does not match, and the rows it could not place. Nothing is saved until you confirm.

![Admin: import](docs/admin-import.jpg)

Tips for a clean read:

- The set code and number are in a bottom corner of the card. Keep that corner sharp and unobstructed.
- Photos of nine cards at a time work better than video. If you film, move slowly.
- Say whether a card is reverse holo when the assistant cannot tell. A flat photo often hides it.

The list format is plain JSON. Only `set` and `number` are required:

```json
[
  {"set": "PAR", "number": "125/182", "name": "Steelix", "variant": "reverse", "qty": 1},
  {"set": "151", "number": "25", "qty": 3}
]
```

`variant` is `normal`, `holo` or `reverse`. When it is missing, the app picks the card's standard print.

### With a coding agent

If you use Claude Code or a similar agent in a clone of this repository, it can do the whole job: read the images, validate, show you the list and import. See [Command line](#command-line). Two slash commands are included for Claude Code:

- `/import` reads everything in `inbox/` and adds the cards after you approve the list.
- `/sold` takes a buyer's message or a screenshot and records the sale.

## Selling

1. A buyer picks cards on your site and pastes the generated message in the Vinted chat.
2. Open the admin **Request** tab and paste that message. The cards are loaded.
3. Press **Reserve** while you wait for payment. Visitors can no longer request those cards.
4. When the order is paid, press **Mark as sold**. The cards leave the collection and the sale is stored in your private history. If the deal falls through, press **Release**.

![Admin: request](docs/admin-request.jpg)

The **Sales** tab keeps the history and a running total. A sale recorded by mistake can be undone, which puts the cards back.

![Admin: sales](docs/admin-sales.jpg)

## Prices

Each card stores the Cardmarket trend price in EUR, taken from TCGdex: the base price for the standard print, the foil price for reverse holos. Prices are refreshed every `PRICE_SYNC_HOURS`, and on demand with **Sync prices now**.

The price visitors see is, in order:

1. your manual price, if you set one;
2. otherwise the market price, raised to `MIN_PRICE`;
3. otherwise "price on request".

Clear the price field of a card to make it follow the market again.

## Command line

`tools/pc.mjs` is a client for the admin API. It needs Node 18 or later and no packages.

```sh
export POKECOLLECTION_URL=http://nas.local:8081
export POKECOLLECTION_PASSWORD=change-me
```

or put both in `.pokecollection.json` (ignored by git):

```json
{"url": "http://nas.local:8081", "password": "change-me"}
```

```sh
node tools/pc.mjs check cards.json        # validate a list, save nothing
node tools/pc.mjs import cards.json       # add the cards
node tools/pc.mjs add PAR 125 reverse 2   # add one card
node tools/pc.mjs list charizard          # search the collection
node tools/pc.mjs set sv03.5-006_holo price=12 keep=false
node tools/pc.mjs reserve sv03.5-006_holo sv03.5-132_reverse:2
node tools/pc.mjs sell sv03.5-006_holo sv03.5-132_reverse:2 --total 15 --buyer misty
node tools/pc.mjs want 151 150 "any condition"
node tools/pc.mjs frames video.mp4 2      # extract 2 frames per second into inbox/frames/
node tools/pc.mjs help
```

A card id is the TCGdex id plus the variant, for example `sv04-125_reverse`.

## Admin API

All routes are on the admin port and need `Authorization: Bearer <ADMIN_PASSWORD>`.

| Method and path | Body | Effect |
| --- | --- | --- |
| `GET /api/admin/state` | | Whole collection, wanted list and sales. |
| `GET /api/admin/sets?q=` | | TCGdex sets. `full=1` adds the printed codes. |
| `GET /api/admin/lookup?set=&number=` | | One card from TCGdex, nothing saved. |
| `POST /api/admin/import` | `{"items": [...], "dryRun": false}` | Add cards. With `dryRun` it only validates. |
| `PATCH /api/admin/cards/{id}` | `qty`, `reserved`, `price` (number or `null`), `keep`, `variant`, `note` | Change a card. `qty: 0` removes it. |
| `DELETE /api/admin/cards/{id}` | | Remove a card. |
| `POST /api/admin/reserve`, `/release` | `{"items": [{"id", "qty"}]}` | Hold cards, or free them. |
| `POST /api/admin/sell` | `{"items": [{"id", "qty", "price"}], "total", "buyer", "note", "kind"}` | Record a sale. `kind` is `sold` or `traded`. |
| `DELETE /api/admin/sales/{id}` | | Delete a sale. `?restore=1` puts the cards back. |
| `POST /api/admin/wanted` | `{"set", "number", "note"}` | Add a wanted card. |
| `DELETE /api/admin/wanted/{id}` | | Remove a wanted card. |
| `PUT /api/admin/showcase` | `{"ids": [...]}` | Replace the showcase list, in binder order. |
| `GET /api/admin/export?market=cardtrader\|cardmarket` | | The cards for sale right now, as a CSV file. |
| `PUT /api/admin/frames` | `{"frames": [{"name", "style", "color", "pattern", "cards": [...]}]}` | Replace the frames. An empty string in `cards` is an empty slot. |
| `POST /api/admin/sync-prices` | | Refresh prices now. |
| `GET /api/admin/visits` | | The visit log. |

The public port has one data route, `GET /api/collection`. It leaves out the raw market prices, the reserved quantities and the sales history.

## Data and backup

Everything is in one file, `/data/collection.json`. Copy it to back up; replace it and restart to restore. `/data/cache` only holds the TCGdex set list and can be deleted.

## Development

```sh
go test ./...
ADMIN_PASSWORD=dev OWNER_NAME=Dev go run .
node tools/pc.mjs import examples/cards.json   # sample cards; POKECOLLECTION_PASSWORD=dev
```

The server is Go with no dependencies outside the standard library. The pages in `web/` are plain HTML, CSS and JavaScript, embedded in the binary. There is no build step.

Build the image yourself:

```sh
docker build -t pokecollection .
```

Every push to `main` or `dev` runs the tests and publishes the image for amd64 and arm64 to GitHub Container Registry (`.github/workflows/publish.yml`). A `v*` git tag also publishes that version number.

To publish by hand instead (needs a token with the `write:packages` scope):

```sh
tools/publish-image.sh 0.1.0
```

---

Card data, images and prices are provided by [TCGdex](https://tcgdex.dev). This project is not affiliated with Nintendo, The Pokémon Company, Cardmarket or Vinted.
