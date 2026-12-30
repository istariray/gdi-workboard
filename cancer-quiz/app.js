/* ==========================================================================
   내 암보험 점검 퀴즈 · app.js  (한국인 암보험 DB 퀴즈 · 8문제)
   --------------------------------------------------------------------------
   [설정 CONFIG] — 아래 값만 바꾸면 됩니다.
     SUPABASE_URL / SUPABASE_ANON_KEY : Supabase 프로젝트 주소와 공개(anon) 키
     TABLE  : 상담예약 신청서가 저장되는 Supabase 테이블 (public.cancer_quiz_leads)
     SOURCE : 유입 경로 구분값 (DB의 source 컬럼에 저장)
   모든 신청서는 Supabase 테이블로만 저장됩니다.
   ========================================================================== */
const CONFIG = {
  SUPABASE_URL: "https://pzlusrshdhiqtosgebqs.supabase.co",
  SUPABASE_ANON_KEY:
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB6bHVzcnNoZGhpcXRvc2dlYnFzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4Mzg3NjUsImV4cCI6MjExMzQxNDc2NX0.9YooLMZk9DtKB0-C-uHc3gsD3AkzQoEUN07FN9_KTUk",
  TABLE: "cancer_quiz_leads",
  SOURCE: "cancer_quiz"
};

/* --------------------------------------------------------------------------
   1부 · 팩트 체크 5문제 (O/X · 즉시 해설)
     answer : 정답 ('O' | 'X')
     explain: 클릭 직후 보여 주는 해설
     point  : 결과 화면 '틀린 문항 핵심 요약' 한 줄
   -------------------------------------------------------------------------- */
const PART1 = [
  {
    no: 1,
    q: "암에 걸리면 나라에서 95%를 다 줘서(산정특례), 요즘 비싼 신약도 싸게 맞을 수 있다?",
    answer: "X",
    explain:
      "건강보험 <b>급여 기준 안</b>에서만 본인부담 5%입니다. 키트루다 비급여(연 약 7,300만 원)나 엔허투 HER2 저발현(연 약 1억 원) 같은 비급여 신약은 <b>전액 본인 부담</b>입니다.",
    point:
      "산정특례 5%는 급여 기준 안에서만. 비급여 신약(키트루다 연 약 7,300만 원, 엔허투 저발현 연 약 1억 원)은 전액 본인 부담입니다."
  },
  {
    no: 2,
    q: "세브란스 중입자치료(약 5,000만~8,000만 원)는 실손보험만 있으면 거의 다 나온다?",
    answer: "X",
    explain:
      "중입자치료는 전액 비급여 <b>통원 치료</b>라서 4·5세대 실손 비급여 특약은 <b>회당 20만 원 한도</b>만 보장됩니다.",
    point:
      "중입자치료는 전액 비급여 통원 치료 — 실손 비급여 특약은 회당 20만 원 한도만 보장됩니다."
  },
  {
    no: 3,
    q: "요새 암 환자들은 일본으로 치료받으러 많이 간다는데, 일본에서 받은 광면역치료도 국내 실손보험이 된다?",
    answer: "X",
    explain:
      "국내 2~5세대 실손보험은 <b>해외 의료기관 면책</b>이라 일본 치료비·체류비는 보장이 안 됩니다(0원). (광면역치료는 아직 한국 미승인, 일본 1회 약 700만 엔 수준.)",
    point:
      "국내 2~5세대 실손은 해외 의료기관 면책 — 일본 치료비·체류비는 보장 0원입니다."
  },
  {
    no: 4,
    q: "일본 원정치료나 비급여 신약처럼 실손이 막히는 곳에도 ‘암 진단비’는 제약 없이 현금으로 쓸 수 있다?",
    answer: "O",
    explain:
      "암 진단비는 치료법·국가와 무관하게 확정 진단 시 <b>현금 일시금</b>으로 지급되어 신약·해외 치료비·생활비 어디든 자유롭게 쓸 수 있습니다.",
    point:
      "암 진단비는 확정 진단 시 현금 일시금 — 치료법·국가와 무관하게 신약·해외 치료비·생활비에 쓸 수 있습니다."
  },
  {
    no: 5,
    q: "요즘 암 치료는 예전처럼 2~3주씩 입원하니까 ‘암 입원일당’ 특약이 제일 든든하다?",
    answer: "X",
    explain:
      "요즘은 보통 <b>4일 내외 단기 입원·통원</b> 중심이라 입원일당 특약의 체감 효용이 크게 줄었습니다.",
    point:
      "요즘 암 치료는 4일 내외 단기 입원·통원 중심 — 입원일당 특약의 체감 효용이 크게 줄었습니다."
  }
];

/* --------------------------------------------------------------------------
   2부 · 마음 상태 파악 3문제 (정답 없음)
   -------------------------------------------------------------------------- */
const Q6 = {
  no: 6,
  key: "q6",
  label: "보유 진단비",
  q: "지금 내 보험에 ‘암 진단비’가 얼마쯤 들어 있는지 아시나요?",
  options: ["전혀 모른다", "3,000만 원 이하", "5,000만 원 이상", "실손만 있고 암보험 없음"]
};

const Q7 = {
  no: 7,
  key: "q7",
  label: "핵심 걱정",
  q: "만약 나나 가족이 암에 걸리면, 돈 문제로 제일 걱정되는 건?",
  options: ["비싼 신약·해외 치료비", "치료 중 생활비·소득 공백", "간병·통원 등 가족 부담", "재발·전이 걱정"]
};

const Q8 = {
  no: 8,
  key: "q8",
  label: "보험료 부담",
  q: "내 암보험을 고치고 싶지만, 지금도 보험료가 많은데 추가 가입을 하기가 힘들다.",
  options: ["O", "X"]
};

const TOTAL = 8;

/* --------------------------------------------------------------------------
   응답별 맞춤 코멘트 (6·7·8번)
   -------------------------------------------------------------------------- */
const COMMENTS = {
  q6: {
    "전혀 모른다":
      "내 보험에 암 진단비가 얼마나 들어 있는지 모르신다면, 먼저 증권 한 장으로 확인하는 것부터가 시작입니다. 지금 어떤 보장이 있는지 알아야 빈틈도 보입니다.",
    "3,000만 원 이하":
      "진단비가 3,000만 원 이하라면, 비급여 신약(연 수천만 원~1억 원)이나 해외 원정 치료 앞에서는 빠듯할 수 있습니다. 치료 기간의 생활비까지 생각하면 더 그렇습니다.",
    "5,000만 원 이상":
      "이미 5,000만 원 이상 준비되어 있다면, 새로 더하기보다 지금 보험의 쓰임 적은 특약을 정리해 같은 보험료 안에서 진단비를 다듬는 쪽이 효율적입니다.",
    "실손만 있고 암보험 없음":
      "실손보험만 있으면 비급여 신약·해외 치료에서 한도가 크게 막힙니다. 치료법과 상관없이 현금으로 받는 암 진단비가 먼저 필요합니다."
  },
  q7: {
    "비싼 신약·해외 치료비":
      "비싼 신약·해외 치료비가 가장 걱정되신다면, 치료법과 국가에 상관없이 현금으로 쓸 수 있는 암 진단비가 가장 직접적인 대비책입니다.",
    "치료 중 생활비·소득 공백":
      "치료 중 생활비·소득 공백이 걱정되신다면, 진료비와 별개로 생활비에 바로 쓸 수 있는 목돈이 중요합니다. 진단비는 그 용도에 맞는 보장입니다.",
    "간병·통원 등 가족 부담":
      "간병·통원·교통비는 진료비 바깥에서 나가는 돈이라 실손으로는 거의 해결되지 않습니다. 진단비를 넉넉히 받아 자유롭게 쓰는 편이 가족 부담을 줄입니다.",
    "재발·전이 걱정":
      "재발·전이가 걱정되신다면, ① 재발 시 진단비가 다시 지급되는 구조인지 ② 진단비 금액이 충분히 큰지 — 이 두 가지를 꼭 확인해 보세요."
  },
  q8: {
    O: "보험료 부담이 있으신 만큼, 새로 돈을 더 들이기보다 지금 보험의 쓰임 적은 특약(입원일당·방사선치료 등)을 정리해 같은 보험료 안에서 진단비를 키우는 방법부터 살펴보시길 권합니다.",
    X: "추가 가입이 힘들 정도는 아니라고 답하셨으니, 진단비를 키우고 비급여 주요치료비 1개를 곁들이는 하이브리드 구성을 함께 검토해 볼 수 있습니다."
  }
};

/* --------------------------------------------------------------------------
   점수 구간별 한 줄 (점수 = 정답 수 × 20)
   -------------------------------------------------------------------------- */
const SCORE_LINES = {
  100: "모든 팩트를 정확히 꿰고 계세요. 지금 아는 만큼 점검도 쉬워집니다.",
  80: "한 가지 빈틈만 채우면 충분합니다.",
  60: "절반 이상은 알고 계세요. 놓친 부분 하나가 꽤 중요합니다.",
  40: "놓친 부분이 꽤 중요합니다. 아래 핵심 요약을 먼저 봐 주세요.",
  20: "대부분 헷갈리셨네요. 아래 핵심 요약만 봐도 금방 정리됩니다.",
  0: "모두 헷갈리셨네요. 괜찮습니다 — 아래 핵심 요약만 보면 금방 정리됩니다."
};

/* ==========================================================================
   상태와 DOM
   ========================================================================== */
const state = {
  index: 0,        // 0~7 (Q1~Q8)
  locked: false,   // 1부에서 이미 답한 뒤 중복 클릭 방지
  correct: 0,
  answers: {},     // { q1:'O', ..., q5:'X', q6:'...', q7:'...', q8:'O' }
  preferredTime: "",
  score: 0,
  sending: false,
  saved: false
};

const $ = (id) => document.getElementById(id);
const screens = {
  start: $("screen-start"),
  quiz: $("screen-quiz"),
  bridge: $("screen-bridge"),
  result: $("screen-result")
};

const el = {
  startBtn: $("start-btn"),
  partLabel: $("part-label"),
  qCount: $("q-count"),
  progress: $("progress"),
  progressFill: $("progress-fill"),
  steps: $("steps"),
  qBadge: $("q-badge"),
  qPart: $("q-part"),
  qText: $("q-text"),
  qHint: $("q-hint"),
  choicesOx: $("choices-ox"),
  choicesList: $("choices-list"),
  oxButtons: Array.from(document.querySelectorAll("#choices-ox .choice")),
  feedback: $("feedback"),
  fbIcon: $("fb-icon"),
  fbTitle: $("fb-title"),
  fbAnswer: $("fb-answer"),
  fbText: $("fb-text"),
  nextBtn: $("next-btn"),
  bridgeCta: $("bridge-cta"),
  bridgeResultFirst: $("bridge-result-first"),
  scoreRing: $("score-ring"),
  resultScore: $("result-score"),
  resultSub: $("result-sub"),
  resultDots: $("result-dots"),
  wrongList: $("wrong-list"),
  perfectNote: $("perfect-note"),
  commentList: $("comment-list"),
  dir1: $("dir-1"),
  dir2: $("dir-2"),
  dirTag1: $("dir-tag-1"),
  dirTag2: $("dir-tag-2"),
  form: $("reserve-form"),
  name: $("f-name"),
  phone: $("f-phone"),
  consent: $("f-consent"),
  timeOpts: Array.from(document.querySelectorAll(".time-opt")),
  errName: $("err-name"),
  errPhone: $("err-phone"),
  errTime: $("err-time"),
  errConsent: $("err-consent"),
  formErr: $("form-err"),
  submitBtn: $("submit-btn"),
  successBox: $("success-box"),
  successSum: $("success-sum"),
  againBtn: $("again-btn")
};

function showScreen(name) {
  Object.keys(screens).forEach((k) => {
    screens[k].hidden = k !== name;
  });
  window.scrollTo(0, 0);
}

/* ==========================================================================
   퀴즈 진행
   ========================================================================== */
function renderSteps(current) {
  el.steps.innerHTML = "";
  for (let j = 0; j < TOTAL; j++) {
    const s = document.createElement("span");
    if (j < current) s.className = "done";
    else if (j === current) s.className = "now";
    el.steps.appendChild(s);
  }
}

function renderQuestion(i) {
  const isPart2 = i >= 5;
  el.partLabel.textContent = isPart2 ? "마음 점검" : "팩트 체크";
  el.partLabel.classList.toggle("is-part2", isPart2);
  el.qCount.textContent = (i + 1) + " / " + TOTAL;
  el.progress.setAttribute("aria-valuenow", String(i));
  el.progressFill.style.width = (i / TOTAL) * 100 + "%";
  renderSteps(i);

  el.qBadge.textContent = "Q" + (i + 1);
  el.qBadge.classList.toggle("is-part2", isPart2);
  el.qPart.textContent = isPart2 ? "마음 점검 · 정답 없음" : "팩트 체크";

  el.feedback.hidden = true;
  el.nextBtn.hidden = true;
  el.formErr.hidden = true;

  if (i < 5) {
    const q = PART1[i];
    el.qText.textContent = q.q;
    el.qHint.hidden = true;
    el.choicesList.hidden = true;
    el.choicesList.innerHTML = "";
    el.choicesOx.hidden = false;
    el.oxButtons.forEach((btn) => {
      btn.disabled = false;
      btn.className = "choice " + (btn.dataset.value === "O" ? "choice-o" : "choice-x");
      btn.setAttribute("aria-pressed", "false");
    });
  } else if (i === 5 || i === 6) {
    const q = i === 5 ? Q6 : Q7;
    el.qText.textContent = q.q;
    el.qHint.textContent = "정답은 없어요. 지금 생각에 가장 가까운 것을 골라주세요.";
    el.qHint.hidden = false;
    el.choicesOx.hidden = true;
    el.choicesList.hidden = false;
    el.choicesList.innerHTML = "";
    q.options.forEach((opt, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "opt";
      b.dataset.value = opt;
      b.innerHTML = '<span class="opt-num" aria-hidden="true">' + (idx + 1) + "</span><span>" + opt + "</span>";
      b.addEventListener("click", () => onPart2Pick(i, opt, b));
      el.choicesList.appendChild(b);
    });
  } else {
    el.qText.textContent = Q8.q;
    el.qHint.textContent = "정답은 없어요. 평소 생각과 가까운 쪽을 골라주세요.";
    el.qHint.hidden = false;
    el.choicesList.hidden = true;
    el.choicesList.innerHTML = "";
    el.choicesOx.hidden = false;
    el.oxButtons.forEach((btn) => {
      btn.disabled = false;
      btn.className = "choice " + (btn.dataset.value === "O" ? "choice-o" : "choice-x");
      btn.setAttribute("aria-pressed", "false");
    });
  }
  state.locked = false;
}

function onPart1Pick(value) {
  if (state.locked) return;
  const i = state.index;
  const q = PART1[i];
  state.locked = true;
  state.answers["q" + q.no] = value;
  const isRight = value === q.answer;
  if (isRight) state.correct += 1;

  el.oxButtons.forEach((btn) => {
    btn.disabled = true;
    btn.setAttribute("aria-pressed", btn.dataset.value === value ? "true" : "false");
    if (btn.dataset.value === q.answer) {
      btn.classList.add("is-correct");
    } else if (btn.dataset.value === value) {
      btn.classList.add("is-wrong");
      btn.classList.add("is-dim");
    } else {
      btn.classList.add("is-dim");
    }
  });

  el.feedback.hidden = false;
  el.feedback.classList.toggle("is-wrong", !isRight);
  el.fbIcon.textContent = isRight ? "✓" : "!";
  el.fbTitle.textContent = isRight ? "정답입니다!" : "아쉽게요, 정답은 " + q.answer;
  el.fbAnswer.textContent = "정답 " + q.answer;
  el.fbText.innerHTML = q.explain;

  el.progressFill.style.width = ((i + 1) / TOTAL) * 100 + "%";
  el.nextBtn.hidden = false;
  el.nextBtn.textContent = i === 4 ? "다음: 마음 점검 →" : "다음 문제 →";
}

function onPart2Pick(i, value, btn) {
  if (state.locked) return;
  state.locked = true;
  const q = i === 5 ? Q6 : Q7;
  state.answers[q.key] = value;
  btn.classList.add("is-chosen");
  btn.disabled = true;
  el.progressFill.style.width = ((i + 1) / TOTAL) * 100 + "%";
  window.setTimeout(() => {
    state.index = i + 1;
    renderQuestion(state.index);
  }, 180);
}

function onQ8Pick(value) {
  if (state.locked) return;
  state.locked = true;
  state.answers.q8 = value;
  const btn = el.oxButtons.find((b) => b.dataset.value === value);
  if (btn) {
    btn.classList.add("is-chosen");
    btn.setAttribute("aria-pressed", "true");
  }
  el.progressFill.style.width = "100%";
  window.setTimeout(() => {
    screens.quiz.hidden = true;
    screens.bridge.hidden = false;
    screens.bridge.scrollTop = 0;
  }, 180);
}

/* ==========================================================================
   결과 계산 + 렌더링
   ========================================================================== */
function computeScore() {
  let correct = 0;
  const wrong = [];
  PART1.forEach((q) => {
    if (state.answers["q" + q.no] === q.answer) correct += 1;
    else wrong.push(q);
  });
  state.correct = correct;
  state.score = correct * 20;
  return { correct, wrong };
}

function renderResult() {
  const { correct, wrong } = computeScore();
  const score = state.score;

  el.resultScore.textContent = String(score);
  el.scoreRing.style.setProperty("--pct", score * 3.6 + "deg");
  el.resultSub.textContent =
    "팩트 체크 5문제 중 " + correct + "문제 정답 — " + SCORE_LINES[score];

  // 문항별 점(정답/오답)
  el.resultDots.innerHTML = "";
  PART1.forEach((q) => {
    const li = document.createElement("li");
    const ok = state.answers["q" + q.no] === q.answer;
    li.className = ok ? "ok" : "ng";
    li.textContent = ok ? "✓" : "✕";
    li.setAttribute("aria-label", "Q" + q.no + " " + (ok ? "정답" : "오답"));
    el.resultDots.appendChild(li);
  });

  // 틀린 문항 핵심 요약
  el.wrongList.innerHTML = "";
  if (wrong.length === 0) {
    el.wrongList.hidden = true;
    el.perfectNote.hidden = false;
  } else {
    el.wrongList.hidden = false;
    el.perfectNote.hidden = true;
    wrong.forEach((q) => {
      const li = document.createElement("li");
      li.className = "wrong-item";
      li.innerHTML =
        '<div class="wrong-head">' +
        '<span class="wrong-q">Q' + q.no + "</span>" +
        '<span class="wrong-chosen">내 답 ' + state.answers["q" + q.no] + "</span>" +
        '<span class="wrong-correct">정답 ' + q.answer + "</span>" +
        "</div>" +
        '<p class="wrong-point">' + q.point + "</p>";
      el.wrongList.appendChild(li);
    });
  }

  // 6·7·8번 맞춤 코멘트
  const items = [
    { badge: "Q6", label: Q6.label, choice: state.answers.q6, text: COMMENTS.q6[state.answers.q6] },
    { badge: "Q7", label: Q7.label, choice: state.answers.q7, text: COMMENTS.q7[state.answers.q7] },
    { badge: "Q8", label: Q8.label, choice: state.answers.q8 === "O" ? "O · 그렇다" : "X · 아니다", text: COMMENTS.q8[state.answers.q8] }
  ];
  el.commentList.innerHTML = "";
  items.forEach((it) => {
    if (!it.text) return;
    const li = document.createElement("li");
    li.className = "comment-item";
    const head = document.createElement("div");
    head.className = "cm-head";
    const b = document.createElement("span");
    b.className = "cm-badge";
    b.textContent = it.badge;
    const lb = document.createElement("span");
    lb.className = "cm-label";
    lb.textContent = it.label;
    const ch = document.createElement("span");
    ch.className = "cm-choice";
    ch.textContent = it.choice || "";
    head.appendChild(b);
    head.appendChild(lb);
    head.appendChild(ch);
    const p = document.createElement("p");
    p.className = "cm-text";
    p.textContent = it.text;
    li.appendChild(head);
    li.appendChild(p);
    el.commentList.appendChild(li);
  });

  // 두 가지 방향 — 8번 응답에 따라 먼저 살펴볼 방향 표시
  const recFirst = state.answers.q8 === "O";
  el.dir1.classList.toggle("is-rec", recFirst);
  el.dir2.classList.toggle("is-rec", !recFirst);
  el.dirTag1.hidden = !recFirst;
  el.dirTag2.hidden = recFirst;

  // 폼 초기 상태
  el.form.hidden = false;
  el.successBox.hidden = true;
  el.formErr.hidden = true;
  el.submitBtn.disabled = false;
  el.submitBtn.textContent = "상담예약 신청하기";
  state.sending = false;
  state.saved = false;
}

function showResult(scrollToForm) {
  renderResult();
  showScreen("result");
  if (scrollToForm) {
    window.setTimeout(() => {
      const target = $("reserve");
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }
}

/* ==========================================================================
   상담예약 폼
   ========================================================================== */
function digitsOnly(v) {
  return (v || "").replace(/[^0-9]/g, "").slice(0, 11);
}

function formatPhone(d) {
  if (d.length <= 3) return d;
  if (d.length <= 7) return d.slice(0, 3) + "-" + d.slice(3);
  return d.slice(0, 3) + "-" + d.slice(3, 7) + "-" + d.slice(7);
}

function normalizePhone(d) {
  if (d.length === 10) return d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6);
  if (d.length === 11) return d.slice(0, 3) + "-" + d.slice(3, 7) + "-" + d.slice(7);
  return d;
}

function clearErrors() {
  el.errName.hidden = true;
  el.errPhone.hidden = true;
  el.errTime.hidden = true;
  el.errConsent.hidden = true;
  el.formErr.hidden = true;
  el.name.classList.remove("is-err");
  el.phone.classList.remove("is-err");
  el.consent.closest(".consent-box").classList.remove("is-err");
}

function setFieldError(errEl, message) {
  errEl.textContent = message;
  errEl.hidden = false;
}

function validateForm() {
  clearErrors();
  let firstBad = null;

  const name = el.name.value.trim();
  if (name.length < 1 || name.length > 40) {
    setFieldError(el.errName, "이름을 입력해 주세요.");
    el.name.classList.add("is-err");
    firstBad = firstBad || el.name;
  }
  const d = digitsOnly(el.phone.value);
  if (!/^01[016789][0-9]{7,8}$/.test(d) || (d.length !== 10 && d.length !== 11)) {
    setFieldError(el.errPhone, "휴대폰 번호를 정확히 입력해 주세요. (예: 010-1234-5678)");
    el.phone.classList.add("is-err");
    firstBad = firstBad || el.phone;
  }
  if (!state.preferredTime) {
    setFieldError(el.errTime, "연락 편한 시간을 선택해 주세요.");
    firstBad = firstBad || el.timeOpts[0];
  }
  if (!el.consent.checked) {
    setFieldError(el.errConsent, "개인정보 수집·이용에 동의해 주세요.");
    el.consent.closest(".consent-box").classList.add("is-err");
    firstBad = firstBad || el.consent;
  }
  if (firstBad) {
    firstBad.focus({ preventScroll: false });
    return false;
  }
  return true;
}

function buildPayload() {
  const d = digitsOnly(el.phone.value);
  const wrong = PART1.filter((q) => state.answers["q" + q.no] !== q.answer).map((q) => q.no);
  return {
    name: el.name.value.trim(),
    phone: normalizePhone(d),
    preferred_time: state.preferredTime,
    score: state.score,
    wrong_questions: wrong,
    answers: {
      q1: state.answers.q1,
      q2: state.answers.q2,
      q3: state.answers.q3,
      q4: state.answers.q4,
      q5: state.answers.q5,
      q6: state.answers.q6,
      q7: state.answers.q7,
      q8: state.answers.q8
    },
    q6_coverage: state.answers.q6,
    q7_worry: state.answers.q7,
    q8_premium_burden: state.answers.q8,
    privacy_agreed: true,
    source: CONFIG.SOURCE
  };
}

async function submitReservation(ev) {
  ev.preventDefault();
  if (state.sending || state.saved) return;
  if (!validateForm()) return;

  const payload = buildPayload();
  state.sending = true;
  el.submitBtn.disabled = true;
  el.submitBtn.textContent = "접수 중…";

  try {
    const res = await fetch(CONFIG.SUPABASE_URL + "/rest/v1/" + CONFIG.TABLE, {
      method: "POST",
      headers: {
        apikey: CONFIG.SUPABASE_ANON_KEY,
        Authorization: "Bearer " + CONFIG.SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
        Prefer: "return=minimal"
      },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      let detail = "";
      try {
        detail = await res.text();
      } catch (e) {
        detail = "";
      }
      throw new Error("HTTP " + res.status + " " + detail);
    }
    state.saved = true;
    state.sending = false;
    showSuccess(payload);
  } catch (err) {
    state.sending = false;
    el.submitBtn.disabled = false;
    el.submitBtn.textContent = "상담예약 신청하기";
    el.formErr.textContent = "접수에 실패했습니다. 잠시 후 다시 시도해 주세요.";
    el.formErr.hidden = false;
  }
}

function showSuccess(payload) {
  el.form.hidden = true;
  el.successBox.hidden = false;
  el.successSum.innerHTML =
    "<div><dt>이름</dt><dd>" + escapeHtml(payload.name) + "</dd></div>" +
    "<div><dt>휴대폰 번호</dt><dd>" + escapeHtml(payload.phone) + "</dd></div>" +
    "<div><dt>연락 편한 시간</dt><dd>" + escapeHtml(payload.preferred_time) + "</dd></div>" +
    "<div><dt>점검 점수</dt><dd>" + payload.score + "점 / 100점</dd></div>";
  window.setTimeout(() => {
    el.successBox.scrollIntoView({ behavior: "smooth", block: "center" });
  }, 60);
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ==========================================================================
   초기화 / 다시 하기
   ========================================================================== */
function resetAll() {
  state.index = 0;
  state.locked = false;
  state.correct = 0;
  state.answers = {};
  state.preferredTime = "";
  state.score = 0;
  state.sending = false;
  state.saved = false;

  el.form.reset();
  el.timeOpts.forEach((b) => b.setAttribute("aria-checked", "false"));
  clearErrors();
  el.form.hidden = false;
  el.successBox.hidden = true;
  el.submitBtn.disabled = false;
  el.submitBtn.textContent = "상담예약 신청하기";
  el.resultScore.textContent = "0";
  el.scoreRing.style.setProperty("--pct", "0deg");
  showScreen("start");
}

/* ==========================================================================
   이벤트 연결
   ========================================================================== */
el.startBtn.addEventListener("click", () => {
  resetAll();
  showScreen("quiz");
  renderQuestion(0);
});

el.oxButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    if (state.index < 5) onPart1Pick(btn.dataset.value);
    else if (state.index === 7) onQ8Pick(btn.dataset.value);
  });
});

el.nextBtn.addEventListener("click", () => {
  if (state.index >= 7) return;
  state.index += 1;
  renderQuestion(state.index);
});

el.bridgeCta.addEventListener("click", () => showResult(true));
el.bridgeResultFirst.addEventListener("click", () => showResult(false));

el.phone.addEventListener("input", () => {
  el.phone.value = formatPhone(digitsOnly(el.phone.value));
  el.phone.classList.remove("is-err");
  el.errPhone.hidden = true;
});

el.name.addEventListener("input", () => {
  el.name.classList.remove("is-err");
  el.errName.hidden = true;
});

el.timeOpts.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.preferredTime = btn.dataset.value;
    el.timeOpts.forEach((b) => b.setAttribute("aria-checked", b === btn ? "true" : "false"));
    el.errTime.hidden = true;
  });
});

el.consent.addEventListener("change", () => {
  if (el.consent.checked) {
    el.errConsent.hidden = true;
    el.consent.closest(".consent-box").classList.remove("is-err");
  }
});

el.form.addEventListener("submit", submitReservation);
el.againBtn.addEventListener("click", resetAll);

// 결과 화면에서 첫 카드로 스크롤 시 스티키 헤더가 없으므로 별도 오프셋 불필요
