import { load } from "cheerio"

const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" })
const nonContent = [
  "aside", "nav", "header", "footer", "script", "style", "template", "noscript", "form", "figure", "iframe", "svg", "button",
  "[hidden]", "[aria-hidden='true']", "[role='navigation']", "[data-ad-slot]", "[data-ad-unit]",
  "[class*='advertisement']", "[id*='advertisement']", "[class~='ad']", "[class*='ad-slot']", "[class*='ad-container']", "[class*='ad-banner']",
  "[class*='sponsor']", "[class*='related-post']", "[class*='related-article']", "[class*='newsletter']", "[class*='cookie']", "[class*='article-hero']",
].join(", ")

function normalize(text: string) {
  return text.replace(/\s+/g, " ").trim()
}

export function articleText(html: string, selector?: string) {
  const $ = load(html, {}, Boolean(selector))
  const root = selector ? $(selector).first() : $.root()
  root.find(nonContent).remove()
  root.find("br").replaceWith(" ")
  const paragraphs = root.find("p").toArray().map((node) => normalize($(node).text())).filter((text) =>
    text && !/^(?:advertisement|advertising|sponsored|광고|관련 기사)$/i.test(text)
      && !/^(?:[A-Za-z]+ \d{1,2}, \d{4}|\d{4}[.\/-]\d{1,2}[.\/-]\d{1,2})$/.test(text),
  )
  if (paragraphs.length) return paragraphs.join(" ")
  return selector ? "" : normalize(root.text())
}

export function previewExcerpt(text: string) {
  let count = 0
  for (const { index } of segmenter.segment(text)) {
    if (count === 500) return `${text.slice(0, index).trimEnd()}...`
    count += 1
  }
  return text
}
