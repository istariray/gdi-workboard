/* ==========================================================================
   GDI · KOREA SURVIVAL QUIZ — app.js
   5-question Taglish O/X trivia game (no dependencies)
   ========================================================================== */
(function () {
  'use strict';

  var QUESTIONS = [
    {
      topic: 'NHI · Health Insurance',
      short: 'NHI',
      q: 'Pag may NHI (National Health Insurance) ka na sa Korea, 100% libre na ba pati MRI at CT scan?',
      answer: false,
      answerLabel: 'X · Hindi po 100%!',
      explain: 'Karaniwan kalahati lang ang sagot ng NHI, at yung mga mamahaling test gaya ng MRI ay out-of-pocket mo ang buong bayad. Doon pumapasok ang private insurance!',
      gapTitle: 'NHI gap',
      gapLine: 'Hindi 100% ang NHI — kalahati lang madalas, at yung MRI/CT scan ay out-of-pocket mo.'
    },
    {
      topic: '산재보험 · Industrial Accident',
      short: '산재',
      q: 'Kapag na-aksidente ka sa dorm o sa labas pagkatapos ng trabaho o weekend, sagot pa rin ba ng company/산재보험?',
      answer: false,
      answerLabel: 'X · During work hours lang!',
      explain: 'Ang 산재보험 ay para lang sa aksidente habang nagtatrabaho sa loob ng workplace. Sa dorm, weekend, o biglang sakit — walang sagot kung wala kang sariling insurance.',
      gapTitle: '산재 gap',
      gapLine: 'Sa dorm, weekend, o biglang sakit — walang sagot ang 산재보험. Sariling insurance ang kailangan.'
    },
    {
      topic: 'Visa & TNT',
      short: 'Visa',
      q: 'Kung kumuha ka ng insurance habang legal visa ka pa, mawawala ba ang coverage mo kung naging TNT ka later?',
      answer: false,
      answerLabel: 'X · Tuloy pa rin ang coverage!',
      explain: 'Kapag TNT na ngayon, mahirap nang mag-apply ng bago. Pero kung nag-prepare ka na habang legal pa ang visa mo, tuloy pa rin ang proteksyon!',
      gapTitle: 'Visa & TNT gap',
      gapLine: 'Mahirap mag-apply kapag TNT na — kaya mag-prepare habang legal pa ang visa.'
    },
    {
      topic: 'Savings + Insurance',
      short: 'Savings',
      q: 'May plano ba sa Korea kung saan nag-iipon ka buwan-buwan (5, 7, o 10 years) habang may insurance protection ka pa?',
      answer: true,
      answerLabel: 'O · Meron po — Good Savings Plan!',
      explain: 'Puwede kang mag-ipon para sa pamilya sa Pinas habang protektado ka sa Korea. Puwede mong tingnan ang libreng sample plan base sa age at budget mo!',
      gapTitle: 'Savings + protection',
      gapLine: 'May Good Savings Plan (5, 7, o 10 years) na may kasamang insurance protection.'
    },
    {
      topic: 'Loan · 4U',
      short: 'Loan',
      q: 'Puwede ba ang E-9 / foreign worker na mag-loan sa safe na 1st-tier Korean bank (광주은행 / KJ Bank) sa mababang interest?',
      answer: true,
      answerLabel: 'O · Puwedeng-puwede!',
      explain: 'Hindi kailangan lumapit sa mahal na private lending. May official loan counselor ang GDI/4U para sa 1st-tier bank loan!',
      gapTitle: 'Loan · 4U',
      gapLine: 'May official loan counselor ang GDI/4U para sa 1st-tier bank loan (광주은행 / KJ Bank).'
    }
  ];

  var TOTAL = QUESTIONS.length;

  var state = {
    index: 0,
    score: 0,
    combo: 0,
    bestCombo: 0,
    answers: [],
    locked: false
  };

  function $(id) { return document.getElementById(id); }

  var el = {
    screens: {
      start: $('screen-start'),
      quiz: $('screen-quiz'),
      result: $('screen-result')
    },
    startBtn: $('start-btn'),
    againBtn: $('again-btn'),
    nextBtn: $('next-btn'),
    progress: $('progress'),
    progressFill: $('progress-fill'),
    qCount: $('q-count'),
    scoreChip: $('score-chip'),
    comboChip: $('combo-chip'),
    qCat: $('q-cat'),
    qText: $('q-text'),
    feedback: $('feedback'),
    fbBadge: $('fb-badge'),
    fbAnswer: $('fb-answer'),
    fbText: $('fb-text'),
    resultScore: $('result-score'),
    resultTitle: $('result-title'),
    resultSub: $('result-sub'),
    resultDots: $('result-dots'),
    resultStats: $('result-stats'),
    gapTitle: $('gap-title'),
    gapSub: $('gap-sub'),
    gapList: $('gap-list'),
    perfectNote: $('perfect-note'),
    knownWrap: $('known-wrap'),
    knownChips: $('known-chips'),
    confetti: $('confetti')
  };

  var choiceBtns = Array.prototype.slice.call(document.querySelectorAll('.choice'));

  /* ---------- Screens ---------- */

  function showScreen(name) {
    Object.keys(el.screens).forEach(function (key) {
      el.screens[key].hidden = key !== name;
    });
    window.scrollTo(0, 0);
  }

  function renderQuestion() {
    var q = QUESTIONS[state.index];
    var num = state.index + 1;

    state.locked = false;

    /* top progress + chips */
    el.qCount.textContent = 'Question ' + num + ' / ' + TOTAL;
    el.progress.setAttribute('aria-valuenow', String(num));
    el.progressFill.style.width = Math.round((num / TOTAL) * 100) + '%';
    updateChips(false);

    /* question card */
    el.qCat.textContent = q.topic;
    el.qText.textContent = q.q;

    choiceBtns.forEach(function (btn) {
      btn.disabled = false;
      btn.className = 'choice ' + (btn.dataset.ans === 'true' ? 'choice-o' : 'choice-x');
      btn.setAttribute('aria-pressed', 'false');
    });

    /* hide feedback + next */
    el.feedback.hidden = true;
    el.feedback.className = 'feedback';
    el.fbBadge.textContent = '';
    el.fbAnswer.textContent = '';
    el.fbText.textContent = '';
    el.nextBtn.hidden = true;
    el.nextBtn.textContent = num === TOTAL ? 'Tingnan ang Resulta →' : 'Next Question →';

    showScreen('quiz');
  }

  function updateChips(animate) {
    el.scoreChip.textContent = '⭐ Score ' + state.score;
    el.comboChip.textContent = '🔥 Combo x' + state.combo;
    el.comboChip.classList.toggle('hot', state.combo >= 2);
    if (animate) {
      pop(el.scoreChip);
      pop(el.comboChip);
    }
  }

  function pop(node) {
    node.classList.remove('pop');
    void node.offsetWidth; /* restart the CSS animation */
    node.classList.add('pop');
  }

  function onChoose(btn) {
    if (state.locked) { return; }
    state.locked = true;

    var q = QUESTIONS[state.index];
    var picked = btn.dataset.ans === 'true';
    var correct = picked === q.answer;

    state.answers[state.index] = correct;

    if (correct) {
      state.score += 1;
      state.combo += 1;
      if (state.combo > state.bestCombo) { state.bestCombo = state.combo; }
    } else {
      state.combo = 0;
    }
    updateChips(true);

    choiceBtns.forEach(function (b) {
      b.disabled = true;
      var ans = b.dataset.ans === 'true';
      if (ans === q.answer) {
        b.classList.add('is-correct');
      } else if (ans === picked) {
        b.classList.add('is-wrong');
      } else {
        b.classList.add('is-dim');
      }
      if (ans === picked) { b.setAttribute('aria-pressed', 'true'); }
    });

    el.feedback.hidden = false;
    el.feedback.className = 'feedback ' + (correct ? 'ok' : 'bad');
    el.fbBadge.textContent = correct ? '🎉 Tama!' : '❌ Mali!';
    el.fbAnswer.textContent = 'Sagot: ' + q.answerLabel;
    el.fbText.textContent = q.explain;

    el.nextBtn.hidden = false;

    if (el.feedback.scrollIntoView) {
      window.setTimeout(function () {
        el.feedback.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 80);
    }
  }

  function onNext() {
    if (!state.locked) { return; }
    if (state.index < TOTAL - 1) {
      state.index += 1;
      renderQuestion();
    } else {
      showResult();
    }
  }

  /* ---------- Result ---------- */

  function resultCopy(score) {
    if (score === 5) {
      return {
        title: 'Perfect! 🔥',
        sub: 'Grabe! Alam mo lahat ng sekreto ng Pinoy sa Korea. I-share mo ito sa mga kaibigan mo para ma-test din sila!'
      };
    }
    if (score === 4) {
      return {
        title: 'Ang galing! 🎉',
        sub: 'Isa lang ang na-miss mo! Tingnan ang gap sa baba para ready ka na.'
      };
    }
    if (score === 3) {
      return {
        title: 'Solid! 👍',
        sub: 'May 2 pang gap na dapat mong malaman habang nasa Korea ka.'
      };
    }
    if (score === 2) {
      return {
        title: 'Puwede pa! 💪',
        sub: 'Marami pa ring gap! Mabuti na lang nalaman mo ngayon, habang maaga pa.'
      };
    }
    return {
      title: 'Oops! 😅',
      sub: 'Kaya pala 90% ng Pinoy sa Korea, mali ang sagot dito! 😄 Pero ayos lang — eto ang mga gap na dapat mong malaman:'
    };
  }

  function showResult() {
    var score = state.score;
    var copy = resultCopy(score);

    el.resultScore.textContent = String(score);
    el.resultTitle.textContent = copy.title;
    el.resultSub.textContent = copy.sub;

    /* dots: one per question */
    el.resultDots.innerHTML = '';
    QUESTIONS.forEach(function (q, i) {
      var ok = state.answers[i] === true;
      var li = document.createElement('li');
      li.className = 'dot ' + (ok ? 'ok' : 'bad');
      li.textContent = ok ? '✓' : '✕';
      li.setAttribute('aria-label', 'Q' + (i + 1) + ' ' + q.short + ': ' + (ok ? 'Tama' : 'Mali'));
      el.resultDots.appendChild(li);
    });

    el.resultStats.textContent = '✅ ' + score + ' Tama · ❌ ' + (TOTAL - score) + ' Mali · 🔥 Best combo x' + state.bestCombo;

    /* gap summary */
    var missed = [];
    var known = [];
    QUESTIONS.forEach(function (q, i) {
      if (state.answers[i] === true) { known.push(q); } else { missed.push({ q: q, i: i }); }
    });

    el.gapList.innerHTML = '';
    el.knownChips.innerHTML = '';

    if (missed.length === 0) {
      el.gapTitle.textContent = 'Wala kang na-miss! 5 / 5 🎯';
      el.gapSub.textContent = 'Alam mo na lahat ng gap. I-share mo ito sa mga kaibigan mo para ma-test din sila!';
      el.gapList.hidden = true;
      el.perfectNote.hidden = false;
      el.perfectNote.textContent = 'Pero marami pa ring Pinoy ang hindi alam ito — kaya may LIBRENG sample plan at GDI Messenger sa baba. 😉';
    } else {
      el.gapTitle.textContent = 'Mga na-miss mo na gap 👀';
      el.gapSub.textContent = missed.length === 1
        ? '1 lang ang na-miss mo — tingnan mo ito:'
        : missed.length + ' gaps pa ang kulang sa iyo — tingnan mo ito:';
      el.gapList.hidden = false;
      el.perfectNote.hidden = true;
      missed.forEach(function (item) {
        var li = document.createElement('li');
        li.className = 'gap-item';

        var ico = document.createElement('span');
        ico.className = 'gap-ico';
        ico.textContent = '💡';
        ico.setAttribute('aria-hidden', 'true');

        var body = document.createElement('div');
        body.className = 'gap-body';

        var b = document.createElement('b');
        b.textContent = 'Q' + (item.i + 1) + ' · ' + item.q.gapTitle;

        var p = document.createElement('p');
        p.textContent = item.q.gapLine;

        body.appendChild(b);
        body.appendChild(p);
        li.appendChild(ico);
        li.appendChild(body);
        el.gapList.appendChild(li);
      });
    }

    if (known.length) {
      el.knownWrap.hidden = false;
      known.forEach(function (q) {
        var chip = document.createElement('span');
        chip.className = 'known-chip';
        chip.textContent = '✓ ' + q.short;
        el.knownChips.appendChild(chip);
      });
    } else {
      el.knownWrap.hidden = true;
    }

    showScreen('result');

    if (score >= 3) { burstConfetti(); }
  }

  /* ---------- Confetti ---------- */

  function burstConfetti() {
    if (!el.confetti) { return; }
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }

    var emojis = ['🎉', '✨', '⭐', '🎊', '🇰🇷', '💛'];
    el.confetti.innerHTML = '';

    for (var i = 0; i < 18; i++) {
      var s = document.createElement('span');
      s.textContent = emojis[i % emojis.length];
      s.style.left = (Math.random() * 96).toFixed(1) + '%';
      s.style.fontSize = (14 + Math.random() * 12).toFixed(0) + 'px';
      s.style.animationDuration = (1.7 + Math.random() * 1.1).toFixed(2) + 's';
      s.style.animationDelay = (Math.random() * 0.35).toFixed(2) + 's';
      el.confetti.appendChild(s);
    }

    window.setTimeout(function () {
      el.confetti.innerHTML = '';
    }, 3400);
  }

  /* ---------- Start / restart ---------- */

  function startQuiz() {
    state.index = 0;
    state.score = 0;
    state.combo = 0;
    state.bestCombo = 0;
    state.answers = [];
    state.locked = false;
    if (el.confetti) { el.confetti.innerHTML = ''; }
    renderQuestion();
  }

  /* ---------- Events ---------- */

  el.startBtn.addEventListener('click', startQuiz);
  el.againBtn.addEventListener('click', startQuiz);
  el.nextBtn.addEventListener('click', onNext);

  choiceBtns.forEach(function (btn) {
    btn.addEventListener('click', function () { onChoose(btn); });
  });
})();
