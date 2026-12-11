import { createHash } from "node:crypto"
import { readFile, rename, writeFile } from "node:fs/promises"
import { load } from "cheerio"
import { compareArticles, parseNewsFeed } from "../src/lib/news.ts"

const sources = [
  { name: "AI타임스", url: "https://www.aitimes.com/rss/allArticle.xml", language: "ko", category: "Industry" },
  { name: "OpenAI", url: "https://openai.com/news/rss.xml", language: "en", category: "Product" },
  { name: "Google DeepMind", url: "https://deepmind.google/blog/rss.xml", language: "en", category: "Research" },
  { name: "Hugging Face Blog", url: "https://huggingface.co/blog/feed.xml", language: "en", category: "Dev tools" },
  { name: "TechCrunch", url: "https://techcrunch.com/category/artificial-intelligence/feed/", language: "en", category: "Industry" },
  { name: "arXiv", url: "https://rss.arxiv.org/rss/cs.AI", language: "en", category: "Research" },
]

const feedPath = new URL("../public/data/news.json", import.meta.url)
const temporaryPath = new URL("news.json.tmp", feedPath)

function plainText(value) {
  return load(value, {}, false).root().text().replace(/\s+/g, " ").trim()
}

function articleUrl(value) {
  const url = new URL(value)
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Expected an HTTP(S) article URL without credentials.")
  }
  url.hash = ""
  for (const param of [...url.searchParams.keys()]) {
    if (/^(utm_.+|fbclid|gclid|mc_cid|mc_eid)$/i.test(param)) url.searchParams.delete(param)
  }
  return url
}

function articleKey(value) {
  const url = articleUrl(value)
  url.searchParams.sort()
  const host = url.hostname.replace(/^www\./, "")
  let path = url.pathname.replace(/\/+$/, "")
  if (host === "openai.com") path = path.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/index\/)/i, "")
  if (host === "arxiv.org" && path.startsWith("/abs/")) path = path.replace(/v\d+$/, "")
  return `${host}${url.port ? `:${url.port}` : ""}${path}${url.search}`
}

function publicationDate(value) {
  const localDate = value.match(/^\d{4}-\d{2}-\d{2}(?=[ T]|$)/)?.[0]
  const date = new Date(localDate ?? value)
  if (!Number.isFinite(date.getTime())) return null
  const isoDate = date.toISOString().slice(0, 10)
  return !localDate || localDate === isoDate ? isoDate : null
}

function feedExcerpt(value, language) {
  const description = plainText(value).replace(/^arXiv:\S+ Announce Type: .*? Abstract:\s*/i, "")
  if (!description) return language === "ko" ? "원문에서 내용을 확인하세요." : "Read the original article for details."
  const excerpt = description.split(" ").slice(0, 24).join(" ").slice(0, 180).trimEnd()
  return excerpt === description ? excerpt : `${excerpt}…`
}

async function fetchSource(source) {
  const response = await fetch(source.url, {
    headers: { "User-Agent": "AI Brief RSS reader/1.0", Accept: "application/rss+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)

  const $ = load(await response.text(), { xml: true })
  const channel = $("rss > channel")
  if (channel.length !== 1) throw new Error("Expected one RSS channel.")

  const items = channel.children("item").toArray()
  const articles = []
  for (const item of items) {
    const fields = $(item)
    const title = plainText(fields.children("title").first().text())
    const publishedDate = publicationDate(fields.children("pubDate").first().text().trim())
    const link = fields.children("link").first().text().trim()
    if (!title || !publishedDate || !URL.canParse(link) || !/^https?:\/\//i.test(link)) continue

    const url = new URL(link)
    if (url.username || url.password) continue
    const language = /\p{Script=Hangul}/u.test(title) ? "ko" : source.language
    const key = articleKey(link)
    articles.push({
      key,
      article: {
        id: `rss-${createHash("sha256").update(key).digest("hex").slice(0, 24)}`,
        language,
        title,
        summary: feedExcerpt(fields.children("description").first().text(), language),
        publishedDate,
        source: source.name,
        category: source.category,
        tags: [...new Set(fields.children("category").toArray().map((field) => plainText($(field).text())).filter(Boolean))],
        url: articleUrl(link).href,
      },
    })
  }
  return { count: items.length, articles }
}

async function update() {
  const feed = parseNewsFeed(JSON.parse(await readFile(feedPath, "utf8")))
  const ids = new Set(feed.articles.map((article) => article.id))
  const urls = new Set(feed.articles.flatMap((article) => article.url ? [articleKey(article.url)] : []))
  const results = await Promise.allSettled(sources.map(fetchSource))
  let added = 0
  let successful = 0

  for (const [index, result] of results.entries()) {
    const { name } = sources[index]
    if (result.status === "rejected") {
      console.warn(`${name}: ${String(result.reason)}`)
      continue
    }

    successful += 1
    const { count, articles } = result.value
    let addedFromSource = 0
    for (const { key, article } of articles) {
      if (urls.has(key) || ids.has(article.id)) continue
      urls.add(key)
      ids.add(article.id)
      feed.articles.push(article)
      addedFromSource += 1
    }
    added += addedFromSource
    console.log(`${name}: ${count} read, ${count - articles.length} invalid, ${articles.length - addedFromSource} duplicates, ${addedFromSource} new`)
  }

  if (successful === 0) throw new Error("All RSS sources failed.")
  feed.articles.sort((a, b) => compareArticles(a, b, "newest"))
  parseNewsFeed(feed)
  const dryRun = process.argv.includes("--dry-run")
  console.log(`${added} new articles, ${feed.articles.length} total${dryRun ? " (dry run)" : ""}.`)
  if (added === 0 || dryRun) return

  const output = `{
  "schemaVersion": ${feed.schemaVersion},
  "sample": ${feed.sample},
  "articles": [
${feed.articles.map((article) => `    ${JSON.stringify(article)}`).join(",\n")}
  ]
}
`
  await writeFile(temporaryPath, output)
  await rename(temporaryPath, feedPath)
}

try {
  await update()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
