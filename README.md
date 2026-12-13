# AI Brief

AI Brief is a React single-page app for AI news in English and Korean. The interface is in English, and each story keeps its title and excerpt in the source language. The app uses Vite, TypeScript, Tailwind CSS, and shadcn/ui.

## Run locally

Use Node.js 22.18 or newer and pnpm 10.34.10. The `packageManager` field in `package.json` specifies the pnpm version. [pnpm installation guide](https://pnpm.io/installation)

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

Open the URL printed in your terminal. Search matches titles, excerpts, sources, categories, and tags. Click a headline to open the original article in a new tab. The feed starts with the newest articles. Use the sort button next to **AI Brief** to switch between newest and oldest first. The list loads 20 more results as you scroll and returns to the first 20 when you change the search or sort order.

```bash
pnpm run check:data  # Validate JSON, duplicates, and article order
pnpm run check       # Run TypeScript and data checks
pnpm run build       # Run checks and build dist/
pnpm run preview     # Preview the production build
```

## News archive

[`public/data/news-index.json`](public/data/news-index.json) lists the article count, date ranges, and data files. The archive stores up to 100 articles per file under [`public/data/news/`](public/data/news/). The browser starts with the index and the files needed for the first results. It requests more files as you scroll or as a search needs more results.

Each article file contains an array of records like the one below. The index stores the `sample` flag.

```json
[
  {
    "id": "openai-mazda-openai-automotive-design-astra",
    "language": "en",
    "title": "How Mazda and OpenAI are rethinking automotive design with Astra",
    "summary": "Mazda is testing AI agents to explore vehicle design ideas, including simulated collisions and airflow.",
    "publishedDate": "2026-12-09",
    "source": "OpenAI",
    "category": "Industry",
    "tags": ["OpenAI", "agents"],
    "url": "https://openai.com/index/mazda-openai-automotive-design-astra/"
  }
]
```

Set `language` to `en` or `ko`, use `YYYY-MM-DD` for `publishedDate`, and write category names in English. Use the original HTTP(S) article URL and keep a single entry per article. Preserve an article's `id` when you edit it. The archive sorts by publication time from newest to oldest. Date-only records sort at the start of their stated day, and records with the same sort time are ordered by `id`.

When the publication time is available, store it as a UTC ISO 8601 timestamp in `publishedAt`. The app displays the date in the browser's time zone in the metadata row above the headline. If the source gives only a calendar date, the app displays that date as supplied.

## Automated collection

The [Update AI news](.github/workflows/update-news-rss.yml) workflow targets one successful scheduled collection per UTC hour. GitHub Actions checks at minutes 11, 23 and 43 so a delayed or missed trigger has backups. Scheduled runs skip collection if the status branch already records success in the current UTC hour. Push and manual runs bypass this check. It reads RSS feeds from AI Times, OpenAI, Google DeepMind, Hugging Face, TechCrunch, arXiv, and ZDNet Korea. It also reads ZDNet Korea's AI news list and Anthropic's newsroom sitemap. For Hacker News, it examines up to 1,000 recent posts and selects AI-related links to original articles.

The collector requires a valid publication date, title, and original URL. It removes elements such as menus and ads, then saves up to the first 500 characters of the article body, adding `...` when the text continues. For Hacker News links it reads the original public page and uses its description when the body is unavailable. If the linked page is unavailable, the collector uses the Hacker News post text when provided. It skips duplicate articles and respects publisher access limits.

```bash
pnpm run update:news --dry-run              # Check sources without writing files
pnpm run update:news                        # Add new articles to the local archive
pnpm run update:news --backfill-timestamps   # Fill in verified publication times
pnpm run update:news --backfill-excerpts     # Refresh excerpts from accessible articles
pnpm run update:news --backfill-hn-excerpts  # Fill missing Hacker News excerpts from original links
pnpm run check:data                         # Validate the updated archive
```

To run the workflow manually, open **Actions → Update AI news → Run workflow**. The `dry_run` option is enabled by default and logs results without publishing. Each collection keeps the last six calendar months of articles based on the current date in `America/New_York`. It keeps articles published on the cutoff date and removes earlier records from the live archive. When articles are added or removed, the workflow validates the archive, commits the changed files, and immediately pushes to `main`. Each successful check also publishes its completion time to `status.json` on `news-collection-status`, so the site can show it in the reader's time zone even when the archive has no changes. The repository's branch rules must permit both pushes.

Article filenames follow `YYYY-MM-DD-<content-hash>.json`. The date is the UTC sort date of the newest article in the file, and the hash lets browsers reuse cached copies of unchanged files. Use `writeNewsArchive` in [`scripts/news-archive.ts`](scripts/news-archive.ts) to regenerate the files and index together, then run `pnpm run check:data`. A future database can continue to export the same archive format for the static site.

The shadcn/ui components in `src/components/ui/` are distributed under the [MIT license](src/components/ui/LICENSE.md).
