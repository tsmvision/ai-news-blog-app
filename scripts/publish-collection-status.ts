import { execFileSync, spawnSync } from "node:child_process"
import { isRecord } from "../src/lib/news.ts"

const ref = "refs/heads/news-collection-status"
const file = "status.json"

function git(args: string[], input?: string) {
  return execFileSync("git", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] }).trim()
}

function publishStatus() {
  const collectedAt = new Date().toISOString()
  const blob = git(["hash-object", "-w", "--stdin"], `${JSON.stringify({ collectedAt })}\n`)
  const tree = git(["mktree"], `100644 blob ${blob}\t${file}\n`)

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parents: string[] = []
    if (git(["ls-remote", "--heads", "origin", ref])) {
      git(["fetch", "--no-tags", "origin", ref])
      const head = git(["rev-parse", "FETCH_HEAD"])
      const previous: unknown = JSON.parse(git(["show", `${head}:${file}`]))
      if (isRecord(previous) && typeof previous.collectedAt === "string" && previous.collectedAt >= collectedAt) return
      parents.push("-p", head)
    }

    const commit = git(["commit-tree", tree, ...parents, "-m", "[skip ci] Record the latest news collection"])
    const push = spawnSync("git", ["push", "origin", `${commit}:${ref}`], { stdio: "inherit" })
    if (push.error) throw push.error
    if (push.status === 0) {
      console.log(`Recorded news collection at ${collectedAt}.`)
      return
    }
  }
  throw new Error("Unable to publish the news collection timestamp.")
}

try {
  publishStatus()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
