import { createHash } from "node:crypto"
import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises"
import {
  articlesPerPart, compareArticles, newsIndexFile, newsPartFilePattern, parseNewsArchive, parseNewsFeed, parseNewsPart,
} from "../src/lib/news.ts"

const dataDirectory = new URL("../public/data/", import.meta.url)
const partsDirectory = new URL("news/", dataDirectory)
const indexUrl = new URL(newsIndexFile, dataDirectory)

function partFile(articles, contents) {
  const hash = createHash("sha256").update(contents).digest("hex").slice(0, 20)
  return `news/${articles[0].publishedDate}-${hash}.json`
}

export async function readNewsArchive() {
  const index = parseNewsArchive(JSON.parse(await readFile(indexUrl, "utf8")))
  const articles = []
  for (const group of index.groups) {
    const start = articles.length
    for (const part of group.parts) {
      const contents = await readFile(new URL(part.file, dataDirectory), "utf8")
      const entries = parseNewsPart(JSON.parse(contents), part, index.sample)
      const expected = partFile(entries, contents)
      const legacy = expected.replace(/^news\/(\d{4})-\d{2}-\d{2}-/, "news/$1-")
      if (part.file !== expected && part.file !== legacy) throw new Error(`Incorrect date or content hash for ${part.file}.`)
      articles.push(...entries)
    }
    if (articles[start].publishedDate !== group.newestDate || articles.at(-1).publishedDate !== group.oldestDate) {
      throw new Error("News archive date range does not match its articles.")
    }
  }
  const outOfOrder = articles.findIndex((article, index) =>
    index > 0 && compareArticles(articles[index - 1], article, "newest") > 0,
  )
  if (outOfOrder !== -1) throw new Error(`Article ${outOfOrder + 1} is out of newest-first order.`)
  return parseNewsFeed({ schemaVersion: 1, sample: index.sample, articles })
}

export async function writeNewsArchive(feed) {
  const { articles, sample } = parseNewsFeed(feed)
  const sorted = articles.toSorted((a, b) => compareArticles(a, b, "newest"))
  const days = new Map()
  for (const article of sorted) {
    if (!days.has(article.publishedDate)) days.set(article.publishedDate, [])
    days.get(article.publishedDate).push(article)
  }

  const groups = []
  const contentsByFile = new Map()
  function addGroup(entries) {
    if (entries.length === 0) return
    const parts = []
    for (let offset = 0; offset < entries.length; offset += articlesPerPart) {
      const chunk = entries.slice(offset, offset + articlesPerPart)
      const contents = `[\n${chunk.map((article) => JSON.stringify(article)).join(",\n")}\n]\n`
      const file = partFile(chunk, contents)
      contentsByFile.set(file, contents)
      parts.push({ file, count: chunk.length })
    }
    groups.unshift({ oldestDate: entries.at(-1).publishedDate, newestDate: entries[0].publishedDate, parts })
  }

  // Pack whole days from oldest to newest so late-breaking news does not move older parts.
  let pending = []
  for (const day of [...days.values()].reverse()) {
    const year = day[0].publishedDate.slice(0, 4)
    if (pending.length + day.length > articlesPerPart || (pending.length > 0 && !pending[0].publishedDate.startsWith(year))) {
      addGroup(pending)
      pending = []
    }
    if (day.length > articlesPerPart) addGroup(day)
    else pending = [...day, ...pending]
  }
  addGroup(pending)

  const index = parseNewsArchive({ schemaVersion: 1, sample, total: articles.length, groups })
  await mkdir(partsDirectory, { recursive: true })
  for (const [file, contents] of contentsByFile) {
    const url = new URL(file, dataDirectory)
    const existing = await readFile(url, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error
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
