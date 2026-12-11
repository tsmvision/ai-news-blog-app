import { lookup } from "node:dns/promises"
import { request } from "node:https"
import type { IncomingMessage } from "node:http"
import { load } from "cheerio"
import ipaddr from "ipaddr.js"
import { articleText, previewExcerpt } from "./article-excerpt.ts"

const maxPageBytes = 2 * 1024 * 1024

// Hacker News links are user-submitted. Resolve and pin a public IP for each request and redirect.
async function requestPage(url: URL, signal: AbortSignal): Promise<IncomingMessage | undefined> {
  if (url.protocol !== "https:" || url.port || url.username || url.password || url.hostname.startsWith("[")) return
  const addresses = await lookup(url.hostname, { all: true, order: "ipv4first" })
  const address = addresses.find((entry) => ipaddr.process(entry.address).range() === "unicast")
  if (!address) return
  signal.throwIfAborted()

  return new Promise((resolve, reject) => {
    const req = request(url, {
      agent: false,
      family: address.family,
      lookup: (_hostname, _options, callback) => callback(null, address.address, address.family),
      signal,
      headers: { "User-Agent": "AI Brief News reader/1.0", Accept: "text/html", "Accept-Encoding": "identity" },
    }, resolve)
    req.on("error", reject)
    req.end()
  })
}

async function readArticleHtml(link: string) {
  let url = new URL(link)
  if (url.protocol === "http:" && !url.port) url.protocol = "https:"
  const signal = AbortSignal.timeout(8000)

  for (let redirects = 0; redirects <= 3; redirects += 1) {
    const response = await requestPage(url, signal)
    if (!response) return
    const { statusCode = 0, headers } = response
    if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
      response.destroy()
      url = new URL(headers.location, url)
      continue
    }
    if (statusCode !== 200 || !headers["content-type"]?.startsWith("text/html")
      || (headers["content-encoding"] && headers["content-encoding"] !== "identity")
      || Number(headers["content-length"]) > maxPageBytes) {
      response.destroy()
      return
    }

    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of response) {
      size += chunk.length
      if (size > maxPageBytes) return
      chunks.push(chunk)
    }
    return Buffer.concat(chunks).toString("utf8")
  }
}

export function extractLinkedExcerpt(html: string) {
  const $ = load(html)
  const selector = ["[itemprop='articleBody']", ".entry-content", "article"].find((candidate) => $(candidate).length > 0)
  const body = selector ? articleText(html, selector) : ""
  const description = $("meta[property='og:description']").first().attr("content")
    ?? $("meta[name='description']").first().attr("content") ?? ""
  const text = body.length >= 80 ? body : articleText(description) || body
  if (text.length < 20 || /^(?:sign in|log in|access denied|just a moment|enjoy the videos and music you love)\b/i.test(text)) return
  return previewExcerpt(text)
}

export async function fetchLinkedExcerpt(link: string) {
  const html = await readArticleHtml(link)
  return html ? extractLinkedExcerpt(html) : undefined
}
