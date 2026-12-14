# Reading Around the World

A lightweight, multi-page site for the reading challenge. It uses the country challenge CSV, the `Bonus countries … .csv` list, the editable [`data/books.csv`](./data/books.csv) catalog, and country Markdown files in `Books and countries database/`.

## Build the country data

After changing any source CSV or country notes, regenerate the JSON data used by the site:

```sh
ruby scripts/build-data.rb
```

To add or update books in bulk, edit `data/books.csv` in a spreadsheet or text editor, then run the build command above. Each row is one book; the bookshelf, country pages, and reading list will use the regenerated catalog. Keep the header row unchanged. `Title` is required; leave unknown metadata cells blank. Separate multiple authors and countries with semicolons. Country names should match the country challenge list. `Description`, `First published year`, and `Cover URL` are optional. A cover URL must be a direct HTTP(S) link to an image; books without one keep the generated title-and-author cover.

## Run locally

The browser needs to fetch the JSON data, so open the site through a local web server rather than directly as a `file://` page:

```sh
ruby -run -e httpd . -p 8000
```

Then visit `http://localhost:8000`. The interactive map, typefaces, and flag images use third-party CDN resources, so those features need an internet connection. If the machine used to rebuild the data has the `iso-codes` package installed, the build also adds ISO country codes for the flag images; countries without a code still show a readable flag placeholder.

The bonus-country CSV is imported alongside the main challenge list. These entries are tagged as advanced options and included in the atlas and reading-progress totals.

The atlas's separate French Guiana region and disputed-area overlays use selected 1:10m Natural Earth geometries, which are public domain. The overlays mark Crimea, Kosovo, Western Sahara, Taiwan, Gaza, the West Bank, Northern Cyprus, Somaliland, and the Golan Heights without assigning them the underlying country's map fill. A read state remains visible through the hatch pattern where the territory also has a challenge entry.

## Pages

- `index.html` — challenge home and collapsible introduction
- `explore.html` — zoomable atlas with small-country markers, synced reading progress, and expandable country flags with suggestions; French Guiana is shown as its own challenge region, and selected disputed areas use neutral hatching
- `books.html` — book catalog with bookshelf and table views
- `reading-list.html` — locally saved titles and their linked countries
- `country.html?name=…` — country facts, prepared context, and connected books
- `reviews.html` — reader notes

## Visitor data

Read-country selections, saved books, and reader notes are saved in that visitor's browser using `localStorage`. They are private to that browser and are not shared with other visitors. A shared review wall or accounts would need a server-side database and moderation.
# reading_world
