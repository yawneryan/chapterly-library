# Chapterly

A polished, local-first personal book library and reading tracker. Search for real books through Open Library, organise your backlog, track progress, record reviews, and explore your reading stats.

## Features

- Profile creation and remembered local sign-in
- Separate libraries for each profile on the same browser
- Real book search, covers, and metadata from the [Open Library APIs](https://openlibrary.org/developers/api)
- Backlog, currently-reading, and completed shelves
- Reading progress, ratings, reviews, notes, goals, filters, sorting, and statistics
- Light and dark themes with responsive desktop and mobile layouts
- Local persistence and JSON export

## Run locally

This is a dependency-free static site. Open `index.html` in a browser, or serve the folder locally for the best experience:

```bash
python -m http.server 4173
```

Then visit `http://localhost:4173`.

## Publish with GitHub Pages

1. Create an empty repository on GitHub, for example `chapterly-library`.
2. Upload the contents of this folder to the repository root. `index.html` must stay at the root level.
3. In the GitHub repository, go to **Settings → Pages**.
4. Choose **Deploy from a branch**, select `main`, then select **/(root)** and save.
5. GitHub will provide a public URL, usually `https://YOUR-USERNAME.github.io/chapterly-library/`.

No build step is required.

## Important note about profiles and data

Chapterly is currently a client-side application. Profiles, password hashes, and library data are kept in the visitor's own browser storage. This makes it simple to host on GitHub Pages and keeps data local, but it is not shared between devices and is not a replacement for server-backed production authentication.

## Project structure

```text
chapterly-library/
├── index.html     # App markup and views
├── styles.css     # Responsive visual design
├── app.js         # Profile, storage, Open Library, and UI logic
├── .gitignore
├── .nojekyll      # Lets GitHub Pages serve the site as-is
└── LICENSE
```

## Attribution

Book metadata and cover images are provided by Open Library. Availability and metadata quality depend on its catalogue.

