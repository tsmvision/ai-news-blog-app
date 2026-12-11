# AI Brief

한국어와 영어 AI 뉴스를 한 목록에서 읽는 React SPA입니다. UI는 영어로 표시하고, 기사 제목과 요약은 각 기사의 언어를 그대로 표시합니다. Vite, TypeScript, Tailwind CSS, shadcn/ui를 사용합니다.

## 로컬 실행

Node.js 22.18 이상과 pnpm 10.34.10이 필요합니다. pnpm 버전은 `package.json`의 `packageManager`에 명시되어 있습니다. [pnpm 설치 가이드](https://pnpm.io/installation)

```bash
pnpm install --frozen-lockfile
pnpm run dev
```

터미널에 표시된 로컬 주소에서 확인할 수 있습니다. 검색창에 `추론`, `Copilot`, `GPT-6.2`를 입력해 보세요. 제목, 요약, 출처, 카테고리, 태그를 검색합니다. 기사 제목에 마우스를 올리면 외부 삽입이 가능한 원문을 미리보기 안에서 스크롤해 읽을 수 있습니다. 원문을 별도로 열어야 하는 경우에는 `Open article window`를 누르세요. 기본 정렬은 최신순(내림차순)입니다. `AI Brief` 왼쪽 정렬 아이콘을 누를 때마다 오래된순(오름차순)과 최신순이 바로 전환됩니다. 목록 끝에 가까워지면 다음 기사 20개가 자동으로 표시되며, 검색어나 정렬 순서를 바꾸면 첫 20개부터 다시 표시됩니다.

```bash
pnpm run check:data       # JSON 형식, 중복, 저장 순서 확인
pnpm run check            # TypeScript와 뉴스 데이터 검증
pnpm run build            # 검증 후 dist/ 생성
pnpm run preview          # 빌드 결과 확인
```

## 뉴스 데이터

원본은 [`public/data/news.json`](public/data/news.json)입니다. 앱이 이 파일을 정적 자산으로 내려받고 브라우저에서 검색·정렬합니다. 초기 피드는 2026년 5월 22일부터 12월 10일까지 공개된 AI 소식 200건으로 구성되어 있습니다. 모델 출시, 연구 결과, 개발 도구, 인프라, 안전과 정책 소식을 다룹니다.

피드에는 `sample: false`를 설정합니다. 각 기사는 다음처럼 제목과 요약을 한 언어로 저장하고, 발행일과 원문 링크를 함께 기록합니다.

```json
{
  "schemaVersion": 1,
  "sample": false,
  "articles": [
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
}
```

`language`는 `ko` 또는 `en`, 날짜는 `YYYY-MM-DD`, 카테고리 이름은 영어로 입력합니다. 원문 URL은 HTTP(S) 주소를 사용하고 같은 원문은 한 번만 등록합니다. 기사를 수정할 때는 기존 `id`를 유지하세요. `articles`는 발행일 내림차순, 같은 날짜에는 `id` 오름차순으로 저장합니다.

## Dot으로 업데이트하고 발행하기

1. Dot이 찾은 기사 중 발행할 항목을 고르고, 원문 URL이 이미 있으면 기존 항목을 갱신합니다.
2. 새 항목을 추가한 뒤 저장 순서를 맞추고 `pnpm run check:data`를 실행합니다.
3. 데이터가 달라졌을 때 `public/data/news.json` 변경을 커밋합니다. GitHub Pages를 사용한다면 배포 워크플로에서 `pnpm install --frozen-lockfile`과 `pnpm run build`를 실행해 `dist/`를 배포하세요.

이 구조는 정적 호스팅으로 운영할 수 있습니다. 나중에 DB를 도입해도 같은 형식의 `news.json`을 발행하면 프런트엔드 변경 없이 전환할 수 있습니다.

`src/components/ui/`의 shadcn/ui 컴포넌트는 [MIT 라이선스](src/components/ui/LICENSE.md)를 따릅니다.
