-- ============================================================================
-- 한국인 암보험 DB 퀴즈 · Supabase schema
-- 프로젝트: pzlusrshdhiqtosgebqs (Supabase)
-- 테이블:   public.cancer_quiz_leads
--
-- 목적: 한국인 암보험 8문제 퀴즈(cancer-quiz/)의 '상담예약' 신청서를 저장한다.
--
-- 보안(RLS):
--   · anon(공개 퀴즈 방문자) → INSERT 만. 신청서 11개 컬럼에만 넣을 수 있고
--     (id·created_at·status 는 DB 기본값), 남의 신청서는 SELECT 불가.
--   · authenticated 중 public.is_admin()(RM/BM)만 SELECT/UPDATE/DELETE.
--   · service_role 은 RLS 를 우회하므로 전체 접근 가능.
--
-- 재실행해도 안전(idempotent).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. 테이블
-- ----------------------------------------------------------------------------
create table if not exists public.cancer_quiz_leads (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  name               text not null check (char_length(btrim(name)) between 1 and 60),
  phone              text not null check (char_length(regexp_replace(phone, '[^0-9]', '', 'g')) between 10 and 11),
  preferred_time     text not null check (preferred_time in ('오전', '오후', '저녁')),
  score              smallint not null check (score between 0 and 100 and score % 20 = 0),
  wrong_questions    jsonb not null default '[]'::jsonb check (jsonb_typeof(wrong_questions) = 'array'),
  answers            jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  q6_coverage        text check (q6_coverage is null or char_length(q6_coverage) <= 80),
  q7_worry           text check (q7_worry is null or char_length(q7_worry) <= 80),
  q8_premium_burden  text check (q8_premium_burden is null or q8_premium_burden in ('O', 'X')),
  privacy_agreed     boolean not null default false check (privacy_agreed is true),
  source             text not null default 'cancer_quiz' check (char_length(source) between 1 and 60),
  status             text not null default 'new'
                     check (status in ('new', 'contacted', 'scheduled', 'done', 'archived'))
);

comment on table public.cancer_quiz_leads is
  '한국인 암보험 8문제 퀴즈(상담예약 신청서) — 공개 웹퀴즈 → Supabase';
comment on column public.cancer_quiz_leads.score is
  '1부 팩트 체크 5문제 점수 (정답 1개 = 20점, 0~100)';
comment on column public.cancer_quiz_leads.wrong_questions is
  '틀린 문항 번호 배열. 예: [1, 3, 5]';
comment on column public.cancer_quiz_leads.answers is
  '전체 응답 원본. 예: {"q1":"O","q2":"X",...,"q6":"전혀 모른다","q7":"...","q8":"O"}';
comment on column public.cancer_quiz_leads.q6_coverage is
  '6번 응답 — 현재 내 보험의 암 진단비 인지 수준';
comment on column public.cancer_quiz_leads.q7_worry is
  '7번 응답 — 암에 걸렸을 때 돈 문제로 가장 걱정되는 것';
comment on column public.cancer_quiz_leads.q8_premium_burden is
  '8번 응답 O/X — 고치고 싶지만 보험료가 많아 추가 가입이 힘들다 (O=그렇다, X=아니다)';

create index if not exists cancer_quiz_leads_created_at_idx
  on public.cancer_quiz_leads (created_at desc);
create index if not exists cancer_quiz_leads_status_idx
  on public.cancer_quiz_leads (status);

-- ----------------------------------------------------------------------------
-- 2. 권한
-- ----------------------------------------------------------------------------
revoke all on table public.cancer_quiz_leads from public, anon, authenticated;

-- 공개 퀴즈(anon): 신청서 11개 컬럼에만 INSERT. id/created_at/status 는 기본값 사용.
grant insert (name, phone, preferred_time, score, wrong_questions, answers,
              q6_coverage, q7_worry, q8_premium_burden, privacy_agreed, source)
  on table public.cancer_quiz_leads to anon;

-- 로그인 사용자: RLS 정책이 관리자(RM/BM)만 허용
grant select, update, delete on table public.cancer_quiz_leads to authenticated;

grant all on table public.cancer_quiz_leads to service_role;

-- ----------------------------------------------------------------------------
-- 3. RLS
-- ----------------------------------------------------------------------------
alter table public.cancer_quiz_leads enable row level security;

drop policy if exists cancer_quiz_leads_anon_insert on public.cancer_quiz_leads;
drop policy if exists cancer_quiz_leads_admin_select on public.cancer_quiz_leads;
drop policy if exists cancer_quiz_leads_admin_update on public.cancer_quiz_leads;
drop policy if exists cancer_quiz_leads_admin_delete on public.cancer_quiz_leads;

-- 공개 퀴즈: 새 신청서 INSERT 만 (상태는 항상 'new', 개인정보 동의 true)
create policy cancer_quiz_leads_anon_insert on public.cancer_quiz_leads
  for insert to anon
  with check (status = 'new' and privacy_agreed = true);

-- 관리자(RM/BM)만 조회·변경·삭제
create policy cancer_quiz_leads_admin_select on public.cancer_quiz_leads
  for select to authenticated
  using (public.is_admin());

create policy cancer_quiz_leads_admin_update on public.cancer_quiz_leads
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy cancer_quiz_leads_admin_delete on public.cancer_quiz_leads
  for delete to authenticated
  using (public.is_admin());

notify pgrst, 'reload schema';
