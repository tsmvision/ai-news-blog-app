import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react"
import { ArrowUpRight } from "lucide-react"
import { HoverCard } from "radix-ui"
import { Badge } from "@/components/ui/badge"
import { compareArticles, filterArticles, formatArticleDate, indexArticles, type Article, type SortOrder } from "@/lib/news"
import { cn } from "@/lib/utils"

const pageSize = 20
const numberFormat = new Intl.NumberFormat("en-US")
// These publishers allow third-party frames on the articles in the feed.
const inlinePreviewHosts = new Set(["about.fb.com", "blog.cloudflare.com", "blog.google", "blogs.nvidia.com"])

function openArticleWindow(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

  const articleWindow = window.open("about:blank", "_blank", "popup,width=880,height=720")
  if (!articleWindow) return

  event.preventDefault()
  articleWindow.opener = null
  articleWindow.location.replace(event.currentTarget.href)
}

function NewsArticle({ article }: { article: Article }) {
  const publishedDate = formatArticleDate(article)
  const dateTime = article.publishedAt ?? article.publishedDate
  const sourceUrl = article.url ? new URL(article.url) : null
  const inlineUrl = sourceUrl?.protocol === "https:" && inlinePreviewHosts.has(sourceUrl.hostname) ? sourceUrl.href : null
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
        <HoverCard.Root openDelay={250} closeDelay={150}>
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h3 className="min-w-0 text-lg leading-snug font-semibold tracking-tight sm:text-[1.375rem]">
              <HoverCard.Trigger asChild>
                {title}
              </HoverCard.Trigger>
            </h3>
            <time lang="en" dateTime={dateTime} className="text-xs text-muted-foreground tabular-nums">
              {publishedDate}
            </time>
          </div>
          <HoverCard.Portal>
            <HoverCard.Content
              align="start"
              sideOffset={8}
              collisionPadding={12}
              hideWhenDetached
              className={cn(
                "z-20 flex max-w-(--radix-hover-card-content-available-width) flex-col overflow-hidden overscroll-y-contain rounded-lg border bg-background text-foreground shadow-lg wrap-break-word",
                inlineUrl ? "h-[min(34rem,var(--radix-hover-card-content-available-height,34rem))] w-176" : "w-88",
              )}
            >
              <div className="shrink-0 space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-semibold">{article.source}</span>
                  <time lang="en" dateTime={dateTime} className="border-l pl-2.5 tabular-nums">{publishedDate}</time>
                </div>
                <p lang={article.language} className="line-clamp-2 text-sm leading-snug font-semibold">{title}</p>
                {article.url && !inlineUrl && (
                  <a
                    href={article.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={openArticleWindow}
                    className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                  >
                    Open article window
                    <ArrowUpRight aria-hidden="true" className="size-3.5" />
                  </a>
                )}
              </div>
              {inlineUrl && (
                <iframe
                  src={inlineUrl}
                  title={article.title}
                  lang={article.language}
                  sandbox="allow-scripts allow-same-origin"
                  referrerPolicy="no-referrer"
                  className="min-h-0 w-full flex-1 border-t bg-white"
                />
              )}
            </HoverCard.Content>
          </HoverCard.Portal>
        </HoverCard.Root>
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
