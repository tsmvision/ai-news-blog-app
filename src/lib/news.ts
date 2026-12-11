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

export type NewsPart = { file: string; count: number }
export type NewsGroup = { oldestDate: string; newestDate: string; parts: NewsPart[] }
export type NewsArchive = { schemaVersion: 1; sample: boolean; total: number; groups: NewsGroup[]; order?: "publication-time" }

export const newsIndexFile = "news-index.json"
export const articlesPerPart = 100
export const newsPartFilePattern = /^news\/\d{4}(?:-\d{2}-\d{2})?-[a-f0-9]{20}\.json$/

export function isRecord(value: unknown): value is Record<string, unknown> {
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

export function parseNewsArchive(value: unknown): NewsArchive {
  if (!isRecord(value) || value.schemaVersion !== 1 || typeof value.sample !== "boolean"
    || typeof value.total !== "number" || !Number.isSafeInteger(value.total) || value.total < 0
    || !Array.isArray(value.groups) || (value.order !== undefined && value.order !== "publication-time")) {
    throw new Error("Expected a version 1 news archive index.")
  }

  const files = new Set<string>()
  const groups: NewsGroup[] = []
  let total = 0
  for (const group of value.groups) {
    if (!isRecord(group) || !isPublicationDate(group.oldestDate) || !isPublicationDate(group.newestDate)
      || group.oldestDate > group.newestDate || !Array.isArray(group.parts) || group.parts.length === 0
      || (group.parts.length > 1 && group.oldestDate !== group.newestDate)
      || (groups.length > 0 && groups[groups.length - 1].oldestDate <= group.newestDate)) {
      throw new Error("News archive groups must have non-overlapping dates in newest-first order.")
    }

    const parts: NewsPart[] = []
    for (const part of group.parts) {
      if (!isRecord(part) || typeof part.file !== "string" || !newsPartFilePattern.test(part.file)
        || typeof part.count !== "number" || !Number.isInteger(part.count) || part.count < 1
        || part.count > articlesPerPart || files.has(part.file)) {
        throw new Error("Invalid or duplicate news archive part.")
      }
      files.add(part.file)
      parts.push({ file: part.file, count: part.count })
      total += part.count
    }
    groups.push({ oldestDate: group.oldestDate, newestDate: group.newestDate, parts })
  }

  if (total !== value.total) throw new Error("News archive article count is inconsistent.")
  return { schemaVersion: 1, sample: value.sample, total, groups, order: value.order }
}

export function parseNewsPart(value: unknown, part: NewsPart, sample: boolean) {
  const { articles } = parseNewsFeed({ schemaVersion: 1, sample, articles: value })
  if (articles.length !== part.count) throw new Error("News archive part has the wrong article count.")
  return articles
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

export function compareByPublicationDate(a: Article, b: Article, order: SortOrder) {
  const byDate = order === "oldest"
    ? a.publishedDate.localeCompare(b.publishedDate)
    : b.publishedDate.localeCompare(a.publishedDate)
  return byDate || a.id.localeCompare(b.id, "en")
}

export function archiveDate(article: Article) {
  return article.publishedAt?.slice(0, 10) ?? article.publishedDate
}

export function compareArticles(a: Article, b: Article, order: SortOrder) {
  const aTime = a.publishedAt ?? `${a.publishedDate}T00:00:00.000Z`
  const bTime = b.publishedAt ?? `${b.publishedDate}T00:00:00.000Z`
  const newestFirst = bTime.localeCompare(aTime) || a.id.localeCompare(b.id, "en")
  return order === "oldest" ? -newestFirst : newestFirst
}
