import { useEffect, useState } from "react"
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Search } from "lucide-react"
import { NewsList } from "@/components/NewsList"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { isRecord, newsIndexFile, parseNewsArchive, type NewsArchive, type SortOrder } from "@/lib/news"

type FeedState = { status: "loading" | "error" } | { status: "ready"; archive: NewsArchive }

const collectionStatusUrls = [
  "https://api.github.com/repos/tsmvision/ai-news-blog-app/contents/status.json?ref=news-collection-status",
  "https://raw.githubusercontent.com/tsmvision/ai-news-blog-app/news-collection-status/status.json",
]
const collectionTimeFormat = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZoneName: "short",
})

export function App() {
  const [state, setState] = useState<FeedState>({ status: "loading" })
  const [attempt, setAttempt] = useState(0)
  const [collectedAt, setCollectedAt] = useState<string>()
  const [order, setOrder] = useState<SortOrder>("newest")
  const [query, setQuery] = useState("")
  const oldestFirst = order === "oldest"
  const SortIcon = oldestFirst ? ArrowUpNarrowWide : ArrowDownWideNarrow

  useEffect(() => {
    const controller = new AbortController()

    async function loadNews() {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}data/${newsIndexFile}`, {
          signal: controller.signal,
          cache: "no-cache",
        })
        if (!response.ok) throw new Error(`News feed request failed (${response.status}).`)
        const archive = parseNewsArchive(await response.json())
        if (!controller.signal.aborted) setState({ status: "ready", archive })
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" })
      }
    }

    void loadNews()
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    const controller = new AbortController()

    async function loadCollectionStatus() {
      for (const url of collectionStatusUrls) {
        try {
          const response = await fetch(url, {
            signal: controller.signal,
            credentials: "omit",
            cache: "no-cache",
            headers: { Accept: "application/vnd.github.raw+json" },
          })
          if (!response.ok) continue
          const status: unknown = await response.json()
          if (!isRecord(status) || typeof status.collectedAt !== "string" || !Number.isFinite(Date.parse(status.collectedAt))) continue
          if (controller.signal.aborted) return
          const value = status.collectedAt
          setCollectedAt((previous) => !previous || Date.parse(value) > Date.parse(previous) ? value : previous)
          return
        } catch {
          if (controller.signal.aborted) return
        }
      }
    }

    function refreshWhenVisible() {
      if (document.visibilityState === "visible") void loadCollectionStatus()
    }

    void loadCollectionStatus()
    document.addEventListener("visibilitychange", refreshWhenVisible)
    return () => {
      controller.abort()
      document.removeEventListener("visibilitychange", refreshWhenVisible)
    }
  }, [attempt])

  function retry() {
    setState({ status: "loading" })
    setAttempt((previous) => previous + 1)
  }

  return (
    <div className="mx-auto max-w-[48rem] px-5 pb-10 pt-9 sm:px-12 sm:pt-16">
      <header className="sticky top-0 z-10 -mt-3 grid grid-cols-[auto_1fr] items-center gap-3.5 border-b bg-background pt-3 pb-6">
        <button
          type="button"
          aria-label="Oldest articles first"
          aria-pressed={oldestFirst}
          title={oldestFirst ? "Oldest first. Switch to newest first." : "Newest first. Switch to oldest first."}
          onClick={() => setOrder((current) => current === "newest" ? "oldest" : "newest")}
          className="-ml-1.5 grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-secondary text-secondary-foreground">
            <SortIcon className="size-5" />
          </span>
        </button>
        <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
          <button
            type="button"
            title="Refresh page"
            onClick={() => window.location.reload()}
            className="cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            AI Brief
          </button>
        </h1>
        {state.status === "ready" && (
          <div role="search" aria-label="News" className="relative col-span-full">
            <Search aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 my-auto size-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Search articles"
              placeholder="Search articles…"
              className="h-11 pl-9 sm:h-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        )}
      </header>

      <main aria-labelledby="news-heading" className="pt-7">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="news-heading" className="text-base font-semibold">Latest news</h2>
          {collectedAt && (
            <p className="text-xs text-muted-foreground tabular-nums">
              Last checked <time dateTime={collectedAt}>{collectionTimeFormat.format(new Date(collectedAt))}</time>
            </p>
          )}
        </div>

        {state.status === "loading" && (
          <p role="status" className="mt-5 text-sm text-muted-foreground">Loading articles…</p>
        )}
        {state.status === "error" && (
          <div className="mt-5 space-y-3">
            <p role="alert" className="text-sm text-muted-foreground">Unable to load articles.</p>
            <Button type="button" variant="outline" onClick={retry}>Try again</Button>
          </div>
        )}
        {state.status === "ready" && <NewsList archive={state.archive} order={order} query={query} onRetry={retry} />}
      </main>
    </div>
  )
}
