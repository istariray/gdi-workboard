/* ==========================================================================
   GDI – Global Dream Insurance · Sample Plan & Consultation Request
   Submit: Supabase REST  POST /rest/v1/gdi_sample_requests  (anon INSERT only)
   ========================================================================== */
(function () {
  'use strict';

  var cfg = window.GDI_CONFIG || {};
  var ENDPOINT = String(cfg.SUPABASE_URL || '').replace(/\/+$/, '') + '/rest/v1/gdi_sample_requests';

  var $ = function (id) { return document.getElementById(id); };

  var form = $('request-form');
  var intro = $('intro');
  var success = $('success');
  var formError = $('form-error');
  var submitBtn = $('submit-btn');
  var submitLabel = submitBtn.querySelector('.btn-label');
  var spinner = submitBtn.querySelector('.spinner');
  var againBtn = $('again-btn');

  var dob = $('dob');
  var phone = $('mobile_number');
  var visa = $('visa_type');
  var visaOtherWrap = $('visa_other_wrap');
  var visaOther = $('visa_other');
  var notes = $('notes');

  var submitting = false;

  /* ---------- Init: date bounds ---------- */
  (function () {
    var d = new Date();
    var today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    dob.max = today;
  })();

  /* ---------- Phone formatting: 010-XXXX-XXXX ---------- */
  function formatPhone(digits) {
    if (digits.length < 4) return digits;
    if (digits.length < 8) return digits.slice(0, 3) + '-' + digits.slice(3);
    if (digits.length === 10) return digits.slice(0, 3) + '-' + digits.slice(3, 6) + '-' + digits.slice(6);
    return digits.slice(0, 3) + '-' + digits.slice(3, 7) + '-' + digits.slice(7, 11);
  }

  phone.addEventListener('input', function () {
    var digits = phone.value.replace(/\D/g, '').slice(0, 11);
    phone.value = formatPhone(digits);
  });

  /* ---------- Visa: Others → specify input ---------- */
  visa.addEventListener('change', function () {
    var isOther = visa.value === 'Others';
    visaOtherWrap.hidden = !isOther;
    if (!isOther) visaOther.value = '';
    clearError('err_visa_type');
    if (isOther) visaOther.focus();
  });

  /* ---------- Error helpers ---------- */
  function fieldOf(el) { return el.closest('.field'); }

  function showError(key, msg) {
    var p = $('err_' + key);
    if (!p) return;
    p.textContent = msg;
    p.hidden = false;
    var f = fieldOf(p);
    if (f) {
      f.classList.add('invalid');
      f.querySelectorAll('input, select, textarea').forEach(function (i) { i.setAttribute('aria-invalid', 'true'); });
    }
  }

  function clearError(key) {
    var p = $('err_' + key);
    if (!p || p.hidden) return;
    p.hidden = true;
    p.textContent = '';
    var f = fieldOf(p);
    if (!f) return;
    f.classList.remove('invalid');
    f.querySelectorAll('input, select, textarea').forEach(function (i) { i.removeAttribute('aria-invalid'); });
  }

  function clearAllErrors() {
    form.querySelectorAll('.error').forEach(function (p) { p.hidden = true; p.textContent = ''; });
    form.querySelectorAll('.field.invalid').forEach(function (f) { f.classList.remove('invalid'); });
    form.querySelectorAll('[aria-invalid]').forEach(function (i) { i.removeAttribute('aria-invalid'); });
    hideFormError();
  }

  function hideFormError() {
    formError.hidden = true;
    formError.textContent = '';
  }

  function showFormError(msg) {
    formError.textContent = msg;
    formError.hidden = false;
  }

  // Editing a field clears its own error right away
  form.addEventListener('input', function (e) {
    var f = e.target.closest ? e.target.closest('.field') : null;
    if (!f) return;
    var p = f.querySelector('.error');
    if (p && !p.hidden) {
      p.hidden = true;
      p.textContent = '';
      f.classList.remove('invalid');
      f.querySelectorAll('[aria-invalid]').forEach(function (i) { i.removeAttribute('aria-invalid'); });
    }
    hideFormError();
  });

  form.addEventListener('change', function (e) {
    var f = e.target.closest ? e.target.closest('.field') : null;
    if (!f) return;
    var p = f.querySelector('.error');
    if (p && !p.hidden) {
      p.hidden = true;
      p.textContent = '';
      f.classList.remove('invalid');
    }
  });

  /* ---------- Collect ---------- */
  function checkedValue(name) {
    var el = document.querySelector('input[name="' + name + '"]:checked');
    return el ? el.value : '';
  }

  function collect() {
    var fullName = $('full_name').value.trim().replace(/\s+/g, ' ');
    var fbName = $('facebook_name').value.trim().replace(/\s+/g, ' ');
    var mobile = phone.value.trim();
    var dobVal = dob.value;
    var gender = checkedValue('gender');
    var dobGender = (dobVal && gender) ? (dobVal + ' / ' + gender) : '';

    var visaVal = visa.value;
    if (visaVal === 'Others') {
      var other = visaOther.value.trim();
      visaVal = other ? ('Others: ' + other) : '';
    }

    var plans = Array.prototype.slice
      .call(document.querySelectorAll('input[name="interested_plans"]:checked'))
      .map(function (i) { return i.value; });

    var callTime = checkedValue('best_call_time');
    var notesVal = notes.value.trim();

    return {
      full_name: fullName,
      facebook_name: fbName,
      mobile_number: mobile,
      dob_gender: dobGender,
      visa_type: visaVal || null,
      interested_plans: plans,
      best_call_time: callTime || null,
      notes: notesVal || null
    };
  }

  /* ---------- Validate ---------- */
  function validate(data) {
    var firstInvalid = null;
    var mark = function (key, msg, el) {
      showError(key, msg);
      if (!firstInvalid) firstInvalid = el;
    };

    if (!data.full_name) {
      mark('full_name', 'Kailangan ito · Required — isulat ang buong pangalan ninyo', $('full_name'));
    }
    if (!data.facebook_name) {
      mark('facebook_name', 'Kailangan ito · Required — isulat ang pangalan sa Facebook', $('facebook_name'));
    }

    var digits = data.mobile_number.replace(/\D/g, '');
    if (!digits) {
      mark('mobile_number', 'Kailangan ito · Required — ilagay ang Korean mobile number', phone);
    } else if (digits.length < 10 || digits.length > 11 || digits.indexOf('01') !== 0) {
      mark('mobile_number', 'Ilagay ang tamang Korean mobile number (010-XXXX-XXXX) · Enter a valid Korean mobile number', phone);
    }

    if (!dob.value || !checkedValue('gender')) {
      var genderMissing = checkedValue('gender') ? '' : document.querySelector('input[name="gender"]');
      mark('dob_gender', 'Piliin ang petsa ng kapanganakan at kasarian · Select your date of birth and gender', dob.value ? (genderMissing || dob) : dob);
    }

    if (visa.value === 'Others' && !visaOther.value.trim()) {
      mark('visa_type', 'Isulat po kung anong visa · Please specify your visa', visaOther);
    }

    return firstInvalid;
  }

  /* ---------- Submit ---------- */
  function send(data) {
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'apikey': cfg.SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + cfg.SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify(data)
    }).then(function (res) {
      if (res.ok) return true;
      return res.text().then(function (t) {
        var detail = '';
        try { detail = JSON.parse(t).message || t; } catch (e) { detail = t; }
        var err = new Error(detail || ('HTTP ' + res.status));
        err.status = res.status;
        throw err;
      });
    });
  }

  function setSubmitting(on) {
    submitting = on;
    submitBtn.disabled = on;
    spinner.hidden = !on;
    submitLabel.textContent = on ? 'Ipinapadala… · Sending…' : 'Ipadala · Send Request';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (submitting) return;

    clearAllErrors();
    var data = collect();
    var firstInvalid = validate(data);

    if (firstInvalid) {
      try { firstInvalid.focus({ preventScroll: true }); } catch (err) { firstInvalid.focus(); }
      firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
      showFormError('Hindi pa naka-configure ang form. · The form is not configured yet.');
      return;
    }

    setSubmitting(true);

    send(data).then(function () {
      setSubmitting(false);
      form.reset();
      visaOtherWrap.hidden = true;
      clearAllErrors();
      intro.hidden = true;
      form.hidden = true;
      success.hidden = false;
      window.scrollTo(0, 0);
    }).catch(function (err) {
      setSubmitting(false);
      var reason = (err && err.message) ? (' (' + err.message + ')') : '';
      showFormError('Hindi naipadala ang request. Pakisubukan po ulit. · Could not send your request. Please try again.' + reason);
      formError.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });

  /* ---------- Submit another ---------- */
  againBtn.addEventListener('click', function () {
    form.reset();
    visaOtherWrap.hidden = true;
    clearAllErrors();
    success.hidden = true;
    form.hidden = false;
    intro.hidden = false;
    window.scrollTo(0, 0);
    var first = $('full_name');
    if (first) first.focus();
  });
})();
