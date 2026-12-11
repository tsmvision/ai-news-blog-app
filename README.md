# AI Brief

한국어와 영어 AI 뉴스를 한 목록에서 읽는 React SPA입니다. UI는 영어로 표시하고, 기사 제목과 요약은 각 기사의 언어를 그대로 표시합니다. Vite, TypeScript, Tailwind CSS, shadcn/ui를 사용합니다.

## 로컬 실행

Node.js 22.18 이상과 npm이 필요합니다.

```bash
npm ci
npm run dev
```

터미널에 표시된 로컬 주소에서 확인할 수 있습니다. 검색창에 `추론`, `Copilot`, `GPT-5`를 입력해 보세요. 제목, 요약, 출처, 카테고리, 태그를 검색합니다. 날짜 기준 기본 정렬은 `Newest first`이며, `Load more`로 한 번에 20개씩 추가 표시합니다.

```bash
npm run check:data       # JSON 형식, 중복, 저장 순서 확인
npm run check            # TypeScript와 뉴스 데이터 검증
npm run build            # 검증 후 dist/ 생성
npm run preview          # 빌드 결과 확인
```

## 뉴스 데이터

원본은 [`public/data/news.json`](public/data/news.json)입니다. 앱이 이 파일을 정적 자산으로 내려받고 브라우저에서 검색·정렬합니다. 현재 예시 1,000건에는 가상 기사 997건과 실제 원문 링크가 있는 예시 3건이 들어 있습니다. 가상 기사는 `url: null`로 표시하고, UI에 `Sample stories`를 표시합니다.

실제 피드로 전환할 때는 예시 배열을 교체하고 `sample`을 `false`로 설정하세요. 각 기사는 다음처럼 제목과 요약을 한 언어로만 저장합니다.

```json
{
  "schemaVersion": 1,
  "sample": false,
  "articles": [
    {
      "id": "openai-gpt-5",
      "language": "ko",
      "title": "OpenAI, GPT‑5 공개",
      "summary": "질문에 따라 빠른 응답과 더 깊은 추론을 선택하는 모델을 공개했어요.",
      "publishedDate": "2025-08-07",
      "source": "OpenAI",
      "category": "Model",
      "tags": ["gpt-5", "reasoning"],
      "url": "https://openai.com/ko-KR/index/introducing-gpt-5/"
    }
  ]
}
```

`language`는 `ko` 또는 `en`, 날짜는 `YYYY-MM-DD`, 카테고리 이름은 영어로 입력합니다. 원문 URL은 HTTP(S) 주소를 사용하고 같은 원문은 한 번만 등록합니다. 기사를 수정할 때는 기존 `id`를 유지하세요. `articles`는 발행일 내림차순, 같은 날짜에는 `id` 오름차순으로 저장합니다.

## Dot으로 업데이트하고 발행하기

1. Dot이 찾은 기사 중 발행할 항목을 고르고, 원문 URL이 이미 있으면 기존 항목을 갱신합니다.
2. 새 항목을 추가한 뒤 저장 순서를 맞추고 `npm run check:data`를 실행합니다.
3. 데이터가 달라졌을 때 `public/data/news.json` 변경을 커밋합니다. GitHub Pages를 사용한다면 배포 워크플로에서 `npm ci`와 `npm run build`를 실행해 `dist/`를 배포하세요.

이 구조는 정적 호스팅으로 운영할 수 있습니다. 나중에 DB를 도입해도 같은 형식의 `news.json`을 발행하면 프런트엔드 변경 없이 전환할 수 있습니다.

`src/components/ui/`의 shadcn/ui 컴포넌트는 [MIT 라이선스](src/components/ui/LICENSE.md)를 따릅니다.
