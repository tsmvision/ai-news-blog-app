export type Article = {
  id: string
  language: "ko" | "en"
  title: string
  summary: string
  publishedDate: string
  publishedAt?: string
  source: string
  category: string
  tags: string[]
  url: string | null
}

export type NewsFeed = {
  schemaVersion: 1
  sample: boolean
  articles: Article[]
}

export type SortOrder = "newest" | "oldest"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

function isPublicationDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const calendarDateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" })
const localDateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" })

export function formatArticleDate({ publishedAt, publishedDate }: Pick<Article, "publishedAt" | "publishedDate">) {
  return publishedAt
    ? localDateFormat.format(new Date(publishedAt))
    : calendarDateFormat.format(new Date(publishedDate))
}

function canonicalUrl(value: string) {
  const url = new URL(value)
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) {
    throw new Error("Use an HTTP(S) article URL without credentials.")
  }
  url.hash = ""
  return url.href
}

function readArticle(value: unknown, sample: boolean): Article {
  if (!isRecord(value)) throw new Error("Expected an article object.")
  const { id, language, title, summary, publishedDate, publishedAt, source, category, tags, url } = value

  if (!isText(id) || !isText(title) || !isText(summary) || !isText(source) || !isText(category)) {
    throw new Error("Article ID, title, summary, source, and category must be non-empty strings.")
  }
  if (language !== "ko" && language !== "en") throw new Error('Language must be "ko" or "en".')
  if (!isPublicationDate(publishedDate)) throw new Error("Publication date must be a valid YYYY-MM-DD date.")
  if (publishedAt !== undefined) {
    const timestamp = typeof publishedAt === "string" ? new Date(publishedAt) : null
    if (!timestamp || !Number.isFinite(timestamp.getTime()) || timestamp.toISOString() !== publishedAt) {
      throw new Error("Publication timestamp must be a UTC ISO 8601 timestamp with milliseconds.")
    }
  }
  if (!Array.isArray(tags) || !tags.every(isText)) throw new Error("Tags must be an array of strings.")
  if (!isText(url) && !(sample && url === null)) {
    throw new Error("An article URL is required. Sample articles can use null.")
  }

  return { id, language, title, summary, publishedDate, source, category, tags, url, publishedAt }
}

export function parseNewsFeed(value: unknown): NewsFeed {
  if (!isRecord(value) || value.schemaVersion !== 1 || typeof value.sample !== "boolean" || !Array.isArray(value.articles)) {
    throw new Error("Expected a version 1 news feed with a sample flag and an articles array.")
  }

  const { sample } = value
  const ids = new Set<string>()
  const urls = new Set<string>()
  const articles = value.articles.map((entry, index) => {
    try {
      const article = readArticle(entry, sample)
      if (ids.has(article.id)) throw new Error(`Duplicate ID: ${article.id}`)
      ids.add(article.id)
      if (article.url !== null) {
        const url = canonicalUrl(article.url)
        if (urls.has(url)) throw new Error(`Duplicate URL: ${url}`)
        urls.add(url)
      }
      return article
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`Article ${index + 1}: ${reason}`)
    }
  })

  return { schemaVersion: 1, sample, articles }
}

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/\p{Dash_Punctuation}/gu, "-")
}

export function indexArticles(articles: Article[]) {
  return articles.map((article) => ({
    article,
    searchText: normalize([article.title, article.summary, article.source, article.category, ...article.tags].join(" ")),
  }))
}

export function filterArticles(index: ReturnType<typeof indexArticles>, query: string) {
  const terms = normalize(query).match(/\S+/g) ?? []
  return index.filter(({ searchText }) => terms.every((term) => searchText.includes(term)))
}

export function compareArticles(a: Article, b: Article, order: SortOrder) {
  const byDate = order === "oldest"
    ? a.publishedDate.localeCompare(b.publishedDate)
    : b.publishedDate.localeCompare(a.publishedDate)
  return byDate || a.id.localeCompare(b.id, "en")
}
