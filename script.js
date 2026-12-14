(() => {
  "use strict";

  const DATA_URL = "data/countries.json?v=cover-1";
  const READ_KEY = "reading-world:read-countries";
  const WISHLIST_KEY = "reading-world:wishlist";
  const REVIEW_KEY = "reading-world:reader-notes";
  const continents = ["Africa", "Antarctica", "Asia", "Europe", "North America", "Oceania", "Other", "South America"];
  const aliases = {
    "dem rep congo": "democratic republic of the congo dr congo",
    "czech republic": "czechia czech republic",
    "ivory coast": "cote d ivoire ivory coast",
    "north korea": "democratic people s republic of korea north korea",
    "republic of korea": "republic of korea south korea",
    "taiwan": "republic of china taiwan",
    "russia": "russian federation",
    "south korea": "republic of korea south korea",
    "swaziland": "eswatini swaziland",
    "the bahamas": "bahamas",
    "the gambia": "gambia",
    "united states": "united states of america",
    "usa": "united states of america",
    "venezuela": "venezuela bolivarian republic of",
    "vietnam": "viet nam"
  };
  let countries = [];
  let books = [];
  let countryByName = new Map();
  let bookById = new Map();
  let readCountries = new Set();
  let wishlist = new Set();
  let reviews = [];
  let selectedRating = 0;
  let mapPaths = null;
  let mapMarkers = null;
  let mapRegionPaths = null;
  let mapZoom = null;
  let mapSvg = null;
  let toastTimer;

  const $ = (selector, root = document) => root.querySelector(selector);
  const normalize = value => String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function makeDescriptionDisclosure(description) {
    if (!description) return null;
    const disclosure = make("details", "catalog-description-disclosure");
    disclosure.append(make("summary", "", "Book description"), make("p", "catalog-description", description));
    return disclosure;
  }

  function showMessage(message) {
    let toast = $("#app-toast");
    if (!toast) {
      toast = make("div", "app-toast");
      toast.id = "app-toast";
      toast.setAttribute("role", "status");
      document.body.append(toast);
    }
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 5000);
  }

  function loadSaved(key, fallback, isValid) {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved === null) return fallback;
      const parsed = JSON.parse(saved);
      if (!isValid(parsed)) throw new TypeError("Saved data has an unexpected format.");
      return parsed;
    } catch (error) {
      console.error(`Could not read ${key} from browser storage.`, error);
      showMessage("Some saved data could not be read. You can still browse the challenge.");
      return fallback;
    }
  }

  function save(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.error(`Could not save ${key} to browser storage.`, error);
      showMessage("This browser could not save that change locally.");
      return false;
    }
  }

  function displayContinent(continent) {
    const key = normalize(continent);
    if (key === "antarctica") return "Antarctica";
    if (key === "n america" || key === "north america" || key === "northern america" || key === "caribbean") return "North America";
    if (key === "s america" || key === "south america") return "South America";
    if (["australia", "australia and new zealand", "oceania", "micronesia", "polynesia", "melanesia"].includes(key)) return "Oceania";
    if (key.endsWith(" africa")) return "Africa";
    if (key.endsWith(" asia")) return "Asia";
    if (key.endsWith(" europe")) return "Europe";
    return continent || "Other";
  }

  function sortedCountries() {
    return [...countries].sort((a, b) => {
      const aNumber = Number.parseInt(a.number, 10);
      const bNumber = Number.parseInt(b.number, 10);
      return (Number.isFinite(aNumber) ? aNumber : 9999) - (Number.isFinite(bNumber) ? bNumber : 9999)
        || a.name.localeCompare(b.name);
    });
  }

  function countryForName(name) {
    return countryByName.get(normalize(name)) || null;
  }

  function countryPageUrl(country) {
    return `country.html?name=${encodeURIComponent(country.name)}`;
  }

  function countryBooks(country) {
    return (country.books || []).map(id => bookById.get(id)).filter(Boolean);
  }

  function makeFlag(country, size = "regular") {
    const flag = make("div", `flag-frame flag-${size}`);
    const fallback = make("span", "flag-fallback", country.name.slice(0, 2).toUpperCase());
    flag.append(fallback);
    if (country.flagCode) {
      const image = document.createElement("img");
      image.src = `https://flagcdn.com/w160/${country.flagCode.toLowerCase()}.png`;
      image.alt = `Flag of ${country.name}`;
      image.loading = "lazy";
      image.addEventListener("load", () => fallback.remove(), { once: true });
      image.addEventListener("error", () => image.remove(), { once: true });
      flag.append(image);
    }
    return flag;
  }

  function fillContinentSelect(select) {
    if (!select) return;
    continents.forEach(continent => {
      const option = document.createElement("option");
      option.value = continent;
      option.textContent = continent;
      select.append(option);
    });
  }

  function refreshWishlistCount() {
    document.querySelectorAll("[data-wishlist-count]").forEach(element => {
      element.textContent = String(wishlist.size);
    });
  }

  function toggleWishlist(book, button) {
    if (wishlist.has(book.id)) wishlist.delete(book.id);
    else wishlist.add(book.id);
    save(WISHLIST_KEY, [...wishlist]);
    refreshWishlistCount();
    if (button) {
      button.textContent = wishlist.has(book.id) ? "Saved ✓" : "＋ Want to read";
      button.classList.toggle("is-saved", wishlist.has(book.id));
      button.setAttribute("aria-pressed", String(wishlist.has(book.id)));
    }
    if (document.body.dataset.page === "reading-list") renderWishlist();
  }

  function authorMarkup(authors, className = "book-author") {
    const container = make("span", className);
    const list = Array.isArray(authors) ? authors : [];
    if (!list.length) {
      container.append(make("em", "", "Author not listed"));
      return container;
    }
    container.append(document.createTextNode("by "));
    list.forEach((author, index) => {
      if (index) container.append(document.createTextNode(", "));
      const emphasis = make("em", "", author.name);
      if (author.url && /^https?:\/\//i.test(author.url)) {
        const link = document.createElement("a");
        link.href = author.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.append(emphasis);
        container.append(link);
      } else {
        container.append(emphasis);
      }
    });
    return container;
  }

  function makeSaveButton(book) {
    const button = make("button", `save-book${wishlist.has(book.id) ? " is-saved" : ""}`, wishlist.has(book.id) ? "Saved ✓" : "＋ Want to read");
    button.type = "button";
    button.setAttribute("aria-pressed", String(wishlist.has(book.id)));
    button.addEventListener("click", () => toggleWishlist(book, button));
    return button;
  }

  function makeBookLinks(book) {
    const linkedCountries = book.countries.map(countryForName).filter(Boolean);
    if (!linkedCountries.length) return null;
    const links = make("span", "country-links");
    linkedCountries.forEach((country, index) => {
      if (index) links.append(document.createTextNode(", "));
      const link = document.createElement("a");
      link.href = countryPageUrl(country);
      link.textContent = country.name;
      links.append(link);
    });
    return links;
  }

  function renderExplore() {
    if (!$("#country-grid")) return;
    const search = normalize($("#country-search").value);
    const continent = $("#country-continent").value;
    const sortMode = $("#country-sort").value;
    const ordered = sortedCountries();
    if (sortMode === "name") ordered.sort((a, b) => a.name.localeCompare(b.name));
    const filtered = ordered.filter(country => {
      const matchesContinent = !continent || displayContinent(country.continent) === continent;
      const matchesSearch = !search || normalize(`${country.name} ${country.continent} ${country.subregion} ${country.bookOptions} ${countryBooks(country).map(book => `${book.title} ${book.authors.map(author => author.name).join(" ")}`).join(" ")}`).includes(search);
      return matchesContinent && matchesSearch;
    });

    const grid = $("#country-grid");
    grid.replaceChildren();
    $("#countries-empty").hidden = filtered.length > 0;
    $("#country-count").textContent = `${filtered.length} ${filtered.length === 1 ? "country" : "countries"}`;
    filtered.forEach(country => {
      const details = make("details", `country-card${readCountries.has(country.name) ? " is-read" : ""}`);
      const summary = document.createElement("summary");
      summary.append(makeFlag(country), make("span", "country-card-name", country.name));
      if (country.isBonus) summary.append(make("span", "country-bonus-tag", "Bonus"));
      if (readCountries.has(country.name)) summary.append(make("span", "country-read-mark", "✓ Read"));
      else summary.append(make("span", "country-chevron", "＋"));
      details.append(summary);

      const panel = make("div", "country-card-panel");
      panel.append(make("p", "country-card-context", `${displayContinent(country.continent)}${country.subregion ? ` · ${country.subregion}` : ""}${country.languages ? ` · ${country.languages}` : ""}`));
      const booksForCountry = countryBooks(country);
      if (booksForCountry.length) {
        panel.append(make("h3", "country-list-heading", "From the book catalog"));
        booksForCountry.forEach(book => {
          const item = make("div", "country-book-item");
          item.append(make("strong", "", book.title), authorMarkup(book.authors));
          item.append(makeSaveButton(book));
          panel.append(item);
        });
      }
      if (country.bookOptions) {
        const suggestions = make("details", "source-suggestions");
        const label = make("summary", "", "More community suggestions");
        suggestions.append(label, make("p", "", country.bookOptions));
        panel.append(suggestions);
      }
      const actions = make("div", "country-card-actions");
      const readButton = make("button", "read-toggle", readCountries.has(country.name) ? "✓ Read" : "Mark country as read");
      readButton.type = "button";
      readButton.setAttribute("aria-pressed", String(readCountries.has(country.name)));
      readButton.addEventListener("click", () => {
        if (readCountries.has(country.name)) readCountries.delete(country.name);
        else readCountries.add(country.name);
        save(READ_KEY, [...readCountries]);
        updateProgress();
        updateMapStyles();
        renderExplore();
      });
      const wikiLink = document.createElement("a");
      wikiLink.className = "text-link";
      wikiLink.href = countryPageUrl(country);
      wikiLink.textContent = "Country notes →";
      actions.append(readButton, wikiLink);
      panel.append(actions);
      details.append(panel);
      grid.append(details);
    });
  }

  function updateProgress() {
    const count = $("#progress-count");
    if (!count) return;
    count.textContent = String(readCountries.size);
    $("#total-countries").textContent = String(countries.length);
    const percentage = countries.length ? Math.round(readCountries.size * 100 / countries.length) : 0;
    $("#progress-percent").textContent = `${percentage}%`;
    $("#progress-fill").style.width = `${percentage}%`;
    const container = $("#continent-progress");
    container.replaceChildren();
    continents.forEach(continent => {
      const group = countries.filter(country => displayContinent(country.continent) === continent);
      const read = group.filter(country => readCountries.has(country.name)).length;
      const row = make("div", "continent-row");
      row.append(make("span", "", continent));
      const bar = make("div", "continent-bar");
      const fill = make("span");
      fill.style.width = `${group.length ? read * 100 / group.length : 0}%`;
      bar.append(fill);
      row.append(bar, make("span", "", `${read}/${group.length}`));
      container.append(row);
    });
  }

  function renderBookshelf() {
    if (!$("#book-grid")) return;
    const query = normalize($("#book-search").value);
    const continent = $("#book-continent").value;
    const sort = $("#book-sort").value;
    const filtered = books.filter(book => {
      const bookCountries = book.countries.map(countryForName).filter(Boolean);
      const countryText = bookCountries.map(country => `${country.name} ${country.continent} ${country.subregion}`).join(" ");
      const authorText = book.authors.map(author => author.name).join(" ");
      const matchesSearch = !query || normalize(`${book.title} ${authorText} ${countryText} ${book.genre} ${book.description} ${book.firstPublishedYear} ${book.language} ${book.publisher}`).includes(query);
      const matchesContinent = !continent || bookCountries.some(country => displayContinent(country.continent) === continent);
      return matchesSearch && matchesContinent;
    });
    filtered.sort((a, b) => {
      if (sort === "country") return (a.countries[0] || "zzz").localeCompare(b.countries[0] || "zzz") || a.title.localeCompare(b.title);
      if (sort === "author") return (a.authors[0]?.name || "").localeCompare(b.authors[0]?.name || "") || a.title.localeCompare(b.title);
      return a.title.localeCompare(b.title);
    });

    const grid = $("#book-grid");
    const table = $("#book-table-body");
    grid.replaceChildren();
    table.replaceChildren();
    $("#books-empty").hidden = filtered.length > 0;
    $("#book-count").textContent = String(filtered.length);
    filtered.forEach(book => {
      const card = make("article", "catalog-card");
      const cover = make("div", "book-cover");
      cover.append(make("span", "cover-mark", "🕮"), make("strong", "", book.title), authorMarkup(book.authors, "cover-author"));
      if (book.coverUrl) {
        const coverImage = make("img", "book-cover-image");
        coverImage.src = book.coverUrl;
        coverImage.alt = `Cover of ${book.title}`;
        coverImage.loading = "lazy";
        coverImage.addEventListener("load", () => cover.classList.add("has-cover-image"), { once: true });
        coverImage.addEventListener("error", () => coverImage.remove(), { once: true });
        cover.append(coverImage);
      }
      const details = make("div", "catalog-card-details");
      details.append(make("span", "book-country-label", book.countries.length ? book.countries.join(" · ") : "Country not linked"));
      const title = make("h3", "", book.title);
      details.append(title, authorMarkup(book.authors));
      const metadata = [
        ["Genre", book.genre],
        ["First published", book.firstPublishedYear],
        ["Format", book.format],
        ["Language", book.language],
        ["Pages", book.pages],
        ["Published", book.publicationDate],
        ["Publisher", book.publisher]
      ].filter(([, value]) => value);
      const description = makeDescriptionDisclosure(book.description);
      if (description) details.append(description);
      if (metadata.length) {
        const metadataList = make("dl", "catalog-metadata");
        metadata.forEach(([label, value]) => {
          metadataList.append(make("dt", "", label), make("dd", "", value));
        });
        details.append(metadataList);
      }
      const footer = make("div", "catalog-card-footer");
      const countryLinks = makeBookLinks(book);
      if (countryLinks) footer.append(countryLinks);
      else footer.append(make("span", "book-metadata", "Country not linked"));
      footer.append(makeSaveButton(book));
      card.append(cover, details, footer);
      grid.append(card);

      const row = document.createElement("tr");
      const titleCell = make("td", "", book.title);
      const authorCell = document.createElement("td");
      authorCell.append(authorMarkup(book.authors));
      const countryCell = document.createElement("td");
      const countryLinksInTable = makeBookLinks(book);
      if (countryLinksInTable) countryCell.append(countryLinksInTable);
      else countryCell.textContent = "—";
      const descriptionCell = make("td", "book-description-cell");
      const tableDescription = makeDescriptionDisclosure(book.description);
      if (tableDescription) descriptionCell.append(tableDescription);
      else descriptionCell.textContent = "—";
      const genreCell = make("td", "", book.genre || "—");
      const firstPublishedCell = make("td", "", book.firstPublishedYear || "—");
      const formatCell = make("td", "", book.format || "—");
      const languageCell = make("td", "", book.language || "—");
      const pagesCell = make("td", "", book.pages || "—");
      const dateCell = make("td", "", book.publicationDate || "—");
      const publisherCell = make("td", "", book.publisher || "—");
      const actionCell = document.createElement("td");
      actionCell.append(makeSaveButton(book));
      row.append(titleCell, authorCell, countryCell, descriptionCell, genreCell, firstPublishedCell, formatCell, languageCell, pagesCell, dateCell, publisherCell, actionCell);
      table.append(row);
    });
  }

  function renderWishlist() {
    const grid = $("#wishlist-grid");
    if (!grid) return;
    const savedBooks = [...wishlist].map(id => bookById.get(id)).filter(Boolean);
    $("#wishlist-total").textContent = String(savedBooks.length);
    $("#wishlist-empty").hidden = savedBooks.length > 0;
    grid.replaceChildren();
    savedBooks.forEach(book => {
      const card = make("article", "wishlist-card");
      card.append(make("span", "book-country-label", book.countries.length ? book.countries.join(" · ") : "Country not linked"));
      card.append(make("h3", "", book.title), authorMarkup(book.authors));
      const metadata = [
        ["Genre", book.genre],
        ["First published", book.firstPublishedYear],
        ["Format", book.format],
        ["Language", book.language],
        ["Pages", book.pages],
        ["Published", book.publicationDate],
        ["Publisher", book.publisher]
      ].filter(([, value]) => value);
      if (book.description) card.append(make("p", "catalog-description", book.description));
      if (metadata.length) {
        const metadataList = make("dl", "catalog-metadata");
        metadata.forEach(([label, value]) => metadataList.append(make("dt", "", label), make("dd", "", value)));
        card.append(metadataList);
      }
      const controls = make("div", "wishlist-actions");
      const countriesForBook = book.countries.map(countryForName).filter(Boolean);
      countriesForBook.forEach(country => {
        const link = document.createElement("a");
        link.href = countryPageUrl(country);
        link.textContent = `Country notes: ${country.name} →`;
        controls.append(link);
      });
      const remove = make("button", "remove-book", "Remove");
      remove.type = "button";
      remove.addEventListener("click", () => toggleWishlist(book));
      controls.append(remove);
      card.append(controls);
      grid.append(card);
    });
  }

  function setRating(rating) {
    selectedRating = rating;
    document.querySelectorAll(".rating-star").forEach(star => {
      const active = Number(star.dataset.rating) <= rating;
      star.classList.toggle("active", active);
      star.setAttribute("aria-checked", String(Number(star.dataset.rating) === rating));
    });
  }

  function renderReviews() {
    const list = $("#review-list");
    if (!list) return;
    list.replaceChildren();
    const ordered = [...reviews].sort((a, b) => b.createdAt - a.createdAt);
    $("#review-count").textContent = String(ordered.length);
    $("#reviews-empty").hidden = ordered.length > 0;
    ordered.forEach(review => {
      const card = make("article", "review-card");
      const head = make("div", "review-card-head");
      head.append(make("span", "", review.country), make("span", "review-stars", "★".repeat(review.rating)));
      const remove = make("button", "review-delete", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove note about ${review.book}`);
      remove.addEventListener("click", () => {
        reviews = reviews.filter(item => item.id !== review.id);
        save(REVIEW_KEY, reviews);
        renderReviews();
      });
      card.append(head, remove, make("h4", "", review.book), make("p", "", review.note), make("p", "", `— ${review.name}`));
      list.append(card);
    });
  }

  function addFact(container, label, value) {
    if (!value) return;
    const item = make("div", "fact");
    item.append(make("span", "", label), make("strong", "", value));
    container.append(item);
  }

  function renderCountryPage() {
    const page = $("#country-page");
    if (!page) return;
    const country = countryForName(new URLSearchParams(location.search).get("name"));
    if (!country) {
      page.replaceChildren(make("div", "empty-panel", "We couldn’t find that country in the challenge. Return to Explore to choose another."));
      return;
    }

    document.title = `${country.name} — Reading Around the World`;
    page.replaceChildren();
    const hero = make("section", "country-page-hero");
    const flag = makeFlag(country, "large");
    const headline = make("div", "country-page-title");
    headline.append(make("p", "eyebrow", `${displayContinent(country.continent)} · ${country.subregion || "Reading challenge"}`), make("h1", "", country.name));
    if (country.isBonus) headline.append(make("span", "country-bonus-tag country-page-bonus", "Bonus · advanced option"));
    if (country.languages) headline.append(make("p", "dialog-meta", `Languages: ${country.languages}`));
    hero.append(flag, headline);

    const actions = make("div", "country-page-actions");
    const toggle = make("button", "read-toggle", readCountries.has(country.name) ? "✓ Read" : "Mark as read");
    toggle.type = "button";
    toggle.setAttribute("aria-pressed", String(readCountries.has(country.name)));
    toggle.addEventListener("click", () => {
      if (readCountries.has(country.name)) readCountries.delete(country.name);
      else readCountries.add(country.name);
      save(READ_KEY, [...readCountries]);
      updateProgress();
      updateMapStyles();
      renderCountryPage();
    });
    actions.append(toggle);
    const allCountriesLink = document.createElement("a");
    allCountriesLink.href = "explore.html";
    allCountriesLink.className = "text-link";
    allCountriesLink.textContent = "← All countries";
    actions.append(allCountriesLink);
    hero.append(actions);
    page.append(hero);

    const main = make("div", "country-page-layout");
    const article = make("article", "country-wiki");
    article.append(make("p", "eyebrow", "A little context"), make("h2", "", `Get to know ${country.name}`));
    const facts = country.facts || {};
    const factKeys = [
      ["Capital", ["capital"]],
      ["Population", ["population"]],
      ["Official languages", ["official languages", "official language"]],
      ["Area", ["total area sq km", "total area"]],
      ["Government", ["form of government"]],
      ["Official name", ["official name"]],
      ["Currency", ["monetary unit"]]
    ];
    const usedKeys = new Set();
    const factGrid = make("div", "country-facts");
    factKeys.forEach(([label, matches]) => {
      const entry = Object.entries(facts).find(([key, value]) => !usedKeys.has(key) && value && matches.includes(normalize(key)));
      if (!entry) return;
      usedKeys.add(entry[0]);
      let value = entry[1];
      if (label === "Area" && !normalize(entry[0]).includes("sq mi") && !String(value).includes("km")) value += " km²";
      addFact(factGrid, label, value);
    });
    if (factGrid.childElementCount) article.append(factGrid);
    if (country.wiki) article.append(make("p", "wiki-copy", country.wiki));
    else article.append(make("p", "wiki-copy", `There isn’t a short country introduction in the prepared notes yet. The available facts and reading suggestions are collected here while the country wiki grows.`));
    if (country.source) {
      const source = document.createElement("a");
      source.href = encodeURI(country.source);
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.className = "text-link";
      source.textContent = "Open the full prepared country notes ↗";
      article.append(source);
    }

    const reading = make("aside", "country-reading-panel");
    reading.append(make("p", "eyebrow", "Read from this place"), make("h2", "", "Stories connected to the country"));
    const countryCatalog = countryBooks(country);
    if (countryCatalog.length) {
      countryCatalog.forEach(book => {
        const item = make("div", "country-book-item");
        item.append(make("strong", "", book.title), authorMarkup(book.authors));
        item.append(makeSaveButton(book));
        reading.append(item);
      });
    } else {
      reading.append(make("p", "empty-state", "No catalog titles are linked to this country yet. The challenge suggestions may still offer ideas."));
    }
    if (country.bookOptions) {
      const suggestions = make("details", "source-suggestions");
      suggestions.append(make("summary", "", "More community suggestions"), make("p", "", country.bookOptions));
      reading.append(suggestions);
    }
    if (country.chosenBook) {
      const chosen = make("p", "chosen-book", `A reader’s pick: ${country.chosenBook}`);
      reading.append(chosen);
    }
    main.append(article, reading);
    page.append(main);
  }

  function matchMapCountry(name) {
    const exact = countryForName(name);
    if (exact) return exact;
    const mapAliases = {
      "antarctica": "Antarctic Treaty Antarctica",
      "dem rep korea": "Republic of Korea [South Korea]",
      "democratic republic of the congo": "Democratic Republic of the Congo [DR Congo]",
      "republic of korea": "Republic of Korea [South Korea]",
      "macao": "China, Macao Special Administrative Region",
      "hong kong": "China, Hong Kong Special Administrative Region",
      "w sahara": "Western Sahara (disputed)[note 3]",
      "western sahara": "Western Sahara (disputed)[note 3]",
      "gaza": "State of Palestine",
      "west bank": "State of Palestine",
      "n cyprus": "Cyprus",
      "u s minor outlying is": "United States Minor Outlying Islands",
      "vatican": "Holy See [Vatican City]",
      "marshall is": "Marshall Islands",
      "n mariana is": "Northern Mariana Islands",
      "u s virgin is": "United States Virgin Islands",
      "s geo and the is": "South Georgia and the South Sandwich Islands",
      "br indian ocean ter": "British Indian Ocean Territory",
      "pitcairn is": "Pitcairn [Pitcairn Islands]",
      "falkland is": "Falkland Islands (Malvinas)",
      "cayman is": "Cayman Islands",
      "british virgin is": "British Virgin Islands",
      "turks and caicos is": "Turks and Caicos Islands",
      "united kingdom": "United Kingdom of Great Britain and Northern Ireland",
      "turkey": "Türkiye",
      "tanzania": "United Republic of Tanzania",
      "syria": "Syrian Arab Republic",
      "s sudan": "South Sudan",
      "solomon is": "Solomon Islands",
      "st vin and gren": "Saint Vincent and the Grenadines",
      "st kitts and nevis": "Saint Kitts and Nevis",
      "cook is": "Cook Islands",
      "moldova": "Republic of Moldova",
      "macedonia": "North Macedonia",
      "laos": "Lao People's Democratic Republic (Laos)",
      "palestine": "State of Palestine",
      "gambia": "The Gambia",
      "st pierre and miquelon": "Saint Pierre and Miquelon",
      "wallis and futuna is": "Wallis and Futuna Islands",
      "st martin": "Saint Martin (French part)",
      "st barthelemy": "Saint Barthélemy",
      "fr polynesia": "French Polynesia",
      "eq guinea": "Equatorial Guinea",
      "dominican rep": "Dominican Republic",
      "faeroe is": "Faroe Islands",
      "central african rep": "Central African Republic",
      "brunei": "Brunei Darussalam",
      "bosnia and herz": "Bosnia and Herzegovina",
      "heard i and mcdonald is": "Heard Island and McDonald Islands",
      "antigua and barb": "Antigua and Barbuda"
    };
    return countryForName(mapAliases[normalize(name)] || aliases[normalize(name)]);
  }

  function updateMapStyles() {
    if (!mapPaths) return;
    mapPaths
      .attr("class", feature => {
        const country = matchMapCountry(feature.properties.name);
        if (!country) return "is-unmatched";
        if (readCountries.has(country.name)) return "is-read";
        return "is-suggested";
      })
      .attr("aria-label", feature => {
        const country = matchMapCountry(feature.properties.name);
        return country ? `${country.name}${readCountries.has(country.name) ? ", read" : ""}` : `${feature.properties.name}, no challenge entry`;
      });
    if (mapMarkers) {
      mapMarkers
        .attr("class", feature => `map-marker${readCountries.has(matchMapCountry(feature.properties.name)?.name) ? " is-read" : ""}`)
        .attr("aria-label", feature => {
          const country = matchMapCountry(feature.properties.name);
          return country ? `${country.name}${readCountries.has(country.name) ? ", read" : ""}` : feature.properties.name;
        });
    }
    if (mapRegionPaths) {
      mapRegionPaths
        .attr("class", feature => {
          const country = feature.properties.kind === "disputed"
            ? matchMapCountry(feature.properties.name)
            : countryForName(feature.properties.name);
          const state = country && readCountries.has(country.name) ? " is-read" : "";
          return `map-region${feature.properties.kind === "disputed" ? " is-disputed" : " is-separate"}${state}`;
        })
        .attr("aria-label", feature => {
          const country = feature.properties.kind === "disputed"
            ? matchMapCountry(feature.properties.name)
            : countryForName(feature.properties.name);
          const readLabel = country && readCountries.has(country.name) ? ", read" : "";
          return feature.properties.kind === "disputed"
            ? `${feature.properties.name}, disputed territory${readLabel}`
            : `${feature.properties.name}${readLabel}`;
        });
    }
  }

  function openMapCountry(feature) {
    const country = matchMapCountry(feature.properties.name);
    if (country) location.href = countryPageUrl(country);
    else showMessage(`No challenge entry is available for ${feature.properties.name} yet.`);
  }

  function addMapZoomControls() {
    const zoomIn = $("#map-zoom-in");
    const zoomOut = $("#map-zoom-out");
    const reset = $("#map-zoom-reset");
    if (!mapSvg || !mapZoom || !zoomIn || !zoomOut || !reset) return;
    zoomIn.addEventListener("click", () => mapSvg.transition().duration(220).call(mapZoom.scaleBy, 1.5));
    zoomOut.addEventListener("click", () => mapSvg.transition().duration(220).call(mapZoom.scaleBy, 1 / 1.5));
    reset.addEventListener("click", () => mapSvg.transition().duration(260).call(mapZoom.transform, window.d3.zoomIdentity));
  }

  async function renderMap() {
    const loading = $("#map-loading");
    if (!loading) return;
    if (!window.d3 || !window.topojson) {
      loading.textContent = "The map library did not load. Use the country flags below to explore.";
      return;
    }
    try {
      const [mapResponse, regionsResponse] = await Promise.all([
        fetch("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json"),
        fetch("data/map-regions.json")
      ]);
      if (!mapResponse.ok) throw new Error(`Map data request failed with status ${mapResponse.status}`);
      if (!regionsResponse.ok) throw new Error(`Map region request failed with status ${regionsResponse.status}`);
      const [topology, mapRegions] = await Promise.all([mapResponse.json(), regionsResponse.json()]);
      const geojson = window.topojson.feature(topology, topology.objects.countries);
      const width = 960;
      const height = 490;
      const projection = window.d3.geoNaturalEarth1().fitExtent([[8, 8], [width - 8, height - 8]], geojson);
      const path = window.d3.geoPath(projection);
      mapSvg = window.d3.select("#world-map").append("svg")
        .attr("viewBox", `0 0 ${width} ${height}`)
        .attr("role", "group")
        .attr("aria-label", "Interactive world map. Select a country to see its reading suggestions.");
      const layer = mapSvg.append("g").attr("class", "map-layer");
      const projectedPath = window.d3.geoPath(projection);
      mapPaths = layer.selectAll("path").data(geojson.features).join("path")
        .attr("d", projectedPath)
        .attr("tabindex", 0)
        .attr("role", "button")
        .attr("aria-label", feature => feature.properties.name)
        .on("click", (event, feature) => openMapCountry(feature))
        .on("keydown", (event, feature) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openMapCountry(feature);
          }
        });
      mapPaths.append("title").text(feature => feature.properties.name);
      layer.append("path")
        .datum(window.topojson.mesh(topology, topology.objects.countries, (a, b) => a !== b))
        .attr("class", "map-boundaries")
        .style("fill", "none")
        .style("stroke", "#f5f8f2")
        .style("stroke-width", "1px")
        .style("pointer-events", "none")
        .attr("d", projectedPath);
      const smallCountries = geojson.features.filter(feature => {
        const bounds = projectedPath.bounds(feature);
        const boxWidth = bounds[1][0] - bounds[0][0];
        const boxHeight = bounds[1][1] - bounds[0][1];
        return Math.max(boxWidth, boxHeight) < 12 || boxWidth * boxHeight < 100;
      });
      mapMarkers = layer.selectAll("circle.map-marker")
        .data(smallCountries.filter(feature => matchMapCountry(feature.properties.name)))
        .join("circle")
        .attr("class", "map-marker")
        .attr("cx", feature => projection(window.d3.geoCentroid(feature))[0])
        .attr("cy", feature => projection(window.d3.geoCentroid(feature))[1])
        .attr("r", 4)
        .attr("tabindex", 0)
        .attr("role", "button")
        .attr("aria-label", feature => feature.properties.name)
        .on("click", (event, feature) => {
          event.stopPropagation();
          openMapCountry(feature);
        })
        .on("keydown", (event, feature) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openMapCountry(feature);
          }
        });
      mapMarkers.append("title").text(feature => feature.properties.name);
      mapSvg.append("defs");
      const disputedPattern = (id, background, stripe) => {
        const pattern = mapSvg.select("defs").append("pattern")
          .attr("id", id)
          .attr("patternUnits", "userSpaceOnUse")
          .attr("width", 7)
          .attr("height", 7);
        pattern.append("rect").attr("width", 7).attr("height", 7).attr("fill", background);
        pattern.append("path")
          .attr("d", "M-1,1 l2,-2 M0,7 l7,-7 M6,8 l2,-2")
          .attr("stroke", stripe)
          .attr("stroke-width", 1.5);
      };
      disputedPattern("map-disputed-unread", "#dfe7df", "#75847c");
      disputedPattern("map-disputed-read", "#64845c", "#e7eee4");
      mapRegionPaths = layer.selectAll("path.map-region")
        .data(mapRegions.features)
        .join("path")
        .attr("class", "map-region")
        .attr("d", projectedPath)
        .attr("tabindex", 0)
        .attr("role", "button")
        .on("click", (event, feature) => {
          event.stopPropagation();
          openMapCountry(feature);
        })
        .on("keydown", (event, feature) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openMapCountry(feature);
          }
        });
      mapRegionPaths.append("title").text(feature => feature.properties.name);
      mapZoom = window.d3.zoom()
        .scaleExtent([1, 16])
        .translateExtent([[0, 0], [width, height]])
        .on("zoom", event => {
          layer.attr("transform", event.transform);
          mapMarkers.attr("r", 4.2 / event.transform.k);
        });
      mapSvg.call(mapZoom).on("dblclick.zoom", null);
      addMapZoomControls();
      updateMapStyles();
      loading.remove();
    } catch (error) {
      console.error("Could not load the interactive world map.", error);
      loading.replaceChildren(make("span", "loading-mark", "★"), make("span", "", "The map could not load just now. Use the country flags below."));
    }
  }

  function attachReviewEvents() {
    const form = $("#review-form");
    if (!form) return;
    const select = $("#review-country");
    [...countries].sort((a, b) => a.name.localeCompare(b.name)).forEach(country => {
      const option = document.createElement("option");
      option.value = country.name;
      option.textContent = country.name;
      select.append(option);
    });
    document.querySelectorAll(".rating-star").forEach(star => {
      star.addEventListener("click", () => setRating(Number(star.dataset.rating)));
      star.addEventListener("keydown", event => {
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          event.preventDefault();
          setRating(Math.min(5, Math.max(1, selectedRating + (event.key === "ArrowRight" ? 1 : -1))));
          $(`.rating-star[data-rating="${selectedRating}"]`).focus();
        }
      });
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const message = $("#form-message");
      if (!selectedRating) {
        message.textContent = "Choose a star rating before pinning your note.";
        return;
      }
      const values = new FormData(form);
      const review = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: String(values.get("name")).trim(),
        country: String(values.get("country")),
        book: String(values.get("book")).trim(),
        note: String(values.get("note")).trim(),
        rating: selectedRating,
        createdAt: Date.now()
      };
      if (!review.name || !review.country || !review.book || !review.note) {
        message.textContent = "Please fill in each field to pin your note.";
        return;
      }
      reviews = [review, ...reviews];
      save(REVIEW_KEY, reviews);
      renderReviews();
      form.reset();
      setRating(0);
      message.textContent = "Your reader’s note is pinned below.";
      window.setTimeout(() => { message.textContent = ""; }, 4500);
    });
  }

  function attachPageEvents() {
    $("#country-search")?.addEventListener("input", renderExplore);
    $("#country-continent")?.addEventListener("change", renderExplore);
    $("#country-sort")?.addEventListener("change", renderExplore);
    $("#book-search")?.addEventListener("input", renderBookshelf);
    $("#book-continent")?.addEventListener("change", renderBookshelf);
    $("#book-sort")?.addEventListener("change", renderBookshelf);
    $("#view-gallery")?.addEventListener("click", () => setBookView("gallery"));
    $("#view-table")?.addEventListener("click", () => setBookView("table"));
    attachReviewEvents();
  }

  function setBookView(view) {
    const gallery = view === "gallery";
    $("#book-grid").hidden = !gallery;
    $("#book-table-wrap").hidden = gallery;
    $("#view-gallery").classList.toggle("active", gallery);
    $("#view-table").classList.toggle("active", !gallery);
    $("#view-gallery").setAttribute("aria-pressed", String(gallery));
    $("#view-table").setAttribute("aria-pressed", String(!gallery));
  }

  function loadIndexes() {
    countryByName = new Map();
    countries.forEach(country => {
      countryByName.set(normalize(country.name), country);
      const baseName = country.name.replace(/\s*(?:\[[^\]]+\]|\([^)]*\))/g, "");
      const variants = [baseName, ...(country.name.match(/\(([^)]+)\)|\[([^\]]+)\]/g) || []).map(value => value.replace(/^[[(]|[\])]+$/g, ""))];
      variants.forEach(variant => {
        const key = normalize(variant);
        if (key && !countryByName.has(key)) countryByName.set(key, country);
      });
    });
    Object.entries(aliases).forEach(([alias, target]) => {
      const country = countries.find(item => normalize(item.name) === normalize(target));
      if (country) countryByName.set(normalize(alias), country);
    });
    bookById = new Map(books.map(book => [book.id, book]));
  }

  async function start() {
    readCountries = new Set(loadSaved(READ_KEY, [], value => Array.isArray(value) && value.every(item => typeof item === "string")));
    wishlist = new Set(loadSaved(WISHLIST_KEY, [], value => Array.isArray(value) && value.every(item => typeof item === "string")));
    reviews = loadSaved(REVIEW_KEY, [], value => Array.isArray(value) && value.every(item => item && typeof item.id === "string" && typeof item.note === "string"));
    refreshWishlistCount();
    try {
      const response = await fetch(DATA_URL);
      if (!response.ok) throw new Error(`Challenge data request failed with status ${response.status}`);
      const data = await response.json();
      if (!data || !Array.isArray(data.countries) || !Array.isArray(data.books)) throw new TypeError("Challenge data has an unexpected format.");
      countries = data.countries.filter(country => country && typeof country.name === "string");
      books = data.books.filter(book => book && typeof book.id === "string" && typeof book.title === "string");
      loadIndexes();
      fillContinentSelect($("#country-continent"));
      fillContinentSelect($("#book-continent"));
      updateProgress();
      renderExplore();
      renderBookshelf();
      renderWishlist();
      renderReviews();
      renderCountryPage();
      attachPageEvents();
      renderMap();
      if (!countries.length || !books.length) throw new TypeError("No country or book records were found.");
    } catch (error) {
      console.error("Could not load the challenge data.", error);
      showMessage("Challenge data could not be loaded. Run `ruby scripts/build-data.rb` and serve this folder over HTTP.");
    }
  }

  start();
})();
