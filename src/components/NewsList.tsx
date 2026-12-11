import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowUpRight } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { compareArticles, filterArticles, formatArticleDate, indexArticles, type Article, type SortOrder } from "@/lib/news"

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
      </div>
      <div lang={article.language} className="mt-2 wrap-break-word">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h3 className="min-w-0 text-lg leading-snug font-semibold tracking-tight sm:text-[1.375rem]">
            {title}
          </h3>
          <time lang="en" dateTime={dateTime} className="text-xs text-muted-foreground tabular-nums">
            {publishedDate}
          </time>
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{article.summary}</p>
      </div>
    </article>
  )
}

function NewsResults({ matches }: { matches: ReturnType<typeof filterArticles> }) {
  const [limit, setLimit] = useState(pageSize)
  const endOfResults = useRef<HTMLDivElement>(null)
  const count = matches.length
  const canObserve = typeof IntersectionObserver === "function"
  const shown = canObserve ? matches.slice(0, limit) : matches
  const hasMore = shown.length < count

  useEffect(() => {
    const sentinel = endOfResults.current
    if (!hasMore || !sentinel) return

    let observing = true
    const observer = new IntersectionObserver((entries) => {
      if (!observing || !entries.some((entry) => entry.isIntersecting)) return
      observing = false
      observer.disconnect()
      setLimit(Math.min(limit + pageSize, count))
    }, { rootMargin: "0px 0px 320px 0px" })

    observer.observe(sentinel)
    return () => {
      observing = false
      observer.disconnect()
    }
  }, [count, hasMore, limit])

  return (
    <>
      <p role="status" className="sr-only">
        Showing {numberFormat.format(shown.length)} of {numberFormat.format(count)} {count === 1 ? "article" : "articles"}.
      </p>
      <div className="divide-y divide-border">
        {shown.map(({ article }) => <NewsArticle key={article.id} article={article} />)}
      </div>
      {hasMore && <div ref={endOfResults} className="h-px" aria-hidden="true" />}
    </>
  )
}

export function NewsList({ articles, order, query }: { articles: Article[]; order: SortOrder; query: string }) {
  const searchIndex = useMemo(() => indexArticles(articles), [articles])
  const ordered = useMemo(() => (
    [...searchIndex].sort((a, b) => compareArticles(a.article, b.article, order))
  ), [searchIndex, order])
  const matches = useMemo(() => filterArticles(ordered, query), [ordered, query])

  if (matches.length === 0) {
    return (
      <p role="status" className="py-7 text-sm text-muted-foreground">
        {articles.length === 0 ? "No articles have been published yet." : "No matching articles."}
      </p>
    )
  }

  return <NewsResults key={`${order}:${query}`} matches={matches} />
}
