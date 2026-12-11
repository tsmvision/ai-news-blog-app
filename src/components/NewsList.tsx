import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { ArrowUpRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatArticleDate, type Article, type NewsArchive, type SortOrder } from "@/lib/news"
import { createNewsLoader, type NewsResultsPage } from "@/lib/news-loader"

const pageSize = 20
const numberFormat = new Intl.NumberFormat("en-US")

function NewsArticle({ article }: { article: Article }) {
  const publishedDate = formatArticleDate(article)
  const dateTime = article.publishedAt ?? article.publishedDate
  const title = article.url ? (
    <a
      href={article.url}
      target="_blank"
      rel="noopener noreferrer"
      className="rounded-sm underline decoration-muted-foreground/45 underline-offset-4 hover:text-primary hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
    >
      {article.title}
      <ArrowUpRight aria-hidden="true" className="ml-1.5 inline-block size-[0.8em] align-baseline text-primary" />
    </a>
  ) : <span>{article.title}</span>

  return (
    <article className="min-w-0 py-5 sm:py-6">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
        <Badge variant="secondary" className="rounded-sm">{article.category}</Badge>
        <span>{article.source}</span>
        <time lang="en" dateTime={dateTime} className="border-l pl-2.5 tabular-nums">
          {publishedDate}
        </time>
      </div>
      <div lang={article.language} className="mt-2 wrap-break-word">
        <h3 className="text-lg leading-snug font-semibold tracking-tight sm:text-[1.375rem]">
          {title}
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{article.summary}</p>
      </div>
    </article>
  )
}

function NewsResults({ read, order, query, total, onRetry }: {
  read: ReturnType<typeof createNewsLoader>
  order: SortOrder
  query: string
  total: number
  onRetry: () => void
}) {
  const [limit, setLimit] = useState(() => typeof IntersectionObserver === "function" ? pageSize : total)
  const [result, setResult] = useState<(NewsResultsPage & { limit: number }) | null>(null)
  const [error, setError] = useState(false)
  const endOfResults = useRef<HTMLDivElement>(null)
  const hasMore = result?.hasMore ?? false
  const loading = !error && result?.limit !== limit

  useEffect(() => {
    const controller = new AbortController()
    void read(order, query, limit, controller.signal).then((page) => {
      if (!controller.signal.aborted) setResult({ ...page, limit })
    }).catch(() => {
      if (!controller.signal.aborted) setError(true)
    })
    return () => controller.abort()
  }, [read, order, query, limit])

  useEffect(() => {
    const sentinel = endOfResults.current
    if (loading || error || !hasMore || !sentinel) return

    let observing = true
    const observer = new IntersectionObserver((entries) => {
      if (!observing || !entries.some((entry) => entry.isIntersecting)) return
      observing = false
      observer.disconnect()
      setLimit(limit + pageSize)
    }, { rootMargin: "0px 0px 320px 0px" })

    observer.observe(sentinel)
    return () => {
      observing = false
      observer.disconnect()
    }
  }, [error, hasMore, limit, loading])

  const articles = result?.articles ?? []
  if (total === 0 || (result && articles.length === 0)) {
    return (
      <p role="status" className="py-7 text-sm text-muted-foreground">
        {total === 0 ? "No articles have been published yet." : "No matching articles."}
      </p>
    )
  }

  return (
    <>
      {result && (
        <p role="status" className="sr-only">
          Showing {numberFormat.format(articles.length)}{result.total !== undefined && ` of ${numberFormat.format(result.total)}`} {articles.length === 1 ? "article" : "articles"}.
        </p>
      )}
      <div className="divide-y divide-border">
        {articles.map((article) => <NewsArticle key={article.id} article={article} />)}
      </div>
      {loading && <p role="status" className="my-5 text-sm text-muted-foreground">{query ? "Searching articles…" : "Loading articles…"}</p>}
      {error && (
        <div className="my-5 space-y-3">
          <p role="alert" className="text-sm text-muted-foreground">Unable to load articles.</p>
          <Button type="button" variant="outline" onClick={onRetry}>Try again</Button>
        </div>
      )}
      {hasMore && !error && <div ref={endOfResults} className="h-px" aria-hidden="true" />}
    </>
  )
}

export function NewsList({ archive, order, query, onRetry }: { archive: NewsArchive; order: SortOrder; query: string; onRetry: () => void }) {
  const read = useMemo(() => createNewsLoader(archive), [archive])
  const search = useDeferredValue(query.trim())
  return <NewsResults key={`${order}:${search}`} read={read} order={order} query={search} total={archive.total} onRetry={onRetry} />
}
