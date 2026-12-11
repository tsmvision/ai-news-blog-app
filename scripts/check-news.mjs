import { readNewsArchive } from "./news-archive.mjs"

try {
  const feed = await readNewsArchive()
  console.log(`Validated ${feed.articles.length} articles${feed.sample ? " (sample feed)" : ""}.`)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
