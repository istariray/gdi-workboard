/* ============================================================
 * GDI Medical Interpreter — app.js (v2 · 마이크 끊김 수정 + Gemini 라이브 연결)
 * 한국어 ↔ 타갈로그어(Tagalog)·영어 양방향 현장 통역 도우미
 *
 * 동작:
 *  - 마이크: 브라우저 SpeechRecognition(interimResults=true, continuous=false)으로 실시간 자막 표시.
 *            interim 결과가 올 때마다 침묵 타이머(1.5초)를 리셋하고, 1.5초 동안 새 음성이 없으면
 *            인식된 문장으로 자동 종료해 번역합니다. 같은 마이크 버튼을 다시 누르면 인식된 문장이
 *            있을 때는 버리지 않고 즉시 번역, 없을 때만 취소합니다.
 *            인식 실패/미지원 시 가짜 데모 문장을 끼워 넣지 않고 솔직하게 안내합니다.
 *  - 번역: 서버(Supabase Edge Function gdi-translate)가 Gemini API를 대신 호출.
 *          브라우저에는 API 키가 전혀 없습니다(키는 서버 환경변수에만).
 *  - 내장 사전: 서버가 응답하지 않거나 데모 모드일 때 쓰는 보조 사전(자주 쓰는 말).
 *  - 음성 읽기: 타갈로그(tl)는 서버(Supabase Edge Function → Gemini TTS)에서 원어민 음성(WAV)을
 *              받아 재생하고 같은 문장은 메모리 캐시로 재요청 없이 재생합니다. 서버 실패 시에만
 *              브라우저 speechSynthesis로 폴백. 한국어(ko)는 폰 기본 음성(speechSynthesis) 사용.
 * ============================================================ */

/* ============================================================
 * 1) PROVIDER_CONFIG — 서버 프록시(Supabase Edge Function) 연결 설정
 * ------------------------------------------------------------
 * ⚠️ API 키는 절대 이 파일이나 브라우저(HTML/JS)에 넣지 말 것!
 *    Gemini 키는 Supabase Edge Function 의 환경변수(GEMINI_API_KEY)에만 둡니다.
 *    브라우저는 아래 functions URL 로만 요청합니다.
 *
 * - mode: 'live'  → 서버 번역 사용 (실패하면 내장 사전 → 그래도 없으면 솔직 안내)
 *         'demo'  → 서버 호출 없이 내장 사전만 사용
 * - endpoints.translate / summarize: 비워 두면 mode:'live' 일 때
 *   `${supabase.url}/functions/v1/gdi-translate` 를 사용합니다.
 * - accessCode: Edge Function 에 TEST_ACCESS_CODE 를 설정한 경우 같은 값을 넣으세요.
 * - supabase.anonKey: Edge Function 의 JWT 검증을 끄지(--no-verify-jwt 미사용) 않은 경우에만
 *   Supabase 공개 anon 키를 넣으세요(비밀 키 아님).
 * ============================================================ */
const SUPABASE_PROJECT_URL = 'https://pzlusrshdhiqtosgebqs.supabase.co';
const GDI_TRANSLATE_FUNCTION = 'gdi-translate';

const PROVIDER_CONFIG = {
  mode: 'live', // 'live' = 서버 번역 연결됨 | 'demo' = 내장 사전만
  provider: 'gemini-edge',
  supabase: {
    url: SUPABASE_PROJECT_URL,
    anonKey: null, // (선택) JWT 검증을 켠 경우에만 공개 anon 키
  },
  endpoints: {
    translate: 'https://pzlusrshdhiqtosgebqs.supabase.co/functions/v1/gdi-translate',
    summarize: 'https://pzlusrshdhiqtosgebqs.supabase.co/functions/v1/gdi-translate',
    tts: 'https://pzlusrshdhiqtosgebqs.supabase.co/functions/v1/gdi-translate',
  },
  accessCode: null, // (선택) Edge Function TEST_ACCESS_CODE 와 같은 값
  session: {
    maxMinutes: 20, // 사용 시간 제한(요금 폭탄 방지) — 화면 타이머는 다음 단계
  },
  speech: {
    useBrowserSpeechRecognition: true, // 브라우저 음성인식 사용 (미지원 시 안내만)
    ttsLang: { ko: 'ko-KR', tl: 'fil-PH', en: 'en-US' },
    // 서버 Gemini 원어민 TTS 사용 여부: tl=true(타갈로그 원어민 음성), ko=false(폰 기본 음성 — 속도·비용 절약)
    // ko를 true로 바꿔도 되고, 서버 실패 시에는 자동으로 폰 기본 음성으로 폴백합니다.
    serverTtsLang: { tl: true, ko: false },
  },
};

/* ============================================================
 * 2) 데모 데이터 — 모드별 필수 문구 · 마이크 시연 문장 · 요약 기본값
 *    문장 하나의 공통 형태:
 *    { from:'ko'|'tl', ko, tl, en, sum?:{cat:'symptom'|'check'|'next', ko, tl} }
 *    - ko/tl: 한국어 원문과 타갈로그어 번역
 *    - en: 타갈로그어에 붙는 쉬운 영어 (Tagalog가 보이는 곳마다 함께 표시)
 *    - sum: 통역 종료 3줄 요약 재료 (증상 · 확인 사항 · 다음 안내)
 * ============================================================ */
const MODES = {
  hospital: {
    label: '병원 진료',
    icon: '🏥',
    roles: { ko: '의사·직원', tl: '필리핀 환자' },
    inputPlaceholder: '직접 입력 (예: 머리가 아파요)',
    summaryLabels: {
      ko: { symptom: '증상', check: '확인 사항', next: '다음 안내' },
      tl: { symptom: 'Sintomas', check: 'Nabatid', next: 'Susunod' },
    },
    summaryDefaults: {
      symptom: { ko: '확인된 증상 없음 — 환자에게 어디가 아픈지 먼저 물어보세요.', tl: 'Wala pang naitalang sintomas — itanong muna sa pasyente kung saan masakit.' },
      check: { ko: '특이 확인 사항 없음 — 약 알레르기·임신 가능성·복용 중인 약을 확인하세요.', tl: 'Wala pang nakumpirmang detalye — itanong ang allergy sa gamot, pagbubuntis, at mga iniinom na gamot.' },
      next: { ko: '처방약은 하루 3번 식후 30분에 복용하고, 통증이 심하면 바로 오세요.', tl: 'Inumin ang gamot 3 beses sa isang araw pagkatapos kumain; bumalik agad kapag lumala ang sakit.' },
    },
    phrases: [
      { from: 'ko', ko: '언제부터 아팠나요?', tl: 'Kailan po nagsimula ang pananakit?', en: 'Since when has it hurt?', sum: { cat: 'check', ko: '증상 시작 시점을 확인했어요.', tl: 'Tinukoy kung kailan nagsimula ang sintomas.' } },
      { from: 'ko', ko: '약 알레르기 있나요?', tl: 'May allergy po ba kayo sa gamot?', en: 'Are you allergic to any medicine?', sum: { cat: 'check', ko: '약 알레르기 여부를 확인했어요.', tl: 'Tinanong ang allergy sa gamot.' } },
      { from: 'ko', ko: '임신 가능성이 있나요?', tl: 'Posible po ba na buntis kayo?', en: 'Is there any chance you are pregnant?', sum: { cat: 'check', ko: '임신 가능성 여부를 확인했어요.', tl: 'Tinanong kung posibleng buntis.' } },
      { from: 'ko', ko: '신분증(ARC)·보험증 보여 주세요', tl: 'Pakipakita po ang ARC at health insurance card ninyo.', en: 'Please show your ARC and insurance card.', sum: { cat: 'next', ko: '신분증(ARC)과 보험증을 제시받아요.', tl: 'Kailangang ipakita ang ARC at insurance card.' } },
      { from: 'ko', ko: '처방전 약 복용법을 설명해 주세요', tl: 'Paki-explain po ang tamang pag-inom ng gamot sa reseta.', en: 'Please explain how to take the prescribed medicine.', sum: { cat: 'next', ko: '처방약 복용법을 설명 받아요.', tl: 'Ipapaliwanag ang tamang pag-inom ng gamot sa reseta.' } },
      { from: 'ko', ko: '하루 3번 식후 30분에 드세요', tl: 'Inumin po ito 3 beses sa isang araw, 30 minuto pagkatapos kumain.', en: 'Take this 3 times a day, 30 minutes after meals.', sum: { cat: 'next', ko: '약은 하루 3번 식후 30분에 복용해요.', tl: 'Inumin ang gamot 3 beses sa isang araw, 30 minuto pagkatapos kumain.' } },
      { from: 'ko', ko: '통증이 심하면 바로 오세요', tl: 'Bumalik po agad kayo kapag lumala ang sakit.', en: 'Come back right away if the pain gets worse.', sum: { cat: 'next', ko: '통증이 심해지면 바로 병원에 오도록 안내했어요.', tl: 'Bumalik agad sa ospital kapag lumala ang sakit.' } },
      { from: 'ko', ko: '어디가 어떻게 아프신가요?', tl: 'Saan po kayo masakit at paano ang pakiramdam ninyo?', en: 'Where does it hurt, and how does it feel?', sum: null },
      { from: 'tl', ko: '머리가 아프고 어지러워요.', tl: 'Masakit po ang ulo ko at nahihilo ako.', en: 'I have a headache and I feel dizzy.', sum: { cat: 'symptom', ko: '머리가 아프고 어지러워요.', tl: 'Masakit ang ulo at nahihilo.' } },
      { from: 'tl', ko: '진료비가 얼마이고 언제 다시 와야 하나요?', tl: 'Magkano po ang bayad at kailan po ako babalik?', en: 'How much is the fee, and when should I come back?', sum: { cat: 'check', ko: '진료비와 재방문 일정을 물어봤어요.', tl: 'Tinanong ang bayad at kung kailan babalik.' } },
    ],
  },

  bank: {
    label: '은행·대출',
    icon: '🏦',
    roles: { ko: '은행·상담사', tl: '필리핀 고객' },
    inputPlaceholder: '직접 입력 (예: 대출 신청하고 싶어요)',
    summaryLabels: {
      ko: { symptom: '요청 사항', check: '확인 사항', next: '다음 안내' },
      tl: { symptom: 'Kahilingan', check: 'Nabatid', next: 'Susunod' },
    },
    summaryDefaults: {
      symptom: { ko: '대출 관련 요청 사항 없음 — 고객의 요청을 먼저 들어 보세요.', tl: 'Wala pang kahilingan — pakinggan muna ang customer.' },
      check: { ko: '확인 사항 없음 — 신분증(ARC)과 재직·소득 서류를 확인하세요.', tl: 'Wala pang nakumpirma — tingnan ang ARC at proof of income.' },
      next: { ko: '월급 통장 내역과 재직증명서를 준비해 오시면 심사를 진행해요.', tl: 'Ihanda ang payroll transaction history at certificate of employment para sa evaluation.' },
    },
    phrases: [
      { from: 'tl', ko: '대출 신청하고 싶어요.', tl: 'Gusto ko po sanang mag-apply ng loan.', en: 'I would like to apply for a loan.', sum: { cat: 'symptom', ko: '대출 신청을 원해요.', tl: 'Gusto ng customer na mag-apply ng loan.' } },
      { from: 'ko', ko: '신분증(ARC)과 통장 사본 보여 주세요.', tl: 'Pakipakita po ang ARC at kopya ng bankbook.', en: 'Please show your ARC and a copy of your bankbook.', sum: { cat: 'check', ko: '신분증(ARC)과 통장 사본을 확인했어요.', tl: 'Tiningnan ang ARC at kopya ng bankbook.' } },
      { from: 'tl', ko: '이자가 얼마고 월 상환액은 얼마예요?', tl: 'Magkano po ang interest at magkano ang monthly?', en: 'How much is the interest and the monthly payment?', sum: { cat: 'check', ko: '이자와 월 상환액을 물어봤어요.', tl: 'Tinanong ang interest at monthly payment.' } },
      { from: 'ko', ko: '월급 통장 내역이 필요합니다.', tl: 'Kailangan po namin ang transaction history ng payroll account ninyo.', en: 'We need your payroll account transaction history.', sum: { cat: 'next', ko: '월급 통장 내역을 제출받아요.', tl: 'Kailangang isumite ang payroll transaction history.' } },
    ],
  },

  insurance: {
    label: '보험 상담',
    icon: '🛡️',
    roles: { ko: '보험 설계사', tl: '필리핀 고객' },
    inputPlaceholder: '직접 입력 (예: 보험이 뭐가 좋아요?)',
    summaryLabels: {
      ko: { symptom: '문의 사항', check: '확인 사항', next: '다음 안내' },
      tl: { symptom: 'Tanong', check: 'Nabatid', next: 'Susunod' },
    },
    summaryDefaults: {
      symptom: { ko: '보험 문의 사항 없음 — 고객이 궁금한 점을 먼저 물어보세요.', tl: 'Wala pang tanong — itanong muna sa customer ang kanyang gustong malaman.' },
      check: { ko: '확인 사항 없음 — 기존 보험과 보장 범위를 확인하세요.', tl: 'Wala pang nakumpirma — tingnan ang existing insurance at coverage.' },
      next: { ko: '청구 서류(영수증·진단서)를 준비해 오시면 접수를 도와드려요.', tl: 'Ihanda ang resibo at medical certificate para sa claim.' },
    },
    phrases: [
      { from: 'ko', ko: '가입되어 있는 보험이 있나요?', tl: 'May existing insurance po ba kayo?', en: 'Do you have any existing insurance?', sum: { cat: 'check', ko: '기존 가입 보험 여부를 확인했어요.', tl: 'Tinanong ang existing insurance.' } },
      { from: 'tl', ko: '저한테 어떤 보험이 싸고 좋아요?', tl: 'Anong insurance po ang mura at maganda para sa akin?', en: 'Which insurance is affordable and good for me?', sum: { cat: 'symptom', ko: '본인에게 맞는 보험을 문의해요.', tl: 'Nagtatanong ng insurance na bagay sa kanya.' } },
      { from: 'ko', ko: '보험금 청구에는 영수증과 진단서가 필요합니다.', tl: 'Kailangan po ng resibo at medical certificate para sa insurance claim.', en: 'You need receipts and a medical certificate to file a claim.', sum: { cat: 'check', ko: '보험금 청구 서류를 안내했어요.', tl: 'Ipinaliwanag ang mga kailangan sa claim.' } },
      { from: 'tl', ko: '보험금 청구는 어떻게 해요?', tl: 'Paano po ba mag-claim ng insurance?', en: 'How do I file an insurance claim?', sum: { cat: 'next', ko: '보험금 청구 방법을 물어봤어요.', tl: 'Tinanong kung paano mag-claim.' } },
    ],
  },

  free: {
    label: '자유 대화',
    icon: '💬',
    roles: { ko: '한국어 화자', tl: 'Tagalog 화자' },
    inputPlaceholder: '직접 입력 (한국어 또는 Tagalog)',
    summaryLabels: {
      ko: { symptom: '대화 내용', check: '확인 사항', next: '다음 안내' },
      tl: { symptom: 'Usapan', check: 'Nabatid', next: 'Susunod' },
    },
    summaryDefaults: {
      symptom: { ko: '아직 나눈 대화가 없어요 — 자유롭게 말씀해 보세요.', tl: 'Wala pang usapan — magsimula lang po kayong magsalita.' },
      check: { ko: '특이 확인 사항 없음.', tl: 'Wala pang nakumpirmang detalye.' },
      next: { ko: '필요하면 언제든 다시 통역을 켜 주세요.', tl: 'Buksan lang po ulit ang interpreter kung kailangan.' },
    },
    phrases: [
      { from: 'ko', ko: '안녕하세요, 천천히 말씀해 주세요.', tl: 'Kumusta po, dahan-dahan lang po kayong magsalita.', en: 'Hello, please speak slowly.', sum: null },
      { from: 'tl', ko: '죄송하지만 다시 한 번 말씀해 주세요.', tl: 'Paumanhin po, pwede pong ulitin?', en: 'Sorry, could you say that again?', sum: null },
      { from: 'ko', ko: '제가 다시 쉽게 말씀드릴게요.', tl: 'Uulitin ko po nang mas madali.', en: 'I will say it again more simply.', sum: null },
      { from: 'tl', ko: '도와주셔서 감사합니다.', tl: 'Salamat po sa tulong ninyo.', en: 'Thank you for your help.', sum: null },
    ],
  },
};

/* 첫 화면에 기본으로 보여주는 병원 진료 샘플 대화 2쌍 (4말풍선) */
const SAMPLE_CONVERSATION = [
  { from: 'ko', ko: '어디가 어떻게 아프신가요?', tl: 'Saan po kayo masakit at paano ang pakiramdam ninyo?', en: 'Where does it hurt, and how does it feel?', sum: null },
  { from: 'tl', ko: '어제 밤부터 배가 아프고 열이 나요.', tl: 'Masakit po ang tiyan ko at nilalagnat ako kagabi pa.', en: 'My stomach hurts and I have had a fever since last night.', sum: { cat: 'symptom', ko: '어제 밤부터 배가 아프고 열이 나요.', tl: 'Masakit ang tiyan at may lagnat simula kagabi.' } },
  { from: 'ko', ko: '언제부터 아팠나요? 약 알레르기 있나요?', tl: 'Kailan po nagsimula ang sakit? May allergy po ba kayo sa gamot?', en: 'Since when has it hurt? Are you allergic to any medicine?', sum: null },
  { from: 'tl', ko: '어제 밤 10시쯤부터요. 약 알레르기는 없어요.', tl: 'Kagabi po mga 10 p.m. Wala po akong allergy.', en: 'Since about 10 p.m. last night. I have no allergies.', sum: { cat: 'check', ko: '어제 밤 10시쯤부터 시작됐고, 약 알레르기는 없어요.', tl: 'Nagsimula mga 10 p.m. kagabi; walang allergy sa gamot.' } },
];

/* 직접 입력용 간단 데모 사전 (상황별 문구 외에 자주 치는 짧은 문장) */
const LOOKUP_EXTRA = [
  { ko: '머리가 아파요', tl: 'Masakit po ang ulo ko.', en: 'I have a headache.', aliases: ['my head hurts', 'headache', '머리 아파요'] },
  { ko: '배가 아파요', tl: 'Masakit po ang tiyan ko.', en: 'I have a stomachache.', aliases: ['my stomach hurts', 'stomachache', '배 아파요'] },
  { ko: '열이 나요', tl: 'Nilalagnat po ako.', en: 'I have a fever.', aliases: ['i have a fever', 'may fever'] },
  { ko: '기침이 나요', tl: 'Inuubo po ako.', en: 'I have a cough.', aliases: ['i have a cough'] },
  { ko: '약을 주세요', tl: 'Bigyan po ninyo ako ng gamot.', en: 'Please give me medicine.' },
  { ko: '화장실이 어디예요?', tl: 'Saan po ang CR?', en: 'Where is the restroom?', aliases: ['where is the restroom', 'cr'] },
  { ko: '병원비가 얼마예요?', tl: 'Magkano po ang bayad sa ospital?', en: 'How much is the hospital bill?' },
  { ko: '어디가 아파요?', tl: 'Saan po kayo masakit?', en: 'Where does it hurt?', aliases: ['where does it hurt'] },
  { ko: '얼마나 아파요?', tl: 'Gaano po kasakit?', en: 'How painful is it?' },
  { ko: '언제부터 아팠어요?', tl: 'Kailan po nagsimula?', en: 'Since when?' },
  { ko: '이거 얼마예요?', tl: 'Magkano po ito?', en: 'How much is this?' },
  { ko: '감사합니다', tl: 'Salamat po.', en: 'Thank you.', aliases: ['thank you', 'thanks', 'salamat'] },
  { ko: '안녕하세요', tl: 'Kumusta po.', en: 'Hello.', aliases: ['hello', 'hi', '안녕', '하이'] },
  { ko: '죄송합니다', tl: 'Pasensya na po.', en: 'I am sorry.', aliases: ['sorry'] },
  { ko: '괜찮아요', tl: 'Okay lang po.', en: 'It is okay.', aliases: ['it is okay', 'okay lang'] },
];

/* ============================================================
 * 3) 상태 & DOM
 * ============================================================ */
const $ = (sel) => document.querySelector(sel);

const els = {
  statusBadge: $('#statusBadge'),
  summaryTopBtn: $('#summaryTopBtn'),
  modeChips: $('#modeChips'),
  flipCard: $('#flipCard'),
  flipLang: $('#flipLang'),
  flipBtn: $('#flipBtn'),
  flipBtnLabel: $('#flipBtnLabel'),
  flipMain: $('#flipMain'),
  flipSub: $('#flipSub'),
  chat: $('#chat'),
  liveCaption: $('#liveCaption'),
  liveCaptionTag: $('#liveCaptionTag'),
  liveCaptionText: $('#liveCaptionText'),
  phrasesBtn: $('#phrasesBtn'),
  phraseCount: $('#phraseCount'),
  inputForm: $('#inputForm'),
  textInput: $('#textInput'),
  sendBtn: $('#sendBtn'),
  micKo: $('#micKo'),
  micTl: $('#micTl'),
  phrasesBackdrop: $('#phrasesBackdrop'),
  phrasesSheet: $('#phrasesSheet'),
  phrasesModeLabel: $('#phrasesModeLabel'),
  phrasesClose: $('#phrasesClose'),
  phraseList: $('#phraseList'),
  summaryBackdrop: $('#summaryBackdrop'),
  summaryModal: $('#summaryModal'),
  summaryMeta: $('#summaryMeta'),
  summaryClose: $('#summaryClose'),
  summaryKoList: $('#summaryKoList'),
  summaryTlList: $('#summaryTlList'),
  copySummaryBtn: $('#copySummaryBtn'),
  resetBtn: $('#resetBtn'),
  toast: $('#toast'),
};

const state = {
  mode: 'hospital',
  messages: [],
  seq: 0,
  latest: null,
  flipped: false,
  listening: null, // { lang, done, recog, interim, restart, fatal }
  summaryLines: [],
};

/* ============================================================
 * 4) 유틸리티
 * ============================================================ */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function pad2(n) { return String(n).padStart(2, '0'); }
function fmtTime(d) { return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
function fmtDateTime(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${fmtTime(d)}`; }

let toastTimer = null;
function toast(msg, ms) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms || 2300);
}

async function copyText(text, okMsg) {
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch (e) { ok = false; }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      ok = document.execCommand('copy');
      ta.remove();
    } catch (e) { ok = false; }
  }
  if (ok) toast(okMsg || '복사했어요');
  else toast('복사가 안 됐어요 — 길게 눌러 직접 복사해 주세요');
  return ok;
}

/* ============================================================
 * 5) 음성 읽기
 *    - 타갈로그(tl): 서버 Gemini TTS(원어민 보이스 WAV) → 메모리 캐시(같은 문장은 재요청·비용 0)
 *    - 한국어(ko): 폰 기본 speechSynthesis (자연스럽고 빠름·비용 0)
 *    - 서버 TTS 실패/미지원 시에만 기존 speechSynthesis 로 폴백
 * ============================================================ */
const synth = (typeof window !== 'undefined' && 'speechSynthesis' in window) ? window.speechSynthesis : null;
let ttsWarnedAt = 0;

const TTS_TIMEOUT_MS = 30000;
const TTS_CACHE_MAX = 80;
const ttsCache = new Map();     // key `${lang}\u0000${text}` → { url, mimeType, bytes, model, voice }
const ttsPending = new Map();   // key → Promise (같은 문장 동시 요청 합치기)
let currentAudio = null;
let speakSeq = 0;
let ttsFallbackWarnedAt = 0;
const SPEAK_BTN_IDLE = '🔊 다시 듣기';

function ttsEndpoint() {
  const ep = PROVIDER_CONFIG.endpoints && PROVIDER_CONFIG.endpoints.tts;
  if (ep) return ep;
  if (PROVIDER_CONFIG.mode === 'live') {
    return `${PROVIDER_CONFIG.supabase.url}/functions/v1/${GDI_TRANSLATE_FUNCTION}`;
  }
  return null;
}

function ttsEnabledFor(lang) {
  if (lang !== 'tl' && lang !== 'ko') return false;
  if (!isLiveConnected() || !ttsEndpoint()) return false;
  const map = (PROVIDER_CONFIG.speech && PROVIDER_CONFIG.speech.serverTtsLang) || {};
  if (Object.prototype.hasOwnProperty.call(map, lang)) return !!map[lang];
  return lang === 'tl';
}

function ttsCacheKey(text, lang) {
  return `${lang}\u0000${text}`;
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function requestTts(text, lang) {
  const key = ttsCacheKey(text, lang);
  if (ttsCache.has(key)) return ttsCache.get(key);
  if (ttsPending.has(key)) return ttsPending.get(key);
  const p = (async () => {
    const data = await postEdge(ttsEndpoint(), { action: 'tts', text, lang }, TTS_TIMEOUT_MS);
    const b64 = data && (data.audioBase64 || data.audio_base64);
    if (!b64) throw new Error('음성 데이터가 비어 있어요');
    const bytes = base64ToBytes(b64);
    const mimeType = (data && data.mimeType) || 'audio/wav';
    const blob = new Blob([bytes], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const item = { url, mimeType, bytes: bytes.length, model: (data && data.model) || null, voice: (data && data.voice) || null };
    if (ttsCache.size >= TTS_CACHE_MAX) {
      const firstKey = ttsCache.keys().next().value;
      const old = ttsCache.get(firstKey);
      ttsCache.delete(firstKey);
      if (old && old.url) { try { URL.revokeObjectURL(old.url); } catch (_e) {} }
    }
    ttsCache.set(key, item);
    return item;
  })();
  ttsPending.set(key, p);
  try {
    return await p;
  } finally {
    ttsPending.delete(key);
  }
}

function setSpeakButtonBusy(btn, busy) {
  if (!btn) return;
  if (busy) {
    btn.textContent = '⏳ 생성 중…';
    btn.classList.add('is-loading');
    btn.setAttribute('aria-busy', 'true');
  } else {
    btn.textContent = SPEAK_BTN_IDLE;
    btn.classList.remove('is-loading');
    btn.removeAttribute('aria-busy');
  }
}

function stopCurrentSpeech() {
  if (currentAudio) {
    try { currentAudio.pause(); } catch (_e) {}
    currentAudio = null;
  }
  if (synth) { try { synth.cancel(); } catch (_e) {} }
  document.querySelectorAll('.bubble-btn.is-loading').forEach((b) => setSpeakButtonBusy(b, false));
}

function playAudioUrl(url) {
  return new Promise((resolve, reject) => {
    let audio;
    try {
      audio = new Audio(url);
    } catch (e) { reject(e); return; }
    audio.preload = 'auto';
    currentAudio = audio;
    let settled = false;
    const done = (ok, err) => {
      if (settled) return;
      settled = true;
      if (currentAudio === audio) currentAudio = null;
      if (ok) resolve(true); else reject(err || new Error('오디오 재생 실패'));
    };
    audio.onended = () => done(true);
    audio.onerror = () => done(false, new Error('오디오 재생 오류'));
    try {
      const pr = audio.play();
      if (pr && typeof pr.catch === 'function') {
        pr.catch((e) => done(false, e));
      }
    } catch (e) {
      done(false, e);
    }
  });
}

function speak(text, lang, opts) {
  if (!text) return;
  const o = opts || {};
  const want = lang === 'ko' ? 'ko' : 'tl';
  const seq = ++speakSeq;
  stopCurrentSpeech();

  // 타갈로그(또는 설정을 켠 언어): 서버 Gemini 원어민 TTS
  if (ttsEnabledFor(want)) {
    const key = ttsCacheKey(text, want);
    const cached = ttsCache.get(key);
    if (cached) {
      // 캐시 적중: 네트워크 요청·비용 없이 즉시 재생
      playAudioUrl(cached.url).catch(() => {
        if (seq === speakSeq) speakBrowser(text, want);
      });
      return;
    }
    setSpeakButtonBusy(o.button, true);
    requestTts(text, want)
      .then((item) => {
        if (seq !== speakSeq) return;
        setSpeakButtonBusy(o.button, false);
        return playAudioUrl(item.url).catch(() => {
          if (seq === speakSeq) speakBrowser(text, want);
        });
      })
      .catch((err) => {
        if (seq !== speakSeq) return;
        setSpeakButtonBusy(o.button, false);
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[TTS] 서버 음성 실패 → 브라우저 음성 폴백:', (err && err.message) || err);
        }
        const now = Date.now();
        if (now - ttsFallbackWarnedAt > 8000) {
          ttsFallbackWarnedAt = now;
          toast('원어민 음성을 불러오지 못해 기기 기본 음성으로 읽어요', 2200);
        }
        speakBrowser(text, want);
      });
    return;
  }

  speakBrowser(text, want);
}

// 기존 브라우저 음성 읽기 (한국어 기본 · 타갈로그 서버 실패 시 폴백)
function speakBrowser(text, lang) {
  if (!text) return;
  const Utter = window.SpeechSynthesisUtterance;
  if (!synth || typeof Utter !== 'function') {
    toast('이 브라우저는 음성 읽기를 지원하지 않아요 — 글씨로 확인해 주세요');
    return;
  }
  try {
    synth.cancel();
    const u = new Utter(text);
    const want = lang === 'ko' ? 'ko' : 'tl';
    u.lang = lang === 'ko' ? PROVIDER_CONFIG.speech.ttsLang.ko : PROVIDER_CONFIG.speech.ttsLang.tl;
    u.rate = lang === 'ko' ? 0.95 : 0.88;
    u.pitch = 1;
    u.onerror = (ev) => {
      const err = ev && ev.error;
      if (err === 'interrupted' || err === 'canceled') return; // 새 문장으로 바꿔 읽을 때는 정상
      const now = Date.now();
      if (now - ttsWarnedAt > 4000) {
        ttsWarnedAt = now;
        toast('이 기기에서는 음성 읽기를 쓸 수 없어요 — 글씨로 확인해 주세요');
      }
    };
    const voices = synth.getVoices ? synth.getVoices() : [];
    if (voices && voices.length) {
      let v = null;
      if (want === 'ko') {
        v = voices.find((x) => (x.lang || '').toLowerCase().startsWith('ko'));
      } else {
        v = voices.find((x) => /^(fil|tl)/i.test(x.lang || ''));
        if (!v) v = voices.find((x) => /^en-(ph|us|gb)/i.test(x.lang || ''));
        if (!v) v = voices.find((x) => /^en/i.test(x.lang || ''));
      }
      if (v) { u.voice = v; u.lang = v.lang; }
    }
    synth.speak(u);
  } catch (e) {
    toast('음성 읽기를 시작하지 못했어요');
  }
}

/* ============================================================
 * 6) 번역 사전 (데모) — 정확 일치 → 별칭 → 앞부분 일치 → 유사도
 * ============================================================ */
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[.,!?¿¡'"“”‘’~…·()\[\]\-–—:;]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function bigrams(s) {
  const t = norm(s).replace(/\s/g, '');
  const out = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}
function dice(a, b) {
  if (!a.length || !b.length) return 0;
  const map = new Map();
  for (const g of a) map.set(g, (map.get(g) || 0) + 1);
  let hit = 0;
  for (const g of b) {
    const c = map.get(g) || 0;
    if (c > 0) { hit++; map.set(g, c - 1); }
  }
  return (2 * hit) / (a.length + b.length);
}

let DICTIONARY = null;
function getDictionary() {
  if (DICTIONARY) return DICTIONARY;
  const list = [];
  // 자주 치는 짧은 문장을 먼저(짧은 입력이 이쪽으로 매칭되게)
  for (const e of LOOKUP_EXTRA) list.push(e);
  for (const e of SAMPLE_CONVERSATION) list.push(e);
  for (const m of Object.values(MODES)) {
    for (const p of m.phrases) list.push(p);
  }
  DICTIONARY = list;
  return list;
}

function lookupEntry(text, fromLang) {
  const n = norm(text);
  if (!n) return null;
  const dict = getDictionary();
  // 1) 원문 정확 일치
  for (const e of dict) if (norm(e[fromLang]) === n) return e;
  // 2) 별칭(짧은 말·영어 표현)
  for (const e of dict) {
    if (e.aliases && e.aliases.some((a) => norm(a) === n)) return e;
  }
  if (fromLang === 'tl') {
    for (const e of dict) if (e.en && norm(e.en) === n) return e;
  }
  // 3) 앞부분 일치 (예: '안녕' → '안녕하세요')
  if (n.length >= 2) {
    let best = null, bestLen = Infinity;
    for (const e of dict) {
      const src = norm(e[fromLang]);
      if (src.startsWith(n) && src.length < bestLen) { best = e; bestLen = src.length; }
    }
    if (best) return best;
  }
  // 4) 두 글자 묶음 유사도
  const bgN = bigrams(n);
  let best = null, bestScore = 0;
  for (const e of dict) {
    const score = dice(bgN, bigrams(e[fromLang]));
    if (score > bestScore) { bestScore = score; best = e; }
  }
  if (best && bestScore >= 0.45) return best;
  return null;
}

/* ============================================================
 * 7) 서버 번역 연결 (Supabase Edge Function gdi-translate → Gemini)
 *    - 번역/요약 요청은 서버 함수로만 보냅니다. 브라우저에 API 키 없음.
 *    - mode:'demo' 이거나 서버 호출 실패 시 내장 사전 → 없으면 솔직 안내
 * ============================================================ */
const MAX_TEXT_LEN = 500;
const LIVE_TIMEOUT_MS = 20000;

function translateEndpoint() {
  const ep = PROVIDER_CONFIG.endpoints && PROVIDER_CONFIG.endpoints.translate;
  if (ep) return ep;
  if (PROVIDER_CONFIG.mode === 'live') {
    return `${PROVIDER_CONFIG.supabase.url}/functions/v1/${GDI_TRANSLATE_FUNCTION}`;
  }
  return null;
}
function summarizeEndpoint() {
  const ep = PROVIDER_CONFIG.endpoints && PROVIDER_CONFIG.endpoints.summarize;
  if (ep) return ep;
  if (PROVIDER_CONFIG.mode === 'live') {
    return `${PROVIDER_CONFIG.supabase.url}/functions/v1/${GDI_TRANSLATE_FUNCTION}`;
  }
  return null;
}
function isLiveConnected() {
  return PROVIDER_CONFIG.mode === 'live' && !!translateEndpoint();
}

function edgeHeaders() {
  const h = { 'Content-Type': 'application/json' };
  if (PROVIDER_CONFIG.accessCode) h['x-access-code'] = String(PROVIDER_CONFIG.accessCode);
  const anon = PROVIDER_CONFIG.supabase && PROVIDER_CONFIG.supabase.anonKey;
  if (anon) { h['apikey'] = anon; h['Authorization'] = 'Bearer ' + anon; }
  return h;
}

async function postEdge(url, payload, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || LIVE_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: edgeHeaders(), body: JSON.stringify(payload), signal: ctrl.signal });
  } catch (e) {
    clearTimeout(timer);
    if (e && e.name === 'AbortError') throw new Error('응답 시간 초과');
    throw new Error('서버에 연결하지 못했어요');
  }
  clearTimeout(timer);
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok || !data || data.ok === false) {
    const msg = (data && data.error) || `서버 오류 (HTTP ${res.status})`;
    const err = new Error(msg);
    err.code = data && data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

async function requestTranslate(text, from, to) {
  return postEdge(translateEndpoint(), { action: 'translate', text, from, to }, LIVE_TIMEOUT_MS);
}

async function requestSummarize(modeId, messages) {
  const mode = MODES[modeId];
  return postEdge(summarizeEndpoint(), {
    action: 'summarize',
    mode: modeId,
    labels: {
      ko: [mode.summaryLabels.ko.symptom, mode.summaryLabels.ko.check, mode.summaryLabels.ko.next],
      tl: [mode.summaryLabels.tl.symptom, mode.summaryLabels.tl.check, mode.summaryLabels.tl.next],
    },
    messages: messages.filter((m) => !m.noMatch).map((m) => ({ side: m.side, original: m.original, translation: m.translation })),
  }, 25000);
}

/* ---------- 실시간 자막 배너 (듣는 중 인식 중인 문장 / 서버 번역 중) ---------- */
function showLiveCaption(lang, text, opts) {
  const o = opts || {};
  if (!els.liveCaption) return;
  els.liveCaption.hidden = false;
  els.liveCaption.classList.toggle('lang-ko', lang === 'ko');
  els.liveCaption.classList.toggle('lang-tl', lang !== 'ko');
  els.liveCaption.classList.toggle('is-busy', !!o.busy);
  els.liveCaption.dataset.state = o.busy ? 'busy' : 'listening';
  const label = lang === 'ko' ? '한국어' : 'Tagalog·EN';
  els.liveCaptionTag.innerHTML = `<span class="live-dot" aria-hidden="true"></span>${o.busy ? '⏳ 번역 중…' : `🎙 듣는 중 · ${label}`}`;
  setLiveCaptionText(text, o.placeholder);
}
function setLiveCaptionText(text, placeholder) {
  if (!els.liveCaptionText) return;
  const t = String(text || '').trim();
  els.liveCaptionText.textContent = t || (placeholder || '말씀하세요…');
  els.liveCaptionText.classList.toggle('is-placeholder', !t);
}
function hideLiveCaption() {
  if (!els.liveCaption) return;
  els.liveCaption.hidden = true;
  els.liveCaption.dataset.state = '';
  els.liveCaption.classList.remove('lang-ko', 'lang-tl', 'is-busy');
}

function applyProviderBadge() {
  if (!els.statusBadge) return;
  const live = isLiveConnected();
  els.statusBadge.classList.toggle('is-live', live);
  els.statusBadge.innerHTML = `<span class="dot" aria-hidden="true"></span>${live ? '실시간 번역 · Gemini 연결됨' : '데모 모드 · API 연결 대기'}`;
}

/* 인식·입력된 문장 하나를 번역해 말풍선으로 추가 (서버 → 내장 사전 → 솔직 안내) */
async function processUtterance(fromLang, rawText, origin) {
  const text = String(rawText || '').trim();
  if (!text) return;
  const mode = MODES[state.mode];
  const toLang = fromLang === 'ko' ? 'tl' : 'ko';
  const url = translateEndpoint();

  if (url) {
    if (text.length > MAX_TEXT_LEN) {
      addUnmatchedMessage(fromLang, text, origin, 'too_long');
      return;
    }
    showLiveCaption(fromLang, text, { busy: true });
    try {
      const data = await requestTranslate(text, fromLang, toLang);
      hideLiveCaption();
      const translation = data[toLang] || data.tl || data.ko || '';
      const msg = {
        id: ++state.seq,
        side: fromLang,
        role: mode.roles[fromLang],
        original: text,
        translation: translation || '(빈 응답)',
        en: data.en || null,
        trLang: toLang,
        time: new Date(),
        sum: null,
        origin: origin || 'input',
        noMatch: false,
        live: true,
      };
      pushMessage(msg);
      return;
    } catch (err) {
      hideLiveCaption();
      // 서버 실패 시: 내장 사전에 있으면 사전 번역, 없으면 솔직하게 오류 안내
      const entry = lookupEntry(text, fromLang);
      if (entry) {
        addEntryMessage(entry, fromLang, origin);
        toast('번역 서버 응답이 없어 내장 사전으로 표시했어요', 2600);
      } else {
        addUnmatchedMessage(fromLang, text, origin, 'live_error', err && err.message);
      }
      return;
    }
  }

  // 데모 모드(서버 미연결): 내장 사전 매칭 → 없으면 솔직 안내
  const entry = lookupEntry(text, fromLang);
  if (entry) addEntryMessage(entry, fromLang, origin);
  else addUnmatchedMessage(fromLang, text, origin, 'demo');
}

// 예전 이름 호환(다른 코드·검수에서 참조)
const InterpreterProvider = {
  isLive: isLiveConnected,
  translate: async ({ text, from, to }) => {
    if (!translateEndpoint()) return null;
    return requestTranslate(text, from, to);
  },
  summarize: async (messages) => {
    if (!summarizeEndpoint()) return null;
    return requestSummarize(state.mode, messages);
  },
};

/* ============================================================
 * 8) 대화 메시지 · 말풍선 렌더
 * ============================================================ */
function renderBubble(msg, animate) {
  const el = document.createElement('article');
  el.className = 'bubble ' + (msg.side === 'ko' ? 'bubble-ko' : 'bubble-tl');
  el.dataset.id = msg.id;
  if (animate) el.classList.add('is-new');
  const srcName = msg.side === 'ko' ? '한국어' : 'Tagalog';
  const trName = msg.trLang === 'ko' ? '한국어' : 'Tagalog';
  const enUnderOriginal = msg.side === 'tl' && msg.en;
  const enUnderTrans = msg.side === 'ko' && msg.en;
  el.innerHTML = `
    <header class="bubble-head">
      <span class="speaker-chip">${esc(srcName)} · ${esc(msg.role)}</span>
      <time class="bubble-time">${fmtTime(msg.time)}</time>
    </header>
    <p class="bubble-original" lang="${msg.side}">${esc(msg.original)}</p>
    ${enUnderOriginal ? `<p class="bubble-en" lang="en">EN · ${esc(msg.en)}</p>` : ''}
    <div class="bubble-trans">
      <span class="trans-label">${esc(msg.noticeLabel || (msg.noMatch ? '안내' : trName + ' 번역'))}</span>
      <p class="bubble-translation${msg.noMatch ? ' is-notice' : ''}" lang="${msg.noMatch ? 'ko' : msg.trLang}">${esc(msg.translation)}</p>
      ${enUnderTrans ? `<p class="bubble-en" lang="en">EN · ${esc(msg.en)}</p>` : ''}
    </div>
    <footer class="bubble-actions">
      <button type="button" class="bubble-btn" data-action="speak">🔊 다시 듣기</button>
      <button type="button" class="bubble-btn" data-action="copy">📋 복사</button>
    </footer>`;
  els.chat.appendChild(el);
  return el;
}

function scrollChatToBottom() {
  // 레이아웃 반영 뒤 스크롤
  requestAnimationFrame(() => {
    els.chat.scrollTop = els.chat.scrollHeight;
  });
}

function pushMessage(msg, opts) {
  const o = opts || {};
  state.messages.push(msg);
  const bubbleEl = renderBubble(msg, true);
  if (!o.keepScroll) scrollChatToBottom();
  if (!msg.noMatch) setLatest(msg); // 안내 전용 말풍선은 반전 카드를 바꾸지 않음
  if (o.speak !== false) {
    const speakBtn = bubbleEl.querySelector('[data-action="speak"]');
    speak(msg.translation, msg.trLang, { button: speakBtn });
  }
}

function addEntryMessage(entry, fromLang, origin) {
  const mode = MODES[state.mode];
  const toLang = fromLang === 'ko' ? 'tl' : 'ko';
  const msg = {
    id: ++state.seq,
    side: fromLang,
    role: mode.roles[fromLang],
    original: entry[fromLang],
    translation: entry[toLang],
    en: entry.en || null,
    trLang: toLang,
    time: new Date(),
    sum: entry.sum || null,
    origin: origin || 'phrase',
    noMatch: false,
  };
  pushMessage(msg);
}

function addUnmatchedMessage(fromLang, text, origin, reason, detail) {
  const mode = MODES[state.mode];
  const toLang = fromLang === 'ko' ? 'tl' : 'ko';
  const label = origin === 'mic' ? '인식된 문장' : '입력한 문장';
  let notice;
  if (reason === 'too_long') {
    notice = `${label}: ${String(text).slice(0, 60)}… (${String(text).length}자)\n한 번에 ${MAX_TEXT_LEN}자까지만 번역할 수 있어요. 나눠서 말씀해 주세요.`;
  } else if (reason === 'live_error') {
    notice = `${label}: ${text}\n번역 서버 호출에 실패했어요${detail ? ` (${detail})` : ''}. 잠시 뒤 다시 시도해 주세요.`;
  } else {
    notice = `${label}: ${text}\n아직 번역 서버(Gemini API) 연결 전이라 자유 번역은 대기 중이에요.`;
  }
  const msg = {
    id: ++state.seq,
    side: fromLang,
    role: mode.roles[fromLang],
    original: text,
    translation: notice,
    en: null,
    trLang: toLang,
    time: new Date(),
    sum: null,
    origin: origin || 'input',
    noMatch: true,
    noticeLabel: origin === 'mic' ? '인식 결과' : '입력 결과',
  };
  pushMessage(msg, { speak: false });
  if (reason === 'demo') toast('아직 번역 서버 연결 전이에요 — 인식된 문장만 보여 드렸어요', 2600);
}

/* ============================================================
 * 9) 최근 번역(반전 카드)
 * ============================================================ */
function setFlipped(flipped) {
  state.flipped = !!flipped;
  els.flipCard.classList.toggle('flipped', state.flipped);
  els.flipBtn.setAttribute('aria-pressed', String(state.flipped));
  els.flipBtnLabel.textContent = state.flipped ? '되돌리기' : '180° 반전';
}

function setLatest(msg) {
  state.latest = msg || null;
  setFlipped(false);
  if (!msg) {
    els.flipCard.classList.add('is-empty');
    els.flipCard.dataset.target = '';
    els.flipLang.textContent = '—';
    els.flipMain.textContent = '아직 번역한 내용이 없어요';
    els.flipMain.setAttribute('lang', 'ko');
    els.flipSub.textContent = '아래 마이크를 누르거나 ⚡ 자주 쓰는 말을 눌러 보세요';
    return;
  }
  els.flipCard.classList.remove('is-empty');
  els.flipCard.dataset.target = msg.trLang;
  els.flipLang.textContent = msg.trLang === 'tl' ? 'Tagalog · EN' : '한국어';
  els.flipMain.textContent = msg.translation;
  els.flipMain.setAttribute('lang', msg.trLang);
  els.flipSub.textContent = '원문 · ' + msg.original;
}

function toggleFlip() {
  if (!state.latest) { toast('아직 뒤집어 보여줄 번역이 없어요'); return; }
  setFlipped(!state.flipped);
  toast(state.flipped ? '↻ 180° 반전 — 맞은편에서 바로 읽을 수 있어요' : '원래 방향으로 돌렸어요');
}

/* ============================================================
 * 10) 상황 모드 · 자주 쓰는 말 시트
 * ============================================================ */
function setMode(id, opts) {
  const o = opts || {};
  if (!MODES[id]) return;
  state.mode = id;
  const mode = MODES[id];
  els.modeChips.querySelectorAll('.mode-chip').forEach((chip) => {
    const on = chip.dataset.mode === id;
    chip.classList.toggle('active', on);
    chip.setAttribute('aria-pressed', String(on));
  });
  els.phraseCount.textContent = String(mode.phrases.length);
  els.phrasesModeLabel.textContent = `${mode.icon} ${mode.label}`;
  els.textInput.placeholder = mode.inputPlaceholder;
  renderPhraseList();
  if (state.listening) cancelListening();
  if (!o.silent) toast(`${mode.icon} ${mode.label} 모드 · 자주 쓰는 말 ${mode.phrases.length}개 준비됨`);
}

function renderPhraseList() {
  const mode = MODES[state.mode];
  els.phraseList.innerHTML = '';
  mode.phrases.forEach((ph) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `phrase-item from-${ph.from}`;
    const srcText = ph[ph.from];
    const trText = ph[ph.from === 'ko' ? 'tl' : 'ko'];
    const dir = ph.from === 'ko' ? '한국어 → Tagalog' : 'Tagalog → 한국어';
    btn.innerHTML = `
      <span class="phrase-body">
        <span class="phrase-dir">${dir}</span>
        <span class="phrase-main" lang="${ph.from}">${esc(srcText)}</span>
        <span class="phrase-sub" lang="${ph.from === 'ko' ? 'tl' : 'ko'}">${esc(trText)}</span>
      </span>
      <span class="phrase-go" aria-hidden="true">🔊</span>`;
    btn.addEventListener('click', () => {
      closePhrases();
      addEntryMessage(ph, ph.from, 'phrase');
    });
    els.phraseList.appendChild(btn);
  });
}

function openPhrases() {
  els.phrasesModeLabel.textContent = `${MODES[state.mode].icon} ${MODES[state.mode].label}`;
  els.phrasesBackdrop.hidden = false;
  els.phrasesSheet.hidden = false;
}
function closePhrases() {
  els.phrasesBackdrop.hidden = true;
  els.phrasesSheet.hidden = true;
}

/* ============================================================
 * 11) 마이크 — SpeechRecognition 실시간 자막 + 침묵 자동 완료
 *     · interimResults = true → 말하는 동안 인식 중인 문장을 자막 배너에 표시
 *     · continuous = false → Android Chrome + fil-PH 에서도 발화 끝을 안정적으로 감지
 *     · 침묵 감지 타이머(1500ms): interim 이 들어올 때마다 리셋되고, 1.5초 동안
 *       새 음성이 없으면 그때까지 인식된 문장(L.interim)으로 자동 종료 → 번역 요청
 *     · 듣는 중 같은 버튼을 다시 누르면: 인식된 문장이 있으면 버리지 않고 즉시 번역,
 *       빈 상태일 때만 취소
 *     · 인식 실패/미지원 시 가짜 데모 문장을 넣지 않고 솔직하게 안내
 * ============================================================ */
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
const MIC_SILENCE_MS = 1500;     // 마지막 interim 이후 이만큼 조용하면 자동 완료
const MIC_MAX_EMPTY_ENDS = 2;    // 말 없이 onend 된 횟수가 이 값에 도달하면 종료
const micEls = {
  ko: { btn: els.micKo, strong: els.micKo.querySelector('.mic-text strong'), small: els.micKo.querySelector('.mic-text small') },
  tl: { btn: els.micTl, strong: els.micTl.querySelector('.mic-text strong'), small: els.micTl.querySelector('.mic-text small') },
};
const MIC_TEXT = {
  ko: { main: '한국어 말하기', sub: '→ Tagalog·EN' },
  tl: { main: 'Tagalog·EN 말하기', sub: '→ 한국어' },
};

function setMicListening(lang, on) {
  const m = micEls[lang];
  if (!m) return;
  m.btn.classList.toggle('listening', on);
  m.btn.setAttribute('aria-pressed', String(on));
  if (on) {
    m.strong.textContent = '듣는 중...';
    m.small.textContent = '말 끝내면 누르기';
  } else {
    m.strong.textContent = MIC_TEXT[lang].main;
    m.small.textContent = MIC_TEXT[lang].sub;
  }
}

function clearSilenceTimer(L) {
  if (!L) return;
  if (L.silenceTimer) {
    clearTimeout(L.silenceTimer);
    L.silenceTimer = null;
  }
}

function cancelListening() {
  const L = state.listening;
  if (!L || L.done) { hideLiveCaption(); return; }
  L.done = true;
  clearSilenceTimer(L);
  state.listening = null;
  try { if (L.recog && L.recog.abort) L.recog.abort(); } catch (e) { /* noop */ }
  setMicListening(L.lang, false);
  hideLiveCaption();
}

function startListening(lang) {
  // 듣는 중에 같은 버튼을 다시 누르면:
  //   인식된 문장(L.interim)이 있으면 버리지 않고 그 문장으로 즉시 번역,
  //   빈 상태일 때만 취소. 다른 버튼이면 기존 듣기를 접고 새로 시작.
  if (state.listening) {
    const L = state.listening;
    if (L.lang === lang) {
      const heard = String(L.interim || '').trim();
      if (heard && typeof L.finish === 'function') {
        L.finish(heard);
        return;
      }
      cancelListening();
      toast('듣기를 취소했어요');
      return;
    }
    cancelListening();
  }

  // 브라우저 음성인식 미지원 → 가짜 문장 대신 솔직 안내
  if (!SpeechRec || !PROVIDER_CONFIG.speech.useBrowserSpeechRecognition) {
    toast('이 브라우저는 음성인식을 지원하지 않아요 — Chrome에서 열거나 직접 입력·⚡ 자주 쓰는 말을 이용해 주세요', 3600);
    return;
  }

  const L = { lang, done: false, recog: null, interim: '', restart: 0, fatal: false, silenceTimer: null, finish: null };
  state.listening = L;
  setMicListening(lang, true);
  showLiveCaption(lang, '', { placeholder: '말씀하세요…' });

  const finish = (text) => {
    if (L.done) return;
    L.done = true;
    clearSilenceTimer(L);
    try { if (L.recog && L.recog.abort) L.recog.abort(); } catch (e) { /* noop */ }
    if (state.listening === L) state.listening = null;
    setMicListening(lang, false);
    hideLiveCaption();
    const clean = String(text || '').trim();
    // 실제로 인식된 문장이 있을 때만 번역 요청 (가짜 데모 문장 없음)
    if (clean) processUtterance(lang, clean, 'mic');
  };
  L.finish = finish;

  // 침묵 감지: interim 이 들어올 때마다 호출되어 타이머를 처음부터 다시 셈.
  // 1.5초 동안 새 음성이 없으면 지금까지 인식된 문장으로 자동 종료 → 번역.
  const armSilenceTimer = () => {
    clearSilenceTimer(L);
    L.silenceTimer = setTimeout(() => {
      L.silenceTimer = null;
      if (L.done) return;
      const heard = String(L.interim || '').trim();
      if (heard) finish(heard);
    }, MIC_SILENCE_MS);
  };

  const startRec = () => {
    let rec;
    try {
      rec = new SpeechRec();
    } catch (e) {
      finish('');
      toast('음성인식을 시작하지 못했어요 — 다시 눌러 주세요', 2800);
      return;
    }
    rec.lang = lang === 'ko' ? 'ko-KR' : 'fil-PH';
    rec.interimResults = true; // 실시간 자막
    rec.continuous = false;    // Android Chrome + fil-PH 에서 발화 끝 감지가 훨씬 안정적 (자동 재시작 안 함)
    rec.maxAlternatives = 1;

    rec.onresult = (e) => {
      if (L.done) return;
      let interim = '';
      let finalText = '';
      try {
        const startIdx = typeof e.resultIndex === 'number' ? e.resultIndex : 0;
        const results = e.results || [];
        for (let i = startIdx; i < results.length; i++) {
          const r = results[i];
          const t = r && r[0] && r[0].transcript ? r[0].transcript : '';
          if (!t) continue;
          if (r.isFinal) finalText += t + ' ';
          else interim += t + ' ';
        }
      } catch (err) { /* 무시 */ }
      if (finalText.trim()) {
        // 확정 결과는 그 구간의 전체 문장을 담고 있으므로 interim 을 덧붙이지 않음
        finish(finalText.trim());
        return;
      }
      if (interim.trim()) {
        L.interim = interim.trim();
        L.restart = 0; // 말이 들린 세션이므로 빈 종료 횟수 초기화
        setLiveCaptionText(L.interim);
        armSilenceTimer(); // 말이 이어지는 동안 계속 연장
      }
    };

    rec.onerror = (ev) => {
      if (L.done) return;
      const err = (ev && ev.error) || 'unknown';
      if (err === 'aborted') return;
      if (err === 'no-speech') {
        L.fatal = true;
        if (L.interim) { finish(L.interim); }
        else { finish(''); toast('소리가 들리지 않았어요 — 다시 눌러 말씀해 주세요', 2600); }
        return;
      }
      if (err === 'not-allowed' || err === 'service-not-allowed') {
        L.fatal = true;
        finish('');
        toast('마이크 권한이 필요해요 — 주소창의 자물쇠에서 마이크를 허용해 주세요', 4200);
        return;
      }
      if (err === 'audio-capture') {
        L.fatal = true;
        finish('');
        toast('마이크를 찾지 못했어요 — 기기 마이크를 확인해 주세요', 3200);
        return;
      }
      if (err === 'network') {
        L.fatal = true;
        finish('');
        toast('음성인식 서버에 연결하지 못했어요 — 인터넷 연결을 확인하고 다시 눌러 주세요', 3600);
        return;
      }
      L.fatal = true;
      finish('');
      toast(`음성인식 오류(${err}) — 다시 눌러 말씀해 주세요`, 3000);
    };

    rec.onend = () => {
      if (L.done || L.recog !== rec) return;
      if (L.fatal) { finish(''); return; }
      // 인식된 문장이 있으면 그대로 마무리 (실제 인식된 문장만 사용)
      if (L.interim) { finish(L.interim); return; }
      // 아직 말이 없으면 자동 재시작하되, 말 없이 MIC_MAX_EMPTY_ENDS 회(2회) 끝나면 깔끔하게 종료
      if (L.restart + 1 >= MIC_MAX_EMPTY_ENDS) {
        finish('');
        toast('소리가 들리지 않아 듣기를 멈췄어요 — 다시 눌러 말씀해 주세요', 2600);
        return;
      }
      L.restart += 1;
      setTimeout(() => { if (!L.done && state.listening === L) startRec(); }, 300);
    };

    try {
      rec.start();
      L.recog = rec;
    } catch (e) {
      if (L.restart < 2) {
        L.restart += 1;
        setTimeout(() => { if (!L.done && state.listening === L) startRec(); }, 350);
      } else {
        finish('');
        toast('음성인식을 시작하지 못했어요 — 다시 눌러 주세요', 2800);
      }
    }
  };

  startRec();
}

/* ============================================================
 * 12) 3줄 요약 카드 (증상 · 확인 사항 · 다음 안내 / 한국어 + Tagalog)
 * ============================================================ */
function joinUnique(list) {
  const seen = new Set();
  const out = [];
  for (const s of list) {
    const k = norm(s);
    if (!seen.has(k)) { seen.add(k); out.push(s); }
  }
  return out.slice(-3).join(' · ');
}

function buildSummary() {
  const mode = MODES[state.mode];
  const cats = ['symptom', 'check', 'next'];
  const collected = { symptom: [], check: [], next: [] };
  for (const m of state.messages) {
    if (m.sum && collected[m.sum.cat]) collected[m.sum.cat].push(m.sum);
  }
  return cats.map((cat) => {
    const items = collected[cat];
    const ko = items.length ? joinUnique(items.map((i) => i.ko)) : mode.summaryDefaults[cat].ko;
    const tl = items.length ? joinUnique(items.map((i) => i.tl)) : mode.summaryDefaults[cat].tl;
    return {
      cat,
      labelKo: mode.summaryLabels.ko[cat],
      labelTl: mode.summaryLabels.tl[cat],
      ko,
      tl,
    };
  });
}

function renderSummary(lines) {
  const itemHtml = (i, label, text, lang) => `
    <li>
      <span class="sum-num" aria-hidden="true">${i + 1}</span>
      <div>
        <span class="sum-item-label">${esc(label)}</span>
        <p class="sum-item-text" lang="${lang}">${esc(text)}</p>
      </div>
    </li>`;
  els.summaryKoList.innerHTML = lines.map((l, i) => itemHtml(i, l.labelKo, l.ko, 'ko')).join('');
  els.summaryTlList.innerHTML = lines.map((l, i) => itemHtml(i, l.labelTl, l.tl, 'tl')).join('');
}

function summaryToText(lines) {
  const mode = MODES[state.mode];
  const ko = lines.map((l, i) => `${i + 1}. ${l.labelKo}: ${l.ko}`).join('\n');
  const tl = lines.map((l, i) => `${i + 1}. ${l.labelTl}: ${l.tl}`).join('\n');
  return `[GDI 메디컬 통역 · 3줄 요약]\n${fmtDateTime(new Date())} · ${mode.label} · 대화 ${state.messages.length}개\n\n🇰🇷 한국어\n${ko}\n\n🇵🇭 Tagalog\n${tl}`;
}

function splitSummaryLines(text, fallback) {
  const arr = String(text || '').split(/\r?\n/).map((s) => s.replace(/^\s*(?:\d+[.)]|[-•])\s*/, '').trim()).filter(Boolean);
  const out = [];
  for (let i = 0; i < 3; i++) out.push(arr[i] || fallback[i] || '');
  return out;
}

async function openSummary() {
  const mode = MODES[state.mode];
  const lines = buildSummary();
  state.summaryLines = lines;
  renderSummary(lines);
  els.summaryMeta.textContent = `${fmtDateTime(new Date())} · ${mode.icon} ${mode.label} · 대화 ${state.messages.length}개`;
  els.summaryBackdrop.hidden = false;
  els.summaryModal.hidden = false;
  closePhrases();
  // 라이브 서버가 있으면 Gemini 3줄 요약으로 덮어씁니다(실패하면 위 로컬 요약 유지).
  const url = summarizeEndpoint();
  const hasTalk = state.messages.some((m) => !m.noMatch);
  if (!url || !hasTalk) return;
  try {
    const data = await requestSummarize(state.mode, state.messages);
    const aiLines = lines.map((l, i) => {
      const ko = splitSummaryLines(data.ko, lines.map((x) => x.ko))[i];
      const tl = splitSummaryLines(data.tl, lines.map((x) => x.tl))[i];
      return Object.assign({}, l, { ko, tl });
    });
    state.summaryLines = aiLines;
    renderSummary(aiLines);
    els.summaryMeta.textContent = `${fmtDateTime(new Date())} · ${mode.icon} ${mode.label} · 대화 ${state.messages.length}개 · ✨ Gemini 3줄 요약`;
  } catch (e) {
    toast('AI 요약을 불러오지 못해 대화 기준으로 정리했어요', 2600);
  }
}
function closeSummary() {
  els.summaryBackdrop.hidden = true;
  els.summaryModal.hidden = true;
}

/* ============================================================
 * 13) 대화 초기화 · 첫 화면
 * ============================================================ */
function renderEmptyChat() {
  els.chat.innerHTML = `
    <div class="chat-empty">
      <div class="chat-empty-icon" aria-hidden="true">🎤</div>
      <p><strong>아직 대화가 없어요.</strong><br>
      아래 <b>한국어 말하기</b> / <b>Tagalog·EN 말하기</b> 버튼을 누르거나<br>
      <b>⚡ 자주 쓰는 말</b>을 눌러 시작해 보세요.</p>
    </div>`;
}

function resetConversation() {
  cancelListening();
  stopCurrentSpeech();
  state.messages = [];
  state.seq = 0;
  els.chat.innerHTML = '';
  renderEmptyChat();
  setLatest(null);
  closeSummary();
  toast('대화를 모두 지웠어요 — 처음부터 다시 시작해요');
}

function loadSampleConversation() {
  const mode = MODES.hospital;
  const base = Date.now();
  SAMPLE_CONVERSATION.forEach((s, i) => {
    const toLang = s.from === 'ko' ? 'tl' : 'ko';
    const msg = {
      id: ++state.seq,
      side: s.from,
      role: mode.roles[s.from],
      original: s[s.from],
      translation: s[toLang],
      en: s.en || null,
      trLang: toLang,
      time: new Date(base - (SAMPLE_CONVERSATION.length - i) * 70000),
      sum: s.sum || null,
      origin: 'sample',
      noMatch: false,
    };
    state.messages.push(msg);
    renderBubble(msg, false);
  });
  setLatest(state.messages[state.messages.length - 1]);
}

/* ============================================================
 * 14) 이벤트 연결
 * ============================================================ */
function bindEvents() {
  // 모드 칩
  els.modeChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.mode-chip');
    if (!chip) return;
    if (chip.dataset.mode === state.mode) return;
    setMode(chip.dataset.mode);
  });

  // 반전 버튼
  els.flipBtn.addEventListener('click', toggleFlip);

  // 말풍선 버튼(다시 듣기 / 복사) — 이벤트 위임
  els.chat.addEventListener('click', (e) => {
    const btn = e.target.closest('.bubble-btn');
    if (!btn) return;
    const bubble = btn.closest('.bubble');
    if (!bubble) return;
    const id = Number(bubble.dataset.id);
    const msg = state.messages.find((m) => m.id === id);
    if (!msg) return;
    if (btn.dataset.action === 'speak') {
      if (msg.noMatch) speak(msg.original, msg.side, { button: btn });
      else speak(msg.translation, msg.trLang, { button: btn });
    } else if (btn.dataset.action === 'copy') {
      const text = msg.noMatch ? msg.original : `${msg.original}\n→ ${msg.translation}`;
      copyText(text, '번역을 복사했어요');
    }
  });

  // 자주 쓰는 말 시트
  els.phrasesBtn.addEventListener('click', openPhrases);
  els.phrasesClose.addEventListener('click', closePhrases);
  els.phrasesBackdrop.addEventListener('click', closePhrases);

  // 3줄 요약 모달
  els.summaryTopBtn.addEventListener('click', openSummary);
  els.summaryClose.addEventListener('click', closeSummary);
  els.summaryBackdrop.addEventListener('click', closeSummary);
  els.copySummaryBtn.addEventListener('click', () => {
    if (!state.summaryLines.length) state.summaryLines = buildSummary();
    copyText(summaryToText(state.summaryLines), '3줄 요약을 복사했어요');
  });
  els.resetBtn.addEventListener('click', resetConversation);

  // 직접 입력
  els.inputForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.textInput.value.trim();
    if (!text) {
      els.textInput.classList.remove('shake');
      void els.textInput.offsetWidth;
      els.textInput.classList.add('shake');
      els.textInput.focus();
      return;
    }
    const fromLang = /[\uAC00-\uD7A3]/.test(text) ? 'ko' : 'tl';
    els.textInput.value = '';
    processUtterance(fromLang, text, 'input');
  });
  els.textInput.addEventListener('animationend', () => els.textInput.classList.remove('shake'));

  // 마이크 2개
  els.micKo.addEventListener('click', () => startListening('ko'));
  els.micTl.addEventListener('click', () => startListening('tl'));

  // ESC 닫기
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!els.summaryModal.hidden) closeSummary();
    else if (!els.phrasesSheet.hidden) closePhrases();
  });

  // 탭이 백그라운드로 가면 듣기 취소
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelListening();
  });
}

/* ============================================================
 * 15) 시작
 * ============================================================ */
function init() {
  getDictionary();
  bindEvents();
  applyProviderBadge();
  setMode('hospital', { silent: true });
  els.phraseCount.textContent = String(MODES.hospital.phrases.length);
  loadSampleConversation();
  // 스크롤은 맨 위(첫 질문)부터 보여줌
  els.chat.scrollTop = 0;
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

/* 검수(QA)용으로 상태를 살짝 열어 둡니다 (읽기 전용 목적) */
window.__GDI_INTERP__ = { state, MODES, PROVIDER_CONFIG, lookupEntry, buildSummary, isLiveConnected, translateEndpoint, summarizeEndpoint, ttsEndpoint, requestTts, ttsCache, speak, processUtterance };
