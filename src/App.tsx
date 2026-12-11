import { useEffect, useState } from "react"
import { NewsList } from "@/components/NewsList"
import { Button } from "@/components/ui/button"
import { parseNewsFeed, type NewsFeed } from "@/lib/news"

type FeedState = { status: "loading" | "error" } | { status: "ready"; feed: NewsFeed }

export function App() {
  const [state, setState] = useState<FeedState>({ status: "loading" })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    async function loadNews() {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}data/news.json`, {
          signal: controller.signal,
        })
        if (!response.ok) throw new Error(`News feed request failed (${response.status}).`)
        const feed = parseNewsFeed(await response.json())
        if (!controller.signal.aborted) setState({ status: "ready", feed })
      } catch {
        if (!controller.signal.aborted) setState({ status: "error" })
      }
    }

    void loadNews()
    return () => controller.abort()
  }, [attempt])

  function retry() {
    setState({ status: "loading" })
    setAttempt((previous) => previous + 1)
  }

  return (
    <div className="mx-auto max-w-[48rem] px-5 pb-10 pt-9 sm:px-12 sm:pt-16">
      <header className="flex items-center gap-3.5 border-b pb-6">
        <span aria-hidden="true" className="flex size-8 shrink-0 flex-col justify-center gap-[3px] rounded-lg bg-secondary pl-2.5 text-secondary-foreground">
          <span className="h-0.5 w-3.5 rounded-full bg-current" />
          <span className="h-0.5 w-2.5 rounded-full bg-current" />
          <span className="h-0.5 w-1.5 rounded-full bg-current" />
        </span>
        <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">AI Brief</h1>
      </header>

      <main aria-labelledby="news-heading" className="pt-7">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="news-heading" className="text-base font-semibold">Latest news</h2>
          {state.status === "ready" && state.feed.sample && (
            <span className="text-xs text-muted-foreground">Sample stories</span>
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
        {state.status === "ready" && <NewsList articles={state.feed.articles} />}
      </main>
    </div>
  )
}
