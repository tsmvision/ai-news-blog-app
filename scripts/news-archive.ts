import { createHash } from "node:crypto"
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises"
import {
  archiveDate, articlesPerPart, compareArticles, compareByPublicationDate, newsIndexFile, newsPartFilePattern, parseNewsArchive, parseNewsFeed, parseNewsPart,
  type Article, type NewsFeed, type NewsGroup, type NewsPart,
} from "../src/lib/news.ts"

const dataDirectory = new URL("../public/data/", import.meta.url)
const partsDirectory = new URL("news/", dataDirectory)
const indexUrl = new URL(newsIndexFile, dataDirectory)

function partFile(date: string, contents: string) {
  const hash = createHash("sha256").update(contents).digest("hex").slice(0, 20)
  return `news/${date}-${hash}.json`
}

export async function readNewsArchive(): Promise<NewsFeed> {
  const index = parseNewsArchive(JSON.parse(await readFile(indexUrl, "utf8")))
  const byTime = index.order === "publication-time"
  const dateFor = byTime ? archiveDate : (article: Article) => article.publishedDate
  const compare = byTime ? compareArticles : compareByPublicationDate
  const articles: Article[] = []
  for (const group of index.groups) {
    const start = articles.length
    for (const part of group.parts) {
      const contents = await readFile(new URL(part.file, dataDirectory), "utf8")
      const entries = parseNewsPart(JSON.parse(contents), part, index.sample)
      const expected = partFile(dateFor(entries[0]), contents)
      const legacy = expected.replace(/^news\/(\d{4})-\d{2}-\d{2}-/, "news/$1-")
      if (part.file !== expected && part.file !== legacy) throw new Error(`Incorrect date or content hash for ${part.file}.`)
      articles.push(...entries)
    }
    if (dateFor(articles[start]) !== group.newestDate || dateFor(articles[articles.length - 1]) !== group.oldestDate) {
      throw new Error("News archive date range does not match its articles.")
    }
  }
  const outOfOrder = articles.findIndex((article, index) =>
    index > 0 && compare(articles[index - 1], article, "newest") > 0,
  )
  if (outOfOrder !== -1) throw new Error(`Article ${outOfOrder + 1} is out of newest-first order.`)
  return parseNewsFeed({ schemaVersion: 1, sample: index.sample, articles })
}

export async function writeNewsArchive(feed: NewsFeed) {
  const { articles, sample } = parseNewsFeed(feed)
  const sorted = articles.sort((a, b) => compareArticles(a, b, "newest"))
  const days = new Map<string, Article[]>()
  for (const article of sorted) {
    const date = archiveDate(article)
    const day = days.get(date)
    if (day) day.push(article)
    else days.set(date, [article])
  }

  const groups: NewsGroup[] = []
  const contentsByFile = new Map<string, string>()
  function addGroup(entries: Article[]) {
    if (entries.length === 0) return
    const parts: NewsPart[] = []
    for (let offset = 0; offset < entries.length; offset += articlesPerPart) {
      const chunk = entries.slice(offset, offset + articlesPerPart)
      const contents = `[\n${chunk.map((article) => JSON.stringify(article)).join(",\n")}\n]\n`
      const file = partFile(archiveDate(chunk[0]), contents)
      contentsByFile.set(file, contents)
      parts.push({ file, count: chunk.length })
    }
    groups.unshift({ oldestDate: archiveDate(entries[entries.length - 1]), newestDate: archiveDate(entries[0]), parts })
  }

  // Pack whole days from oldest to newest so late-breaking news does not move older parts.
  let pending: Article[] = []
  for (const day of [...days.values()].reverse()) {
    const year = archiveDate(day[0]).slice(0, 4)
    if (pending.length + day.length > articlesPerPart || (pending.length > 0 && !archiveDate(pending[0]).startsWith(year))) {
      addGroup(pending)
      pending = []
    }
    if (day.length > articlesPerPart) addGroup(day)
    else pending = [...day, ...pending]
  }
  addGroup(pending)

  const index = parseNewsArchive({ schemaVersion: 1, sample, total: articles.length, groups, order: "publication-time" })
  await mkdir(partsDirectory, { recursive: true })
  for (const [file, contents] of contentsByFile) {
    const url = new URL(file, dataDirectory)
    const existing = await readFile(url, "utf8").catch((error: unknown) => {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") throw error
      return null
    })
    if (existing === contents) continue
    const temporary = new URL(`${file}.tmp`, dataDirectory)
    await writeFile(temporary, contents)
    await rename(temporary, url)
  }

  // Replace the index only after every file it points to is present.
  const temporaryIndex = new URL(`${newsIndexFile}.tmp`, dataDirectory)
  await writeFile(temporaryIndex, `${JSON.stringify(index)}\n`)
  await rename(temporaryIndex, indexUrl)
  for (const file of await readdir(partsDirectory)) {
    if (newsPartFilePattern.test(`news/${file}`) && !contentsByFile.has(`news/${file}`)) {
      await unlink(new URL(file, partsDirectory))
    }
  }
}
