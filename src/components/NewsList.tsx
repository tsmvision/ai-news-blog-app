import { useMemo, useState } from "react"
import { ArrowUpRight, Search } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { compareArticles, filterArticles, indexArticles, type Article, type SortOrder } from "@/lib/news"

const pageSize = 20
const numberFormat = new Intl.NumberFormat("en-US")
const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
})

function NewsArticle({ article }: { article: Article }) {
  return (
    <article className="min-w-0 py-5 sm:py-6">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
        <Badge variant="secondary" className="rounded-sm">{article.category}</Badge>
        <span>{article.source}</span>
        <time dateTime={article.publishedDate} className="border-l pl-2.5 tabular-nums">
          {dateFormat.format(new Date(article.publishedDate))}
        </time>
      </div>
      <div lang={article.language} className="mt-2 wrap-break-word">
        <h3 className="text-lg leading-snug font-semibold tracking-tight sm:text-[1.375rem]">
          {article.url ? (
            <a
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-sm underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {article.title}
              <ArrowUpRight aria-hidden="true" className="ml-1.5 inline-block size-4 align-baseline text-primary" />
            </a>
          ) : article.title}
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{article.summary}</p>
      </div>
    </article>
  )
}

export function NewsList({ articles }: { articles: Article[] }) {
  const [query, setQuery] = useState("")
  const [order, setOrder] = useState<SortOrder>("newest")
  const [limit, setLimit] = useState(pageSize)

  const searchIndex = useMemo(() => indexArticles(articles), [articles])
  const ordered = useMemo(() => (
    [...searchIndex].sort((a, b) => compareArticles(a.article, b.article, order))
  ), [searchIndex, order])
  const matches = useMemo(() => filterArticles(ordered, query), [ordered, query])
  const shown = matches.slice(0, limit)
  const count = matches.length

  return (
    <>
      <div role="search" aria-label="News" className="mt-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[min(100%,11rem)] flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search articles"
            placeholder="Search articles…"
            className="h-11 pl-9 sm:h-10"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setLimit(pageSize)
            }}
          />
        </div>
        <NativeSelect
          aria-label="Sort articles by publication date"
          className="h-11 sm:h-10"
          value={order}
          onChange={(event) => {
            setOrder(event.target.value === "oldest" ? "oldest" : "newest")
            setLimit(pageSize)
          }}
        >
          <NativeSelectOption value="newest">Newest first</NativeSelectOption>
          <NativeSelectOption value="oldest">Oldest first</NativeSelectOption>
        </NativeSelect>
      </div>

      {count === 0 ? (
        <p role="status" className="py-7 text-sm text-muted-foreground">
          {articles.length === 0 ? "No articles have been published yet." : "No matching articles."}
        </p>
      ) : (
        <>
          <p role="status" className="sr-only">
            Showing {numberFormat.format(shown.length)} of {numberFormat.format(count)} {count === 1 ? "article" : "articles"}.
          </p>
          <div className="divide-y divide-border">
            {shown.map(({ article }) => <NewsArticle key={article.id} article={article} />)}
          </div>
          {count > shown.length && (
            <div className="flex justify-center border-t pt-6">
              <Button type="button" variant="outline" className="h-11 sm:h-9" onClick={() => setLimit(limit + pageSize)}>
                Load more
              </Button>
            </div>
          )}
        </>
      )}
    </>
  )
}
