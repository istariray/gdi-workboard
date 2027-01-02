/* ============================================================
 * GDI Medical Interpreter — app.js (1차 로컬 데모 · API 연결 전)
 * 한국어 ↔ 타갈로그어(Tagalog)·영어 양방향 현장 통역 도우미
 *
 * 지금은 '데모 모드'로 동작합니다:
 *  - 번역·요약: 브라우저 안에 준비된 상황별 문장 사전(DEMO)으로 동작
 *  - 음성인식: 브라우저 SpeechRecognition 지원 시 실제 음성,
 *              미지원/실패/2.5초 테스트 모드에서는 상황별 시연 문장 추가
 *  - 음성 읽기: 브라우저 speechSynthesis (미지원 시 토스트 안내)
 *  - 비용 0원 · 외부 요청 없음 · 키 없음 · 로컬 파일만으로 실행
 * ============================================================ */

/* ============================================================
 * 1) PROVIDER_CONFIG — 실서비스 API 연동 준비용 스켈레톤 (키 없음!)
 * ------------------------------------------------------------
 * 실서비스 전환 순서 (README.md '실서비스 연동 포인트' 참고):
 *   1. 백엔드에 토큰 엔드포인트(예: /api/interp/token)를 만든다.
 *      → 접속 코드 확인 + 사용 시간 제한 + 1회용 임시 토큰 발급
 *   2. 백엔드가 그 토큰으로 Gemini Live API(또는 하이브리드 번역/요약)를 호출.
 *   3. 이 파일의 PROVIDER_CONFIG.mode 를 'live' 로 바꾸고 아래
 *      InterpreterProvider.translate() / summarize() 안의 연결 지점만 채운다.
 *
 * ⚠️ API 키는 절대 이 파일이나 브라우저(HTML/JS)에 넣지 말 것!
 *    키는 서버(환경변수)에만 보관하고, 브라우저에는 1회용 임시 토큰만 내려준다.
 * ============================================================ */
const PROVIDER_CONFIG = {
  mode: 'demo', // 'demo' → 'live' 로 바꾸면 실서비스
  provider: 'gemini-live', // 'gemini-live' (동시통역) | 'hybrid' (버튼식 번역+요약)
  endpoints: {
    token: null,        // 예: '/api/interp/token'      — 1회용 임시 토큰 발급(서버)
    geminiLiveWs: null, // 예: 'wss://<host>/api/interp/live' — 서버 프록시 WebSocket
    translate: null,    // 예: '/api/interp/translate'  — 하이브리드: 텍스트 번역
    summarize: null,    // 예: '/api/interp/summary'    — 하이브리드: 3줄 요약
  },
  session: {
    maxMinutes: 20,             // 사용 시간 제한(요금 폭탄 방지) — 실서비스에서 타이머 표시
    accessCodeRequired: false,  // 접속 코드 제한(현장 직원·결제 고객만)
  },
  speech: {
    useBrowserSpeechRecognition: true, // 브라우저 음성인식 시도(실패 시 자동으로 데모 문장)
    demoListenMs: 2500,                // '듣는 중...' 테스트 모드: 이 시간 뒤 시연 문장 추가
    ttsLang: { ko: 'ko-KR', tl: 'fil-PH', en: 'en-US' },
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
    demos: {
      ko: [
        { ko: '오늘 아침부터 열이 있으신가요?', tl: 'May lagnat po ba kayo simula kaninang umaga?', en: 'Have you had a fever since this morning?', sum: { cat: 'check', ko: '오늘 아침부터 열이 있었는지 확인했어요.', tl: 'Tinanong kung may lagnat simula kaninang umaga.' } },
        { ko: '혈압을 한 번 재 볼게요. 팔을 편하게 올려 주세요.', tl: 'Kukunin ko po ang blood pressure ninyo. Itaas po ninyo nang bahagya ang braso.', en: 'Let me check your blood pressure. Please raise your arm.', sum: { cat: 'next', ko: '혈압을 측정했어요.', tl: 'Sinukat ang blood pressure.' } },
        { ko: '많이 아프면 참지 마시고 바로 말씀해 주세요.', tl: 'Kung masyadong masakit, huwag po kayong magtiis at sabihin agad sa akin.', en: 'If it hurts a lot, please tell me right away.', sum: null },
        { ko: '오늘은 물만 드시고 금식해 주세요.', tl: 'Ngayong araw, tubig lang po muna ang inumin ninyo.', en: 'Today, please only drink water and fast.', sum: { cat: 'next', ko: '오늘은 금식하도록 안내했어요.', tl: 'Ngayong araw, tubig lang at pag-aayuno.' } },
        { ko: '진료가 끝난 뒤 수납 창구로 가 주세요.', tl: 'Pagkatapos po ng check-up, pumunta po kayo sa cashier.', en: 'After the check-up, please go to the cashier.', sum: { cat: 'next', ko: '진료 후 수납 창구로 안내했어요.', tl: 'Pagkatapos ng check-up, pumunta sa cashier.' } },
      ],
      tl: [
        { ko: '열이 나고 기침이 나요.', tl: 'Nilalagnat po ako at inuubo.', en: 'I have a fever and a cough.', sum: { cat: 'symptom', ko: '열이 나고 기침이 나요.', tl: 'May lagnat at ubo.' } },
        { ko: '배가 아프고 설사를 해요.', tl: 'Masakit po ang tiyan ko at nagtatae ako.', en: 'I have a stomachache and diarrhea.', sum: { cat: 'symptom', ko: '배가 아프고 설사를 해요.', tl: 'Masakit ang tiyan at may diarrhea.' } },
        { ko: '진료를 받고 싶어요.', tl: 'Gusto ko po sanang magpakonsulta.', en: 'I would like to see a doctor.', sum: null },
        { ko: '어제 먹은 약이 효과가 없었어요.', tl: 'Walang naging epekto po ang gamot na ininom ko kahapon.', en: 'The medicine I took yesterday did not work.', sum: { cat: 'check', ko: '어제 먹은 약이 효과가 없었다고 해요.', tl: 'Walang epekto ang gamot kahapon.' } },
        { ko: '보험이 이 진료를 보장하나요?', tl: 'Sakop po ba ng insurance ko ang consultation na ito?', en: 'Does my insurance cover this consultation?', sum: { cat: 'check', ko: '보험 적용 여부를 물어봤어요.', tl: 'Tinanong kung sakop ng insurance ang konsultasyon.' } },
      ],
    },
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
    demos: {
      ko: [
        { ko: '대출에 필요한 서류를 하나씩 알려 드릴게요.', tl: 'Isa-isa ko po ninyong sasabihin ang mga dokumentong kailangan sa loan.', en: 'I will tell you one by one the documents needed for the loan.', sum: { cat: 'next', ko: '대출 필요 서류를 안내했어요.', tl: 'Ipinaliwanag ang mga kailangang dokumento.' } },
        { ko: '월급은 어느 은행으로 받으세요?', tl: 'Saang bangko po ninyo natatanggap ang sweldo ninyo?', en: 'Which bank do you receive your salary in?', sum: { cat: 'check', ko: '월급 수령 은행을 확인했어요.', tl: 'Tinanong kung saang bangko natatanggap ang sweldo.' } },
        { ko: '비자 잔여 기간이 3개월 이상이어야 합니다.', tl: 'Kailangan po na 3 buwan pa o higit ang bisa ng visa ninyo.', en: 'Your visa must have at least 3 months remaining.', sum: { cat: 'check', ko: '비자 잔여 기간 3개월 이상 조건을 안내했어요.', tl: 'Ipinaliwanag ang kondisyong 3 buwan pang bisa ng visa.' } },
      ],
      tl: [
        { ko: '저는 공장에서 일하고 있어요.', tl: 'Nagtatrabaho po ako sa factory.', en: 'I work at a factory.', sum: { cat: 'check', ko: '공장에서 일한다고 해요.', tl: 'Nagtatrabaho sa factory.' } },
        { ko: '월급은 매달 25일에 받아요.', tl: 'Tuwing ika-25 ng buwan po ang sweldo ko.', en: 'I get my salary on the 25th of every month.', sum: { cat: 'check', ko: '월급날은 매달 25일이에요.', tl: 'Ika-25 ng buwan ang sweldo.' } },
        { ko: '서류는 어디에 내면 돼요?', tl: 'Saan po ako magsusumite ng mga dokumento?', en: 'Where should I submit the documents?', sum: null },
      ],
    },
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
    demos: {
      ko: [
        { ko: '어떤 보상이 필요한지 여쭤볼게요.', tl: 'Itatanong ko po kung anong coverage ang kailangan ninyo.', en: 'Let me ask what coverage you need.', sum: null },
        { ko: '매달 내는 보험료를 확인해 주세요.', tl: 'Paki-check po ninyo ang buwanang premium ninyo.', en: 'Please check your monthly premium.', sum: { cat: 'check', ko: '월 보험료를 확인했어요.', tl: 'Tiningnan ang buwanang premium.' } },
        { ko: '소득이 생기면 보험료가 달라질 수 있어요.', tl: 'Kapag tumaas po ang kita ninyo, maaaring magbago ang premium.', en: 'If your income increases, the premium may change.', sum: { cat: 'next', ko: '소득 변동 시 보험료가 달라질 수 있음을 안내했어요.', tl: 'Ipinaliwanag na maaaring magbago ang premium kapag tumaas ang kita.' } },
      ],
      tl: [
        { ko: '건강보험이 필요해요.', tl: 'Kailangan ko po ng health insurance.', en: 'I need health insurance.', sum: { cat: 'symptom', ko: '건강보험이 필요하다고 해요.', tl: 'Kailangan ng health insurance.' } },
        { ko: '보상은 얼마나 받을 수 있어요?', tl: 'Magkano po ang mababayaran sa akin?', en: 'How much will I receive?', sum: { cat: 'check', ko: '보상 금액을 물어봤어요.', tl: 'Tinanong ang halaga ng mababayaran.' } },
      ],
    },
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
    demos: {
      ko: [
        { ko: '안녕하세요, 무엇을 도와드릴까요?', tl: 'Kumusta po, ano po ang maitutulong ko sa inyo?', en: 'Hello, how can I help you?', sum: null },
        { ko: '이해하셨어요? 다시 설명해 드릴게요.', tl: 'Naiintindihan po ninyo? Ipaliwanag ko po ulit.', en: 'Do you understand? I will explain again.', sum: null },
        { ko: '천천히 말씀하셔도 괜찮아요.', tl: 'Okay lang po kahit dahan-dahan ang pagsasalita ninyo.', en: 'It is okay to speak slowly.', sum: null },
      ],
      tl: [
        { ko: '조금 천천히 말씀해 주실 수 있어요?', tl: 'Pwede po ba ninyong dahan-dahanin ang pagsasalita?', en: 'Could you please speak more slowly?', sum: null },
        { ko: '무슨 뜻인지 잘 모르겠어요.', tl: 'Hindi po masyadong naiintindihan.', en: 'I do not really understand.', sum: null },
        { ko: '이것 좀 도와주실 수 있어요?', tl: 'Pwede po ba ninyo akong tulungan dito?', en: 'Could you help me with this?', sum: null },
      ],
    },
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
  listening: null, // { lang, done, recog, timer }
  demoIdx: {},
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
 * 5) 음성 읽기 (speechSynthesis · 미지원 시 토스트)
 * ============================================================ */
const synth = (typeof window !== 'undefined' && 'speechSynthesis' in window) ? window.speechSynthesis : null;
let ttsWarnedAt = 0;

function speak(text, lang) {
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
    for (const d of m.demos.ko) list.push(d);
    for (const d of m.demos.tl) list.push(d);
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
 * 7) 실서비스 연동 지점 (지금은 데모 구현으로 위임)
 *    나중에 여기만 바꾸면 됩니다: translate / summarize / connectSession
 * ============================================================ */
const InterpreterProvider = {
  async connectSession() {
    if (PROVIDER_CONFIG.mode === 'demo') return { mode: 'demo' };
    // 1) POST PROVIDER_CONFIG.endpoints.token  → { token, wsUrl? }
    // 2) new WebSocket(geminiLiveWs + '?token=' + token) 또는 하이브리드 REST 호출
    throw new Error('실서비스 모드 미연결: PROVIDER_CONFIG.endpoints 를 설정하세요');
  },
  async translate({ text, from, to }) {
    if (PROVIDER_CONFIG.mode === 'demo') {
      const entry = lookupEntry(text, from);
      if (!entry) return null;
      return { original: entry[from], translation: entry[to], en: entry.en || null, sum: entry.sum || null };
    }
    // 실서비스: POST PROVIDER_CONFIG.endpoints.translate (서버가 AI 호출)
    const res = await fetch(PROVIDER_CONFIG.endpoints.translate, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, from, to }),
    });
    return res.json();
  },
  async summarize(messages) {
    if (PROVIDER_CONFIG.mode === 'demo') return null; // 데모는 buildSummary() 로컬 규칙 사용
    // 실서비스: POST PROVIDER_CONFIG.endpoints.summarize (서버가 AI 요약)
    const res = await fetch(PROVIDER_CONFIG.endpoints.summarize, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: messages.map((m) => ({ side: m.side, original: m.original, translation: m.translation })) }),
    });
    return res.json();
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
      <span class="trans-label">${msg.noMatch ? '안내' : esc(trName) + ' 번역'}</span>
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
  renderBubble(msg, true);
  if (!o.keepScroll) scrollChatToBottom();
  if (!msg.noMatch) setLatest(msg); // 안내 전용 말풍선은 반전 카드를 바꾸지 않음
  if (o.speak !== false) speak(msg.translation, msg.trLang);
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

function addNoMatchMessage(fromLang, text) {
  const mode = MODES[state.mode];
  const toLang = fromLang === 'ko' ? 'tl' : 'ko';
  const msg = {
    id: ++state.seq,
    side: fromLang,
    role: mode.roles[fromLang],
    original: text,
    translation: '이 문장은 아직 데모 번역 사전에 없어요. API 연결 후 자동으로 번역됩니다.',
    en: null,
    trLang: toLang,
    time: new Date(),
    sum: null,
    origin: 'input',
    noMatch: true,
  };
  pushMessage(msg, { speak: false });
  toast('데모 사전에 없는 문장이에요 — 아래 예시를 눌러 보세요', 2600);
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
 * 11) 마이크 (SpeechRecognition → 실패/미지원/2.5초 테스트 모드 → 시연 문장)
 * ============================================================ */
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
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
    m.small.textContent = '다시 누르면 취소';
  } else {
    m.strong.textContent = MIC_TEXT[lang].main;
    m.small.textContent = MIC_TEXT[lang].sub;
  }
}

function cancelListening() {
  const L = state.listening;
  if (!L || L.done) return;
  L.done = true;
  clearTimeout(L.timer);
  try { if (L.recog && L.recog.abort) L.recog.abort(); } catch (e) { /* noop */ }
  state.listening = null;
  setMicListening(L.lang, false);
}

function nextDemoEntry(modeId, lang) {
  const list = MODES[modeId].demos[lang];
  const key = `${modeId}:${lang}`;
  const idx = state.demoIdx[key] || 0;
  state.demoIdx[key] = (idx + 1) % list.length;
  return list[idx];
}

function handleSpeechResult(lang, text, presetEntry) {
  if (presetEntry) {
    addEntryMessage(presetEntry, lang, 'mic');
    return;
  }
  const entry = lookupEntry(text, lang);
  if (entry) addEntryMessage(entry, lang, 'mic');
  else addNoMatchMessage(lang, text);
}

function startListening(lang) {
  // 듣는 중에 같은 버튼을 다시 누르면 취소, 다른 버튼이면 갈아타기
  if (state.listening) {
    const same = state.listening.lang === lang;
    cancelListening();
    if (same) { toast('듣기를 취소했어요'); return; }
  }

  const L = { lang, done: false, recog: null, timer: null };
  state.listening = L;
  setMicListening(lang, true);

  const finish = (text, presetEntry) => {
    if (L.done) return;
    L.done = true;
    clearTimeout(L.timer);
    try { if (L.recog && L.recog.abort) L.recog.abort(); } catch (e) { /* noop */ }
    if (state.listening === L) state.listening = null;
    setMicListening(lang, false);
    handleSpeechResult(lang, text, presetEntry);
  };

  const finishWithDemo = () => {
    if (L.done) return;
    const entry = nextDemoEntry(state.mode, lang);
    finish(entry[lang], entry);
  };

  // 브라우저 음성인식 시도 (지원되는 환경에서만)
  if (SpeechRec && PROVIDER_CONFIG.speech.useBrowserSpeechRecognition) {
    try {
      const rec = new SpeechRec();
      rec.lang = lang === 'ko' ? 'ko-KR' : 'fil-PH';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      rec.onresult = (e) => {
        try {
          const t = e.results && e.results[0] && e.results[0][0] && e.results[0][0].transcript;
          if (t && t.trim()) finish(t.trim());
        } catch (err) { /* 타이머가 시연 문장으로 처리 */ }
      };
      rec.onerror = () => { /* 권한 거부·네트워크 오류 → 아래 타이머가 시연 문장 추가 */ };
      rec.onend = () => { /* 결과 없이 끝나면 아래 타이머가 시연 문장 추가 */ };
      rec.start();
      L.recog = rec;
    } catch (e) { /* 실패하면 타이머만으로 동작 */ }
  }

  // 2.5초 테스트 모드: 결과가 없으면 상황별 시연 문장을 바로 추가
  L.timer = setTimeout(finishWithDemo, PROVIDER_CONFIG.speech.demoListenMs);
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

function openSummary() {
  const lines = buildSummary();
  state.summaryLines = lines;
  renderSummary(lines);
  els.summaryMeta.textContent = `${fmtDateTime(new Date())} · ${MODES[state.mode].icon} ${MODES[state.mode].label} · 대화 ${state.messages.length}개`;
  els.summaryBackdrop.hidden = false;
  els.summaryModal.hidden = false;
  closePhrases();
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
      if (msg.noMatch) speak(msg.original, msg.side);
      else speak(msg.translation, msg.trLang);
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
    const entry = lookupEntry(text, fromLang);
    if (entry) addEntryMessage(entry, fromLang, 'input');
    else addNoMatchMessage(fromLang, text);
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

  // 탭이 백그라운드로 가면 듣기 취소(엉뚱한 시연 문장 방지)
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
  setMode('hospital', { silent: true });
  els.phraseCount.textContent = String(MODES.hospital.phrases.length);
  loadSampleConversation();
  // 스크롤은 맨 위(첫 질문)부터 보여줌
  els.chat.scrollTop = 0;
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

/* 검수(QA)용으로 상태를 살짝 열어 둡니다 (읽기 전용 목적) */
window.__GDI_INTERP__ = { state, MODES, PROVIDER_CONFIG, lookupEntry, buildSummary };
