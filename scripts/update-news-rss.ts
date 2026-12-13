import { createHash } from "node:crypto"
import { load } from "cheerio"
import { isRecord, type Article } from "../src/lib/news.ts"
import { articleText, previewExcerpt } from "./article-excerpt.ts"
import { fetchLinkedExcerpt } from "./hacker-news-excerpts.ts"
import { readNewsArchive, writeNewsArchive } from "./news-archive.ts"
import { retentionCutoff } from "./news-retention.ts"

type Source = {
  name: string
  language: Article["language"]
  category: string
  publicationOffset?: string
  calendarDateOnly?: boolean
}

type RssSource = Source & { url: string; aiOnly?: boolean }

type ArticleFields = { title: string; link: string; description?: string; date?: string; tags?: string[] }
type Candidate = { key: string; article: Article & { url: string }; hasBody?: boolean }
type PageResult = { candidate?: Candidate | null; blocked?: boolean }
type SourceResult = { count: number; articles: Candidate[]; duplicates?: number; skipped?: number }

const rssSources: RssSource[] = [
  { name: "AI Times", url: "https://www.aitimes.com/rss/allArticle.xml", language: "ko", category: "Industry", publicationOffset: "+09:00" },
  { name: "OpenAI", url: "https://openai.com/news/rss.xml", language: "en", category: "Product" },
  { name: "Google DeepMind", url: "https://deepmind.google/blog/rss.xml", language: "en", category: "Research" },
  { name: "Hugging Face Blog", url: "https://huggingface.co/blog/feed.xml", language: "en", category: "Dev tools" },
  { name: "TechCrunch", url: "https://techcrunch.com/category/artificial-intelligence/feed/", language: "en", category: "Industry" },
  { name: "arXiv", url: "https://rss.arxiv.org/rss/cs.AI", language: "en", category: "Research", calendarDateOnly: true },
  { name: "ZDNet Korea", url: "https://feeds.feedburner.com/zdkorea", language: "ko", category: "Industry", aiOnly: true },
]

const anthropic: Source = { name: "Anthropic", language: "en", category: "Product" }
const zdnet: Source = { name: "ZDNet Korea", language: "ko", category: "Industry" }
const hackerNews: Source = { name: "Hacker News", language: "en", category: "Dev tools" }
const missingExcerpt = "Read the original article for details."
const publisherBodies = new Map([
  ["aitimes.com", "#article-view-content-div"],
  ["openai.com", "article"],
  ["deepmind.google", "article"],
  ["blog.google", ".article-body, article"],
  ["huggingface.co", ".blog-content"],
  ["techcrunch.com", ".entry-content"],
  ["zdnet.co.kr", "#articleBody"],
  ["anthropic.com", "article"],
])
const aiTopic = /\b(?:ai|llms?|vlms?|gpt[\w.-]*|chatgpt|claude|copilot|gemini|ollama|openai|anthropic|deepseek|deepmind|qwen|vllm|llama(?:\.cpp)?|machine learning|deep learning|language models?|neural networks?|hugging face)\b|인공지능|생성형|거대언어모델|대규모 언어 모델/i

function plainText(value: string) {
  return load(value, {}, false).root().text().replace(/\s+/g, " ").trim()
}

function articleUrl(value: string) {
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

function articleKey(value: string, collapseVariants = true) {
  const url = articleUrl(value)
  url.searchParams.sort()
  const host = url.hostname.replace(/^www\./, "")
  let path = url.pathname.replace(/\/+$/, "")
  if (collapseVariants && host === "openai.com") path = path.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/index\/)/i, "")
  if (collapseVariants && host === "arxiv.org" && path.startsWith("/abs/")) path = path.replace(/v\d+$/, "")
  return `${host}${url.port ? `:${url.port}` : ""}${path}${url.search}`
}

function publicationDate(value: string) {
  const localDate = value.match(/^\d{4}-\d{2}-\d{2}(?=[ T]|$)/)?.[0]
  const date = new Date(localDate ?? value)
  if (!Number.isFinite(date.getTime())) return null
  const isoDate = date.toISOString().slice(0, 10)
  return !localDate || localDate === isoDate ? isoDate : null
}

function publicationTimestamp(value: string, source: Source) {
  if (source.calendarDateOnly) return undefined
  const hasOffset = /\d{2}:\d{2}.*(?:Z|GMT|UTC|[+-]\d{2}:?\d{2})$/i.test(value)
  const localTime = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(value)
  const timestamp = hasOffset ? value : localTime && source.publicationOffset
    ? `${value.replace(" ", "T")}${source.publicationOffset}`
    : ""
  const date = new Date(timestamp)
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined
}

function feedExcerpt(value: string) {
  const description = value.replace(/^arXiv:\S+ Announce Type: .*? Abstract:\s*/i, "")
  if (!description) return missingExcerpt
  return previewExcerpt(description)
}

function makeArticle(source: Source, { title, description = "", date = "", link, tags = [] }: ArticleFields): Candidate | null {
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
      summary: feedExcerpt(description),
      publishedDate,
      source: source.name,
      category: source.category,
      tags,
      url: articleUrl(link).href,
      publishedAt: publicationTimestamp(date, source),
    },
  }
}

function get(url: string | URL, accept: string, redirect: RequestRedirect = "follow") {
  return fetch(url, {
    headers: { "User-Agent": "AI Brief News reader/1.0", Accept: accept },
    signal: AbortSignal.timeout(20_000),
    redirect,
  })
}

async function getText(url: string, accept: string) {
  const response = await get(url, accept)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.text()
}

function publisherHost(link: string | URL) {
  return new URL(link).hostname.replace(/^www\./, "")
}

async function enrichExcerpt(entry: Candidate): Promise<PageResult> {
  let url = new URL(entry.article.url)
  if (url.protocol !== "https:" || url.port) return {}
  const publisher = publisherHost(url)
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await get(url, "text/html", "manual")
    if (response.ok) {
      const text = articleText(await response.text(), publisherBodies.get(publisherHost(url)))
      if (text) {
        entry.article.summary = previewExcerpt(text)
        entry.hasBody = true
      }
      return {}
    }

    await response.body?.cancel()
    if (response.status === 403 || response.status === 429) return { blocked: true }
    const location = response.headers.get("location")
    if (response.status < 300 || response.status >= 400 || !location) return {}
    const next = new URL(location, url)
    const host = publisherHost(next)
    if (next.protocol !== "https:" || next.port || next.username || next.password
      || (host !== publisher && !(publisher === "deepmind.google" && host === "blog.google"))) return {}
    url = next
  }
  return {}
}

async function fetchRss(source: RssSource, needsExcerpt: (entry: Candidate) => boolean): Promise<SourceResult> {
  const $ = load(await getText(source.url, "application/rss+xml, application/xml, text/xml"), { xml: true })
  const channel = $("rss > channel")
  if (channel.length !== 1) throw new Error("Expected one RSS channel.")

  const items = channel.children("item").toArray()
  const articles: Candidate[] = []
  let skipped = 0
  for (const item of items) {
    const fields = $(item)
    const title = plainText(fields.children("title").first().text())
    const description = articleText(fields.children("description").first().text())
    if (source.aiOnly && !aiTopic.test(`${title} ${description}`)) {
      skipped += 1
      continue
    }
    const body = articleText(fields.children("content\\:encoded").first().text())
    const entry = makeArticle(source, {
      title,
      description: body.length >= description.length ? body : description,
      date: fields.children("pubDate").first().text().trim(),
      link: fields.children("link").first().text().trim(),
      tags: [...new Set(fields.children("category").toArray().map((field) => plainText($(field).text())).filter(Boolean))],
    })
    if (entry) {
      entry.hasBody = Boolean(body) && body.length >= description.length
      articles.push(entry)
    }
  }
  const needsPage = articles.filter((entry) => !entry.hasBody && publisherBodies.has(publisherHost(entry.article.url)) && needsExcerpt(entry))
  await readArticleBatches(source.name, needsPage, enrichExcerpt)
  return { count: items.length, articles, skipped }
}

async function fetchArticlePage(source: Source, link: string): Promise<PageResult> {
  const response = await get(link, "text/html")
  if (response.status === 403 || response.status === 429) return { blocked: true }
  if (!response.ok) return {}

  const html = await response.text()
  const $ = load(html)
  const meta = (property: string) => $(`meta[property="${property}"]`).first().attr("content")
  const details = $("script[type='application/ld+json']").toArray().flatMap((script) => {
    try {
      const value: unknown = JSON.parse($(script).text())
      return isRecord(value) && typeof value.datePublished === "string" && value.datePublished
        && typeof value.headline === "string" && value.headline
        ? [{ datePublished: value.datePublished, headline: value.headline, description: typeof value.description === "string" ? value.description : undefined }]
        : []
    } catch {
      return []
    }
  })[0]
  const published = details?.datePublished ?? meta("article:published_time") ?? ""
  const visibleDate = $("time[datetime]").first().attr("datetime")
  const isCalendarDate = visibleDate && /^\d{4}-\d{2}-\d{2}$/.test(visibleDate)
    && /^T00:00:00(?:\.0+)?Z$/.test(published.slice(10)) && published.startsWith(visibleDate)
  const body = articleText(html, publisherBodies.get(publisherHost(link)))
  const candidate = makeArticle(source, {
    link,
    title: plainText(details?.headline ?? meta("og:title") ?? ""),
    description: body || plainText(details?.description ?? meta("og:description") ?? ""),
    date: isCalendarDate ? visibleDate : published,
  })
  if (candidate) candidate.hasBody = Boolean(body)
  return { candidate }
}

async function readArticleBatches<T>(name: string, candidates: T[], read: (candidate: T) => Promise<PageResult>) {
  const articles: Candidate[] = []
  let attempted = 0
  let blocked = false
  // Limit simultaneous requests to any one publisher and stop on access or rate-limit responses.
  for (let offset = 0; offset < candidates.length; offset += 4) {
    const batch = candidates.slice(offset, offset + 4)
    const results = await Promise.allSettled(batch.map(read))
    attempted += batch.length
    for (const result of results) {
      if (result.status === "rejected") continue
      if (result.value.candidate) articles.push(result.value.candidate)
      blocked ||= result.value.blocked === true
    }
    if (blocked) break
  }
  if (blocked) console.warn(`${name}: publisher rejected article requests; ${candidates.length - attempted} deferred.`)
  return { articles, attempted }
}

async function collectArticlePages(source: Source, links: string[], knownUrls: Set<string>): Promise<SourceResult> {
  const uniqueLinks = [...new Set(links)]
  const unseen = uniqueLinks.filter((link) => !knownUrls.has(articleKey(link)))
  const { articles, attempted } = await readArticleBatches(source.name, unseen, (link) => fetchArticlePage(source, link))
  return { count: uniqueLinks.length, articles, duplicates: uniqueLinks.length - unseen.length, skipped: unseen.length - attempted }
}

async function fetchAnthropic(knownUrls: Set<string>, cutoff: string | undefined) {
  const $ = load(await getText("https://www.anthropic.com/sitemap.xml", "application/xml"), { xml: true })
  const pages = $("urlset > url").toArray().map((node) => ({
    link: $(node).children("loc").text().trim(),
    lastModified: publicationDate($(node).children("lastmod").text().trim()),
  })).filter(({ link }) => /^https:\/\/www\.anthropic\.com\/news\/[\w-]+\/?$/.test(link))
  if (!pages.length) throw new Error("No newsroom URLs in the sitemap.")
  const links = pages.filter(({ lastModified }) => !cutoff || !lastModified || lastModified >= cutoff).map(({ link }) => link)
  return collectArticlePages(anthropic, links, knownUrls)
}

async function fetchZdnet(knownUrls: Set<string>) {
  const url = "https://zdnet.co.kr/newskey/?lstcode=%EC%9D%B8%EA%B3%B5%EC%A7%80%EB%8A%A5"
  const $ = load(await getText(url, "text/html"))
  const links = $(".news_box a[href^='/view/?no='], #top_slider a[href^='/view/?no=']").toArray()
    .map((node) => $(node).attr("href"))
    .filter((href): href is string => typeof href === "string" && /^\/view\/\?no=\d+$/.test(href))
    .map((href) => new URL(href, url).href)
  if (!links.length) throw new Error("No article URLs on the AI news page.")
  return collectArticlePages(zdnet, links, knownUrls)
}

async function enrichHackerNews(article: Article & { url: string }): Promise<PageResult> {
  const summary = await fetchLinkedExcerpt(article.url)
  if (summary) article.summary = summary
  return {}
}

async function fetchHackerNews(needsExcerpt: (entry: Candidate) => boolean): Promise<SourceResult> {
  const url = "https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=1000"
  const payload: unknown = JSON.parse(await getText(url, "application/json"))
  if (!isRecord(payload) || !Array.isArray(payload.hits)) throw new Error("Expected the latest Hacker News stories.")
  const hits: unknown[] = payload.hits
  const articles: Candidate[] = []
  let skipped = 0
  for (const item of hits) {
    if (!isRecord(item) || typeof item.url !== "string" || !item.url) {
      skipped += 1
      continue
    }
    const title = typeof item.title === "string" ? item.title : ""
    const description = typeof item.story_text === "string" ? item.story_text : ""
    if (!aiTopic.test(`${title} ${description}`)) {
      skipped += 1
      continue
    }
    const candidate = makeArticle(hackerNews, {
      title: plainText(title),
      description: plainText(description),
      date: typeof item.created_at === "string" ? item.created_at : undefined,
      link: item.url,
    })
    if (candidate) articles.push(candidate)
  }
  const linkedArticles = articles.filter(needsExcerpt).map(({ article }) => article)
  await readArticleBatches(hackerNews.name, linkedArticles, enrichHackerNews)
  return { count: hits.length, articles, skipped }
}

async function update() {
  const feed = await readNewsArchive()
  const dryRun = process.argv.includes("--dry-run")
  if (process.argv.includes("--backfill-hn-excerpts")) {
    const missing = feed.articles.filter((article): article is Article & { url: string } =>
      article.source === hackerNews.name && article.url !== null && article.summary === missingExcerpt,
    )
    await readArticleBatches(hackerNews.name, missing, enrichHackerNews)
    const refreshed = missing.filter((article) => article.summary !== missingExcerpt).length
    console.log(`${hackerNews.name}: ${refreshed} linked excerpts added, ${missing.length - refreshed} unavailable${dryRun ? " (dry run)" : ""}.`)
    if (refreshed > 0 && !dryRun) await writeNewsArchive(feed)
    return
  }
  const backfillTimestamps = process.argv.includes("--backfill-timestamps")
  const backfillExcerpts = process.argv.includes("--backfill-excerpts")
  if (backfillTimestamps && backfillExcerpts) throw new Error("Run each backfill separately.")
  const isBackfill = backfillTimestamps || backfillExcerpts
  const cutoff = isBackfill ? undefined : retentionCutoff()
  const ids = new Set(feed.articles.map((article) => article.id))
  const urls = new Set<string>(feed.articles.flatMap((article) => article.url ? [articleKey(article.url)] : []))
  const articlesByOriginalUrl = new Map<string, Article>(feed.articles.flatMap((article) => article.url
    ? [[articleKey(article.url, false), article]] : []))
  const knownPageUrls = backfillTimestamps
    ? new Set<string>(feed.articles.flatMap((article) => article.url && article.publishedAt ? [articleKey(article.url)] : []))
    : backfillExcerpts ? new Set<string>() : urls
  const needsExcerpt = ({ key, article }: Candidate) => {
    if (backfillExcerpts) {
      const existing = articlesByOriginalUrl.get(articleKey(article.url, false))
      return existing !== undefined && existing.summary.length < 500
    }
    return cutoff !== undefined && article.publishedDate >= cutoff && !urls.has(key)
  }
  const sources = [
    ...rssSources.map((source) => ({ name: source.name, run: fetchRss(source, needsExcerpt) })),
    { name: "ZDNet Korea AI news list", run: fetchZdnet(knownPageUrls) },
    { name: anthropic.name, run: fetchAnthropic(knownPageUrls, cutoff) },
    { name: hackerNews.name, run: fetchHackerNews((entry) => !isBackfill && needsExcerpt(entry)) },
  ]
  const results = await Promise.allSettled(sources.map(({ run }) => run))
  let added = 0
  let backfilled = 0
  let successful = 0

  for (const [index, result] of results.entries()) {
    const { name } = sources[index]
    if (result.status === "rejected") {
      console.warn(`${name}: ${String(result.reason)}`)
      continue
    }

    successful += 1
    const { count, articles, duplicates = 0, skipped = 0 } = result.value
    let addedFromSource = 0
    let backfilledFromSource = 0
    let expired = 0
    for (const { key, article, hasBody } of articles) {
      if (isBackfill) {
        const existing = articlesByOriginalUrl.get(articleKey(article.url, false))
        if (!existing) continue
        if (backfillTimestamps && !existing.publishedAt && article.publishedAt
          && (article.source !== hackerNews.name || existing.source === hackerNews.name)) {
          existing.publishedAt = article.publishedAt
          backfilledFromSource += 1
        }
        if (backfillExcerpts && hasBody && existing.summary !== article.summary) {
          existing.summary = article.summary
          backfilledFromSource += 1
        }
        continue
      }
      if (cutoff && article.publishedDate < cutoff) {
        expired += 1
        continue
      }
      if (urls.has(key) || ids.has(article.id)) continue
      urls.add(key)
      ids.add(article.id)
      feed.articles.push(article)
      addedFromSource += 1
    }
    added += addedFromSource
    backfilled += backfilledFromSource
    const unavailable = count - articles.length - duplicates - skipped
    if (isBackfill) {
      console.log(`${name}: ${backfilledFromSource} ${backfillTimestamps ? "timestamps restored" : "excerpts refreshed"}`)
    } else {
      console.log(`${name}: ${count} read, ${skipped} skipped, ${unavailable} unavailable, ${duplicates + articles.length - addedFromSource - expired} duplicates, ${expired} expired, ${addedFromSource} new`)
    }
  }

  if (successful === 0) throw new Error("All news sources failed.")
  const countBeforePruning = feed.articles.length
  if (cutoff) feed.articles = feed.articles.filter((article) => article.publishedDate >= cutoff)
  const removed = countBeforePruning - feed.articles.length
  console.log(`${added} new articles, ${backfilled} existing articles updated, ${removed} expired articles removed, ${feed.articles.length} total${dryRun ? " (dry run)" : ""}.`)
  if (cutoff) console.log(`Retaining publication dates on or after ${cutoff} (America/New_York).`)
  if ((added === 0 && backfilled === 0 && removed === 0) || dryRun) return

  await writeNewsArchive(feed)
}

try {
  await update()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
