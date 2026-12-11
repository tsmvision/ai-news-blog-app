import { readFile } from "node:fs/promises"
import { compareArticles, parseNewsFeed } from "../src/lib/news.ts"

try {
  const file = new URL("../public/data/news.json", import.meta.url)
  const feed = parseNewsFeed(JSON.parse(await readFile(file, "utf8")))
  const outOfOrder = feed.articles.findIndex((article, index) =>
    index > 0 && compareArticles(feed.articles[index - 1], article, "newest") > 0,
  )

  if (outOfOrder !== -1) {
    throw new Error(`Article ${outOfOrder + 1} is out of order. Sort by publishedDate descending, then by ID ascending.`)
  }

  console.log(`Validated ${feed.articles.length} articles${feed.sample ? " (sample feed)" : ""}.`)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
