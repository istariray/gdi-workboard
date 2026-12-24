/* ==========================================================================
   GDI WorkBoard · app.js
   GDI 팀 업무관리 웹앱 (Vanilla JS + Supabase)
   - 업무 보드 (Trello 스타일, 드래그 & 원터치 상태 변경)
   - 협업 요청
   - 메시지 · 파일 첨부
   - 월말 총정리 · 개인별 수당 · 관리자(팀/구성원/단가)
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------------
   * 1. 설정 · 상수
   * ---------------------------------------------------------------------- */
  var CONFIG = window.GDI_CONFIG || {};
  var SUPABASE_URL = String(CONFIG.SUPABASE_URL || '');
  var SUPABASE_ANON_KEY = String(CONFIG.SUPABASE_ANON_KEY || '');

  var ROLE_SHORT = { rm: 'RM', bm: 'BM', manager: '매니저', member: '팀원' };

  var STATUS = {
    todo: { ko: '대기', en: 'Todo' },
    in_progress: { ko: '진행중', en: 'In Progress' },
    done: { ko: '완료', en: 'Done' },
    on_hold: { ko: '보류', en: 'On Hold' }
  };
  var STATUS_ORDER = ['todo', 'in_progress', 'done', 'on_hold'];

  var COLLAB_STATUS = {
    pending: { ko: '대기', en: 'Pending' },
    in_progress: { ko: '진행중', en: 'In Progress' },
    on_hold: { ko: '보류', en: 'On Hold' },
    done: { ko: '완료', en: 'Done' }
  };
  var COLLAB_STATUS_ORDER = ['pending', 'in_progress', 'on_hold', 'done'];
  var COLLAB_DOT = { pending: 'dot-pending', in_progress: 'dot-in_progress', on_hold: 'dot-on_hold', done: 'dot-done' };

  var PRIORITY = {
    low: { ko: '낮음', en: 'Low' },
    medium: { ko: '보통', en: 'Medium' },
    high: { ko: '높음', en: 'High' },
    urgent: { ko: '긴급', en: 'Urgent' }
  };

  var DECISION = {
    pending: { ko: '결정 대기', en: 'Pending' },
    bm_review: { ko: 'BM 검토', en: 'BM Review' },
    rm_approved: { ko: 'RM 최종승인', en: 'RM Approved' }
  };

  var CATEGORY = {
    consult: { ko: '상담', en: 'Consult' },
    contract: { ko: '계약', en: 'Contract' },
    referral: { ko: '소개', en: 'Referral' },
    general: { ko: '일반업무', en: 'General' }
  };

  var ALLOWANCE_STATUS = {
    draft: { ko: '초안 · 미확정', en: 'Draft' },
    confirmed: { ko: '확정', en: 'Confirmed' },
    paid: { ko: '지급완료', en: 'Paid' }
  };

  var RATE_CATS = ['consult', 'contract', 'referral'];
  var RATE_LABEL = {
    consult: { ko: '상담', en: 'Consultation' },
    contract: { ko: '계약', en: 'Contract' },
    referral: { ko: '소개', en: 'Referral' }
  };

  var VIEWS = [
    { id: 'board', ko: '업무 보드', en: 'Tasks', roles: ['rm', 'bm', 'manager', 'member'] },
    { id: 'collabs', ko: '협업 요청', en: 'Collaborations', roles: ['rm', 'bm', 'manager', 'member'] },
    { id: 'summary', ko: '월말 총정리', en: 'Monthly Summary', roles: ['rm', 'bm', 'manager'] },
    { id: 'allowance', ko: '내 수당', en: 'My Allowance', roles: ['rm', 'bm', 'manager', 'member'] },
    { id: 'admin', ko: '관리', en: 'Admin', roles: ['rm', 'bm'] }
  ];

  /* ------------------------------------------------------------------------
   * 2. 상태
   * ---------------------------------------------------------------------- */
  var state = {
    supabase: null,
    session: null,
    profile: null,
    profiles: [],
    teams: [],
    rates: [],
    tasks: [],
    collabs: [],
    allowances: [],
    myAllowance: null,
    view: 'board',
    viewSeq: 0,
    filters: { team_id: '', assignee_id: '', category: '', search: '', mine: false },
    collabFocus: 'all',
    summary: { y: 2026, m: 1 },
    allowancePeriod: { y: 2026, m: 1 },
    modal: null,
    drag: null,
    authTab: 'login',
    authMessage: '',
    authMessageType: 'info',
    booted: false
  };

  /* ------------------------------------------------------------------------
   * 3. 유틸리티
   * ---------------------------------------------------------------------- */
  function $(id) { return document.getElementById(id); }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function hasConfig() {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return false;
    if (SUPABASE_URL.indexOf('YOUR') !== -1 || SUPABASE_ANON_KEY.indexOf('YOUR') !== -1) return false;
    if (SUPABASE_URL.indexOf('http://') !== 0 && SUPABASE_URL.indexOf('https://') !== 0) return false;
    return true;
  }

  function sb() { return state.supabase; }

  /* --- 날짜 (모든 기준은 한국 시간 Asia/Seoul = UTC+9) --- */
  function nowKSTParts() {
    var d = new Date(Date.now() + 9 * 3600 * 1000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  }
  function kstPartsOf(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    var k = new Date(d.getTime() + 9 * 3600 * 1000);
    return { y: k.getUTCFullYear(), m: k.getUTCMonth() + 1, d: k.getUTCDate() };
  }
  function prevMonth(y, m) { return m === 1 ? { y: y - 1, m: 12 } : { y: y, m: m - 1 }; }
  function nextMonth(y, m) { return m === 12 ? { y: y + 1, m: 1 } : { y: y, m: m + 1 }; }
  function monthLabel(y, m) { return y + '년 ' + m + '월'; }
  function monthInputValue(y, m) { return y + '-' + pad2(m); }
  function todayKSTStr() {
    var p = nowKSTParts();
    return p.y + '-' + pad2(p.m) + '-' + pad2(p.d);
  }
  function taskPeriod(task) { return kstPartsOf(task.completed_at || task.created_at); }
  function inPeriod(period, y, m) { return !!period && period.y === y && period.m === m; }

  function fmtDate(dateStr) {
    if (!dateStr) return '';
    var s = String(dateStr).slice(0, 10);
    var parts = s.split('-');
    if (parts.length !== 3) return s;
    return parts[0] + '.' + parts[1] + '.' + parts[2];
  }
  function fmtDateTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var k = new Date(d.getTime() + 9 * 3600 * 1000);
    return k.getUTCFullYear() + '.' + pad2(k.getUTCMonth() + 1) + '.' + pad2(k.getUTCDate()) + ' ' + pad2(k.getUTCHours()) + ':' + pad2(k.getUTCMinutes());
  }
  function fmtShortDateTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var k = new Date(d.getTime() + 9 * 3600 * 1000);
    return pad2(k.getUTCMonth() + 1) + '.' + pad2(k.getUTCDate()) + ' ' + pad2(k.getUTCHours()) + ':' + pad2(k.getUTCMinutes());
  }
  function fmtKstDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var k = new Date(d.getTime() + 9 * 3600 * 1000);
    return k.getUTCFullYear() + '.' + pad2(k.getUTCMonth() + 1) + '.' + pad2(k.getUTCDate());
  }
  function fmtMoney(n) {
    var v = Number(n || 0);
    if (isNaN(v)) v = 0;
    return v.toLocaleString('ko-KR') + '원';
  }
  function fmtSignedMoney(n) {
    var v = Number(n || 0);
    return (v > 0 ? '+' : v < 0 ? '-' : '') + fmtMoney(Math.abs(v));
  }
  function fmtBytes(n) {
    n = Number(n || 0);
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
  }

  function countOf(rel) {
    if (!rel) return 0;
    if (typeof rel === 'number') return rel;
    if (Array.isArray(rel)) {
      if (rel.length && rel[0] && typeof rel[0].count !== 'undefined') return Number(rel[0].count) || 0;
      return rel.length;
    }
    if (typeof rel.count !== 'undefined') return Number(rel.count) || 0;
    return 0;
  }

  /* --- 프로필 / 권한 (UI용 — 실제 강제는 Supabase RLS) --- */
  function findTask(id) {
    for (var i = 0; i < state.tasks.length; i++) if (state.tasks[i].id === id) return state.tasks[i];
    return null;
  }
  function findCollab(id) {
    for (var i = 0; i < state.collabs.length; i++) if (state.collabs[i].id === id) return state.collabs[i];
    return null;
  }
  function profileById(id) {
    if (!id) return null;
    for (var i = 0; i < state.profiles.length; i++) if (state.profiles[i].id === id) return state.profiles[i];
    return null;
  }
  function teamName(id) {
    if (!id) return '';
    for (var i = 0; i < state.teams.length; i++) if (state.teams[i].id === id) return state.teams[i].name;
    return '';
  }
  function isAdmin() { return !!state.profile && (state.profile.role === 'rm' || state.profile.role === 'bm'); }
  function isRM() { return !!state.profile && state.profile.role === 'rm'; }
  function isBM() { return !!state.profile && state.profile.role === 'bm'; }
  function isManager() { return !!state.profile && state.profile.role === 'manager'; }

  function canAssignTo(p) {
    if (!state.profile || !p) return false;
    if (isAdmin()) return p.active !== false;
    if (state.profile.role === 'manager') {
      return p.id === state.profile.id || (!!p.team_id && p.team_id === state.profile.team_id);
    }
    return p.id === state.profile.id;
  }
  function assignableProfiles() {
    var list = state.profiles.filter(function (p) { return p.active !== false && canAssignTo(p); });
    list.sort(function (a, b) {
      if (state.profile && a.id === state.profile.id) return -1;
      if (state.profile && b.id === state.profile.id) return 1;
      return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ko');
    });
    return list;
  }
  function canEditTask(t) {
    if (!t || !state.profile) return false;
    if (isAdmin()) return true;
    if (t.assignee_id === state.profile.id || t.assigner_id === state.profile.id) return true;
    if (state.profile.role === 'manager') {
      if (t.team_id && t.team_id === state.profile.team_id) return true;
      var a = t.assignee || profileById(t.assignee_id);
      if (a && a.team_id && a.team_id === state.profile.team_id) return true;
    }
    return false;
  }
  function canDeleteTask(t) {
    if (!t || !state.profile) return false;
    if (isAdmin()) return true;
    if (t.assigner_id === state.profile.id) return true;
    if (state.profile.role === 'manager') return canEditTask(t);
    return false;
  }
  // 업무 내용(제목·설명·분류·담당자 등) 수정 가능 여부.
  // 팀원은 본인이 배정받은 업무의 "상태"만 바꿀 수 있고, 본인이 만든 업무(요청자=본인)는 수정 가능합니다.
  function canEditTaskDetails(t) {
    if (!t || !state.profile) return false;
    if (isAdmin()) return true;
    if (t.assigner_id === state.profile.id) return true;
    if (state.profile.role === 'manager') return canEditTask(t);
    return false;
  }
  function canDeleteCollab(c) {
    if (!c || !state.profile) return false;
    return isAdmin() || c.requester_id === state.profile.id;
  }
  function nameOf(rel, id) {
    if (rel && rel.full_name) return rel.full_name;
    var p = profileById(id);
    return p && p.full_name ? p.full_name : '알 수 없음';
  }

  function currentRates() {
    var out = { consult: 0, contract: 0, referral: 0 };
    RATE_CATS.forEach(function (cat) {
      var r = getRate(cat);
      out[cat] = Number(r.unit_price) || 0;
    });
    return out;
  }
  function getRate(cat) {
    for (var i = 0; i < state.rates.length; i++) {
      if (state.rates[i].category === cat) return state.rates[i];
    }
    return { category: cat, label_ko: RATE_LABEL[cat].ko, label_en: RATE_LABEL[cat].en, unit_price: 0 };
  }

  /* --- 에러 · 토스트 · 확인 대화상자 --- */
  function errMessage(err) {
    var msg = (err && (err.message || err.error_description || err.msg)) ? String(err.message || err.error_description || err.msg) : String(err);
    if (/duplicate key/i.test(msg)) return '이미 사용 중인 값(팀 이름·아이디 등)입니다.';
    if (/row-level security|permission denied/i.test(msg)) return '권한이 없어 처리할 수 없습니다.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return '네트워크 오류입니다. 연결을 확인하세요.';
    return msg || '요청을 처리하지 못했습니다.';
  }
  function handleErr(err) {
    if (typeof console !== 'undefined' && console.error) console.error(err);
    showToast(errMessage(err), 'error');
  }
  function invoke(fn, a, b) {
    try {
      var r = fn(a, b);
      if (r && typeof r.then === 'function') r.catch(handleErr);
    } catch (err) { handleErr(err); }
  }
  function showToast(message, type) {
    var root = $('toastRoot');
    if (!root) return;
    var div = document.createElement('div');
    div.className = 'toast' + (type ? ' ' + type : '');
    div.textContent = message;
    root.appendChild(div);
    setTimeout(function () {
      if (div.parentNode) div.parentNode.removeChild(div);
    }, type === 'error' ? 5200 : 3200);
  }
  function confirmDialog(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var wrap = document.createElement('div');
      wrap.className = 'confirm-backdrop';
      wrap.innerHTML = '<div class="confirm-box" role="alertdialog" aria-modal="true">' +
        '<h3>' + esc(opts.title || '확인') + '</h3>' +
        '<p>' + esc(opts.message || '') + '</p>' +
        '<div class="confirm-actions"><button type="button" class="btn ghost" data-cf="cancel">' + esc(opts.cancelText || '취소') + '</button>' +
        '<button type="button" class="btn ' + (opts.danger ? 'danger' : 'primary') + '" data-cf="ok">' + esc(opts.confirmText || '확인') + '</button></div></div>';
      function done(val) {
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        resolve(val);
      }
      wrap.addEventListener('click', function (e) {
        if (e.target === wrap) { done(false); return; }
        var b = e.target.closest ? e.target.closest('[data-cf]') : null;
        if (!b) return;
        done(b.getAttribute('data-cf') === 'ok');
      });
      document.body.appendChild(wrap);
      var okBtn = wrap.querySelector('[data-cf="ok"]');
      if (okBtn) okBtn.focus();
    });
  }

  /* --- DB 헬퍼 --- */
  async function updateRow(table, id, fields) {
    var res = await sb().from(table).update(fields).eq('id', id).select('id');
    if (res.error) throw res.error;
    if (!res.data || !res.data.length) throw new Error('수정 권한이 없거나 대상을 찾을 수 없습니다.');
    return res.data[0];
  }
  async function deleteRow(table, id) {
    var res = await sb().from(table).delete().eq('id', id).select('id');
    if (res.error) throw res.error;
    if (!res.data || !res.data.length) throw new Error('삭제 권한이 없거나 대상이 이미 없습니다.');
    return true;
  }
  function translateAuthError(msg) {
    var m = String(msg || '');
    if (/invalid login credentials/i.test(m)) return '이메일/아이디 또는 비밀번호가 올바르지 않습니다.';
    if (/email not confirmed/i.test(m)) return '이메일 인증이 완료되지 않았습니다. 메일함의 인증 링크를 누르거나 Supabase 설정에서 Confirm email을 꺼 주세요.';
    if (/user already registered/i.test(m)) return '이미 가입된 이메일입니다. 로그인해 주세요.';
    if (/password should be at least/i.test(m)) return '비밀번호가 너무 짧습니다. 6자 이상 입력하세요.';
    if (/unable to validate email|invalid email/i.test(m)) return '이메일 형식을 확인하세요.';
    if (/signups not allowed/i.test(m)) return '현재 회원가입이 막혀 있습니다. 관리자에게 문의하세요.';
    return m || '요청을 처리하지 못했습니다.';
  }

  /* ------------------------------------------------------------------------
   * 4. 부팅 · 인증
   * ---------------------------------------------------------------------- */
  function initPeriods() {
    var now = nowKSTParts();
    var prev = prevMonth(now.y, now.m);
    // 월말 총정리: 기본 = 지난달 (매월 1일 지난달 정산 확인)
    state.summary = { y: prev.y, m: prev.m };
    // 내 수당: 매월 초(1~7일)에는 지난달, 그 외에는 이번 달
    state.allowancePeriod = now.d <= 7 ? { y: prev.y, m: prev.m } : { y: now.y, m: now.m };
  }

  function boot() {
    if (state.booted) return;
    state.booted = true;
    bindGlobalEvents();
    initPeriods();

    if (!hasConfig()) {
      showBoot(false);
      renderSetupScreen('');
      return;
    }
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      showBoot(false);
      renderSetupScreen('Supabase 라이브러리(CDN)를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침하세요.');
      return;
    }

    try {
      state.supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
    } catch (err) {
      showBoot(false);
      renderSetupScreen('Supabase 설정이 올바르지 않습니다: ' + errMessage(err));
      return;
    }

    state.supabase.auth.getSession().then(function (res) {
      var session = res && res.data ? res.data.session : null;
      if (session && session.user) return handleSession(session);
      showBoot(false);
      renderAuth();
    }).catch(function (err) {
      showBoot(false);
      renderAuth(errMessage(err), 'error');
    });

    state.supabase.auth.onAuthStateChange(function (event) {
      if (event === 'SIGNED_OUT' && state.profile) {
        resetState();
        showShell(false);
        renderAuth();
      }
    });
  }

  function showBoot(show) {
    var el = $('bootScreen');
    if (el) el.hidden = !show;
  }

  function resetState() {
    state.session = null;
    state.profile = null;
    state.profiles = [];
    state.teams = [];
    state.rates = [];
    state.tasks = [];
    state.collabs = [];
    state.allowances = [];
    state.myAllowance = null;
    state.view = 'board';
    state.filters = { team_id: '', assignee_id: '', category: '', search: '', mine: false };
    state.collabFocus = 'all';
    state.modal = null;
    state.drag = null;
    var mr = $('modalRoot'); if (mr) mr.innerHTML = '';
    document.body.classList.remove('modal-open');
  }

  async function handleSession(session) {
    state.session = session;
    var res = await sb().from('profiles').select('*').eq('id', session.user.id).maybeSingle();
    if (res.error) throw res.error;
    var profile = res.data;
    if (!profile) {
      // 가입 직후 트리거 반영 대기
      await wait(800);
      res = await sb().from('profiles').select('*').eq('id', session.user.id).maybeSingle();
      if (res.error) throw res.error;
      profile = res.data;
    }
    if (!profile) throw new Error('프로필을 찾을 수 없습니다. 관리자에게 문의하세요.');
    if (!profile.active) {
      try { await sb().auth.signOut(); } catch (e) { /* ignore */ }
      showBoot(false);
      renderAuth('비활성화된 계정입니다. 관리자(RM·BM)에게 문의하세요.', 'error');
      return;
    }
    state.profile = profile;
    await refreshAll(true);
    var fresh = profileById(profile.id);
    if (fresh) state.profile = fresh;
    if (!state.profile.active) {
      try { await sb().auth.signOut(); } catch (e) { /* ignore */ }
      showBoot(false);
      renderAuth('비활성화된 계정입니다. 관리자(RM·BM)에게 문의하세요.', 'error');
      return;
    }
    showShell(true);
    renderUserChip();
    state.view = 'board';
    renderNav();
    renderCurrentView();
  }

  function showShell(show) {
    var shell = $('shell');
    var auth = $('authScreen');
    if (shell) shell.hidden = !show;
    if (auth) auth.hidden = show;
    if (show) showBoot(false);
  }

  function renderSetupScreen(reason) {
    var shell = $('shell'); if (shell) shell.hidden = true;
    var screen = $('authScreen');
    if (!screen) return;
    screen.hidden = false;
    screen.innerHTML = '<div class="auth-wrap">' +
      '<div class="auth-brand"><div class="brand-mark">GDI</div><div><h1>GDI WorkBoard 설정</h1><p>Supabase 연결 설정이 필요합니다</p></div></div>' +
      '<div class="auth-card">' +
        (reason ? '<div class="alert error">' + esc(reason) + '</div>' : '') +
        '<ol class="setup-list">' +
          '<li>Supabase Dashboard → SQL Editor 에서 <b>supabase/schema.sql</b> 을 실행합니다.</li>' +
          '<li>같은 폴더의 <b>config.example.js</b> 를 <b>config.js</b> 로 복사합니다.</li>' +
          '<li><b>config.js</b> 에 Supabase Project URL 과 anon public key 를 붙여 넣습니다.</li>' +
          '<li>이 페이지를 새로고침합니다.</li>' +
        '</ol>' +
        '<pre class="setup-code">cp config.example.js config.js\n\n// config.js\nwindow.GDI_CONFIG = {\n  SUPABASE_URL: "https://xxxx.supabase.co",\n  SUPABASE_ANON_KEY: "eyJhbGciOi..."\n};</pre>' +
        '<p class="auth-note">자세한 배포·초기 사용자 지정 방법은 README.md 를 참고하세요.</p>' +
      '</div></div>';
  }

  function renderAuth(message, type) {
    showBoot(false);
    var shell = $('shell'); if (shell) shell.hidden = true;
    var screen = $('authScreen');
    if (!screen) return;
    screen.hidden = false;

    var tab = state.authTab || 'login';
    var msg = message || state.authMessage || '';
    var msgType = type || state.authMessageType || 'info';
    state.authMessage = '';
    state.authMessageType = 'info';

    var tabs = '<div class="auth-tabs">' +
      '<button type="button" class="auth-tab' + (tab === 'login' ? ' active' : '') + '" data-action="auth-tab" data-tab="login">로그인</button>' +
      '<button type="button" class="auth-tab' + (tab === 'signup' ? ' active' : '') + '" data-action="auth-tab" data-tab="signup">계정 만들기</button>' +
      '</div>';
    var alertHtml = msg ? '<div class="alert ' + esc(msgType) + '">' + esc(msg) + '</div>' : '';
    var formHtml;
    if (tab === 'signup') {
      formHtml = '<form data-form="signup" style="display:flex;flex-direction:column;gap:12px">' +
        '<label class="field"><span>이름 (Full name)</span><input name="full_name" autocomplete="name" required placeholder="예: 홍길동"></label>' +
        '<label class="field"><span>이메일 (Email)</span><input type="email" name="email" autocomplete="email" required placeholder="name@example.com"></label>' +
        '<label class="field"><span>비밀번호 (6자 이상)</span><input type="password" name="password" autocomplete="new-password" minlength="6" required></label>' +
        '<button type="submit" class="btn primary" style="width:100%">계정 만들기</button>' +
        '</form>' +
        '<p class="auth-note">가입하면 기본 <b>팀원(member)</b>으로 등록됩니다. 관리자(RM·BM)가 역할과 팀을 배정하면 업무를 받을 수 있습니다.</p>';
    } else {
      formHtml = '<form data-form="login" style="display:flex;flex-direction:column;gap:12px">' +
        '<label class="field"><span>이메일 또는 아이디 (Email / ID)</span><input name="identifier" autocomplete="username" required placeholder="name@example.com 또는 아이디"></label>' +
        '<label class="field"><span>비밀번호 (Password)</span><input type="password" name="password" autocomplete="current-password" required></label>' +
        '<button type="submit" class="btn primary" style="width:100%">로그인</button>' +
        '</form>' +
        '<p class="auth-note">계정이 없다면 <b>계정 만들기</b>로 가입한 뒤 관리자(RM·BM)에게 역할·팀 배정을 요청하세요.</p>';
    }
    screen.innerHTML = '<div class="auth-wrap">' +
      '<div class="auth-brand"><div class="brand-mark">GDI</div><div><h1>GDI WorkBoard</h1><p>팀 업무 · 협업 요청 · 월말 정산 · 수당 관리</p></div></div>' +
      '<div class="auth-card">' + tabs + alertHtml + formHtml + '</div>' +
      '<p class="auth-note" style="text-align:center">GDI · Global Dream Insurance</p>' +
      '</div>';
  }

  /* ------------------------------------------------------------------------
   * 5. 데이터 로딩
   * ---------------------------------------------------------------------- */
  async function loadReference() {
    var results = await Promise.all([
      sb().from('profiles').select('*').order('full_name', { ascending: true }),
      sb().from('teams').select('*').order('name', { ascending: true }),
      sb().from('allowance_rates').select('*')
    ]);
    if (results[0].error) throw results[0].error;
    if (results[1].error) throw results[1].error;
    if (results[2].error) throw results[2].error;
    state.profiles = results[0].data || [];
    state.teams = results[1].data || [];
    state.rates = results[2].data || [];
  }

  async function loadTasks() {
    var res = await sb().from('tasks')
      .select('*, assignee:profiles!tasks_assignee_id_fkey(id, full_name, role, team_id), assigner:profiles!tasks_assigner_id_fkey(id, full_name, role, team_id), team:teams!tasks_team_id_fkey(id, name), messages(count), attachments(count)')
      .order('board_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (res.error) throw res.error;
    state.tasks = res.data || [];
  }

  async function loadCollabs() {
    var res = await sb().from('collaborations')
      .select('*, requester:profiles!collaborations_requester_id_fkey(id, full_name, role, team_id), collaborator:profiles!collaborations_collaborator_id_fkey(id, full_name, role, team_id), messages(count), attachments(count)')
      .order('created_at', { ascending: false });
    if (res.error) throw res.error;
    state.collabs = res.data || [];
  }

  async function fetchAllowances(year, month) {
    var res = await sb().from('monthly_allowances')
      .select('*, user:profiles!monthly_allowances_user_id_fkey(id, full_name), decider:profiles!monthly_allowances_decided_by_fkey(id, full_name)')
      .eq('year', year)
      .eq('month', month);
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function refreshAll(silent) {
    await loadReference();
    await Promise.all([loadTasks(), loadCollabs()]);
    if (state.profile) {
      var fresh = profileById(state.profile.id);
      if (fresh) state.profile = fresh;
    }
    if (!silent) renderUserChip();
  }

  /* ------------------------------------------------------------------------
   * 6. 셸 · 네비게이션
   * ---------------------------------------------------------------------- */
  function renderUserChip() {
    var root = $('userChip');
    if (!root || !state.profile) return;
    var p = state.profile;
    var team = p.team_id ? teamName(p.team_id) : '';
    root.innerHTML = '<span class="user-name">' + esc(p.full_name || p.email || '') + '</span>' +
      '<span class="role-pill role-' + esc(p.role) + '">' + esc(ROLE_SHORT[p.role] || p.role) + '</span>' +
      (team ? '<span class="team-pill">' + esc(team) + '</span>' : '');
  }

  function allowedViews() {
    var role = state.profile ? state.profile.role : '';
    return VIEWS.filter(function (v) { return v.roles.indexOf(role) !== -1; });
  }

  function renderNav() {
    var root = $('navRoot');
    if (!root) return;
    root.innerHTML = allowedViews().map(function (v) {
      return '<button type="button" class="nav-btn' + (state.view === v.id ? ' active' : '') + '" data-action="nav" data-view="' + v.id + '">' +
        '<span class="nav-ko">' + esc(v.ko) + '</span><span class="nav-en">' + esc(v.en) + '</span></button>';
    }).join('');
  }

  function switchView(view) {
    var ok = allowedViews().some(function (v) { return v.id === view; });
    if (!ok) view = 'board';
    state.view = view;
    state.viewSeq++;
    renderNav();
    renderCurrentView();
    try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (e) { /* ignore */ }
  }

  function renderCurrentView() {
    if (!state.profile) return;
    if (state.view === 'board') renderBoard();
    else if (state.view === 'collabs') renderCollabs();
    else if (state.view === 'summary') { renderSummary(); }
    else if (state.view === 'allowance') { renderAllowance(); }
    else if (state.view === 'admin') renderAdmin();
  }

  /* ------------------------------------------------------------------------
   * 7. 업무 보드
   * ---------------------------------------------------------------------- */
  function getFilteredTasks() {
    var f = state.filters;
    var q = String(f.search || '').trim().toLowerCase();
    return state.tasks.filter(function (t) {
      if (f.team_id && t.team_id !== f.team_id) return false;
      if (f.assignee_id && t.assignee_id !== f.assignee_id) return false;
      if (f.category && t.category !== f.category) return false;
      if (f.mine && state.profile && t.assignee_id !== state.profile.id) return false;
      if (q) {
        var hay = [t.title, t.description, t.assignee ? t.assignee.full_name : '', t.assigner ? t.assigner.full_name : '', t.team ? t.team.name : ''].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function optionsHtml(items, selected, placeholder) {
    var h = '';
    var sel = selected == null ? '' : String(selected);
    if (placeholder !== null && typeof placeholder !== 'undefined') {
      h += '<option value="">' + esc(placeholder) + '</option>';
    }
    items.forEach(function (it) {
      var val = String(it.value == null ? '' : it.value);
      h += '<option value="' + esc(val) + '"' + (val === sel ? ' selected' : '') + '>' + esc(it.label) + '</option>';
    });
    return h;
  }

  function renderBoardFilters() {
    var f = state.filters;
    var h = '<div class="toolbar">';
    if (isAdmin()) {
      h += '<label class="filter"><span>팀</span><select data-change="filter-team">' +
        optionsHtml(state.teams.map(function (t) { return { value: t.id, label: t.name }; }), f.team_id, '전체 팀') +
        '</select></label>';
    }
    if (isAdmin() || isManager()) {
      var opts = state.profiles.filter(function (p) {
        if (p.active === false) return false;
        if (isAdmin()) return true;
        return p.team_id === state.profile.team_id || p.id === state.profile.id;
      }).map(function (p) { return { value: p.id, label: p.full_name + ' · ' + (ROLE_SHORT[p.role] || '') }; });
      h += '<label class="filter"><span>담당자</span><select data-change="filter-assignee">' +
        optionsHtml(opts, f.assignee_id, '전체') + '</select></label>';
      h += '<label class="check"><input type="checkbox" data-change="filter-mine"' + (f.mine ? ' checked' : '') + '><span>내 업무만</span></label>';
    }
    h += '<label class="filter"><span>분류</span><select data-change="filter-category">' +
      optionsHtml(Object.keys(CATEGORY).map(function (k) { return { value: k, label: CATEGORY[k].ko + ' · ' + CATEGORY[k].en }; }), f.category, '전체') +
      '</select></label>';
    h += '<label class="filter search"><span>검색</span><input id="board-search" type="search" data-input="board-search" placeholder="제목·담당자·고객명 검색" value="' + esc(f.search) + '"></label>';
    var active = !!(f.team_id || f.assignee_id || f.category || f.search || f.mine);
    if (active) h += '<button type="button" class="btn ghost small" data-action="clear-filters">필터 초기화</button>';
    h += '</div>';
    return h;
  }

  function boardCompare(a, b) {
    var oa = Number(a.board_order || 0), ob = Number(b.board_order || 0);
    if (oa !== ob) return oa - ob;
    return String(a.created_at).localeCompare(String(b.created_at));
  }

  function renderTaskCard(t) {
    var assignee = t.assignee || profileById(t.assignee_id) || { full_name: '알 수 없음' };
    var assigner = t.assigner || profileById(t.assigner_id) || { full_name: '알 수 없음' };
    var overdue = t.due_date && t.status !== 'done' && String(t.due_date).slice(0, 10) < todayKSTStr();
    var msgCount = countOf(t.messages);
    var attCount = countOf(t.attachments);
    return '<article class="card" draggable="true" data-action="open-task" data-id="' + esc(t.id) + '">' +
      '<div class="card-tags">' +
        '<span class="tag cat-' + esc(t.category) + '">' + esc(CATEGORY[t.category].ko) + '</span>' +
        '<span class="tag prio-' + esc(t.priority) + '">' + esc(PRIORITY[t.priority].ko) + '</span>' +
      '</div>' +
      '<h3 class="card-title">' + esc(t.title) + '</h3>' +
      '<div class="card-people"><span>담당 <b>' + esc(assignee.full_name) + '</b></span><span>요청 <b>' + esc(assigner.full_name) + '</b></span></div>' +
      '<div class="card-chips">' +
        (t.team ? '<span class="chip">' + esc(t.team.name) + '</span>' : '') +
        '<span class="chip stage-' + esc(t.decision_stage) + '">' + esc(DECISION[t.decision_stage].ko) + '</span>' +
        (t.due_date ? '<span class="chip' + (overdue ? ' overdue' : '') + '">마감 ' + esc(fmtDate(t.due_date)) + '</span>' : '') +
      '</div>' +
      '<div class="card-foot">' +
        '<select class="status-select" data-change="task-status" data-id="' + esc(t.id) + '" aria-label="상태 변경">' +
          STATUS_ORDER.map(function (s) { return '<option value="' + s + '"' + (s === t.status ? ' selected' : '') + '>' + esc(STATUS[s].ko) + '</option>'; }).join('') +
        '</select>' +
        '<span class="counts" title="메시지 · 첨부파일">메시지 ' + msgCount + ' · 첨부 ' + attCount + '</span>' +
      '</div>' +
    '</article>';
  }

  function boardColumnsHtml() {
    var filtered = getFilteredTasks();
    var html = '<div class="board" data-board="tasks">';
    STATUS_ORDER.forEach(function (st) {
      var colTasks = filtered.filter(function (t) { return t.status === st; }).sort(boardCompare);
      html += '<section class="column" data-status="' + st + '" aria-label="' + esc(STATUS[st].ko) + '">' +
        '<header class="column-head">' +
          '<div class="col-title"><span class="status-dot dot-' + st + '"></span><b>' + esc(STATUS[st].ko) + '</b><span class="sub">' + esc(STATUS[st].en) + '</span><span class="col-count">' + colTasks.length + '</span></div>' +
          '<button type="button" class="icon-btn small" data-action="new-task" data-status="' + st + '" title="이 열에 새 업무" aria-label="' + esc(STATUS[st].ko) + '에 새 업무">＋</button>' +
        '</header>' +
        '<div class="cards">' + (colTasks.length ? colTasks.map(renderTaskCard).join('') : '<div class="empty-col">업무 없음</div>') + '</div>' +
      '</section>';
    });
    html += '</div>';
    return html;
  }

  function renderBoard() {
    var root = $('viewRoot');
    if (!root) return;
    root.innerHTML = '<div class="view-head">' +
        '<div><h1>업무 보드 <span class="sub">Tasks</span></h1><p class="muted">드래그하거나 카드의 상태를 바꿔 이동하세요. 카드를 누르면 메시지·첨부를 볼 수 있습니다.</p></div>' +
        '<div class="view-actions"><button type="button" class="btn primary" data-action="new-task">＋ 새 업무</button></div>' +
      '</div>' +
      renderBoardFilters() +
      '<div id="board-area">' + boardColumnsHtml() + '</div>';
  }

  function refreshBoardArea() {
    var area = $('board-area');
    if (area) area.innerHTML = boardColumnsHtml();
  }

  async function moveTask(id, status) {
    var t = findTask(id);
    if (!t) throw new Error('업무를 찾을 수 없습니다.');
    if (t.status === status) return;
    if (!STATUS[status]) throw new Error('올바르지 않은 상태입니다.');
    var max = -1;
    state.tasks.forEach(function (x) {
      if (x.status === status && Number(x.board_order || 0) > max) max = Number(x.board_order || 0);
    });
    try {
      await updateRow('tasks', id, { status: status, board_order: max + 1 });
    } catch (err) {
      renderCurrentView();
      if (state.modal) renderModal();
      throw err;
    }
    await loadTasks();
    if (state.modal && state.modal.type === 'task' && state.modal.id === id) renderModal();
    renderCurrentView();
    showToast('“' + t.title + '” → ' + STATUS[status].ko, 'success');
  }

  /* ------------------------------------------------------------------------
   * 8. 협업 요청
   * ---------------------------------------------------------------------- */
  function getFilteredCollabs() {
    return state.collabs.filter(function (c) {
      if (!state.profile) return false;
      if (state.collabFocus === 'sent') return c.requester_id === state.profile.id;
      if (state.collabFocus === 'received') return c.collaborator_id === state.profile.id;
      return true;
    });
  }

  function renderCollabCard(c) {
    var req = c.requester || profileById(c.requester_id) || { full_name: '알 수 없음' };
    var col = c.collaborator || profileById(c.collaborator_id) || { full_name: '알 수 없음' };
    var overdue = c.due_date && c.status !== 'done' && String(c.due_date).slice(0, 10) < todayKSTStr();
    return '<article class="card" draggable="true" data-action="open-collab" data-id="' + esc(c.id) + '">' +
      '<div class="card-tags">' +
        '<span class="tag prio-' + esc(c.priority) + '">' + esc(PRIORITY[c.priority].ko) + '</span>' +
        (c.due_date ? '<span class="tag ' + (overdue ? 'prio-urgent' : 'cat-general') + '">마감 ' + esc(fmtDate(c.due_date)) + '</span>' : '') +
      '</div>' +
      '<h3 class="card-title">' + esc(c.title) + '</h3>' +
      '<div class="card-people"><span>요청 <b>' + esc(req.full_name) + '</b></span><span>→ 협업 <b>' + esc(col.full_name) + '</b></span></div>' +
      (c.description ? '<div class="muted" style="font-size:12.5px">' + esc(c.description.length > 90 ? c.description.slice(0, 90) + '…' : c.description) + '</div>' : '') +
      '<div class="card-foot">' +
        '<select class="status-select" data-change="collab-status" data-id="' + esc(c.id) + '" aria-label="협업 상태 변경">' +
          COLLAB_STATUS_ORDER.map(function (s) { return '<option value="' + s + '"' + (s === c.status ? ' selected' : '') + '>' + esc(COLLAB_STATUS[s].ko) + '</option>'; }).join('') +
        '</select>' +
        '<span class="counts">메시지 ' + countOf(c.messages) + ' · 첨부 ' + countOf(c.attachments) + '</span>' +
      '</div>' +
    '</article>';
  }

  function renderCollabs() {
    var root = $('viewRoot');
    if (!root) return;
    var list = getFilteredCollabs();
    var focus = state.collabFocus;
    var html = '<div class="view-head">' +
      '<div><h1>협업 요청 <span class="sub">Collaborations</span></h1><p class="muted">누구에게든 협업을 요청할 수 있습니다. 요청자·협업자·해당 팀 매니저·BM·RM만 볼 수 있습니다.</p></div>' +
      '<div class="view-actions"><button type="button" class="btn primary" data-action="new-collab">＋ 새 협업 요청</button></div>' +
    '</div>';
    html += '<div class="toolbar">' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
        '<button type="button" class="btn small' + (focus === 'all' ? ' primary' : '') + '" data-action="collab-focus" data-focus="all">전체</button>' +
        '<button type="button" class="btn small' + (focus === 'sent' ? ' primary' : '') + '" data-action="collab-focus" data-focus="sent">내가 요청</button>' +
        '<button type="button" class="btn small' + (focus === 'received' ? ' primary' : '') + '" data-action="collab-focus" data-focus="received">나에게 요청</button>' +
      '</div>' +
      '<span class="form-hint">카드의 상태를 바꾸거나 드래그해 이동하세요.</span>' +
    '</div>';
    html += '<div class="board" data-board="collabs">';
    COLLAB_STATUS_ORDER.forEach(function (st) {
      var colList = list.filter(function (c) { return c.status === st; });
      html += '<section class="column" data-status="' + st + '" aria-label="' + esc(COLLAB_STATUS[st].ko) + '">' +
        '<header class="column-head"><div class="col-title"><span class="status-dot ' + (COLLAB_DOT[st] || '') + '"></span><b>' + esc(COLLAB_STATUS[st].ko) + '</b><span class="sub">' + esc(COLLAB_STATUS[st].en) + '</span><span class="col-count">' + colList.length + '</span></div></header>' +
        '<div class="cards">' + (colList.length ? colList.map(renderCollabCard).join('') : '<div class="empty-col">요청 없음</div>') + '</div>' +
      '</section>';
    });
    html += '</div>';
    root.innerHTML = html;
  }

  async function moveCollab(id, status) {
    var c = findCollab(id);
    if (!c) throw new Error('협업 요청을 찾을 수 없습니다.');
    if (c.status === status) return;
    if (!COLLAB_STATUS[status]) throw new Error('올바르지 않은 상태입니다.');
    try {
      await updateRow('collaborations', id, { status: status });
    } catch (err) {
      renderCurrentView();
      if (state.modal) renderModal();
      throw err;
    }
    await loadCollabs();
    if (state.modal && state.modal.type === 'collab' && state.modal.id === id) renderModal();
    renderCurrentView();
    showToast('협업 “' + c.title + '” → ' + COLLAB_STATUS[status].ko, 'success');
  }

  /* ------------------------------------------------------------------------
   * 9. 모달 공통 · 카드 상세 · 메시지 · 첨부
   * ---------------------------------------------------------------------- */
  function modalShell(inner, opts) {
    return '<div class="modal-backdrop"><div class="modal' + (opts && opts.wide ? ' modal-wide' : '') + '" role="dialog" aria-modal="true">' + inner + '</div></div>';
  }

  function missingModal(msg) {
    return modalShell('<div class="modal-head"><h2 class="modal-title">' + esc(msg) + '</h2><button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">×</button></div>' +
      '<div class="modal-body"><button type="button" class="btn" data-action="close-modal">닫기</button></div>');
  }

  function infoItem(k, vHtml) {
    return '<div class="info-item"><span class="k">' + esc(k) + '</span><div class="v">' + vHtml + '</div></div>';
  }

  function renderModal() {
    var root = $('modalRoot');
    if (!root) return;
    var m = state.modal;
    if (!m) {
      root.innerHTML = '';
      document.body.classList.remove('modal-open');
      return;
    }
    document.body.classList.add('modal-open');
    var html = '';
    if (m.type === 'task') html = taskModalHtml(m);
    else if (m.type === 'collab') html = collabModalHtml(m);
    else if (m.type === 'newTask') html = newTaskModalHtml(m);
    else if (m.type === 'newCollab') html = newCollabModalHtml();
    root.innerHTML = html;
  }

  function closeModal() {
    state.modal = null;
    renderModal();
  }

  async function fetchCardThread(kind, id) {
    var col = kind === 'task' ? 'task_id' : 'collaboration_id';
    var msgRes = await sb().from('messages')
      .select('*, author:profiles!messages_author_id_fkey(id, full_name, role)')
      .eq(col, id).order('created_at', { ascending: true });
    if (msgRes.error) throw msgRes.error;
    var attRes = await sb().from('attachments')
      .select('*, uploader:profiles!attachments_uploader_id_fkey(id, full_name)')
      .eq(col, id).order('created_at', { ascending: true });
    if (attRes.error) throw attRes.error;
    return { messages: msgRes.data || [], attachments: attRes.data || [] };
  }

  async function openCard(kind, id) {
    var exists = kind === 'task' ? findTask(id) : findCollab(id);
    if (!exists) {
      showToast('항목을 찾을 수 없거나 볼 권한이 없습니다.', 'error');
      return;
    }
    var m = { type: kind, id: id, loading: true, edit: false, messages: [], attachments: [], uploading: false };
    state.modal = m;
    renderModal();
    try {
      var data = await fetchCardThread(kind, id);
      if (state.modal !== m) return;
      m.messages = data.messages;
      m.attachments = data.attachments;
      m.loading = false;
      renderModal();
    } catch (err) {
      if (state.modal === m) { m.loading = false; renderModal(); }
      throw err;
    }
  }

  async function refreshModalThread() {
    var m = state.modal;
    if (!m || (m.type !== 'task' && m.type !== 'collab')) return;
    var data = await fetchCardThread(m.type, m.id);
    if (state.modal !== m) return;
    m.messages = data.messages;
    m.attachments = data.attachments;
    m.loading = false;
    renderModal();
  }

  function threadHtml(kind, id, m) {
    var h = '<div class="thread-section">';
    if (m.loading) return h + '<div class="loading">불러오는 중…</div></div>';
    var msgs = m.messages || [];
    var atts = m.attachments || [];

    h += '<div class="section-title"><span>메시지 <span class="count">' + msgs.length + '</span></span></div>';
    h += '<div class="thread">';
    if (!msgs.length) h += '<div class="thread-empty">아직 메시지가 없습니다. 첫 메시지를 남겨 보세요.</div>';
    msgs.forEach(function (msg) {
      var author = msg.author || { full_name: '알 수 없음', role: '' };
      var canDel = state.profile && (msg.author_id === state.profile.id || isAdmin());
      h += '<div class="msg">' +
        '<div class="msg-head"><span class="msg-author">' + esc(author.full_name) + '</span>' +
          (author.role ? '<span class="chip">' + esc(ROLE_SHORT[author.role] || author.role) + '</span>' : '') +
          '<span>' + esc(fmtShortDateTime(msg.created_at)) + '</span>' +
          (canDel ? '<button type="button" class="link-btn danger msg-del" data-action="message-delete" data-id="' + esc(msg.id) + '">삭제</button>' : '') +
        '</div>' +
        '<div class="msg-body">' + esc(msg.body) + '</div>' +
      '</div>';
    });
    h += '</div>';
    h += '<form class="msg-form" data-form="message" data-kind="' + esc(kind) + '">' +
      '<textarea name="body" maxlength="5000" placeholder="메시지를 입력하세요… (Enter는 줄바꿈, 보내기는 버튼)" required></textarea>' +
      '<div class="form-actions"><button type="submit" class="btn primary small">메시지 보내기</button></div>' +
    '</form>';

    h += '<div class="section-title" style="margin-top:6px"><span>첨부파일 <span class="count">' + atts.length + '</span></span></div>';
    h += '<div class="att-list">';
    if (!atts.length) h += '<div class="thread-empty">첨부파일이 없습니다.</div>';
    atts.forEach(function (a) {
      var up = a.uploader || { full_name: '알 수 없음' };
      var canDel = state.profile && (a.uploader_id === state.profile.id || isAdmin());
      h += '<div class="att">' +
        '<div class="att-name">' + esc(a.file_name) +
          '<div class="att-meta">' + esc(fmtBytes(a.file_size)) + ' · ' + esc(up.full_name) + ' · ' + esc(fmtShortDateTime(a.created_at)) + '</div>' +
        '</div>' +
        '<button type="button" class="btn small" data-action="download-attachment" data-id="' + esc(a.id) + '">다운로드</button>' +
        (canDel ? '<button type="button" class="btn small danger-ghost" data-action="attachment-delete" data-id="' + esc(a.id) + '">삭제</button>' : '') +
      '</div>';
    });
    h += '</div>';
    h += '<div class="upload-row">' +
      '<label class="btn small file-pick">＋ 파일 첨부<input type="file" multiple data-change="upload-files"></label>' +
      (m.uploading ? '<span class="upload-status">업로드 중…</span>' : '<span class="upload-status">파일당 최대 25MB</span>') +
    '</div>';
    h += '</div>';
    return h;
  }

  async function handleUpload(input) {
    var m = state.modal;
    if (!m || (m.type !== 'task' && m.type !== 'collab')) return;
    var files = Array.prototype.slice.call(input.files || []);
    if (!files.length) return;
    m.uploading = true;
    renderModal();
    var kind = m.type === 'task' ? 'tasks' : 'collaborations';
    var col = m.type === 'task' ? 'task_id' : 'collaboration_id';
    try {
      for (var i = 0; i < files.length; i++) {
        var file = files[i];
        if (file.size > 25 * 1024 * 1024) throw new Error('파일 크기는 25MB 이하만 업로드할 수 있습니다: ' + file.name);
        var safe = String(file.name || 'file').replace(/[^\w.\-가-힣() ]+/g, '_').slice(-80) || 'file';
        var path = kind + '/' + m.id + '/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + safe;
        var up = await sb().storage.from('attachments').upload(path, file, {
          cacheControl: '3600', upsert: false, contentType: file.type || 'application/octet-stream'
        });
        if (up.error) throw up.error;
        var payload = {
          uploader_id: state.profile.id,
          file_name: file.name || safe,
          file_path: path,
          file_size: file.size || 0,
          mime_type: file.type || 'application/octet-stream'
        };
        payload[col] = m.id;
        var ins = await sb().from('attachments').insert(payload).select('id');
        if (ins.error) {
          try { await sb().storage.from('attachments').remove([path]); } catch (e) { /* ignore */ }
          throw ins.error;
        }
      }
      if (state.modal !== m) {
        if (m.type === 'task') await loadTasks(); else await loadCollabs();
        renderCurrentView();
        return;
      }
      if (m.type === 'task') await loadTasks(); else await loadCollabs();
      var data = await fetchCardThread(m.type, m.id);
      m.messages = data.messages;
      m.attachments = data.attachments;
      m.uploading = false;
      renderModal();
      renderCurrentView();
      showToast('파일 ' + files.length + '개를 첨부했습니다.', 'success');
    } catch (err) {
      m.uploading = false;
      if (state.modal === m) renderModal();
      throw err;
    }
  }

  async function downloadAttachment(id) {
    var m = state.modal;
    if (!m) return;
    var att = null;
    (m.attachments || []).forEach(function (a) { if (a.id === id) att = a; });
    if (!att) throw new Error('첨부파일을 찾을 수 없습니다.');
    var res = await sb().storage.from('attachments').download(att.file_path);
    if (res.error) throw res.error;
    var url = URL.createObjectURL(res.data);
    var a = document.createElement('a');
    a.href = url;
    a.download = att.file_name || 'download';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } }, 5000);
  }

  /* --- 업무 상세/편집 --- */
  function decisionBarHtml(t) {
    var h = '<div class="decision-bar"><span class="decision-label">결정 단계</span>' +
      '<span class="chip stage-' + esc(t.decision_stage) + '">' + esc(DECISION[t.decision_stage].ko) + '</span>';
    if (isAdmin()) {
      if (t.decision_stage === 'pending') {
        h += '<button type="button" class="btn small" data-action="decision" data-stage="bm_review">BM 검토로</button>';
      }
      if (t.decision_stage === 'bm_review') {
        if (isRM()) h += '<button type="button" class="btn small primary" data-action="decision" data-stage="rm_approved">RM 최종승인</button>';
        h += '<button type="button" class="btn small ghost" data-action="decision" data-stage="pending">대기로</button>';
        if (!isRM()) h += '<span class="form-hint">최종승인은 RM만 할 수 있습니다.</span>';
      }
      if (t.decision_stage === 'rm_approved') {
        h += '<span class="form-hint">RM 최종승인 완료</span>';
        if (isRM()) h += '<button type="button" class="btn small ghost" data-action="decision" data-stage="pending">승인 취소</button>';
      }
    } else {
      h += '<span class="form-hint">결정은 BM 검토 후 RM이 최종승인합니다.</span>';
    }
    h += '</div>';
    return h;
  }

  function taskEditFormHtml(t) {
    var admin = isAdmin();
    var assignees = assignableProfiles();
    var hasCurrent = assignees.some(function (p) { return p.id === t.assignee_id; });
    if (!hasCurrent) {
      var cp = profileById(t.assignee_id);
      if (cp) assignees = [cp].concat(assignees);
    }
    var cur = t.decision_stage;
    var stageOpts = '<option value="pending"' + (cur === 'pending' ? ' selected' : '') + '>결정 대기</option>' +
      '<option value="bm_review"' + (cur === 'bm_review' ? ' selected' : '') + '>BM 검토</option>' +
      ((isRM() || cur === 'rm_approved') ? '<option value="rm_approved"' + (cur === 'rm_approved' ? ' selected' : '') + '>RM 최종승인</option>' : '');
    return '<form class="form-grid" data-form="task-save">' +
      '<label class="field full"><span>제목 *</span><input name="title" maxlength="200" required value="' + esc(t.title) + '"></label>' +
      '<label class="field full"><span>설명</span><textarea name="description">' + esc(t.description || '') + '</textarea></label>' +
      '<label class="field"><span>담당자 (Assignee)</span><select name="assignee_id"' + (admin ? ' data-change="task-form-assignee"' : '') + '>' +
        assignees.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === t.assignee_id ? ' selected' : '') + '>' + esc(p.full_name) + ' · ' + esc(ROLE_SHORT[p.role] || '') + '</option>'; }).join('') +
      '</select></label>' +
      (admin
        ? '<label class="field"><span>팀 (Team)</span><select name="team_id" id="task-form-team">' + optionsHtml(state.teams.map(function (x) { return { value: x.id, label: x.name }; }), t.team_id || '', '팀 없음') + '</select></label>'
        : '<div class="field"><span>팀 (Team)</span><div class="readonly-value">' + esc(t.team ? t.team.name : '팀 없음') + '</div></div>') +
      '<label class="field"><span>분류 (Category)</span><select name="category">' + Object.keys(CATEGORY).map(function (k) { return '<option value="' + k + '"' + (t.category === k ? ' selected' : '') + '>' + esc(CATEGORY[k].ko + ' · ' + CATEGORY[k].en) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>우선순위 (Priority)</span><select name="priority">' + Object.keys(PRIORITY).map(function (k) { return '<option value="' + k + '"' + (t.priority === k ? ' selected' : '') + '>' + esc(PRIORITY[k].ko) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>상태 (Status)</span><select name="status">' + STATUS_ORDER.map(function (k) { return '<option value="' + k + '"' + (t.status === k ? ' selected' : '') + '>' + esc(STATUS[k].ko) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>마감일 (Due date)</span><input type="date" name="due_date" value="' + esc(t.due_date ? String(t.due_date).slice(0, 10) : '') + '"></label>' +
      (admin ? '<label class="field"><span>결정 단계 (Decision)</span><select name="decision_stage">' + stageOpts + '</select></label>' : '') +
      '<div class="form-actions field full"><button type="button" class="btn ghost small" data-action="task-edit-cancel">취소</button><button type="submit" class="btn primary small">저장</button></div>' +
    '</form>';
  }

  function taskModalHtml(m) {
    var t = findTask(m.id);
    if (!t) return missingModal('업무를 찾을 수 없습니다');
    var canChangeStatus = canEditTask(t);
    var editable = canEditTaskDetails(t);
    var head = '<div class="modal-head">' +
      '<div class="modal-head-title">' +
        '<div class="card-tags"><span class="tag cat-' + esc(t.category) + '">' + esc(CATEGORY[t.category].ko) + '</span><span class="tag prio-' + esc(t.priority) + '">' + esc(PRIORITY[t.priority].ko) + '</span></div>' +
        '<h2 class="modal-title">' + esc(t.title) + '</h2>' +
      '</div>' +
      '<button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">×</button>' +
    '</div>';
    var body = '<div class="modal-body">';
    if (m.edit && editable) {
      body += taskEditFormHtml(t);
    } else {
      if (t.description) body += '<p class="modal-desc">' + esc(t.description) + '</p>';
      body += '<div class="info-grid">' +
        infoItem('담당자 (Assignee)', esc(nameOf(t.assignee, t.assignee_id))) +
        infoItem('요청자 (Assigner)', esc(nameOf(t.assigner, t.assigner_id))) +
        infoItem('팀 (Team)', esc(t.team ? t.team.name : '팀 없음')) +
        infoItem('마감일 (Due)', t.due_date ? esc(fmtDate(t.due_date)) : '—') +
        infoItem('생성일', esc(fmtDateTime(t.created_at))) +
        (t.completed_at ? infoItem('완료일', esc(fmtDateTime(t.completed_at))) : '') +
      '</div>';
      body += '<div class="info-grid">' +
        '<div class="info-item"><span class="k">상태 (Status)</span><select data-change="task-status" data-id="' + esc(t.id) + '" aria-label="상태 변경"' + (canChangeStatus ? '' : ' disabled') + '>' +
          STATUS_ORDER.map(function (k) { return '<option value="' + k + '"' + (t.status === k ? ' selected' : '') + '>' + esc(STATUS[k].ko) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="info-item"><span class="k">결정 단계 (Decision)</span><div class="v">' + esc(DECISION[t.decision_stage].ko) + '</div></div>' +
        '<div class="info-item"><span class="k">분류 (Category)</span><div class="v">' + esc(CATEGORY[t.category].ko) + ' · ' + esc(CATEGORY[t.category].en) + '</div></div>' +
        '<div class="info-item"><span class="k">우선순위 (Priority)</span><div class="v">' + esc(PRIORITY[t.priority].ko) + '</div></div>' +
      '</div>';
      body += decisionBarHtml(t);
      if (editable || canDeleteTask(t)) {
        body += '<div class="modal-actions">' +
          (editable ? '<button type="button" class="btn ghost small" data-action="task-edit">업무 수정</button>' : '<span></span>') +
          (canDeleteTask(t) ? '<button type="button" class="btn danger-ghost small" data-action="task-delete">업무 삭제</button>' : '') +
        '</div>';
      }
    }
    body += threadHtml('task', t.id, m);
    body += '</div>';
    return modalShell(head + body, { wide: true });
  }

  /* --- 새 업무 --- */
  function openNewTask(presetStatus) {
    state.modal = { type: 'newTask', presetStatus: presetStatus || 'todo' };
    renderModal();
  }

  function newTaskModalHtml(m) {
    var admin = isAdmin();
    var assignees = assignableProfiles();
    var defaultAssignee = state.profile.id;
    var defaultTeam = state.profile.team_id || '';
    var preset = m.presetStatus || 'todo';
    var head = '<div class="modal-head">' +
      '<div class="modal-head-title"><h2 class="modal-title">새 업무 만들기</h2><span class="sub">New Task</span></div>' +
      '<button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">×</button>' +
    '</div>';
    return modalShell(head +
      '<form class="modal-body" data-form="task-create"><div class="form-grid">' +
        '<label class="field full"><span>제목 *</span><input name="title" maxlength="200" required placeholder="예: OO님 상담 미팅 준비"></label>' +
        '<label class="field full"><span>설명</span><textarea name="description" placeholder="업무 내용, 고객명, 참고사항을 적어 주세요."></textarea></label>' +
        '<label class="field"><span>담당자 (Assignee)</span><select name="assignee_id"' + (admin ? ' data-change="task-form-assignee"' : '') + '>' +
          assignees.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === defaultAssignee ? ' selected' : '') + '>' + esc(p.full_name) + (p.id === state.profile.id ? ' (나)' : '') + ' · ' + esc(ROLE_SHORT[p.role] || '') + '</option>'; }).join('') +
        '</select></label>' +
        (admin
          ? '<label class="field"><span>팀 (Team)</span><select name="team_id" id="task-form-team">' + optionsHtml(state.teams.map(function (t) { return { value: t.id, label: t.name }; }), defaultTeam, '팀 없음') + '</select></label>'
          : '<div class="field"><span>팀 (Team)</span><div class="readonly-value">' + esc(teamName(defaultTeam) || '팀 없음') + '</div></div>') +
        '<label class="field"><span>분류 (Category · 수당 연동)</span><select name="category">' +
          Object.keys(CATEGORY).map(function (k) { return '<option value="' + k + '"' + (k === 'general' ? ' selected' : '') + '>' + esc(CATEGORY[k].ko + ' · ' + CATEGORY[k].en) + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="field"><span>우선순위 (Priority)</span><select name="priority">' +
          Object.keys(PRIORITY).map(function (k) { return '<option value="' + k + '"' + (k === 'medium' ? ' selected' : '') + '>' + esc(PRIORITY[k].ko) + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="field"><span>상태 (Status)</span><select name="status">' +
          STATUS_ORDER.map(function (k) { return '<option value="' + k + '"' + (k === preset ? ' selected' : '') + '>' + esc(STATUS[k].ko) + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="field"><span>마감일 (Due date)</span><input type="date" name="due_date"></label>' +
      '</div>' +
      '<div class="form-actions"><button type="button" class="btn ghost" data-action="close-modal">취소</button><button type="submit" class="btn primary">업무 만들기</button></div>' +
      '</form>');
  }

  /* --- 협업 요청 상세/편집/생성 --- */
  function collabEditFormHtml(c) {
    return '<form class="form-grid" data-form="collab-save">' +
      '<label class="field full"><span>제목 *</span><input name="title" maxlength="200" required value="' + esc(c.title) + '"></label>' +
      '<label class="field full"><span>설명</span><textarea name="description">' + esc(c.description || '') + '</textarea></label>' +
      '<label class="field"><span>상태 (Status)</span><select name="status">' +
        COLLAB_STATUS_ORDER.map(function (k) { return '<option value="' + k + '"' + (c.status === k ? ' selected' : '') + '>' + esc(COLLAB_STATUS[k].ko) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field"><span>우선순위 (Priority)</span><select name="priority">' +
        Object.keys(PRIORITY).map(function (k) { return '<option value="' + k + '"' + (c.priority === k ? ' selected' : '') + '>' + esc(PRIORITY[k].ko) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field"><span>마감일 (Due date)</span><input type="date" name="due_date" value="' + esc(c.due_date ? String(c.due_date).slice(0, 10) : '') + '"></label>' +
      '<div class="form-actions field full"><button type="button" class="btn ghost small" data-action="collab-edit-cancel">취소</button><button type="submit" class="btn primary small">저장</button></div>' +
    '</form>';
  }

  function collabModalHtml(m) {
    var c = findCollab(m.id);
    if (!c) return missingModal('협업 요청을 찾을 수 없습니다');
    var req = c.requester || profileById(c.requester_id) || { full_name: '알 수 없음' };
    var col = c.collaborator || profileById(c.collaborator_id) || { full_name: '알 수 없음' };
    var reqTeamId = req.team_id || (profileById(c.requester_id) ? profileById(c.requester_id).team_id : null);
    var colTeamId = col.team_id || (profileById(c.collaborator_id) ? profileById(c.collaborator_id).team_id : null);
    var reqTeam = reqTeamId ? teamName(reqTeamId) : '';
    var colTeam = colTeamId ? teamName(colTeamId) : '';
    var head = '<div class="modal-head">' +
      '<div class="modal-head-title">' +
        '<div class="card-tags"><span class="tag prio-' + esc(c.priority) + '">' + esc(PRIORITY[c.priority].ko) + '</span><span class="chip">협업 요청</span></div>' +
        '<h2 class="modal-title">' + esc(c.title) + '</h2>' +
      '</div>' +
      '<button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">×</button>' +
    '</div>';
    var body = '<div class="modal-body">';
    if (m.edit) {
      body += collabEditFormHtml(c);
    } else {
      if (c.description) body += '<p class="modal-desc">' + esc(c.description) + '</p>';
      body += '<div class="info-grid">' +
        infoItem('요청자 (Requester)', esc(req.full_name) + (reqTeam ? ' <span class="muted">· ' + esc(reqTeam) + '</span>' : '')) +
        infoItem('협업자 (Collaborator)', esc(col.full_name) + (colTeam ? ' <span class="muted">· ' + esc(colTeam) + '</span>' : '')) +
        infoItem('마감일 (Due)', c.due_date ? esc(fmtDate(c.due_date)) : '—') +
        infoItem('생성일', esc(fmtDateTime(c.created_at))) +
        (c.completed_at ? infoItem('완료일', esc(fmtDateTime(c.completed_at))) : '') +
      '</div>';
      body += '<div class="info-grid">' +
        '<div class="info-item"><span class="k">상태 (Status)</span><select data-change="collab-status" data-id="' + esc(c.id) + '" aria-label="협업 상태 변경">' +
          COLLAB_STATUS_ORDER.map(function (k) { return '<option value="' + k + '"' + (c.status === k ? ' selected' : '') + '>' + esc(COLLAB_STATUS[k].ko) + '</option>'; }).join('') +
        '</select></div>' +
        '<div class="info-item"><span class="k">우선순위 (Priority)</span><div class="v">' + esc(PRIORITY[c.priority].ko) + '</div></div>' +
      '</div>';
      body += '<div class="modal-actions">' +
        '<button type="button" class="btn ghost small" data-action="collab-edit">수정</button>' +
        (canDeleteCollab(c) ? '<button type="button" class="btn danger-ghost small" data-action="collab-delete">삭제</button>' : '') +
      '</div>';
    }
    body += threadHtml('collab', c.id, m);
    body += '</div>';
    return modalShell(head + body, { wide: true });
  }

  function openNewCollab() {
    state.modal = { type: 'newCollab' };
    renderModal();
  }

  function newCollabModalHtml() {
    var candidates = state.profiles.filter(function (p) { return p.active !== false && p.id !== state.profile.id; });
    candidates.sort(function (a, b) { return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ko'); });
    var head = '<div class="modal-head">' +
      '<div class="modal-head-title"><h2 class="modal-title">새 협업 요청</h2><span class="sub">New Collaboration Request</span></div>' +
      '<button type="button" class="modal-close" data-action="close-modal" aria-label="닫기">×</button>' +
    '</div>';
    return modalShell(head +
      '<form class="modal-body" data-form="collab-create"><div class="form-grid">' +
        '<label class="field full"><span>제목 *</span><input name="title" maxlength="200" required placeholder="예: OO 고객 상담 통역 협조 요청"></label>' +
        '<label class="field full"><span>설명</span><textarea name="description" placeholder="무엇을 함께하면 좋을지 적어 주세요."></textarea></label>' +
        '<label class="field full"><span>협업 대상 (Collaborator) *</span><select name="collaborator_id" required><option value="">선택하세요</option>' +
          candidates.map(function (p) {
            return '<option value="' + esc(p.id) + '">' + esc(p.full_name) + ' · ' + esc(ROLE_SHORT[p.role] || '') + (p.team_id ? ' · ' + esc(teamName(p.team_id)) : '') + '</option>';
          }).join('') +
        '</select></label>' +
        '<label class="field"><span>우선순위</span><select name="priority">' +
          Object.keys(PRIORITY).map(function (k) { return '<option value="' + k + '"' + (k === 'medium' ? ' selected' : '') + '>' + esc(PRIORITY[k].ko) + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="field"><span>마감일</span><input type="date" name="due_date"></label>' +
      '</div>' +
      '<div class="form-actions"><button type="button" class="btn ghost" data-action="close-modal">취소</button><button type="submit" class="btn primary">협업 요청 보내기</button></div>' +
      '</form>');
  }

  /* ------------------------------------------------------------------------
   * 10. 월말 총정리
   * ---------------------------------------------------------------------- */
  function emptyCounts() {
    return { todo: 0, in_progress: 0, done: 0, on_hold: 0, consult: 0, contract: 0, referral: 0, general_done: 0, tasks: { todo: [], in_progress: [], done: [], on_hold: [] } };
  }

  function computeMonthlyByUser(y, m) {
    var map = {};
    function ensure(uid) {
      if (!map[uid]) map[uid] = emptyCounts();
      return map[uid];
    }
    state.tasks.forEach(function (t) {
      var p = kstPartsOf(t.completed_at || t.created_at);
      if (!p || p.y !== y || p.m !== m) return;
      var row = ensure(t.assignee_id);
      if (typeof row[t.status] === 'number') {
        row[t.status] += 1;
        row.tasks[t.status].push(t);
      }
      if (t.status === 'done') {
        if (t.category === 'consult') row.consult++;
        else if (t.category === 'contract') row.contract++;
        else if (t.category === 'referral') row.referral++;
        else row.general_done++;
      }
    });
    return map;
  }

  function getCountsForUser(uid, y, m) {
    var map = computeMonthlyByUser(y, m);
    return map[uid] || emptyCounts();
  }

  function findAllowance(uid, y, m) {
    for (var i = 0; i < state.allowances.length; i++) {
      var a = state.allowances[i];
      if (a.user_id === uid && Number(a.year) === y && Number(a.month) === m) return a;
    }
    return null;
  }

  function summaryPeople() {
    var list = state.profiles.filter(function (p) { return p.active !== false; });
    if (!isAdmin()) {
      if (isManager()) {
        list = list.filter(function (p) { return p.team_id === state.profile.team_id || p.id === state.profile.id; });
      } else {
        list = [];
      }
    }
    list.sort(function (a, b) {
      var ta = teamName(a.team_id) || '~';
      var tb = teamName(b.team_id) || '~';
      if (ta !== tb) return ta.localeCompare(tb, 'ko');
      var order = { manager: 0, member: 1, bm: 2, rm: 3 };
      var oa = typeof order[a.role] === 'number' ? order[a.role] : 9;
      var ob = typeof order[b.role] === 'number' ? order[b.role] : 9;
      if (oa !== ob) return oa - ob;
      return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ko');
    });
    return list;
  }

  function summaryHeadHtml() {
    var s = state.summary;
    return '<div class="view-head">' +
        '<div><h1>월말 총정리 <span class="sub">Monthly Summary</span></h1><p class="muted">월말 다음 날, 지난달 업무와 수당을 한눈에 확인하고 RM이 확정·지급합니다.</p></div>' +
      '</div>' +
      '<div class="summary-toolbar">' +
        '<div class="month-nav">' +
          '<button type="button" class="icon-btn small" data-action="summary-prev" aria-label="이전 달">‹</button>' +
          '<input type="month" data-change="summary-month" value="' + monthInputValue(s.y, s.m) + '" aria-label="정산 월">' +
          '<button type="button" class="icon-btn small" data-action="summary-next" aria-label="다음 달">›</button>' +
        '</div>' +
        (isRM() ? '<button type="button" class="btn primary small" data-action="summary-generate">정산 초안 일괄 생성·갱신</button>' : '') +
        '<span class="form-hint">' + esc(monthLabel(s.y, s.m)) + (isBM() && !isRM() ? ' · BM은 건수만 조회됩니다 (수당 금액은 RM 전용).' : '') + '</span>' +
      '</div>' +
      '<div class="rule-note">월 귀속 기준: 완료된 업무는 <b>완료일</b>, 완료되지 않은 업무는 <b>생성일</b>이 속한 달로 집계합니다. 수당 건수(상담·계약·소개)는 그 달에 <b>완료</b>된 업무만 셉니다.</div>';
  }

  function statCard(label, value, accent) {
    return '<div class="stat' + (accent ? ' accent' : '') + '"><span class="k">' + esc(label) + '</span><span class="v">' + esc(String(value)) + '</span></div>';
  }

  function gridCell(label, value) {
    return '<div><span class="k">' + esc(label) + '</span><span class="v">' + esc(String(value)) + '</span></div>';
  }

  function statusBadge(a) {
    if (!a) return '<span class="status-badge none">미확정</span>';
    return '<span class="status-badge ' + esc(a.status) + '">' + esc(ALLOWANCE_STATUS[a.status] ? ALLOWANCE_STATUS[a.status].ko : a.status) + '</span>';
  }

  function allowanceButtonsHtml(p, a) {
    var uid = esc(p.id);
    if (!a) {
      return '<button type="button" class="btn small primary" data-action="allowance-save" data-status="draft" data-user="' + uid + '">초안 만들기</button>';
    }
    if (a.status === 'draft') {
      return '<button type="button" class="btn small" data-action="allowance-save" data-status="draft" data-user="' + uid + '">초안 저장</button>' +
        '<button type="button" class="btn small primary" data-action="allowance-save" data-status="confirmed" data-user="' + uid + '">확정</button>';
    }
    if (a.status === 'confirmed') {
      return '<button type="button" class="btn small ghost" data-action="allowance-save" data-status="draft" data-user="' + uid + '">초안으로 되돌리기</button>' +
        '<button type="button" class="btn small primary" data-action="allowance-save" data-status="paid" data-user="' + uid + '">지급완료</button>';
    }
    if (a.status === 'paid') {
      return '<button type="button" class="btn small ghost" data-action="allowance-save" data-status="confirmed" data-user="' + uid + '">지급 취소(확정으로)</button>';
    }
    return '';
  }

  function breakdownHtml(c) {
    var total = c.done + c.on_hold + c.in_progress + c.todo;
    if (!total) return '';
    var groups = [['done', '완료'], ['on_hold', '보류'], ['in_progress', '진행중'], ['todo', '대기']];
    var h = '<details class="task-breakdown"><summary>업무 목록 보기 (' + total + '건)</summary>';
    groups.forEach(function (pair) {
      var st = pair[0];
      var list = c.tasks[st];
      if (!list || !list.length) return;
      h += '<div class="breakdown-group"><h4>' + pair[1] + ' · ' + list.length + '</h4><ul class="breakdown-list">';
      list.forEach(function (t) {
        h += '<li><span class="tag cat-' + esc(t.category) + '">' + esc(CATEGORY[t.category].ko) + '</span><span>' + esc(t.title) + '</span>' +
          (t.due_date ? '<span class="muted" style="font-size:11.5px">마감 ' + esc(fmtDate(t.due_date)) + '</span>' : '') + '</li>';
      });
      h += '</ul></div>';
    });
    h += '</details>';
    return h;
  }

  function summaryUserCardHtml(p, c, s) {
    var a = findAllowance(p.id, s.y, s.m);
    var rates = currentRates();
    var live = c.consult * rates.consult + c.contract * rates.contract + c.referral * rates.referral;
    var h = '<article class="summary-card" data-user="' + esc(p.id) + '">';
    h += '<div class="summary-head">' +
      '<div class="summary-who"><b>' + esc(p.full_name || p.email || '이름 없음') + '</b>' +
        '<span class="role-pill role-' + esc(p.role) + '">' + esc(ROLE_SHORT[p.role] || p.role) + '</span>' +
        '<span class="muted" style="font-size:12.5px">' + esc(teamName(p.team_id) || '팀 없음') + '</span>' +
      '</div>' +
      (isRM() ? statusBadge(a) : '') +
    '</div>';
    h += '<div class="summary-grid">' +
      gridCell('완료', c.done) + gridCell('보류', c.on_hold) + gridCell('진행중', c.in_progress) + gridCell('대기', c.todo) +
      gridCell('상담 완료', c.consult) + gridCell('계약 완료', c.contract) + gridCell('소개 완료', c.referral);
    if (isRM()) {
      var moneyVal = a ? a.final_amount : live;
      var moneyLabel = a ? (a.status === 'draft' ? '초안 금액' : '확정 금액') : '예상 수당';
      h += '<div class="money"><span class="k">' + moneyLabel + '</span><span class="v">' + esc(fmtMoney(moneyVal)) + '</span></div>';
    }
    h += '</div>';

    if (isRM() && a && (a.consult_count !== c.consult || a.contract_count !== c.contract || a.referral_count !== c.referral)) {
      h += '<div class="diff-note">현재 완료 건수가 저장된 값과 다릅니다 — 현재: 상담 ' + c.consult + ' · 계약 ' + c.contract + ' · 소개 ' + c.referral +
        ' / 저장: 상담 ' + a.consult_count + ' · 계약 ' + a.contract_count + ' · 소개 ' + a.referral_count + '</div>';
    }

    if (isRM()) {
      var noteVal = a ? (a.status === 'draft' ? (a.adjustment_note || '') : (a.decision_note || a.adjustment_note || '')) : '';
      h += '<div class="allowance-controls">' +
        '<label class="field"><span>조정액 (원, +/−)</span><input type="number" step="1000" data-adj value="' + esc(a ? a.adjustment : 0) + '"></label>' +
        '<label class="field note"><span>' + (a && a.status !== 'draft' ? '결정 메모' : '조정 · 메모') + '</span><input type="text" maxlength="300" data-adj-note value="' + esc(noteVal) + '" placeholder="메모(선택)"></label>' +
        '<div class="btn-row">' + allowanceButtonsHtml(p, a) + '</div>' +
      '</div>';
      if (a) {
        h += '<div class="allowance-meta">기준 단가: 상담 ' + esc(fmtMoney(a.rate_consult)) + ' · 계약 ' + esc(fmtMoney(a.rate_contract)) + ' · 소개 ' + esc(fmtMoney(a.rate_referral)) +
          ' → 계산 수당 ' + esc(fmtMoney(a.computed_amount)) +
          (Number(a.adjustment) ? ' · 조정 ' + esc(fmtSignedMoney(a.adjustment)) : '') +
          ' · 최종 ' + esc(fmtMoney(a.final_amount)) +
          (a.decided_at ? ' · 확정 ' + esc(fmtShortDateTime(a.decided_at)) + (a.decider ? ' (' + esc(a.decider.full_name) + ')' : '') : '') +
          (a.paid_at ? ' · 지급 ' + esc(fmtShortDateTime(a.paid_at)) : '') +
          (a.decision_note ? ' · 메모: ' + esc(a.decision_note) : '') + '</div>';
      }
    }
    h += breakdownHtml(c);
    h += '</article>';
    return h;
  }

  function renderSummaryHtml() {
    if (state.view !== 'summary') return;
    var root = $('viewRoot');
    if (!root) return;
    var s = state.summary;
    var map = computeMonthlyByUser(s.y, s.m);
    var people = summaryPeople();
    var totals = { todo: 0, in_progress: 0, done: 0, on_hold: 0, consult: 0, contract: 0, referral: 0, payout: 0 };
    people.forEach(function (p) {
      var c = map[p.id] || emptyCounts();
      totals.todo += c.todo; totals.in_progress += c.in_progress; totals.done += c.done; totals.on_hold += c.on_hold;
      totals.consult += c.consult; totals.contract += c.contract; totals.referral += c.referral;
      if (isRM()) {
        var a = findAllowance(p.id, s.y, s.m);
        if (a && (a.status === 'confirmed' || a.status === 'paid')) totals.payout += Number(a.final_amount || 0);
      }
    });
    var html = '';
    html += '<div class="stat-row">' +
      statCard('완료', totals.done) + statCard('진행중', totals.in_progress) + statCard('보류', totals.on_hold) + statCard('대기', totals.todo) +
      statCard('상담 완료', totals.consult, true) + statCard('계약 완료', totals.contract, true) + statCard('소개 완료', totals.referral, true) +
      (isRM() ? statCard('확정·지급 총액', fmtMoney(totals.payout), true) : '') +
    '</div>';
    if (!people.length) html += '<div class="empty-state">표시할 구성원이 없습니다.</div>';
    people.forEach(function (p) { html += summaryUserCardHtml(p, map[p.id] || emptyCounts(), s); });
    root.innerHTML = summaryHeadHtml() + html;
  }

  async function renderSummary() {
    var token = ++state.viewSeq;
    var root = $('viewRoot');
    if (!root) return;
    root.innerHTML = summaryHeadHtml() + '<div class="loading">월말 총정리를 불러오는 중…</div>';
    try {
      var rows = await fetchAllowances(state.summary.y, state.summary.m);
      if (token !== state.viewSeq || state.view !== 'summary') return;
      state.allowances = rows;
      renderSummaryHtml();
    } catch (err) {
      if (token === state.viewSeq && state.view === 'summary') {
        root.innerHTML = summaryHeadHtml() + '<div class="empty-state">불러오지 못했습니다.<br>' + esc(errMessage(err)) + '</div>';
      }
    }
  }

  async function reloadSummary() {
    var s = state.summary;
    state.allowances = await fetchAllowances(s.y, s.m);
    if (state.view === 'summary') renderSummaryHtml();
  }

  function buildAllowanceRow(uid, target, existing) {
    var s = state.summary;
    var live = getCountsForUser(uid, s.y, s.m);
    var rates = currentRates();
    var counts, r;
    if (!existing || target === 'draft') {
      counts = { consult: live.consult, contract: live.contract, referral: live.referral };
      r = rates;
    } else {
      counts = { consult: existing.consult_count, contract: existing.contract_count, referral: existing.referral_count };
      r = { consult: Number(existing.rate_consult), contract: Number(existing.rate_contract), referral: Number(existing.rate_referral) };
    }
    var card = document.querySelector('.summary-card[data-user="' + uid + '"]');
    var adjEl = card ? card.querySelector('[data-adj]') : null;
    var noteEl = card ? card.querySelector('[data-adj-note]') : null;
    var adjustment = adjEl ? Number(adjEl.value || 0) : (existing ? Number(existing.adjustment || 0) : 0);
    if (isNaN(adjustment)) adjustment = 0;
    var noteVal = noteEl ? String(noteEl.value || '').trim().slice(0, 300) : '';
    var row = {
      user_id: uid,
      year: s.y,
      month: s.m,
      consult_count: counts.consult,
      contract_count: counts.contract,
      referral_count: counts.referral,
      rate_consult: r.consult,
      rate_contract: r.contract,
      rate_referral: r.referral,
      adjustment: Math.round(adjustment),
      adjustment_note: (existing && target !== 'draft') ? (existing.adjustment_note || '') : noteVal,
      decision_note: target === 'draft' ? '' : (noteVal || (existing && existing.status !== 'draft' ? (existing.decision_note || '') : '')),
      status: target,
      decided_by: target === 'draft' ? null : state.profile.id
    };
    return row;
  }

  /* ------------------------------------------------------------------------
   * 11. 내 수당
   * ---------------------------------------------------------------------- */
  function allowanceHeadHtml() {
    var p = state.allowancePeriod;
    return '<div class="view-head">' +
        '<div><h1>내 수당 <span class="sub">My Allowance</span></h1><p class="muted">이 페이지의 수당 정보는 본인과 RM만 볼 수 있습니다.</p></div>' +
      '</div>' +
      '<div class="summary-toolbar">' +
        '<div class="month-nav">' +
          '<button type="button" class="icon-btn small" data-action="allowance-prev" aria-label="이전 달">‹</button>' +
          '<input type="month" data-change="allowance-month" value="' + monthInputValue(p.y, p.m) + '" aria-label="수당 월">' +
          '<button type="button" class="icon-btn small" data-action="allowance-next" aria-label="다음 달">›</button>' +
        '</div>' +
      '</div>' +
      '<div class="rule-note">수당 건수는 그 달에 <b>완료</b>된 내 업무 중 분류가 상담·계약·소개인 것만 셉니다. RM이 월말 정산에서 <b>확정</b>하면 공식 금액이 표시됩니다.</div>';
  }

  function rateLine(ko, en, n, unit) {
    var cnt = Number(n || 0);
    var u = Number(unit || 0);
    return '<div class="rate-line"><span><b>' + esc(ko) + '</b> <span class="calc">' + esc(en) + ' · ' + esc(fmtMoney(u)) + ' × ' + esc(String(cnt)) + '건</span></span><b>' + esc(fmtMoney(cnt * u)) + '</b></div>';
  }

  function renderAllowanceHtml() {
    if (state.view !== 'allowance') return;
    var root = $('viewRoot');
    if (!root) return;
    var p = state.allowancePeriod;
    var me = state.profile;
    var mine = state.tasks.filter(function (t) {
      return t.assignee_id === me.id && t.status === 'done' && inPeriod(taskPeriod(t), p.y, p.m);
    });
    var counts = { consult: 0, contract: 0, referral: 0 };
    mine.forEach(function (t) { if (Object.prototype.hasOwnProperty.call(counts, t.category)) counts[t.category]++; });
    var rates = currentRates();
    var live = counts.consult * rates.consult + counts.contract * rates.contract + counts.referral * rates.referral;
    var a = state.myAllowance;
    var useSaved = !!(a && a.status !== 'draft');
    var cShow = useSaved ? { consult: a.consult_count, contract: a.contract_count, referral: a.referral_count } : counts;
    var rShow = useSaved ? { consult: Number(a.rate_consult), contract: Number(a.rate_contract), referral: Number(a.rate_referral) } : rates;
    var amountShow = a ? Number(a.final_amount) : live;
    var amountLabel = a ? (a.status === 'draft' ? '초안 금액 (RM 검토 중)' : a.status === 'confirmed' ? '확정 수당' : '지급완료 수당') : '예상 수당 (RM 확정 전)';

    var html = allowanceHeadHtml();
    html += '<div class="allowance-hero">' +
      '<div class="summary-head"><div class="total-label">' + esc(amountLabel) + ' · ' + esc(monthLabel(p.y, p.m)) + '</div>' + statusBadge(a) + '</div>' +
      '<div class="total-amount">' + esc(fmtMoney(amountShow)) + '</div>';
    if (useSaved && (a.consult_count !== counts.consult || a.contract_count !== counts.contract || a.referral_count !== counts.referral)) {
      html += '<div class="diff-note">확정 이후 완료 건수가 달라졌습니다. 현재: 상담 ' + counts.consult + ' · 계약 ' + counts.contract + ' · 소개 ' + counts.referral +
        ' / 확정: 상담 ' + a.consult_count + ' · 계약 ' + a.contract_count + ' · 소개 ' + a.referral_count + '</div>';
    }
    html += '<div class="rate-lines">' +
      rateLine('상담', 'Consult', cShow.consult, rShow.consult) +
      rateLine('계약', 'Contract', cShow.contract, rShow.contract) +
      rateLine('소개', 'Referral', cShow.referral, rShow.referral) +
      (a && Number(a.adjustment) ? '<div class="rate-line"><span>조정 <span class="calc">' + esc(a.adjustment_note || '') + '</span></span><b>' + esc(fmtSignedMoney(a.adjustment)) + '</b></div>' : '') +
      '<div class="rate-line"><span><b>합계</b></span><b>' + esc(fmtMoney(amountShow)) + '</b></div>' +
    '</div>';
    if (a) {
      html += '<div class="allowance-meta">계산 수당 ' + esc(fmtMoney(a.computed_amount)) +
        (Number(a.adjustment) ? ' · 조정 ' + esc(fmtSignedMoney(a.adjustment)) : '') +
        ' · 최종 ' + esc(fmtMoney(a.final_amount)) +
        (a.decided_at ? ' · 확정 ' + esc(fmtDateTime(a.decided_at)) + (a.decider ? ' (' + esc(a.decider.full_name) + ')' : '') : '') +
        (a.paid_at ? ' · 지급 ' + esc(fmtDateTime(a.paid_at)) : '') +
        (a.decision_note ? ' · 메모: ' + esc(a.decision_note) : '') + '</div>';
    } else {
      html += '<div class="allowance-meta">아직 RM이 이 달의 수당을 확정하지 않았습니다. 위 금액은 완료 업무 기준 예상 금액입니다.</div>';
    }
    html += '</div>';

    html += '<div class="summary-card"><div class="section-title"><span>이 달에 완료한 내 업무 <span class="count">' + mine.length + '</span></span></div>';
    if (!mine.length) {
      html += '<div class="thread-empty" style="margin-top:8px">이 달에 완료 처리된 내 업무가 없습니다.</div>';
    } else {
      html += '<ul class="breakdown-list" style="margin-top:6px">';
      mine.forEach(function (t) {
        html += '<li><span class="tag cat-' + esc(t.category) + '">' + esc(CATEGORY[t.category].ko) + '</span><span>' + esc(t.title) + '</span>' +
          '<span class="muted" style="font-size:12px;margin-left:auto">' + esc(fmtKstDate(t.completed_at)) + '</span></li>';
      });
      html += '</ul>';
    }
    html += '</div>';
    html += '<p class="privacy-note">※ 수당 데이터는 행 수준 보안(RLS)으로 보호됩니다. 다른 팀원의 수당은 조회할 수 없으며, RM은 전체 구성원의 수당을 확정·지급할 수 있습니다.</p>';
    root.innerHTML = html;
  }

  async function renderAllowance() {
    var token = ++state.viewSeq;
    var root = $('viewRoot');
    if (!root) return;
    var p = state.allowancePeriod;
    root.innerHTML = allowanceHeadHtml() + '<div class="loading">내 수당을 불러오는 중…</div>';
    try {
      var res = await sb().from('monthly_allowances')
        .select('*, decider:profiles!monthly_allowances_decided_by_fkey(id, full_name)')
        .eq('user_id', state.profile.id)
        .eq('year', p.y)
        .eq('month', p.m)
        .maybeSingle();
      if (res.error) throw res.error;
      if (token !== state.viewSeq || state.view !== 'allowance') return;
      state.myAllowance = res.data || null;
      renderAllowanceHtml();
    } catch (err) {
      if (token === state.viewSeq && state.view === 'allowance') {
        root.innerHTML = allowanceHeadHtml() + '<div class="empty-state">불러오지 못했습니다.<br>' + esc(errMessage(err)) + '</div>';
      }
    }
  }

  /* ------------------------------------------------------------------------
   * 12. 관리자 (팀 · 구성원 · 수당 단가)
   * ---------------------------------------------------------------------- */
  function renderAdmin() {
    if (!isAdmin()) return;
    var root = $('viewRoot');
    if (!root) return;
    var html = '<div class="view-head">' +
      '<div><h1>관리 <span class="sub">Admin</span></h1><p class="muted">팀 · 구성원 역할 · 수당 단가를 관리합니다. (RM · BM 전용)</p></div>' +
    '</div>';

    /* 팀 */
    html += '<section class="admin-section">' +
      '<h2>팀 관리 <span class="sub">Teams</span></h2>' +
      '<span class="muted">팀을 만들고 이름·설명을 바꿀 수 있습니다. 구성원의 팀 배정은 아래 구성원 관리에서 합니다.</span>' +
      '<form class="inline-form" data-form="team-add">' +
        '<input name="name" maxlength="80" placeholder="새 팀 이름" required>' +
        '<input name="description" maxlength="200" placeholder="설명(선택)">' +
        '<button type="submit" class="btn primary small">＋ 팀 추가</button>' +
      '</form>';
    if (!state.teams.length) {
      html += '<div class="thread-empty">아직 팀이 없습니다.</div>';
    } else {
      state.teams.forEach(function (t) {
        var cnt = state.profiles.filter(function (p) { return p.team_id === t.id; }).length;
        html += '<div class="admin-row" data-team-row="' + esc(t.id) + '">' +
          '<div class="team-fields">' +
            '<input data-field="name" value="' + esc(t.name) + '" maxlength="80" aria-label="팀 이름">' +
            '<input data-field="description" value="' + esc(t.description || '') + '" maxlength="200" placeholder="설명" aria-label="팀 설명">' +
          '</div>' +
          '<span class="muted" style="font-size:12px">' + cnt + '명</span>' +
          '<button type="button" class="btn small" data-action="team-save" data-id="' + esc(t.id) + '">저장</button>' +
          '<button type="button" class="btn small danger-ghost" data-action="team-delete" data-id="' + esc(t.id) + '">삭제</button>' +
        '</div>';
      });
    }
    html += '</section>';

    /* 구성원 */
    html += '<section class="admin-section">' +
      '<h2>구성원 관리 <span class="sub">Members &amp; Roles</span></h2>' +
      '<span class="muted">새로 가입한 구성원은 기본 <b>팀원(member)</b>으로 생성됩니다. 역할과 팀을 지정하세요. 아이디(username)를 정하면 이메일 대신 아이디로 로그인할 수 있습니다.</span>';
    var sortedMembers = state.profiles.slice().sort(function (a, b) {
      var ta = teamName(a.team_id) || '~';
      var tb = teamName(b.team_id) || '~';
      if (ta !== tb) return ta.localeCompare(tb, 'ko');
      return String(a.full_name || '').localeCompare(String(b.full_name || ''), 'ko');
    });
    sortedMembers.forEach(function (p) {
      var locked = isBM() && p.role === 'rm';
      var roleOptions = ['member', 'manager', 'bm', 'rm'].filter(function (r) { if (isBM() && r === 'rm') return false; return true; });
      if (locked) roleOptions = ['rm'];
      var roleSel = '<select data-field="role" aria-label="역할"' + (locked ? ' disabled' : '') + '>' +
        roleOptions.map(function (r) { return '<option value="' + r + '"' + (p.role === r ? ' selected' : '') + '>' + esc(ROLE_SHORT[r]) + '</option>'; }).join('') +
      '</select>';
      var teamSel = '<select data-field="team_id" aria-label="팀"' + (locked ? ' disabled' : '') + '>' +
        optionsHtml(state.teams.map(function (t) { return { value: t.id, label: t.name }; }), p.team_id || '', '팀 없음') +
      '</select>';
      html += '<div class="admin-row member-card" data-member-row="' + esc(p.id) + '">' +
        '<div class="member-top"><b>' + esc(p.email || '(이메일 없음)') + '</b>' +
          (state.profile && p.id === state.profile.id ? '<span class="chip">내 계정</span>' : '') +
          (locked ? '<span class="chip">RM 계정은 RM만 수정</span>' : '') +
        '</div>' +
        '<div class="member-fields">' +
          '<label class="field"><span>이름</span><input data-field="full_name" value="' + esc(p.full_name || '') + '" maxlength="80"' + (locked ? ' disabled' : '') + '></label>' +
          '<label class="field"><span>아이디 (로그인)</span><input data-field="username" value="' + esc(p.username || '') + '" maxlength="40" placeholder="예: seongmuk"' + (locked ? ' disabled' : '') + '></label>' +
          '<label class="field"><span>역할</span>' + roleSel + '</label>' +
          '<label class="field"><span>팀</span>' + teamSel + '</label>' +
          '<label class="check" style="min-height:42px"><input type="checkbox" data-field="active"' + (p.active !== false ? ' checked' : '') + (locked ? ' disabled' : '') + '><span>활성</span></label>' +
          (locked ? '' : '<button type="button" class="btn primary small" data-action="member-save" data-id="' + esc(p.id) + '">저장</button>') +
        '</div>' +
      '</div>';
    });
    html += '</section>';

    /* 수당 단가 */
    html += '<section class="admin-section">' +
      '<h2>수당 단가 설정 <span class="sub">Allowance Rates</span></h2>' +
      '<span class="muted">상담·계약·소개 <b>완료</b> 업무 1건당 지급 단가(원)입니다. 변경한 단가는 새로 만드는 정산 초안부터 적용됩니다.</span>' +
      '<form data-form="rates-save" class="form-grid">';
    RATE_CATS.forEach(function (cat) {
      var r = getRate(cat);
      html += '<label class="field"><span>' + esc(r.label_ko || RATE_LABEL[cat].ko) + ' (' + esc(r.label_en || RATE_LABEL[cat].en) + ')</span>' +
        '<input type="number" min="0" step="1000" name="rate_' + cat + '" value="' + esc(Number(r.unit_price) || 0) + '"></label>';
    });
    html += '<div class="form-actions field full"><button type="submit" class="btn primary">단가 저장</button></div>' +
      '</form></section>';

    root.innerHTML = html;
  }

  /* ------------------------------------------------------------------------
   * 13. 인증 폼 처리
   * ---------------------------------------------------------------------- */
  async function doLogin(form) {
    var identifier = form.querySelector('[name="identifier"]').value.trim();
    var password = form.querySelector('[name="password"]').value;
    if (!identifier || !password) throw new Error('이메일/아이디와 비밀번호를 입력하세요.');
    var email = identifier;
    if (identifier.indexOf('@') === -1) {
      var rpc = await sb().rpc('email_for_login', { p_identifier: identifier });
      if (rpc.error) throw rpc.error;
      if (!rpc.data) throw new Error('해당 아이디의 계정을 찾을 수 없습니다.');
      email = rpc.data;
    }
    var res = await sb().auth.signInWithPassword({ email: email, password: password });
    if (res.error) throw new Error(translateAuthError(res.error.message));
    await handleSession(res.data.session);
  }

  async function doSignup(form) {
    var fullName = form.querySelector('[name="full_name"]').value.trim();
    var email = form.querySelector('[name="email"]').value.trim();
    var password = form.querySelector('[name="password"]').value;
    if (!fullName) throw new Error('이름을 입력하세요.');
    if (password.length < 6) throw new Error('비밀번호는 6자 이상이어야 합니다.');
    var res = await sb().auth.signUp({
      email: email,
      password: password,
      options: { data: { full_name: fullName } }
    });
    if (res.error) throw new Error(translateAuthError(res.error.message));
    if (res.data && res.data.session) {
      await handleSession(res.data.session);
      showToast('가입 완료! 관리자(RM·BM)가 역할·팀을 배정하면 바로 업무를 받을 수 있습니다.', 'success');
    } else {
      state.authTab = 'login';
      renderAuth('가입 신청이 접수되었습니다. 이메일 인증 후 로그인하세요. (관리자에게 역할·팀 배정을 요청하세요)', 'success');
    }
  }

  /* ------------------------------------------------------------------------
   * 14. 업무/협업 액션 핸들러
   * ---------------------------------------------------------------------- */
  async function doTaskCreate(form) {
    var title = form.querySelector('[name="title"]').value.trim();
    if (!title) throw new Error('제목을 입력하세요.');
    var assignee_id = form.querySelector('[name="assignee_id"]').value;
    if (!assignee_id) throw new Error('담당자를 선택하세요.');
    var teamEl = form.querySelector('[name="team_id"]');
    var team_id;
    if (teamEl) team_id = teamEl.value || null;
    else team_id = state.profile.team_id || null;
    var payload = {
      title: title,
      description: form.querySelector('[name="description"]').value || '',
      assignee_id: assignee_id,
      assigner_id: state.profile.id,
      team_id: team_id,
      category: form.querySelector('[name="category"]').value || 'general',
      priority: form.querySelector('[name="priority"]').value || 'medium',
      status: form.querySelector('[name="status"]').value || 'todo',
      due_date: form.querySelector('[name="due_date"]').value || null,
      decision_stage: 'pending'
    };
    var res = await sb().from('tasks').insert(payload).select('id');
    if (res.error) throw res.error;
    if (!res.data || !res.data.length) throw new Error('업무를 만들 권한이 없습니다.');
    closeModal();
    await loadTasks();
    renderCurrentView();
    showToast('업무가 추가되었습니다.', 'success');
  }

  async function doTaskSave(form) {
    var modal = state.modal;
    if (!modal || modal.type !== 'task') return;
    var t = findTask(modal.id);
    if (!t) throw new Error('업무를 찾을 수 없습니다.');
    if (!canEditTaskDetails(t)) throw new Error('팀원은 본인 담당 업무의 상태만 변경할 수 있습니다.');
    var title = form.querySelector('[name="title"]').value.trim();
    if (!title) throw new Error('제목을 입력하세요.');
    var assignee_id = form.querySelector('[name="assignee_id"]').value;
    var teamEl = form.querySelector('[name="team_id"]');
    var team_id = teamEl ? (teamEl.value || null) : t.team_id;
    var stageEl = form.querySelector('[name="decision_stage"]');
    var decision_stage = stageEl ? stageEl.value : t.decision_stage;
    if (decision_stage === 'rm_approved' && !isRM() && t.decision_stage !== 'rm_approved') {
      throw new Error('최종승인은 RM만 할 수 있습니다.');
    }
    var patch = {
      title: title,
      description: form.querySelector('[name="description"]').value || '',
      assignee_id: assignee_id,
      team_id: team_id,
      category: form.querySelector('[name="category"]').value,
      priority: form.querySelector('[name="priority"]').value,
      status: form.querySelector('[name="status"]').value,
      due_date: form.querySelector('[name="due_date"]').value || null,
      decision_stage: decision_stage
    };
    await updateRow('tasks', modal.id, patch);
    await loadTasks();
    if (state.modal !== modal) return;
    modal.edit = false;
    renderModal();
    renderCurrentView();
    showToast('업무를 수정했습니다.', 'success');
  }

  async function doCollabCreate(form) {
    var title = form.querySelector('[name="title"]').value.trim();
    if (!title) throw new Error('제목을 입력하세요.');
    var collaborator_id = form.querySelector('[name="collaborator_id"]').value;
    if (!collaborator_id) throw new Error('협업 대상을 선택하세요.');
    if (collaborator_id === state.profile.id) throw new Error('본인에게는 협업을 요청할 수 없습니다.');
    var payload = {
      title: title,
      description: form.querySelector('[name="description"]').value || '',
      requester_id: state.profile.id,
      collaborator_id: collaborator_id,
      priority: form.querySelector('[name="priority"]').value || 'medium',
      due_date: form.querySelector('[name="due_date"]').value || null,
      status: 'pending'
    };
    var res = await sb().from('collaborations').insert(payload).select('id');
    if (res.error) throw res.error;
    if (!res.data || !res.data.length) throw new Error('협업 요청을 만들 권한이 없습니다.');
    closeModal();
    await loadCollabs();
    renderCurrentView();
    showToast('협업 요청을 보냈습니다.', 'success');
  }

  async function doCollabSave(form) {
    var modal = state.modal;
    if (!modal || modal.type !== 'collab') return;
    var title = form.querySelector('[name="title"]').value.trim();
    if (!title) throw new Error('제목을 입력하세요.');
    var patch = {
      title: title,
      description: form.querySelector('[name="description"]').value || '',
      status: form.querySelector('[name="status"]').value,
      priority: form.querySelector('[name="priority"]').value,
      due_date: form.querySelector('[name="due_date"]').value || null
    };
    await updateRow('collaborations', modal.id, patch);
    await loadCollabs();
    if (state.modal !== modal) return;
    modal.edit = false;
    renderModal();
    renderCurrentView();
    showToast('협업 요청을 수정했습니다.', 'success');
  }

  async function doMessageSend(form) {
    var modal = state.modal;
    if (!modal || (modal.type !== 'task' && modal.type !== 'collab')) return;
    var ta = form.querySelector('[name="body"]');
    var body = ta ? String(ta.value || '').trim() : '';
    if (!body) throw new Error('메시지 내용을 입력하세요.');
    var payload = { body: body, author_id: state.profile.id };
    payload[modal.type === 'task' ? 'task_id' : 'collaboration_id'] = modal.id;
    var res = await sb().from('messages').insert(payload).select('id');
    if (res.error) throw res.error;
    if (modal.type === 'task') await loadTasks(); else await loadCollabs();
    var data = await fetchCardThread(modal.type, modal.id);
    if (state.modal !== modal) return;
    modal.messages = data.messages;
    modal.attachments = data.attachments;
    renderModal();
    renderCurrentView();
    showToast('메시지를 보냈습니다.', 'success');
    var newTa = document.querySelector('#modalRoot textarea[name="body"]');
    if (newTa) newTa.focus();
  }

  async function doTeamAdd(form) {
    var name = form.querySelector('[name="name"]').value.trim();
    var description = form.querySelector('[name="description"]').value.trim();
    if (!name) throw new Error('팀 이름을 입력하세요.');
    var res = await sb().from('teams').insert({ name: name, description: description }).select('id');
    if (res.error) throw res.error;
    await loadReference();
    renderAdmin();
    showToast('팀을 추가했습니다.', 'success');
  }

  async function doRatesSave(form) {
    for (var i = 0; i < RATE_CATS.length; i++) {
      var cat = RATE_CATS[i];
      var input = form.querySelector('[name="rate_' + cat + '"]');
      var val = Number(input ? input.value : 0);
      if (isNaN(val) || val < 0) throw new Error('단가는 0 이상의 숫자여야 합니다.');
      var price = Math.round(val);
      var upd = await sb().from('allowance_rates').update({ unit_price: price, updated_by: state.profile.id }).eq('category', cat).select('category');
      if (upd.error) throw upd.error;
      if (!upd.data || !upd.data.length) {
        var ins = await sb().from('allowance_rates').insert({
          category: cat,
          label_ko: RATE_LABEL[cat].ko,
          label_en: RATE_LABEL[cat].en,
          unit_price: price,
          updated_by: state.profile.id
        }).select('category');
        if (ins.error) throw ins.error;
      }
    }
    await loadReference();
    renderAdmin();
    showToast('수당 단가를 저장했습니다.', 'success');
  }

  /* ------------------------------------------------------------------------
   * 15. 이벤트 디스패치 (actions / forms / changes / inputs)
   * ---------------------------------------------------------------------- */
  var forms = {
    login: doLogin,
    signup: doSignup,
    'task-create': doTaskCreate,
    'task-save': doTaskSave,
    'collab-create': doCollabCreate,
    'collab-save': doCollabSave,
    message: doMessageSend,
    'team-add': doTeamAdd,
    'rates-save': doRatesSave
  };

  var changes = {
    'filter-team': function (el) { state.filters.team_id = el.value; refreshBoardArea(); },
    'filter-assignee': function (el) { state.filters.assignee_id = el.value; refreshBoardArea(); },
    'filter-category': function (el) { state.filters.category = el.value; refreshBoardArea(); },
    'filter-mine': function (el) { state.filters.mine = !!el.checked; refreshBoardArea(); },
    'task-status': function (el) { return moveTask(el.getAttribute('data-id'), el.value); },
    'collab-status': function (el) { return moveCollab(el.getAttribute('data-id'), el.value); },
    'task-form-assignee': function (el) {
      var p = profileById(el.value);
      var sel = $('task-form-team');
      if (p && sel && sel.tagName === 'SELECT') sel.value = p.team_id || '';
    },
    'upload-files': function (el) { return handleUpload(el); },
    'summary-month': function (el) {
      var v = el.value;
      if (!v) return;
      var parts = v.split('-');
      var y = parseInt(parts[0], 10), m = parseInt(parts[1], 10);
      if (!y || !m) return;
      state.summary = { y: y, m: m };
      return renderSummary();
    },
    'allowance-month': function (el) {
      var v = el.value;
      if (!v) return;
      var parts = v.split('-');
      var y = parseInt(parts[0], 10), m = parseInt(parts[1], 10);
      if (!y || !m) return;
      state.allowancePeriod = { y: y, m: m };
      return renderAllowance();
    }
  };

  var inputs = {
    'board-search': function (el) {
      state.filters.search = el.value;
      refreshBoardArea();
    }
  };

  var actions = {
    'auth-tab': function (el) {
      state.authTab = el.getAttribute('data-tab') || 'login';
      state.authMessage = '';
      renderAuth();
    },
    logout: async function () {
      await sb().auth.signOut();
      resetState();
      showShell(false);
      renderAuth();
    },
    refresh: async function () {
      await refreshAll(true);
      renderUserChip();
      renderCurrentView();
      showToast('최신 데이터로 새로고침했습니다.', 'success');
    },
    nav: function (el) { switchView(el.getAttribute('data-view')); },
    'clear-filters': function () {
      state.filters = { team_id: '', assignee_id: '', category: '', search: '', mine: false };
      renderBoard();
    },
    'new-task': function (el) { openNewTask(el.getAttribute('data-status') || 'todo'); },
    'open-task': function (el) { return openCard('task', el.getAttribute('data-id')); },
    'open-collab': function (el) { return openCard('collab', el.getAttribute('data-id')); },
    'new-collab': function () { openNewCollab(); },
    'close-modal': function () { closeModal(); },

    decision: async function (el) {
      var modal = state.modal;
      if (!modal || modal.type !== 'task') return;
      var stage = el.getAttribute('data-stage');
      if (stage === 'rm_approved' && !isRM()) throw new Error('최종승인은 RM만 할 수 있습니다.');
      await updateRow('tasks', modal.id, { decision_stage: stage });
      await loadTasks();
      if (state.modal === modal) renderModal();
      renderCurrentView();
      showToast('결정 단계: ' + DECISION[stage].ko, 'success');
    },

    'task-edit': function () { if (state.modal) { state.modal.edit = true; renderModal(); } },
    'task-edit-cancel': function () { if (state.modal) { state.modal.edit = false; renderModal(); } },

    'task-delete': async function () {
      var modal = state.modal;
      if (!modal) return;
      var t = findTask(modal.id);
      if (!t) return;
      var ok = await confirmDialog({
        title: '업무 삭제',
        message: '“' + t.title + '” 업무와 메시지·첨부 기록을 삭제할까요?\n되돌릴 수 없습니다.',
        confirmText: '삭제', danger: true
      });
      if (!ok) return;
      var paths = (modal.attachments || []).map(function (a) { return a.file_path; });
      await deleteRow('tasks', t.id);
      if (paths.length) {
        try { await sb().storage.from('attachments').remove(paths); } catch (e) { /* ignore */ }
      }
      closeModal();
      await loadTasks();
      renderCurrentView();
      showToast('업무를 삭제했습니다.', 'success');
    },

    'collab-edit': function () { if (state.modal) { state.modal.edit = true; renderModal(); } },
    'collab-edit-cancel': function () { if (state.modal) { state.modal.edit = false; renderModal(); } },

    'collab-delete': async function () {
      var modal = state.modal;
      if (!modal) return;
      var c = findCollab(modal.id);
      if (!c) return;
      var ok = await confirmDialog({
        title: '협업 요청 삭제',
        message: '“' + c.title + '” 협업 요청과 메시지·첨부 기록을 삭제할까요?\n되돌릴 수 없습니다.',
        confirmText: '삭제', danger: true
      });
      if (!ok) return;
      var paths = (modal.attachments || []).map(function (a) { return a.file_path; });
      await deleteRow('collaborations', c.id);
      if (paths.length) {
        try { await sb().storage.from('attachments').remove(paths); } catch (e) { /* ignore */ }
      }
      closeModal();
      await loadCollabs();
      renderCurrentView();
      showToast('협업 요청을 삭제했습니다.', 'success');
    },

    'message-delete': async function (el) {
      var modal = state.modal;
      if (!modal) return;
      var ok = await confirmDialog({ title: '메시지 삭제', message: '이 메시지를 삭제할까요?', confirmText: '삭제', danger: true });
      if (!ok) return;
      await deleteRow('messages', el.getAttribute('data-id'));
      if (modal.type === 'task') await loadTasks(); else await loadCollabs();
      await refreshModalThread();
      renderCurrentView();
      showToast('메시지를 삭제했습니다.', 'success');
    },

    'download-attachment': async function (el) {
      var old = el.textContent;
      el.disabled = true;
      el.textContent = '내려받는 중…';
      try {
        await downloadAttachment(el.getAttribute('data-id'));
      } finally {
        el.disabled = false;
        el.textContent = old;
      }
    },

    'attachment-delete': async function (el) {
      var modal = state.modal;
      if (!modal) return;
      var id = el.getAttribute('data-id');
      var att = null;
      (modal.attachments || []).forEach(function (a) { if (a.id === id) att = a; });
      if (!att) return;
      var ok = await confirmDialog({ title: '첨부파일 삭제', message: '“' + att.file_name + '” 파일을 삭제할까요?', confirmText: '삭제', danger: true });
      if (!ok) return;
      try { await sb().storage.from('attachments').remove([att.file_path]); } catch (e) { /* ignore */ }
      await deleteRow('attachments', id);
      if (modal.type === 'task') await loadTasks(); else await loadCollabs();
      await refreshModalThread();
      renderCurrentView();
      showToast('첨부파일을 삭제했습니다.', 'success');
    },

    'collab-focus': function (el) {
      state.collabFocus = el.getAttribute('data-focus') || 'all';
      renderCollabs();
    },

    'summary-prev': function () {
      state.summary = prevMonth(state.summary.y, state.summary.m);
      return renderSummary();
    },
    'summary-next': function () {
      state.summary = nextMonth(state.summary.y, state.summary.m);
      return renderSummary();
    },

    'allowance-save': async function (el) {
      if (!isRM()) throw new Error('RM만 수당을 확정·지급할 수 있습니다.');
      var uid = el.getAttribute('data-user');
      var target = el.getAttribute('data-status');
      if (target !== 'draft' && target !== 'confirmed' && target !== 'paid') return;
      var existing = findAllowance(uid, state.summary.y, state.summary.m);
      if (target === 'draft' && existing && existing.status === 'paid') {
        throw new Error('지급완료 건은 먼저 “지급 취소(확정으로)” 후 초안으로 되돌려 주세요.');
      }
      if (target === 'paid' && (!existing || (existing.status !== 'confirmed' && existing.status !== 'paid'))) {
        throw new Error('먼저 “확정”을 한 뒤 지급완료로 바꿀 수 있습니다.');
      }
      if (target === 'confirmed' && existing && existing.status === 'paid') {
        var okUnpay = await confirmDialog({ title: '지급 취소', message: '지급완료를 취소하고 확정 상태로 되돌릴까요?', confirmText: '지급 취소' });
        if (!okUnpay) return;
      }
      if (target === 'confirmed' && (!existing || existing.status === 'draft')) {
        var p = profileById(uid);
        var label = p ? (p.full_name || p.email || '') : '';
        var okConf = await confirmDialog({
          title: '수당 확정',
          message: (label ? label + ' 님의 ' : '') + monthLabel(state.summary.y, state.summary.m) + ' 수당을 확정할까요?\n확정 후에도 RM은 다시 초안으로 되돌릴 수 있습니다.',
          confirmText: '확정'
        });
        if (!okConf) return;
      }
      var row = buildAllowanceRow(uid, target, existing);
      var res = await sb().from('monthly_allowances').upsert(row, { onConflict: 'user_id,year,month' }).select('id');
      if (res.error) throw res.error;
      await reloadSummary();
      var msg;
      if (target === 'draft') msg = existing ? '초안을 저장했습니다.' : '정산 초안을 만들었습니다.';
      else if (target === 'confirmed') msg = (existing && existing.status === 'paid') ? '지급을 취소하고 확정 상태로 되돌렸습니다.' : '수당을 확정했습니다.';
      else msg = '지급완료로 표시했습니다.';
      showToast(msg, 'success');
    },

    'summary-generate': async function () {
      if (!isRM()) throw new Error('RM만 실행할 수 있습니다.');
      var ok = await confirmDialog({
        title: '정산 초안 일괄 생성·갱신',
        message: monthLabel(state.summary.y, state.summary.m) + '의 업무 건수로 모든 구성원의 수당 초안을 만들거나 갱신합니다.\n이미 확정·지급된 건은 건너뜁니다.',
        confirmText: '생성·갱신'
      });
      if (!ok) return;
      var s = state.summary;
      var map = computeMonthlyByUser(s.y, s.m);
      var rates = currentRates();
      var people = state.profiles.filter(function (p) { return p.active !== false; });
      var created = 0, skipped = 0, failed = 0;
      for (var i = 0; i < people.length; i++) {
        var p = people[i];
        var c = map[p.id];
        var existing = findAllowance(p.id, s.y, s.m);
        if (existing && existing.status !== 'draft') { skipped++; continue; }
        if (!existing && (!c || (c.done + c.on_hold + c.in_progress + c.todo) === 0)) continue;
        var row = {
          user_id: p.id,
          year: s.y,
          month: s.m,
          consult_count: c ? c.consult : 0,
          contract_count: c ? c.contract : 0,
          referral_count: c ? c.referral : 0,
          rate_consult: rates.consult,
          rate_contract: rates.contract,
          rate_referral: rates.referral,
          adjustment: existing ? existing.adjustment : 0,
          adjustment_note: existing ? (existing.adjustment_note || '') : '',
          decision_note: '',
          status: 'draft',
          decided_by: null
        };
        var res = await sb().from('monthly_allowances').upsert(row, { onConflict: 'user_id,year,month' }).select('id');
        if (res.error) failed++; else created++;
      }
      await reloadSummary();
      showToast('초안 ' + created + '명 생성·갱신' + (skipped ? ' · 확정/지급 ' + skipped + '명 건너뜀' : '') + (failed ? ' · 실패 ' + failed + '명' : ''), failed ? 'error' : 'success');
    },

    'allowance-prev': function () {
      state.allowancePeriod = prevMonth(state.allowancePeriod.y, state.allowancePeriod.m);
      return renderAllowance();
    },
    'allowance-next': function () {
      state.allowancePeriod = nextMonth(state.allowancePeriod.y, state.allowancePeriod.m);
      return renderAllowance();
    },

    'team-save': async function (el) {
      var id = el.getAttribute('data-id');
      var row = document.querySelector('[data-team-row="' + id + '"]');
      if (!row) return;
      var name = row.querySelector('[data-field="name"]').value.trim();
      var description = row.querySelector('[data-field="description"]').value.trim();
      if (!name) throw new Error('팀 이름을 입력하세요.');
      await updateRow('teams', id, { name: name, description: description });
      await loadReference();
      renderAdmin();
      showToast('팀 정보를 저장했습니다.', 'success');
    },

    'team-delete': async function (el) {
      var id = el.getAttribute('data-id');
      var team = null;
      state.teams.forEach(function (t) { if (t.id === id) team = t; });
      if (!team) return;
      var ok = await confirmDialog({
        title: '팀 삭제',
        message: '“' + team.name + '” 팀을 삭제할까요?\n소속 구성원과 업무는 남아 있지만 팀이 “팀 없음”으로 바뀝니다.',
        confirmText: '삭제', danger: true
      });
      if (!ok) return;
      await deleteRow('teams', id);
      await Promise.all([loadReference(), loadTasks(), loadCollabs()]);
      renderAdmin();
      showToast('팀을 삭제했습니다.', 'success');
    },

    'member-save': async function (el) {
      var id = el.getAttribute('data-id');
      var p = profileById(id);
      if (!p) throw new Error('구성원을 찾을 수 없습니다.');
      if (isBM() && p.role === 'rm') throw new Error('BM은 RM 계정을 수정할 수 없습니다.');
      var row = document.querySelector('[data-member-row="' + id + '"]');
      if (!row) return;
      var full_name = row.querySelector('[data-field="full_name"]').value.trim();
      var username = row.querySelector('[data-field="username"]').value.trim().toLowerCase();
      var role = row.querySelector('[data-field="role"]').value;
      var team_id = row.querySelector('[data-field="team_id"]').value || null;
      var active = row.querySelector('[data-field="active"]').checked;
      if (!full_name) throw new Error('이름을 입력하세요.');
      if (isBM() && role === 'rm') throw new Error('BM은 RM 역할을 부여할 수 없습니다.');
      if (p.role === 'rm' && (role !== 'rm' || active === false)) {
        var ok = await confirmDialog({
          title: 'RM 권한 해제',
          message: (p.id === state.profile.id ? '본인' : '이 구성원') + '의 RM 권한 또는 활성 상태를 해제하면 관리자 기능을 잃게 됩니다. 계속할까요?',
          confirmText: '계속', danger: true
        });
        if (!ok) return;
      }
      if (p.id === state.profile.id && role !== 'rm' && p.role === 'rm') {
        // 위 확인에서 이미 승인됨
      }
      var patch = { full_name: full_name, username: username || null, role: role, team_id: team_id, active: active };
      await updateRow('profiles', id, patch);
      await loadReference();
      if (id === state.profile.id) {
        var fresh = profileById(id);
        if (fresh) state.profile = fresh;
        renderUserChip();
        if (!isAdmin()) {
          switchView('board');
          showToast('역할이 변경되었습니다.', 'success');
          return;
        }
      }
      renderUserChip();
      renderAdmin();
      showToast('구성원 정보를 저장했습니다.', 'success');
    }
  };

  /* ------------------------------------------------------------------------
   * 16. 전역 이벤트 바인딩
   * ---------------------------------------------------------------------- */
  function bindGlobalEvents() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      // 모달 배경 클릭 → 닫기
      if (t.classList && t.classList.contains('modal-backdrop')) {
        closeModal();
        return;
      }
      // 폼 컨트롤 클릭은 카드 열기 등으로 전파하지 않음
      if (t.closest('select, option, input, textarea, label')) return;

      var trigger = t.closest('[data-action]');
      if (!trigger) return;
      var name = trigger.getAttribute('data-action');
      var fn = actions[name];
      if (!fn) return;
      if (trigger.tagName === 'A') e.preventDefault();
      invoke(fn, trigger, e);
    });

    document.addEventListener('submit', function (e) {
      var form = e.target;
      if (!form || !form.closest) return;
      var name = form.getAttribute('data-form');
      if (!name) return;
      e.preventDefault();
      var fn = forms[name];
      if (!fn) return;
      invoke(fn, form, e);
    });

    document.addEventListener('change', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;
      var name = el.getAttribute('data-change');
      if (!name) return;
      var fn = changes[name];
      if (!fn) return;
      invoke(fn, el, e);
    });

    document.addEventListener('input', function (e) {
      var el = e.target;
      if (!el || !el.getAttribute) return;
      var name = el.getAttribute('data-input');
      if (!name) return;
      var fn = inputs[name];
      if (!fn) return;
      invoke(fn, el, e);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.confirm-backdrop')) return;
      if (state.modal) closeModal();
    });

    /* 드래그 & 드롭 (데스크톱) */
    document.addEventListener('dragstart', function (e) {
      var t = e.target;
      var card = t && t.closest ? t.closest('.card[draggable="true"]') : null;
      if (!card) return;
      var board = card.closest('.board');
      state.drag = { kind: board ? board.getAttribute('data-board') : 'tasks', id: card.getAttribute('data-id') };
      card.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', state.drag.id); } catch (err) { /* ignore */ }
      }
    });

    document.addEventListener('dragover', function (e) {
      if (!state.drag) return;
      var t = e.target;
      var col = t && t.closest ? t.closest('.column') : null;
      if (!col) return;
      var board = col.closest('.board');
      if (!board) return;
      var kind = board.getAttribute('data-board');
      if ((state.drag.kind === 'collabs') !== (kind === 'collabs')) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      col.classList.add('drag-over');
    });

    document.addEventListener('dragleave', function (e) {
      var t = e.target;
      var col = t && t.closest ? t.closest('.column') : null;
      if (col) col.classList.remove('drag-over');
    });

    document.addEventListener('drop', function (e) {
      if (!state.drag) return;
      var t = e.target;
      var col = t && t.closest ? t.closest('.column') : null;
      var drag = state.drag;
      state.drag = null;
      var over = document.querySelectorAll('.column.drag-over');
      for (var i = 0; i < over.length; i++) over[i].classList.remove('drag-over');
      if (!col) return;
      var board = col.closest('.board');
      if (!board) return;
      e.preventDefault();
      var kind = board.getAttribute('data-board');
      var status = col.getAttribute('data-status');
      if (!status) return;
      if (drag.kind === 'collabs' || kind === 'collabs') invoke(moveCollab, drag.id, status);
      else invoke(moveTask, drag.id, status);
    });

    document.addEventListener('dragend', function () {
      state.drag = null;
      var dragging = document.querySelectorAll('.card.dragging');
      for (var i = 0; i < dragging.length; i++) dragging[i].classList.remove('dragging');
      var over = document.querySelectorAll('.column.drag-over');
      for (var j = 0; j < over.length; j++) over[j].classList.remove('drag-over');
    });

    // 탭으로 돌아오면 최신 데이터로 조용히 동기화
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && state.profile && !state.modal) {
        refreshAll(true).then(function () {
          if (state.view === 'board' || state.view === 'collabs' || state.view === 'admin') renderCurrentView();
        }).catch(function () { /* 조용히 무시 */ });
      }
    });
  }

  /* ------------------------------------------------------------------------ */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
