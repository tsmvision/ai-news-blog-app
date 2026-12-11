import { compareByPublicationDate, filterArticles, indexArticles, parseNewsPart, type Article, type NewsArchive, type NewsPart, type SortOrder } from "./news"

export type NewsResultsPage = { articles: Article[]; hasMore: boolean; total?: number }

export function createNewsLoader(archive: NewsArchive) {
  const cachedParts = new Map<string, Promise<ReturnType<typeof indexArticles>>>()

  function loadPart(part: NewsPart) {
    const cached = cachedParts.get(part.file)
    if (cached) return cached

    const request = fetch(`${import.meta.env.BASE_URL}data/${part.file}`).then(async (response) => {
      if (!response.ok) throw new Error(`News archive request failed (${response.status}).`)
      return indexArticles(parseNewsPart(await response.json(), part, archive.sample))
    }).catch((error: unknown) => {
      cachedParts.delete(part.file)
      throw error
    })
    cachedParts.set(part.file, request)
    return request
  }

  return async function read(order: SortOrder, query: string, limit: number, signal: AbortSignal): Promise<NewsResultsPage> {
    const reverseParts = order === "oldest" && archive.order === "publication-time"
    const groups = order === "newest" ? archive.groups : [...archive.groups].reverse()
    const parts = groups.flatMap((group) => reverseParts ? [...group.parts].reverse() : group.parts)
    const search = query.trim()
    const matches: Article[] = []
    const batchSize = search ? 4 : 1

    for (let offset = 0; offset < parts.length; offset += batchSize) {
      signal.throwIfAborted()
      const chunk = await Promise.all(parts.slice(offset, offset + batchSize).map(loadPart))
      signal.throwIfAborted()
      for (const entries of chunk) {
        const articles = (search ? filterArticles(entries, search) : entries).map(({ article }) => article)
        if (reverseParts) articles.reverse()
        else if (order === "oldest") articles.sort((a, b) => compareByPublicationDate(a, b, order))
        matches.push(...articles)
        if (search ? matches.length > limit : matches.length >= limit) {
          return { articles: matches.slice(0, limit), hasMore: search ? true : archive.total > limit, total: search ? undefined : archive.total }
        }
      }
    }
    return { articles: matches, hasMore: false, total: matches.length }
  }
}
