# 한국인 암보험 8문제 DB 퀴즈 (`cancer-quiz/`)

한국인 30~50대를 위한 **암 치료 대비 점검 퀴즈 (8문제, 모바일 우선, 한국어 전용)**.
정적 웹(GitHub Pages) + Supabase(`public.cancer_quiz_leads`).

- **라이브 주소**: https://istariray.github.io/gdi-workboard/cancer-quiz/
- **저장 테이블**: `public.cancer_quiz_leads` (Supabase 프로젝트 `pzlusrshdhiqtosgebqs`)

## 파일 구성

| 파일 | 설명 |
|---|---|
| `index.html` | 시작 · 퀴즈 · 브릿지 · 결과 · 상담예약 폼 · 접수 완료 화면 |
| `styles.css` | 모바일 우선 디자인 (딥티얼 · 화이트 · 포인트 오렌지) |
| `app.js` | 문항 데이터·진행·점수/코멘트·폼 검증·Supabase INSERT (`CONFIG`는 파일 상단) |
| `supabase/schema.sql` | `cancer_quiz_leads` 테이블·권한·RLS (재실행 안전) |

## 퀴즈 구성 (8문제)

화면 문구는 ‘나의 암에 대한 지식 점검하기’ 하나의 흐름으로 통일(내부 구분 라벨 없음).

**1~5번 · 지식 점검 문제 (O/X, 고르면 정답 + 1~2줄 해설 즉시 표시)**

| # | 문항 | 정답 |
|---|---|---|
| 1 | 산정특례(95%) 덕에 요즘 비싼 신약도 싸게 맞을 수 있다? | X |
| 2 | 세브란스 중입자치료(약 5,000만~8,000만 원)는 실손보험만 있으면 거의 다 나온다? | X |
| 3 | 일본에서 받은 광면역치료도 국내 실손보험이 된다? | X |
| 4 | 일본 원정치료·비급여 신약에도 ‘암 진단비’는 제약 없이 현금으로 쓸 수 있다? | O |
| 5 | 요즘 암 치료는 2~3주씩 입원하니까 ‘암 입원일당’ 특약이 제일 든든하다? | X |

**6~8번 · 내 상황·생각 선택 (정답 없음, 클릭 즉시 다음 문제)**

| # | 문항 | 보기 |
|---|---|---|
| 6 | 지금 내 보험에 ‘암 진단비’가 얼마쯤 들어 있는지 아시나요? | 전혀 모른다 / 3,000만 원 이하 / 5,000만 원 이상 / 실손만 있고 암보험 없음 |
| 7 | 만약 나나 가족이 암에 걸리면, 돈 문제로 제일 걱정되는 건? | 비싼 신약·해외 치료비 / 치료 중 생활비·소득 공백 / 간병·통원 등 가족 부담 / 재발·전이 걱정 |
| 8 | 내 암보험을 고치고 싶지만, 지금도 보험료가 많은데 추가 가입을 하기가 힘들다. | O / X |

8번 선택 직후 **브릿지 화면** (`그래서 어떻게 해야 하나?`) → **`상담예약`** 버튼 → 결과 화면의 상담예약 폼으로 이동.

## 결과 화면

- **내 암 치료 대비 점수** (1~5번 정답 1개 = 20점, 0~100점) + 문항별 정답/오답 점
- **틀린 문항 핵심 요약** (틀린 문제의 정답과 핵심 1줄)
- **내 응답에 맞춘 한마디** — 6번(보유 진단비) · 7번(핵심 걱정) · 8번(보험료 부담) 조합별 코멘트
- **두 가지 방향 안내** — ① 진단비 집중형(자잘한 특약 정리 → 암 진단비 크게) / ② 하이브리드형(진단비 + 비급여 주요치료비 1개). 8번 답에 따라 먼저 살펴볼 방향에 표시.
- **상담예약 폼** — 이름 / 휴대폰 번호 / 연락 편한 시간(오전·오후·저녁) / 개인정보 수집·이용 동의 → Supabase에 즉시 INSERT → 접수 완료 화면.

## 데이터 저장 (`public.cancer_quiz_leads`)

| 컬럼 | 내용 |
|---|---|
| `id`, `created_at` | DB 기본값 (uuid, timestamptz) |
| `name`, `phone` | 이름, 휴대폰 번호 (`010-1234-5678` 형식) |
| `preferred_time` | `오전` / `오후` / `저녁` |
| `score` | 지식 점검 점수 (1~5번, 0~100, 20점 단위) |
| `wrong_questions` | 틀린 문항 번호 배열 `jsonb` (예: `[1, 3]`) |
| `answers` | 전체 응답 원본 `jsonb` (`q1`~`q8`) |
| `q6_coverage` | 6번 응답 (보유 진단비 인지 수준) |
| `q7_worry` | 7번 응답 (가장 걱정되는 것) |
| `q8_premium_burden` | 8번 응답 `O` / `X` |
| `privacy_agreed` | 개인정보 수집·이용 동의 (항상 `true`) |
| `source` | 유입 구분값 (기본 `cancer_quiz`) |
| `status` | `new`(기본) / `contacted` / `scheduled` / `done` / `archived` |

### 보안 (RLS)

- **anon (공개 퀴즈 방문자)**: 신청서 11개 컬럼에만 `INSERT` 가능 (`id`·`created_at`·`status` 는 DB 기본값, `privacy_agreed = true` 여야 함).
  `SELECT`/`UPDATE`/`DELETE` 권한 없음 → **남의 신청서를 읽을 수 없습니다.**
- **authenticated 중 관리자(`public.is_admin()`, RM/BM)**: `SELECT`/`UPDATE`/`DELETE` 가능.
- **service_role**: 전체 접근 (RLS 우회).

검증 결과 (2026-12-30):
- anon INSERT → `201`
- anon SELECT → `401 permission denied for table cancer_quiz_leads`
- anon 이 `status`·`id` 컬럼을 넣으려 하면 → `401`
- `privacy_agreed = false` 로 INSERT → `401` (RLS 위반)

## 새 신청서 조회

Supabase 대시보드 → Table Editor → `cancer_quiz_leads` (최신순: `created_at desc`)

```sql
select created_at, name, phone, preferred_time, score, q6_coverage, q7_worry, q8_premium_burden, status
from public.cancer_quiz_leads
order by created_at desc
limit 50;

-- 새 신청만
select * from public.cancer_quiz_leads where status = 'new' order by created_at desc;
```

## 배포

`main` 브랜치에 `cancer-quiz/` 폴더를 올리면 GitHub Pages(https://istariray.github.io/gdi-workboard/)의 `cancer-quiz/` 경로로 자동 반영됩니다.
