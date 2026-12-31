---
description: Add cards to the collection from the photos or videos in inbox/
---

Add the cards shown in the files under `inbox/` to the collection. Extra instructions from the owner: $ARGUMENTS

1. List `inbox/`. For each video, run `node tools/pc.mjs frames <video> 2` and use the frames it writes to `inbox/frames/<name>/`. If the inbox is empty, say so and stop.
2. Read every image. For each physical card note:
   - the set code and collector number printed in a bottom corner (for example `PAR IT 125/182`);
   - the card name as printed;
   - the variant: `normal`, `holo` (only the artwork is shiny) or `reverse` (everything except the artwork is shiny). Leave it out when you cannot tell.
   Video frames overlap: count a physical card once, not once per frame. When a number is unreadable in one frame, look for the same card in the neighbouring frames.
3. Write the list to `inbox/cards.json` as `[{"set", "number", "name", "variant", "qty"}]`, merging identical cards into one row with a higher `qty`.
4. Run `node tools/pc.mjs check inbox/cards.json`.
   - A `SKIP` row or a name-mismatch warning means a misread. Look at the image again and fix the row. `node tools/pc.mjs sets <text>` and `node tools/pc.mjs lookup <set> <number>` help to find the right set.
   - Repeat until only rows you truly cannot resolve remain. Remove those from the file and keep them for the report.
5. Show the owner a table of what will be added (name, set, number, variant, quantity, market price), then the cards you could not identify and why. Ask whether to import.
6. After a yes, run `node tools/pc.mjs import inbox/cards.json` and report the totals. Tell the owner which files in `inbox/` they can now delete; do not delete them yourself.
