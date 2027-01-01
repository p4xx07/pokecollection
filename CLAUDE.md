# Pokecollection

Self-hosted page for one person's Pokémon card collection. Go server (standard library only), static pages in `web/` embedded in the binary, data in one JSON file.

- `main.go` config and the two HTTP servers (public `:8080`, admin `:8081`)
- `api.go` all routes, import validation, reserve/sell, price sync
- `tcgdex.go` TCGdex client: sets, set lookup by id / printed code / name, cards, market price
- `store.go` data model and the JSON file store
- `web/public` the visitor site (`binder.*` is the showcase page at `/vetrina`), `web/admin` the admin page
- `tools/pc.mjs` command-line client for the admin API

Run `go test ./...` after changing Go code. Static files are embedded, so restart the server to see page changes.

## Changing the owner's collection

Use `node tools/pc.mjs` (see `node tools/pc.mjs help`). It reads the server URL and password from `POKECOLLECTION_URL` / `POKECOLLECTION_PASSWORD` or `.pokecollection.json`. Do not edit `collection.json` by hand and do not call the API with other tools.

Rules that always apply:

- Run `check` before `import`, and show the owner the resulting list. Import only after they approve it.
- Before `sell`, `remove` or `undo-sale`, state exactly which cards and quantities are affected and wait for a yes.
- Never invent a card. A card you cannot read goes in the list of problems you report, not in the import.
- Read rows marked `warning` back to the owner. A name mismatch usually means the number or the set was misread.
