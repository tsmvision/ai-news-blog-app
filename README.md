# AI Brief

한국어와 영어 AI 뉴스를 한 목록에서 읽는 React SPA입니다. UI는 영어로 표시하고, 기사 제목과 요약은 각 기사의 언어를 그대로 표시합니다. Vite, TypeScript, Tailwind CSS, shadcn/ui를 사용합니다.

## 로컬 실행

Node.js 22.18 이상과 pnpm 10.34.10이 필요합니다. pnpm 버전은 `package.json`의 `packageManager`에 명시되어 있습니다. [pnpm 설치 가이드](https://pnpm.io/installation)

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

터미널에 표시된 로컬 주소에서 확인할 수 있습니다. 검색창에 `추론`, `Copilot`, `GPT-6.2`를 입력해 보세요. 제목, 요약, 출처, 카테고리, 태그를 검색합니다. 기사 제목을 클릭하면 원문이 브라우저의 새 탭에서 열립니다. 기본 정렬은 최신순(내림차순)입니다. `AI Brief` 왼쪽 정렬 아이콘을 누를 때마다 오래된순(오름차순)과 최신순이 바로 전환됩니다. 목록 끝에 가까워지면 다음 기사 20개가 자동으로 표시되며, 검색어나 정렬 순서를 바꾸면 첫 20개부터 다시 표시됩니다.

```bash
pnpm run check:data       # JSON 형식, 중복, 저장 순서 확인
pnpm run check            # TypeScript와 뉴스 데이터 검증
pnpm run build            # 검증 후 dist/ 생성
pnpm run preview          # 빌드 결과 확인
```

## 뉴스 데이터

[`public/data/news-index.json`](public/data/news-index.json)은 기사 수와 날짜 범위, 파일 목록을 담습니다. 본문 데이터는 [`public/data/news/`](public/data/news/) 아래에 파일당 최대 100건으로 저장합니다. 브라우저는 목록 정보와 현재 화면에 필요한 파일부터 가져오고, 스크롤하거나 검색 결과가 더 필요할 때 다음 파일을 요청합니다. 검색 대상은 제목, 요약, 출처, 카테고리, 태그 전체입니다.

기사 파일은 다음 형식의 객체 배열입니다. `sample` 설정은 목록 파일에 저장합니다.

```json
[
  {
    "id": "openai-how-much-water-and-electricity-does-ai-use",
    "language": "ko",
    "title": "AI는 물과 전기를 얼마나 사용할까요?",
    "summary": "OpenAI는 ChatGPT와 Codex 응답에 드는 전력과 물 사용량, 배출량의 추정치와 산정 한계를 공개했다.",
    "publishedDate": "2026-12-09",
    "source": "OpenAI",
    "category": "Infrastructure",
    "tags": ["OpenAI", "ChatGPT", "Codex"],
    "url": "https://openai.com/ko-KR/index/how-much-water-and-electricity-does-ai-use/"
  }
]
```

`language`는 `ko` 또는 `en`, 날짜는 `YYYY-MM-DD`, 카테고리 이름은 영어로 입력합니다. 원문 URL은 HTTP(S) 주소를 사용하고 같은 원문은 한 번만 등록합니다. 기사를 수정할 때는 기존 `id`를 유지하세요. `articles`는 발행일 내림차순, 같은 날짜에는 `id` 오름차순으로 저장합니다.

발행 시각을 확인할 수 있으면 `publishedAt`에 UTC ISO 8601 시각을 저장합니다. 사이트는 이 시각을 브라우저 시간대로 바꿔 제목 위의 카테고리·출처와 같은 줄에 표시합니다. 발행 시각 없이 `publishedDate`만 있는 기사는 출처의 날짜를 그대로 표시합니다.

## 뉴스 자동 업데이트하기

[Update AI news](.github/workflows/update-news-rss.yml)는 GitHub Actions에서 10분 간격으로 실행됩니다. 기존 RSS 6곳에 지디넷코리아 RSS와 인공지능 기사 목록, Anthropic 사이트맵의 뉴스룸 기사, Hacker News 검색 API를 더해 수집합니다. RSS와 공개 기사 목록은 제공되는 항목을 모두 확인합니다. Hacker News는 API가 반환하는 최신 최대 1,000건에서 AI 관련 외부 링크를 선별합니다. 지디넷코리아 전체 RSS에서도 AI 관련 기사를 선별합니다.

발행일과 제목, 원문 URL이 유효한 항목을 가져옵니다. `summary`는 광고, 메뉴 등을 제외한 기사 본문의 첫 500자이며, 본문이 더 길면 `...`를 붙입니다. 본문을 읽을 수 없는 경우 RSS 등 출처가 제공하는 설명으로 대체합니다. 기존 원문과 중복되는 항목은 건너뛰고, 사이트가 접근을 거절하거나 요청을 제한하면 해당 소스의 추가 요청을 멈춥니다. Reddit r/LocalLLaMA는 공개 RSS 접근이 확인되지 않아 현재 수집에 포함하지 않습니다.

```bash
pnpm run update:news --dry-run  # 파일 변경 없이 소스별 수집 결과 확인
pnpm run update:news            # 새 기사로 로컬 뉴스 아카이브 갱신
pnpm run update:news --backfill-timestamps  # 기존 기사의 확인 가능한 발행 시각 보강
pnpm run update:news --backfill-excerpts    # 접근 가능한 기존 기사의 본문 발췌 보강
pnpm run check:data             # 갱신 결과 검증
```

GitHub의 **Actions → Update AI news → Run workflow**에서 수동 실행할 수 있습니다. 기본값인 `dry_run`은 수집 결과만 기록합니다. 예약 실행은 `main`에서 실행하며, 새 기사가 있으면 아카이브를 검증하고 바뀐 목록과 기사 파일을 커밋한 뒤 즉시 푸시합니다. 기사 파일명은 `YYYY-MM-DD-<내용 해시>.json` 형식이며, 날짜는 해당 파일에서 가장 최신 기사 발행일입니다. 변경되지 않은 파일은 브라우저 캐시를 재사용할 수 있습니다. 저장소의 브랜치 규칙에서 이 워크플로의 푸시를 허용해야 합니다.

기사 파일을 생성하거나 수정할 때는 `scripts/news-archive.mjs`의 `writeNewsArchive`를 사용해 목록과 내용 해시를 함께 갱신하고 `pnpm run check:data`로 검증합니다.

나중에 DB를 도입하더라도 같은 아카이브 형식으로 내보내면 정적 사이트를 계속 사용할 수 있습니다.

`src/components/ui/`의 shadcn/ui 컴포넌트는 [MIT 라이선스](src/components/ui/LICENSE.md)를 따릅니다.
