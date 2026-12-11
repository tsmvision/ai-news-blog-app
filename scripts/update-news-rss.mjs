import { createHash } from "node:crypto"
import { readFile, rename, writeFile } from "node:fs/promises"
import { load } from "cheerio"
import { compareArticles, parseNewsFeed } from "../src/lib/news.ts"

const rssSources = [
  { name: "AI타임스", url: "https://www.aitimes.com/rss/allArticle.xml", language: "ko", category: "Industry" },
  { name: "OpenAI", url: "https://openai.com/news/rss.xml", language: "en", category: "Product" },
  { name: "Google DeepMind", url: "https://deepmind.google/blog/rss.xml", language: "en", category: "Research" },
  { name: "Hugging Face Blog", url: "https://huggingface.co/blog/feed.xml", language: "en", category: "Dev tools" },
  { name: "TechCrunch", url: "https://techcrunch.com/category/artificial-intelligence/feed/", language: "en", category: "Industry" },
  { name: "arXiv", url: "https://rss.arxiv.org/rss/cs.AI", language: "en", category: "Research" },
  { name: "지디넷코리아", url: "https://feeds.feedburner.com/zdkorea", language: "ko", category: "Industry", aiOnly: true },
]

const anthropic = { name: "Anthropic", language: "en", category: "Product" }
const zdnet = { name: "지디넷코리아", language: "ko", category: "Industry" }
const hackerNews = { name: "Hacker News", language: "en", category: "Dev tools" }
const aiTopic = /\b(?:ai|llms?|vlms?|gpt[\w.-]*|chatgpt|claude|copilot|gemini|ollama|openai|anthropic|deepseek|deepmind|qwen|vllm|llama(?:\.cpp)?|machine learning|deep learning|language models?|neural networks?|hugging face)\b|인공지능|생성형|거대언어모델|대규모 언어 모델/i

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
  const description = value.replace(/^arXiv:\S+ Announce Type: .*? Abstract:\s*/i, "")
  if (!description) return language === "ko" ? "원문에서 내용을 확인하세요." : "Read the original article for details."
  const excerpt = description.split(" ").slice(0, 24).join(" ").slice(0, 180).trimEnd()
  return excerpt === description ? excerpt : `${excerpt}…`
}

function makeArticle(source, { title, description = "", date = "", link, tags = [] }) {
  const publishedDate = publicationDate(date)
  const url = URL.canParse(link) ? new URL(link) : null
  if (!title || !publishedDate || !url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    return null
  }
  const language = /\p{Script=Hangul}/u.test(title) ? "ko" : source.language
  const key = articleKey(link)
  return {
    key,
    article: {
      id: `rss-${createHash("sha256").update(key).digest("hex").slice(0, 24)}`,
      language,
      title,
      summary: feedExcerpt(description, language),
      publishedDate,
      source: source.name,
      category: source.category,
      tags,
      url: articleUrl(link).href,
    },
  }
}

function get(url, accept) {
  return fetch(url, {
    headers: { "User-Agent": "AI Brief News reader/1.0", Accept: accept },
    signal: AbortSignal.timeout(20_000),
  })
}

async function getText(url, accept) {
  const response = await get(url, accept)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.text()
}

async function fetchRss(source) {
  const $ = load(await getText(source.url, "application/rss+xml, application/xml, text/xml"), { xml: true })
  const channel = $("rss > channel")
  if (channel.length !== 1) throw new Error("Expected one RSS channel.")

  const items = channel.children("item").toArray()
  const articles = []
  let skipped = 0
  for (const item of items) {
    const fields = $(item)
    const title = plainText(fields.children("title").first().text())
    const description = plainText(fields.children("description").first().text())
    if (source.aiOnly && !aiTopic.test(`${title} ${description}`)) {
      skipped += 1
      continue
    }
    const article = makeArticle(source, {
      title,
      description,
      date: fields.children("pubDate").first().text().trim(),
      link: fields.children("link").first().text().trim(),
      tags: [...new Set(fields.children("category").toArray().map((field) => plainText($(field).text())).filter(Boolean))],
    })
    if (article) articles.push(article)
  }
  return { count: items.length, articles, skipped }
}

async function fetchArticlePage(source, link) {
  const response = await get(link, "text/html")
  if (response.status === 403 || response.status === 429) return { blocked: true }
  if (!response.ok) return {}

  const $ = load(await response.text())
  const meta = (property) => $(`meta[property="${property}"]`).first().attr("content")
  const details = $("script[type='application/ld+json']").toArray().flatMap((script) => {
    try {
      return [JSON.parse($(script).text())]
    } catch {
      return []
    }
  }).find((entry) => entry?.datePublished && entry?.headline)
  return {
    article: makeArticle(source, {
      link,
      title: plainText(details?.headline ?? meta("og:title") ?? ""),
      description: plainText(details?.description ?? meta("og:description") ?? ""),
      date: details?.datePublished ?? meta("article:published_time"),
    }),
  }
}

async function collectArticlePages(source, links, knownUrls) {
  const uniqueLinks = [...new Set(links)]
  const unseen = uniqueLinks.filter((link) => !knownUrls.has(articleKey(link)))
  const articles = []
  let attempted = 0
  let blocked = false
  // Limit simultaneous requests to any one publisher and stop on access or rate-limit responses.
  for (let offset = 0; offset < unseen.length; offset += 4) {
    const batch = unseen.slice(offset, offset + 4)
    const results = await Promise.allSettled(batch.map((link) => fetchArticlePage(source, link)))
    attempted += batch.length
    for (const result of results) {
      if (result.status === "rejected") continue
      if (result.value.article) articles.push(result.value.article)
      blocked ||= result.value.blocked === true
    }
    if (blocked) break
  }
  if (blocked) console.warn(`${source.name}: publisher rejected article requests; ${unseen.length - attempted} deferred.`)
  return { count: uniqueLinks.length, articles, duplicates: uniqueLinks.length - unseen.length, skipped: unseen.length - attempted }
}

async function fetchAnthropic(knownUrls) {
  const $ = load(await getText("https://www.anthropic.com/sitemap.xml", "application/xml"), { xml: true })
  const links = $("urlset > url > loc").toArray().map((node) => $(node).text().trim())
    .filter((link) => /^https:\/\/www\.anthropic\.com\/news\/[\w-]+\/?$/.test(link))
  if (!links.length) throw new Error("No newsroom URLs in the sitemap.")
  return collectArticlePages(anthropic, links, knownUrls)
}

async function fetchZdnet(knownUrls) {
  const url = "https://zdnet.co.kr/newskey/?lstcode=%EC%9D%B8%EA%B3%B5%EC%A7%80%EB%8A%A5"
  const $ = load(await getText(url, "text/html"))
  const links = $(".news_box a[href^='/view/?no='], #top_slider a[href^='/view/?no=']").toArray()
    .map((node) => $(node).attr("href")).filter((href) => /^\/view\/\?no=\d+$/.test(href))
    .map((href) => new URL(href, url).href)
  if (!links.length) throw new Error("No article URLs on the AI news page.")
  return collectArticlePages(zdnet, links, knownUrls)
}

async function fetchHackerNews() {
  const url = "https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=1000"
  const { hits } = JSON.parse(await getText(url, "application/json"))
  if (!Array.isArray(hits)) throw new Error("Expected the latest Hacker News stories.")
  const relevant = hits.filter((item) => item.url && aiTopic.test(`${item.title ?? ""} ${item.story_text ?? ""}`))
  const articles = relevant.map((item) => makeArticle(hackerNews, {
    title: plainText(item.title ?? ""),
    description: plainText(item.story_text ?? ""),
    date: item.created_at,
    link: item.url,
  })).filter(Boolean)
  return { count: hits.length, articles, skipped: hits.length - relevant.length }
}

async function update() {
  const feed = parseNewsFeed(JSON.parse(await readFile(feedPath, "utf8")))
  const ids = new Set(feed.articles.map((article) => article.id))
  const urls = new Set(feed.articles.flatMap((article) => article.url ? [articleKey(article.url)] : []))
  const sources = [
    ...rssSources.map((source) => [source.name, fetchRss(source)]),
    ["지디넷코리아 AI 목록", fetchZdnet(urls)],
    [anthropic.name, fetchAnthropic(urls)],
    [hackerNews.name, fetchHackerNews()],
  ]
  const results = await Promise.allSettled(sources.map(([, result]) => result))
  let added = 0
  let successful = 0

  for (const [index, result] of results.entries()) {
    const [name] = sources[index]
    if (result.status === "rejected") {
      console.warn(`${name}: ${String(result.reason)}`)
      continue
    }

    successful += 1
    const { count, articles, duplicates = 0, skipped = 0 } = result.value
    let addedFromSource = 0
    for (const { key, article } of articles) {
      if (urls.has(key) || ids.has(article.id)) continue
      urls.add(key)
      ids.add(article.id)
      feed.articles.push(article)
      addedFromSource += 1
    }
    added += addedFromSource
    const unavailable = count - articles.length - duplicates - skipped
    console.log(`${name}: ${count} read, ${skipped} skipped, ${unavailable} unavailable, ${duplicates + articles.length - addedFromSource} duplicates, ${addedFromSource} new`)
  }

  if (successful === 0) throw new Error("All news sources failed.")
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
