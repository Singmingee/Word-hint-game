/* ═══════════════════════════════════════════════════════════════════
   95% 연관단어 — 화면/UI + AI 대결 컨트롤러 (js/app.js)
   · 홈 · AI 대결 세팅 · 게임 화면 렌더러(WHUI) · 최종 순위
   · 온라인(js/online.js)도 같은 WHUI.renderGame / renderFinal 을 사용
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var AI = window.AIEngine;
  var CORE = window.WHCore;
  var C = 2 * Math.PI * 84; // 게이지 원 둘레

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function clampPct(p) { p = Math.round(Number(p) || 0); return Math.max(0, Math.min(100, p)); }
  function tierOf(p) { return p >= 95 ? 'hit' : p >= 80 ? 'high' : p >= 50 ? 'mid' : 'low'; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ───────────────────────── 효과음 (WebAudio, 파일 없음) ───────────────────────── */
  var soundOn = lsGet('whg.sound', '1') !== '0';
  var actx = null;
  function audio() {
    if (!soundOn) return null;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!actx) actx = new AC();
      if (actx.state === 'suspended') actx.resume();
      return actx;
    } catch (e) { return null; }
  }
  function tone(freq, start, dur, type, vol) {
    var ctx = audio(); if (!ctx) return;
    try {
      var t0 = ctx.currentTime + start;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.08, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) {}
  }
  function sweep(f1, f2, start, dur, type, vol) {
    var ctx = audio(); if (!ctx) return;
    try {
      var t0 = ctx.currentTime + start;
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(Math.max(20, f1), t0);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol || 0.07, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(t0); o.stop(t0 + dur + 0.03);
    } catch (e) {}
  }
  function chord(freqs, start, dur, type, vol) {
    freqs.forEach(function (f, i) { tone(f, start + i * 0.012, dur, type || 'triangle', vol || 0.06); });
  }
  var Sfx = {
    click: function () { tone(520, 0, 0.07, 'triangle', 0.05); },
    /* 단어 선택 */
    select: function () { tone(660, 0, 0.08, 'triangle', 0.06); tone(990, 0.055, 0.14, 'triangle', 0.065); },
    /* 힌트 제출 */
    submit: function () { sweep(420, 920, 0, 0.16, 'sine', 0.06); tone(1320, 0.13, 0.1, 'triangle', 0.045); },
    tick: function () { tone(660, 0, 0.09, 'sine', 0.06); },
    /* 연관도 게이지 상승 (점수에 따라 음높이 상승) */
    gauge: function (pct) {
      var p = Math.max(0, Math.min(100, Number(pct) || 0));
      var f1 = 260 + p * 2.4, f2 = 520 + p * 4.4;
      sweep(f1, f2, 0, 0.34, 'sine', 0.06);
      tone(f2, 0.28, 0.1, 'triangle', 0.05);
      if (p >= 80) tone(f2 * 1.25, 0.36, 0.12, 'triangle', 0.045);
    },
    /* 95% 돌파 팡파르 */
    hit: function () {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(function (f, i) {
        tone(f, i * 0.085, 0.28, 'triangle', 0.085);
        tone(f * 2, i * 0.085 + 0.01, 0.22, 'sine', 0.03);
      });
      chord([1046.5, 1318.5, 1568], 0.46, 0.55, 'triangle', 0.065);
    },
    /* AI 필살기 힌트 등장 */
    strong: function () {
      sweep(160, 760, 0, 0.42, 'sawtooth', 0.045);
      sweep(320, 1520, 0.08, 0.5, 'sine', 0.055);
      [783.99, 987.77, 1174.66, 1568].forEach(function (f, i) { tone(f, 0.4 + i * 0.07, 0.34, 'triangle', 0.075); });
      chord([1568, 1975.5], 0.72, 0.5, 'sine', 0.04);
    },
    /* 라운드 실패 */
    fail: function () { tone(330, 0, 0.16, 'sawtooth', 0.045); tone(262, 0.13, 0.18, 'sawtooth', 0.05); tone(175, 0.28, 0.32, 'triangle', 0.055); },
    /* 턴 전환 */
    turn: function () { tone(587.33, 0, 0.09, 'sine', 0.055); tone(880, 0.095, 0.15, 'triangle', 0.06); },
    /* 정답 성공 */
    win: function () {
      [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { tone(f, i * 0.09, 0.24, 'triangle', 0.085); });
      chord([1046.5, 1318.5, 1568], 0.4, 0.45, 'triangle', 0.06);
    },
    /* 최종 우승 팡파르 */
    victory: function () {
      [523.25, 523.25, 523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].forEach(function (f, i) {
        tone(f, i * 0.11, i < 3 ? 0.14 : 0.32, 'triangle', 0.085);
      });
      chord([523.25, 659.25, 783.99, 1046.5], 0.9, 0.75, 'triangle', 0.06);
      sweep(500, 1600, 1.45, 0.45, 'sine', 0.04);
    },
    type: function () { tone(420, 0, 0.04, 'square', 0.02); }
  };
  function updateSoundBtn() {
    var b = document.getElementById('soundBtn');
    if (b) { b.textContent = soundOn ? '🔊' : '🔇'; b.title = soundOn ? '효과음 끄기' : '효과음 켜기'; }
  }
  function toggleSound() { soundOn = !soundOn; lsSet('whg.sound', soundOn ? '1' : '0'); updateSoundBtn(); if (soundOn) Sfx.click(); }

  /* ───────────────────────── 토스트 & 모달 ───────────────────────── */
  function toast(msg, type) {
    var root = document.getElementById('toastRoot'); if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () { el.style.transition = 'opacity .25s, transform .25s'; el.style.opacity = '0'; el.style.transform = 'translateY(8px)'; }, 2200);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 2550);
  }
  function closeModal() { var r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; }
  function openModal(opts) {
    var root = document.getElementById('modalRoot');
    root.innerHTML = '<div class="modal-backdrop" id="modalBackdrop"><div class="modal" role="dialog" aria-modal="true">' +
      '<h3>' + (opts.title || '') + '</h3>' +
      '<div class="modal-body">' + (opts.body || '') + '</div>' +
      '<div class="modal-actions">' + (opts.actions || '<button class="btn btn-soft btn-sm" id="modalCloseBtn" type="button">닫기</button>') + '</div>' +
      '</div></div>';
    var bd = document.getElementById('modalBackdrop');
    bd.addEventListener('click', function (e) { if (e.target === bd) closeModal(); });
    var cb = document.getElementById('modalCloseBtn');
    if (cb) cb.addEventListener('click', closeModal);
    if (opts.onOpen) opts.onOpen(document.querySelector('.modal'));
  }
  function confirmModal(title, body, okLabel, onOk, danger) {
    openModal({
      title: title,
      body: '<p>' + body + '</p>',
      actions: '<button class="btn btn-soft btn-sm" id="cfNo" type="button">취소</button><button class="btn btn-sm ' + (danger ? 'btn-danger' : '') + '" id="cfYes" type="button">' + esc(okLabel) + '</button>',
      onOpen: function (m) {
        m.querySelector('#cfNo').addEventListener('click', closeModal);
        m.querySelector('#cfYes').addEventListener('click', function () { closeModal(); onOk(); });
      }
    });
  }

  function rulesModal() {
    openModal({
      title: '📖 95% 연관단어 — 게임 규칙',
      body: `
        <p><b>정답을 말하지 말고, 95%를 향해 힌트를 쌓아라!</b> 2~8명이 각자 비밀 단어를 하나씩 정하고, 참가자 순서대로 한 명씩 돌아가며 출제자가 됩니다.</p>
        <h4>1. 비밀 단어 정하기 — 🎲 랜덤 단어 5개 중 택1</h4>
        <ul>
          <li>각 참가자(AI 포함)에게 <b>서로 전혀 연관 없는 다양한 분야의 랜덤 단어 5개</b>(모두 <b>2글자 이상</b> 한글)가 제시됩니다. (예: 사과 · 소나기 · 운동화 · 피아노 · 지하철)</li>
          <li>그중 <b>1개를 클릭·선택</b>해서 나의 비밀 단어로 확정! 맘에 안 들면 <b>다시 뽑기</b>로 새 단어 5개를 받을 수 있어요.</li>
          <li><span class="hl">1글자 단어는 금지!</span> 다른 사람에게는 내 단어가 보이지 않아요(공개 화면에는 <b>○○</b> 마스킹).</li>
        </ul>
        <h4>2. 출제자 턴 · 힌트 · 95% 기준</h4>
        <ul>
          <li>참가자 순서대로 한 명씩 돌아가며 출제자(타겟)가 됩니다. (최대 8인 · 좌석 A~H)</li>
          <li>출제자는 자기 단어와 연관된 <b>힌트 단어</b>를 하나씩 입력하고, <b>AI 연관도 판정기</b>가 0~100%를 실시간 계산합니다.</li>
          <li><span class="hl">95% 이상</span>이 나오면 그 라운드 힌트는 즉시 끝나고 <b>맞히기 단계</b>로 전환!</li>
          <li>95% 미만이면 계속 — 한 라운드에 <b>최대 6개</b>의 힌트.</li>
          <li>6개 힌트 모두 95% 미만이면 <b>AI가 95% 이상의 핵심 힌트 1개를 무조건 자동 제공</b>하고 맞히기 단계로 넘어갑니다.</li>
          <li>정답 단어를 그대로 힌트로 쓰거나, 같은 라운드에 같은 힌트를 두 번 쓸 수 없어요.</li>
        </ul>
        <h4>3. 맞히기 · 득점 · 최대 3라운드</h4>
        <ul>
          <li>맞히기 단계에서 나머지 참가자는 <b>순서대로 1인당 1번씩</b> 정답을 입력합니다.</li>
          <li><b>누군가 맞히면</b> → 맞힌 사람 <span class="hl">+100점</span> → 바로 다음 참가자의 단어를 맞히는 턴으로 이동!</li>
          <li><b>아무도 못 맞히면</b> → 출제자 <span class="hl">+100점</span> → 같은 단어로 최대 2라운드 더 진행(총 3라운드: 1R → 2R → 3R).</li>
          <li>못 맞히는 라운드마다 출제자가 +100점. <b>3라운드까지 아무도 못 맞히면 정답 공개</b> 후 다음 참가자의 턴으로!</li>
          <li>전원이 한 바퀴(설정한 바퀴 수: 1~3바퀴) 끝나면 <b>최종 우승자·순위표</b> 발표!</li>
        </ul>
        <h4>4. AI 연관도 판정 엔진</h4>
        <ul>
          <li><b>기본 무료 모드</b>: 한국어 위키백과 API 실시간 교차 검색 + 내장 한국어 연상·다의어·어근 사전. 예: “연줄”에 “바람/실/하늘”은 다의어(연날리기)라 80%대, “인맥/끈”은 95%+.</li>
          <li><b>선택 Gemini 모드</b>: 방장이 본인 Gemini API 키를 넣으면 생성형 AI가 직접 판정·핵심 힌트를 생성. 키는 <b>브라우저 localStorage에만</b> 저장되며 코드·깃허브·서버로 전송되지 않아요.</li>
        </ul>
        <h4>5. 🌐 온라인 친구 방</h4>
        <ul>
          <li><b>6자리 방 코드</b> 또는 초대 링크로 입장. 위치를 허용하면 <b>반경 5km</b> 안의 열린 방이 거리와 함께 표시돼요(위치 거부 시 코드 입장).</li>
          <li>방장이 판정과 진행을 맡고, 각 참가자의 비밀 단어는 방장·본인만 확인합니다.</li>
        </ul>`
    });
  }

  /* ───────────────────────── Gemini 고급 설정 컴포넌트 ───────────────────────── */
  function geminiDetailsHTML(prefix, opts) {
    opts = opts || {};
    var info = AI.gemini.debugInfo();
    return `<details class="adv" id="${prefix}Adv">
      <summary>
        <span>✨ 고급: Gemini API 키로 생성형 AI 판정 쓰기 <span class="muted" style="font-weight:500">(선택)</span></span>
        <span class="chev">▾</span>
      </summary>
      <div class="adv-body">
        <p>기본은 <b>무료 모드</b>예요 — API 키 없이 <b>한국어 위키백과 교차 검증 + 내장 연상 사전</b>으로 100% 동작합니다.
        원한다면 <b>본인 Gemini API 키</b>를 입력해 생성형 AI가 직접 판정하고 95%+ 핵심 힌트를 만들게 할 수 있어요.</p>
        <p>🔒 키는 <b>이 브라우저의 localStorage에만</b> 저장되며 코드·깃허브·서버·다른 참가자에게 절대 전송되지 않아요. (온라인 방에서는 방장 브라우저에서만 사용)</p>
        <div class="field-row">
          <input class="field" id="${prefix}GeminiKey" type="password" placeholder="AIza... (Gemini API 키)" autocomplete="off" spellcheck="false" aria-label="Gemini API 키">
          <button class="btn btn-soft btn-sm" type="button" id="${prefix}GeminiSave">저장</button>
        </div>
        <label class="toggle-row"><input type="checkbox" id="${prefix}GeminiToggle"${info.on ? ' checked' : ''}> Gemini 판정 사용</label>
        <div class="field-msg${info.configured ? ' ok' : ''}" id="${prefix}GeminiMsg">${info.configured ? '저장된 키 있음 (••••' + ')' : '아직 저장된 키가 없어요 — 무료 모드로 동작합니다.'}</div>
        <button class="link-btn" type="button" id="${prefix}GeminiClear">저장된 키 지우기</button>
      </div>
    </details>`;
  }
  function bindGemini(scope, prefix, onChange) {
    var keyEl = scope.querySelector('#' + prefix + 'GeminiKey');
    var saveEl = scope.querySelector('#' + prefix + 'GeminiSave');
    var togEl = scope.querySelector('#' + prefix + 'GeminiToggle');
    var msgEl = scope.querySelector('#' + prefix + 'GeminiMsg');
    var clrEl = scope.querySelector('#' + prefix + 'GeminiClear');
    if (!keyEl) return;
    function refreshMsg(text, cls) {
      var info = AI.gemini.debugInfo();
      if (text) { msgEl.className = 'field-msg ' + (cls || ''); msgEl.textContent = text; }
      else if (info.configured) { msgEl.className = 'field-msg ok'; msgEl.textContent = '저장된 키 있음 (••••) · Gemini ' + (info.on ? '사용 중' : '꺼짐'); }
      else { msgEl.className = 'field-msg'; msgEl.textContent = '아직 저장된 키가 없어요 — 무료 모드로 동작합니다.'; }
      if (onChange) onChange();
    }
    saveEl.addEventListener('click', function () {
      var k = keyEl.value.trim();
      if (!k) { refreshMsg('API 키를 입력해 주세요.', 'err'); return; }
      if (k.length < 20) { refreshMsg('Gemini API 키 형식이 너무 짧아요. 다시 확인해 주세요.', 'err'); return; }
      AI.gemini.set(k, true);
      keyEl.value = '';
      togEl.checked = true;
      refreshMsg('저장 완료! 키는 이 브라우저에만 보관돼요. ✨ Gemini 판정이 켜졌습니다.', 'ok');
    });
    togEl.addEventListener('change', function () {
      var info = AI.gemini.debugInfo();
      if (!info.configured) {
        togEl.checked = false;
        refreshMsg('먼저 Gemini API 키를 입력하고 저장해 주세요.', 'err');
        return;
      }
      AI.gemini.set(AI.gemini.getKey(), togEl.checked);
      refreshMsg(null);
    });
    clrEl.addEventListener('click', function () {
      AI.gemini.clear();
      keyEl.value = ''; togEl.checked = false;
      refreshMsg('저장된 키를 지웠어요. 이제 무료 모드로 동작합니다.', '');
    });
  }
  function geminiBadgeHTML() {
    var info = AI.gemini.debugInfo();
    return (info.configured && info.on) ? '<span class="gemini-badge">✨ Gemini 모드 ON</span>' : '';
  }

  /* ───────────────────────── 게이지 SVG ───────────────────────── */
  var gaugeSeq = 0;
  function gaugeColors(tier) {
    if (tier === 'hit') return ['#ff4d8d', '#ffd166'];
    if (tier === 'high') return ['#ffb84d', '#ff7a52'];
    if (tier === 'mid') return ['#8b5cf6', '#35d6ff'];
    return ['#35d6ff', '#60a5fa'];
  }
  function gaugeHTML(pct) {
    pct = clampPct(pct);
    var tier = tierOf(pct);
    var cols = gaugeColors(tier);
    var gid = 'gg' + (++gaugeSeq);
    var off = C * (1 - pct / 100);
    return `<div class="gauge-wrap" data-tier="${tier}" data-pct="${pct}">
      <svg class="gauge" viewBox="-18 -18 236 236" aria-hidden="true">
        <defs><linearGradient id="${gid}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${cols[0]}"/><stop offset="1" stop-color="${cols[1]}"/>
        </linearGradient></defs>
        <circle class="gauge-track" cx="100" cy="100" r="84"/>
        <circle class="gauge-arc" data-arc cx="100" cy="100" r="84" stroke="url(#${gid})" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}" transform="rotate(-90 100 100)"/>
        <line class="gauge-mark" x1="75.9" y1="25.8" x2="72.2" y2="14.4"/>
        <text class="gauge-mark-text" x="67.9" y="8" text-anchor="middle">95</text>
      </svg>
      <div class="gauge-center">
        <span class="gauge-num" data-num>${pct}</span>
        <span class="gauge-pct">%</span>
        <span class="gauge-label">연관도</span>
      </div>
    </div>`;
  }
  function animateGauge(rootEl, from, to, dur, onDone) {
    var wrap = rootEl.querySelector('.gauge-wrap'); if (!wrap) return;
    var num = wrap.querySelector('[data-num]');
    var arc = wrap.querySelector('[data-arc]');
    if (!num || !arc) return;
    var t0 = null, D = dur || 850;
    from = clampPct(from); to = clampPct(to);
    function frame(ts) {
      if (t0 == null) t0 = ts;
      var k = Math.min(1, (ts - t0) / D);
      var e = 1 - Math.pow(1 - k, 3);
      var v = from + (to - from) * e;
      num.textContent = Math.round(v);
      arc.setAttribute('stroke-dashoffset', (C * (1 - v / 100)).toFixed(2));
      if (k < 1) requestAnimationFrame(frame);
      else {
        num.textContent = String(to);
        arc.setAttribute('stroke-dashoffset', (C * (1 - to / 100)).toFixed(2));
        if (typeof onDone === 'function') { try { onDone(); } catch (e) {} }
      }
    }
    requestAnimationFrame(frame);
  }

  /* 이름 뒤 조사: 받침 유무에 따라 '이/가' 선택 (민수가 / 지은이가) */
  function subjectParticle(name) {
    var s = String(name || '').trim();
    if (!s) return '가';
    var code = s.charCodeAt(s.length - 1);
    if (code < 0xAC00 || code > 0xD7A3) return '가';
    return ((code - 0xAC00) % 28) !== 0 ? '이' : '가';
  }
  function withIga(name) { return String(name || '') + subjectParticle(name); }

  /* ───────────────────────── 게임 화면 조각들 ───────────────────────── */
  function playerOf(state, id) {
    for (var i = 0; i < state.players.length; i++) if (state.players[i].id === id) return state.players[i];
    return null;
  }
  function isAiPlayer(p) { return !!(p && p.isAI); }

  function hintVerdictHTML(h, state) {
    if (!h) return '';
    var pct = h.percent;
    if (pct >= 95) {
      if (h.by === 'auto') return '🤖 <span class="hl">AI 필살기 힌트!</span> 95% 이상 달성 → 맞히기 단계로 전환!';
      return '🔥 <span class="hl">95% 돌파!</span> 힌트 종료 → 지금부터 모두 맞히기 단계!';
    }
    if (state.awaitingStrong || state.hints.length >= 6) {
      return '😱 아직 95% 미만! 힌트 6개를 다 썼어요 → AI가 <span class="hl">95% 이상</span> 힌트를 자동 제공합니다!';
    }
    if (h.by === 'ai') return '🤖 AI 출제자가 <span class="hl">95% 미만</span>의 애매한 힌트를 냈어요… 계속 이어집니다.';
    return '아직 <span class="hl">95% 미만</span>… 계속 힌트를 줄 수 있어요. (95% 이상이면 즉시 힌트 종료!)';
  }

  function judgeCardHTML(state, view) {
    var hints = state.hints || [];
    var last = hints.length ? hints[hints.length - 1] : null;
    var aiStatus = view && view.aiStatus;
    if (state.judging) {
      return `<div class="judge-card" data-tier="mid"><div class="judge-inner" style="justify-content:flex-start">
        <div class="gauge-wrap" style="display:flex;align-items:center;justify-content:center"><div class="spinner" style="width:34px;height:34px;border-width:4px"></div></div>
        <div class="judge-side"><div class="judge-word"><span class="quote">“</span>${esc(state.judging.text)}<span class="quote">”</span></div>
        <div class="judging-row"><span>AI가 연관도를 실시간 판정하고 있어요…</span></div>
        <p class="judge-reason">한국어 위키백과 교차 검증 + 내장 연상 사전으로 계산 중</p></div>
      </div></div>`;
    }
    if (state.awaitingStrong) {
      var strongTxt = (aiStatus && aiStatus.kind === 'strong')
        ? `<b>🤖 ${esc(withIga(aiStatus.name))} 필살기 힌트를 고민 중...</b>`
        : '<b>🤖 AI가 필살기 힌트를 고민 중...</b>';
      return `<div class="judge-card strong-wait" data-tier="mid"><div class="judge-inner" style="justify-content:flex-start">
        <div class="gauge-wrap" style="display:flex;align-items:center;justify-content:center"><div class="spinner" style="width:34px;height:34px;border-width:4px"></div></div>
        <div class="judge-side"><div class="judge-word">⚡ AI 필살기 힌트 준비 중…</div>
        <div class="judging-row"><span class="typing-dots"><i></i><i></i><i></i></span><span>${strongTxt}</span></div>
        <p class="judge-reason">6개 힌트가 모두 95% 미만! AI가 95% 이상 핵심 힌트를 찾고 있어요.</p></div>
      </div></div>`;
    }
    if (!last) {
      return `<div class="judge-card" data-tier="low"><div class="judge-inner">
        <div class="gauge-wrap" style="display:flex;align-items:center;justify-content:center">${gaugeHTML(0)}</div>
        <div class="judge-side judge-empty" style="text-align:left">
          <span class="big-emoji">🧠</span>
          <p>아직 힌트가 없어요.<br>출제자가 힌트를 입력하면 <b>AI가 0~100% 연관도</b>를 실시간으로 판정합니다.<br><span class="muted">95% 이상이면 즉시 맞히기 단계로!</span></p>
        </div>
      </div></div>`;
    }
    var tier = tierOf(last.percent);
    var badge = last.by === 'auto' ? '<span class="auto-badge">🤖 AI 자동 힌트</span>' :
      last.by === 'ai' ? '<span class="ai-badge">🤖 AI 출제자</span>' :
      last.source === 'gemini' ? '<span class="ai-badge">✨ Gemini 판정</span>' :
      last.source === 'wiki' ? '<span class="ai-badge">📚 위키 교차검증</span>' : '';
    var evidence = (last.evidence || []).map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('');
    return `<div class="judge-card" data-tier="${tier}">
      <div class="judge-inner">
        ${gaugeHTML(last.percent)}
        <div class="judge-side">
          <div class="judge-word"><span class="quote">“</span>${esc(last.text)}<span class="quote">”</span> ${badge}</div>
          <p class="verdict">${hintVerdictHTML(last, state)}</p>
          ${last.reason ? '<p class="judge-reason">' + esc(last.reason) + '</p>' : ''}
          ${evidence ? '<ul class="evidence-list">' + evidence + '</ul>' : ''}
        </div>
      </div>
    </div>`;
  }

  function hintChipHTML(h, i, compact) {
    var tier = tierOf(h.percent);
    var auto = h.by === 'auto';
    return `<span class="hint-chip t-${tier}${auto ? ' auto' : ''}" title="${esc(h.reason || '')}">
      <span class="idx">${auto ? '⚡' : (i + 1)}</span>${esc(h.text)} <small>${h.percent}%</small>
    </span>`;
  }
  function hintsTimelineHTML(state) {
    var hints = state.hints || [];
    var list = hints.length ? hints.map(function (h, i) { return hintChipHTML(h, i); }).join('') : '<span class="hint-empty">아직 힌트가 없어요. 첫 힌트를 기다리는 중!</span>';
    var countTxt = Math.min(hints.length, CORE.MAX_HINTS) + ' / ' + CORE.MAX_HINTS + (hints.length > CORE.MAX_HINTS ? ' <span style="color:var(--gold)">· ⚡AI 필살기 +1</span>' : '');
    return `<div class="hints-card">
      <div class="hints-title"><span>💡 이번 라운드 힌트</span><span class="count">${countTxt}</span></div>
      <div class="hint-timeline">${list}</div>
    </div>`;
  }

  function slotsHTML(state) {
    var hints = state.hints || [];
    var rows = '';
    for (var i = 0; i < CORE.MAX_HINTS; i++) {
      var h = hints[i];
      if (h) {
        var t = tierOf(h.percent);
        var color = t === 'hit' ? 'var(--gold)' : t === 'high' ? 'var(--amber)' : t === 'mid' ? '#c4b5fd' : '#7dd3fc';
        rows += `<div class="slot filled${t === 'hit' ? ' hit' : ''}"><span class="s-no">${i + 1}</span><span class="s-word">${esc(h.text)}</span><span class="s-pct" style="color:${color}">${h.percent}%</span></div>`;
      } else {
        rows += `<div class="slot"><span class="s-no">${i + 1}</span><span class="s-empty">아직 없음</span></div>`;
      }
    }
    // 7번째 칸: 6개 모두 95% 미만일 때 AI가 자동 제공하는 필살기 힌트
    var autoH = hints.length > CORE.MAX_HINTS ? hints[hints.length - 1] : null;
    if (autoH) {
      rows += `<div class="slot filled auto-slot hit"><span class="s-no" style="background:linear-gradient(135deg,#ff4d8d,#ffd166);color:#2a091c">⚡</span><span class="s-word">${esc(autoH.text)} <small style="color:var(--gold);font-weight:700">AI 필살기</small></span><span class="s-pct" style="color:var(--gold)">${autoH.percent}%</span></div>`;
    } else {
      rows += `<div class="slot auto-slot"><span class="s-no">⚡</span><span class="s-empty">6개 모두 95% 미만이면 AI가 95%+ 힌트 자동 제공</span></div>`;
    }
    var cnt = Math.min(hints.length, CORE.MAX_HINTS) + '/' + CORE.MAX_HINTS + (hints.length > CORE.MAX_HINTS ? ' +⚡' : '');
    return `<div class="side-card slots-card">
      <h4><span>🎯 힌트 슬롯</span><span class="muted">${cnt}</span></h4>
      <div class="slots">${rows}</div>
      <p class="side-tip"><b>95% 이상</b>이 하나라도 나오면 즉시 힌트 종료!<br>6개 모두 95% 미만이면 <b>AI가 95%+ 힌트</b>를 자동으로 줍니다.</p>
    </div>`;
  }

  function guessOrderHTML(state) {
    var q = state.guessQueue || [];
    if (!q.length) return '';
    var html = q.map(function (pid, i) {
      var p = playerOf(state, pid);
      if (!p) return '';
      var cls = 'go-chip';
      var mark = '';
      var myGuess = null;
      (state.guesses || []).forEach(function (g) { if (g.pid === pid) myGuess = g; });
      if (myGuess) { cls += myGuess.correct ? ' correct' : ' done'; mark = myGuess.correct ? ' ✅' : ' ✖'; }
      else if (i === state.guessTurn && state.phase === 'guess') { cls += ' now'; mark = ' 🎯'; }
      else if (i < state.guessTurn) cls += ' done';
      return `<span class="${cls}">${p.seatLetter}·${esc(p.name)}${mark}</span>`;
    }).join('');
    return `<div class="guess-order">${html}</div>`;
  }
  function guessLogHTML(state) {
    var gs = state.guesses || [];
    if (!gs.length) return '';
    return '<div class="guess-log">' + gs.map(function (g) {
      return `<div class="guess-item ${g.correct ? 'correct' : 'wrong'}"><span class="g-name">${g.seatLetter}·${esc(g.name)}</span><span class="g-text">“${esc(g.text)}”</span><span class="g-mark">${g.correct ? '정답 ✅' : '땡 ✖'}</span></div>`;
    }).join('') + '</div>';
  }

  function actionAreaHTML(view) {
    var state = view.state, me = view.you;
    var target = playerOf(state, state.targetId);
    if (!target) return '';
    var isTarget = me.id === state.targetId;
    var aiStatus = view.aiStatus || null;

    if (state.phase === 'hint') {
      if (state.judging || state.awaitingStrong) {
        var waitTxt = state.awaitingStrong ? '<b>🤖 AI 필살기 힌트를 고민 중...</b> 잠시만 기다려 주세요!' : '<b>AI 판정 중…</b> 잠시만 기다려 주세요!';
        return `<div class="action-card"><div class="action-wait"><span class="spinner"></span><span>${waitTxt}</span></div></div>`;
      }
      if (isTarget) {
        var left = CORE.MAX_HINTS - (state.hints || []).length;
        var pending = view.pending && view.pending.hint;
        return `<div class="action-card">
          <div class="action-title">✏️ 내가 출제자! 힌트를 입력하세요 <span class="kbd-hint">힌트 ${(state.hints || []).length + 1} / ${CORE.MAX_HINTS} · 남은 힌트 ${left}개</span></div>
          <form class="input-wrap" id="hintForm" autocomplete="off">
            <input class="field" id="hintInput" type="text" maxlength="12" placeholder="${pending ? '판정 중…' : '내 비밀 단어와 연관된 힌트 (예: 인맥)'}" aria-label="힌트 입력" ${pending ? 'disabled' : ''} autocomplete="off" spellcheck="false">
            <button class="btn" id="hintBtn" type="submit" ${pending ? 'disabled' : ''}>${pending ? '판정 중…' : '힌트 제출'}</button>
          </form>
          <p class="action-note">💡 95% 이상이면 즉시 힌트 종료! 정답 단어를 그대로 쓰면 안 돼요. 비밀 단어: <b>${esc(view.myWord || '')}</b></p>
        </div>`;
      }
      if (isAiPlayer(target)) {
        if (aiStatus && aiStatus.kind === 'hint') {
          return `<div class="action-card ai-turn"><div class="action-title">🤖 출제자 ${esc(target.name)} — 힌트 고민 중 <span class="kbd-hint">힌트 ${(state.hints || []).length + 1} / ${CORE.MAX_HINTS}</span></div>
            <div class="action-wait"><span class="typing-dots"><i></i><i></i><i></i></span><span><b>🤖 ${esc(withIga(target.name))} 힌트를 고민 중...</b></span></div></div>`;
        }
        return `<div class="action-card ai-turn"><div class="action-title">🤖 출제자 ${esc(target.name)}의 힌트 공개!</div>
          <div class="action-wait"><span class="spark">✨</span><span><b>${esc(target.name)}</b>의 힌트 판정 결과를 확인하는 중…</span></div></div>`;
      }
      return `<div class="action-card"><div class="action-title">⏳ 출제자 ${esc(target.name)}의 힌트를 기다리는 중…</div>
        <div class="action-wait"><span class="typing-dots"><i></i><i></i><i></i></span><span><b>${esc(target.name)}</b>가 힌트를 입력하고 있어요. 95%가 넘으면 모두 맞히기에 도전!</span></div></div>`;
    }

    if (state.phase === 'guess') {
      var activeId = (state.guessQueue || [])[state.guessTurn];
      var active = playerOf(state, activeId);
      var myTurn = activeId === me.id;
      var pendingG = view.pending && view.pending.guess;
      var auth = '';
      if (myTurn) {
        auth = `<div class="action-title">🔥 맞히기 단계! <b>${esc(target.name)}</b>의 비밀 단어를 맞혀 보세요 <span class="kbd-hint">1인 1번 · 정답 +100점</span></div>
          ${guessOrderHTML(state)}${guessLogHTML(state)}
          <form class="input-wrap" id="guessForm" autocomplete="off">
            <input class="field" id="guessInput" type="text" maxlength="20" placeholder="${pendingG ? '제출 중…' : '정답이라고 생각하는 단어'}" aria-label="정답 입력" ${pendingG ? 'disabled' : ''} autocomplete="off" spellcheck="false">
            <button class="btn btn-hot" id="guessBtn" type="submit" ${pendingG ? 'disabled' : ''}>${pendingG ? '제출 중…' : '정답 제출'}</button>
          </form>
          <p class="action-note">🎯 한 번뿐인 기회! 맞히면 +100점을 받고 바로 다음 출제자로 넘어갑니다. 틀려도 다음 참가자에게 기회가 넘어가요.</p>`;
      } else {
        var aiWaitHTML;
        if (active && isAiPlayer(active)) {
          if (aiStatus && aiStatus.kind === 'guess') {
            aiWaitHTML = `<span class="typing-dots"><i></i><i></i><i></i></span><span><b>🤖 ${esc(withIga(active.name))} 정답을 고민 중...</b></span>`;
          } else if (aiStatus && aiStatus.kind === 'guess-reveal') {
            aiWaitHTML = `<span class="spark">✨</span><span><b>🤖 ${esc(aiStatus.name)}</b>의 추측 결과 확인 중…</span>`;
          } else if (aiStatus && aiStatus.kind === 'hint-reveal') {
            aiWaitHTML = `<span class="spark">🔥</span><span>힌트 공개! 잠시 후 <b>${esc(withIga(active.name))}</b> 추측이 시작돼요.</span>`;
          } else {
            aiWaitHTML = `<span class="typing-dots"><i></i><i></i><i></i></span><span><b>🤖 ${esc(withIga(active.name))}</b> 정답을 준비 중…</span>`;
          }
        } else {
          aiWaitHTML = `<span class="spinner"></span><span><b>${active ? esc(active.seatLetter + '·' + active.name) : '다음 참가자'}</b>의 차례를 기다리는 중…</span>`;
        }
        auth = `<div class="action-title">🔥 맞히기 단계 — 순서대로 한 명씩 도전!</div>
          ${guessOrderHTML(state)}${guessLogHTML(state)}
          <div class="action-wait">${aiWaitHTML}</div>
          <p class="action-note">정답을 맞히면 그 사람이 +100점을 받고 바로 다음 출제자로! 아무도 못 맞히면 출제자 ${esc(target.name)}가 +100점을 받아요.</p>`;
      }
      return `<div class="action-card guess">${auth}</div>`;
    }

    if (state.phase === 'turnResult' && state.result) {
      return resultCardHTML(view);
    }
    return '';
  }

  function resultGuessesChips(guesses) {
    return (guesses || []).map(function (g) {
      return `<span class="result-g ${g.correct ? '' : 'miss'}">${g.seatLetter}·${esc(g.name)} “${esc(g.text)}”${g.correct ? ' ✅' : ' ✖'}</span>`;
    }).join('');
  }
  function resultCardHTML(view) {
    var state = view.state, res = state.result;
    var isHost = view.you.isHost;
    var nextIdx = (state.targetIdx + 1) % state.players.length;
    var nextP = state.players[nextIdx];
    var nextLap = nextIdx === 0 ? state.lap + 1 : state.lap;
    var willFinish = nextLap >= state.laps;
    var allGuesses = (res.guesses && res.guesses.length) ? res.guesses : (state.guesses || []);
    var guessesHTML = resultGuessesChips(allGuesses);
    if (res.type === 'guessed') {
      var gSeat = res.guesserSeat || (res.winnerSeats || [])[0] || '';
      var gName = res.guesserName || (res.winnerNames || [])[0] || '';
      var nextLabel = willFinish ? '🏆 최종 순위 보기' : `다음 출제자 ${esc(nextP.seatLetter)}·${esc(nextP.name)}의 턴으로 →`;
      return `<div class="result-card guessed">
        <span class="result-emoji">🎉</span>
        <h3 class="result-title">정답! <b>${esc(gSeat)}·${esc(gName)}</b><span class="pts">+${res.points}점</span></h3>
        <p class="result-sub">바로 다음 참가자의 비밀 단어를 맞히는 턴으로 넘어갑니다!</p>
        <div class="result-answer">정답은 <b>${esc(res.word)}</b></div>
        ${guessesHTML ? '<div class="result-guesses">' + guessesHTML + '</div>' : ''}
        <div class="result-actions"><button class="btn btn-lg" id="nextBtn" type="button">${nextLabel}</button></div>
        ${view.mode === 'online' && !isHost ? '<p class="next-hint">누구든 눌러 다음으로 넘어갈 수 있어요.</p>' : ''}
      </div>`;
    }
    if (res.type === 'failed') {
      return `<div class="result-card failed">
        <span class="result-emoji">😮</span>
        <h3 class="result-title">아무도 못 맞혔어요! 출제자 <b>${esc(res.targetSeat)}·${esc(res.targetName)}</b><span class="pts">+${res.points}점</span></h3>
        <p class="result-sub">같은 단어로 <b>라운드 ${res.round + 1} / ${CORE.MAX_ROUNDS}</b> 라운드를 이어갑니다. 정답은 아직 비밀이에요!</p>
        ${guessesHTML ? '<div class="result-guesses">' + guessesHTML + '</div>' : ''}
        <div class="result-actions"><button class="btn btn-lg btn-hot" id="nextBtn" type="button">라운드 ${res.round + 1} 시작 →</button></div>
        <p class="next-hint">못 맞히는 라운드마다 출제자가 +100점! 3라운드까지 못 맞히면 정답을 공개합니다.</p>
      </div>`;
    }
    // revealed (3라운드 실패)
    var nextLabel2 = willFinish ? '🏆 최종 순위 보기' : `다음 출제자 ${esc(nextP.seatLetter)}·${esc(nextP.name)}의 턴으로 →`;
    return `<div class="result-card revealed">
      <span class="result-emoji">🕵️</span>
      <h3 class="result-title">3라운드까지 아무도 못 맞혔어요! 출제자 <b>${esc(res.targetSeat)}·${esc(res.targetName)}</b><span class="pts">+${res.points}점</span></h3>
      <p class="result-sub">비밀 단어를 공개하고 다음 출제자로 넘어갑니다!</p>
      <div class="result-answer">정답 공개: <b>${esc(res.word)}</b></div>
      ${guessesHTML ? '<div class="result-guesses">' + guessesHTML + '</div>' : ''}
      <div class="result-actions"><button class="btn btn-lg" id="nextBtn" type="button">${nextLabel2}</button></div>
    </div>`;
  }

  function targetCardHTML(view) {
    var state = view.state, me = view.you;
    var target = playerOf(state, state.targetId);
    if (!target) return '';
    var isTarget = target.id === me.id;
    var revealed = state.reveal && state.reveal.pid === target.id ? state.reveal.word : null;
    var wordHTML;
    if (revealed) {
      wordHTML = `<span class="secret-word revealed">${esc(revealed)} <small>공개</small></span>`;
    } else if (isTarget) {
      wordHTML = `<span class="secret-word">🔒 ${esc(view.myWord || '')} <small>나만 보임</small></span>`;
    } else {
      wordHTML = `<span class="secret-word masked">${esc(target.wordMask || '○○')} <small>${target.wordLen || 2}글자</small></span>`;
    }
    return `<div class="target-card">
      <div class="target-info">
        <div class="target-tag">🎯 출제자 (TARGET)</div>
        <div class="target-name"><span class="mini-seat">${target.seatLetter}</span> ${esc(target.name)} ${target.isAI ? '<span class="ai-badge">🤖 AI</span>' : ''} ${isTarget ? '<span class="tag ok">나</span>' : ''}</div>
      </div>
      <div class="target-word-box">
        <div class="tw-label">${revealed ? '공개된 비밀 단어' : isTarget ? '내 비밀 단어 (나만 보임)' : '비밀 단어 (마스킹)'}</div>
        ${wordHTML}
      </div>
    </div>`;
  }

  function scoreboardHTML(view) {
    var state = view.state, me = view.you;
    var activeGuessId = state.phase === 'guess' ? (state.guessQueue || [])[state.guessTurn] : null;
    return '<div class="scoreboard' + (state.players.length > 6 ? ' many' : '') + '">' + state.players.map(function (p) {
      var cls = 'score-chip' + (p.id === state.targetId ? ' target' : '') + (p.id === me.id ? ' me' : '') + (p.id === activeGuessId ? ' active-guesser' : '');
      return `<div class="${cls}" title="${esc(p.name)}${p.isAI ? ' (AI)' : ''}">
        <span class="sc-letter">${p.seatLetter}</span>
        <span class="sc-name">${p.isAI ? '🤖 ' : ''}${esc(p.name)}</span>
        <span class="sc-score">${p.score}</span>
      </div>`;
    }).join('') + '</div>';
  }

  function headPillsHTML(view) {
    var state = view.state;
    var target = playerOf(state, state.targetId);
    var pills = '';
    if (target) pills += `<span class="pill turn">🎯 <b>${target.seatLetter}</b>·${esc(target.name)}의 턴</span>`;
    pills += `<span class="pill round">라운드 <b>${state.round}</b> / ${CORE.MAX_ROUNDS}</span>`;
    pills += `<span class="pill">🔄 <b>${Math.min(state.lap + 1, state.laps)}</b> / ${state.laps} 바퀴</span>`;
    if (view.mode === 'online' && view.online && view.online.code) pills += `<span class="pill code">방 코드 ${esc(view.online.code)}</span>`;
    if (view.mode === 'ai' && state.difficulty) {
      var dn = state.difficulty === 'easy' ? '쉬움' : state.difficulty === 'hard' ? '어려움' : '보통';
      pills += `<span class="pill">🤖 AI ${dn}</span>`;
    }
    if (state.source === 'gemini' || view.geminiOn) pills += `<span class="pill" style="color:#ffd166">✨ Gemini</span>`;
    return `<div class="pills">${pills}</div>`;
  }

  function gameMainHTML(view) {
    var state = view.state;
    var body = '';
    if (state.phase === 'turnResult') {
      body = resultCardHTML(view) + (state.hints && state.hints.length ? hintsTimelineHTML(state) : '');
    } else {
      body = targetCardHTML(view) + judgeCardHTML(state, view) + hintsTimelineHTML(state) + actionAreaHTML(view);
    }
    return body;
  }

  function gameHTML(view) {
    var state = view.state;
    return `<div class="game-wrap" data-phase="${state.phase}">
      <div class="game-head">${headPillsHTML(view)}<button class="ghost-btn" id="quitBtn" type="button">${view.mode === 'online' ? '🚪 방 나가기' : '🚪 그만하기'}</button></div>
      ${scoreboardHTML(view)}
      <div class="game-grid">
        <div class="stage" id="stageMain">${gameMainHTML(view)}</div>
        <aside class="stage-side">
          ${slotsHTML(state)}
          <div class="side-card" style="margin-top:12px">
            <h4>📌 진행 규칙</h4>
            <p class="side-tip" style="margin-top:0">
              · 힌트 <b>95% 이상</b> → 즉시 맞히기!<br>
              · 힌트는 라운드당 <b>최대 6개</b><br>
              · 6개 모두 95% 미만 → <b>AI 필살기 힌트</b> 자동 제공<br>
              · 맞히기 <b>1인 1회</b> · 먼저 맞히면 <b>+100점</b> & 다음 참가자 턴<br>
              · 아무도 못 맞히면 출제자 <b>+100점</b> · 최대 <b>3라운드</b>
            </p>
            <div class="side-actions">
              <button class="btn btn-soft btn-sm" id="rulesBtn2" type="button">📖 규칙</button>
              <button class="btn btn-soft btn-sm" id="soundBtn2" type="button">${soundOn ? '🔊 효과음' : '🔇 효과음'}</button>
            </div>
          </div>
        </aside>
      </div>
    </div>`;
  }

  /* renderGame: 컨테이너에 게임 DOM을 그리고 이벤트를 연결한다.
     handlers: { onHint(text), onGuess(text), onNext(), onQuit(), matchId } */
  function renderGame(container, view, handlers) {
    handlers = handlers || {};
    var active = document.activeElement;
    var keep = null;
    if (active && container.contains(active) && active.id) {
      keep = { id: active.id, value: active.value, s: null, e: null };
      try { keep.s = active.selectionStart; keep.e = active.selectionEnd; } catch (e) {}
    }
    if (container._matchId !== view.matchId) {
      container._matchId = view.matchId;
      container._hintSig = '';
      container._resultSig = '';
      container._turnSig = '';
      container._guessSig = '';
      container._prevPct = 0;
    }
    container.innerHTML = gameHTML(view);

    var state = view.state;
    var hints = state.hints || [];
    var last = hints.length ? hints[hints.length - 1] : null;
    var sig = hints.length + '|' + (last ? last.text + '|' + last.percent + '|' + (last.by || '') : '');
    var judgeCardEl = container.querySelector('.judge-card');
    var gaugeWrapEl = container.querySelector('.gauge-wrap');

    // 새 힌트 등장 팝·슬라이드 + 게이지 카운트업 + 효과음
    if (container._hintSig !== sig) {
      var prevSig = container._hintSig;
      var wasEmpty = !prevSig || prevSig.indexOf('0|') === 0;
      container._hintSig = sig;
      if (last && hints.length > 0) {
        var from = wasEmpty ? 0 : (container._prevPct || 0);
        var isStrong = last.by === 'auto';
        var isHit = last.percent >= 95;
        if (judgeCardEl) judgeCardEl.classList.add(isStrong ? 'strong-pop' : 'pop-in');
        if (gaugeWrapEl) gaugeWrapEl.classList.add('gauge-pop');
        var chips = container.querySelectorAll('.hint-timeline .hint-chip');
        if (chips.length) chips[chips.length - 1].classList.add('fresh');
        var slots = container.querySelectorAll('.slot.filled');
        if (slots.length) slots[slots.length - 1].classList.add('fresh');
        if (isStrong) {
          var autoSlot = container.querySelector('.slot.auto-slot.filled');
          if (autoSlot) autoSlot.classList.add('strong-pop');
          Sfx.strong();
        } else if (isHit) {
          Sfx.hit();
        } else {
          Sfx.gauge(last.percent);
        }
        animateGauge(container, from, last.percent, isHit ? 1000 : 850, function () {
          if (gaugeWrapEl && gaugeWrapEl.parentNode) gaugeWrapEl.classList.add('gauge-done');
          if (isHit && judgeCardEl && judgeCardEl.parentNode) judgeCardEl.classList.add('hit-burst');
        });
      }
      container._prevPct = last ? last.percent : 0;
    }

    // 턴 전환(다음 출제자 · 새 라운드) 슬라이드 애니메이션 + 효과음
    var turnSig = [state.targetId, state.round, state.lap].join('|');
    if (container._turnSig && container._turnSig !== turnSig) {
      var targetCardEl = container.querySelector('.target-card');
      if (targetCardEl) targetCardEl.classList.add('turn-in');
      var targetChipEl = container.querySelector('.score-chip.target');
      if (targetChipEl) targetChipEl.classList.add('turn-in');
      if (state.phase !== 'turnResult' && state.phase !== 'finished') Sfx.turn();
    }
    container._turnSig = turnSig;

    // 새 추측 로그 등장 애니메이션
    var guesses = state.guesses || [];
    var gsig = guesses.length + '|' + (guesses.length ? guesses[guesses.length - 1].pid + guesses[guesses.length - 1].text : '');
    if (container._guessSig !== gsig) {
      var prevGcount = parseInt(container._guessSig, 10) || 0;
      container._guessSig = gsig;
      if (guesses.length > prevGcount) {
        var gItems = container.querySelectorAll('.guess-item');
        if (gItems.length) gItems[gItems.length - 1].classList.add('fresh');
        var nowChip = container.querySelector('.go-chip.now');
        if (nowChip) nowChip.classList.add('turn-in');
      }
    }

    // 턴 결과 카드 애니메이션 + 효과음
    var res = state.result;
    var rsig = res ? res.type + '|' + res.round + '|' + (res.guesserId || '') + '|' + (res.targetId || '') : '';
    if (rsig && container._resultSig !== rsig) {
      container._resultSig = rsig;
      if (res.type === 'guessed') Sfx.win(); else Sfx.fail();
      var resCardEl = container.querySelector('.result-card');
      if (resCardEl) resCardEl.classList.add('fresh');
    }
    if (!rsig) container._resultSig = '';

    // 이벤트 연결
    var hintForm = container.querySelector('#hintForm');
    if (hintForm) {
      var hi = container.querySelector('#hintInput');
      hintForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var val = hi ? hi.value.trim() : '';
        if (!val) { if (hi) { hi.classList.add('shake'); setTimeout(function () { hi.classList.remove('shake'); }, 350); hi.focus(); } toast('힌트 단어를 입력해 주세요.', 'err'); return; }
        if (handlers.onHint) handlers.onHint(val);
      });
    }
    var guessForm = container.querySelector('#guessForm');
    if (guessForm) {
      var gi = container.querySelector('#guessInput');
      guessForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var val = gi ? gi.value.trim() : '';
        if (!val) { if (gi) { gi.classList.add('shake'); setTimeout(function () { gi.classList.remove('shake'); }, 350); gi.focus(); } toast('정답을 입력해 주세요.', 'err'); return; }
        if (handlers.onGuess) handlers.onGuess(val);
      });
    }
    var nextBtn = container.querySelector('#nextBtn');
    if (nextBtn) nextBtn.addEventListener('click', function () {
      if (nextBtn.disabled) return;
      nextBtn.disabled = true;
      Sfx.click();
      if (handlers.onNext) handlers.onNext();
    });
    var quitBtn = container.querySelector('#quitBtn');
    if (quitBtn) quitBtn.addEventListener('click', function () { if (handlers.onQuit) handlers.onQuit(); });
    var rulesBtn2 = container.querySelector('#rulesBtn2');
    if (rulesBtn2) rulesBtn2.addEventListener('click', rulesModal);
    var soundBtn2 = container.querySelector('#soundBtn2');
    if (soundBtn2) soundBtn2.addEventListener('click', function () { toggleSound(); soundBtn2.textContent = soundOn ? '🔊 효과음' : '🔇 효과음'; });

    // 입력 포커스 복원 / 자동 포커스
    if (keep) {
      var el = document.getElementById(keep.id);
      if (el && container.contains(el)) {
        if ('value' in el) el.value = keep.value;
        try { el.focus({ preventScroll: true }); if (keep.s != null) el.setSelectionRange(keep.s, keep.e); } catch (e) {}
      }
    } else if (!active || active === document.body) {
      var auto = container.querySelector('#hintInput') || container.querySelector('#guessInput');
      if (auto && !auto.disabled) { try { auto.focus({ preventScroll: true }); } catch (e) {} }
    }
  }

  /* ───────────────────────── 최종 순위 ───────────────────────── */
  function finalHTML(view) {
    var state = view.state;
    var ranking = state.ranking || [];
    var winners = ranking.filter(function (p) { return p.rank === 1; });
    var winNames = winners.map(function (p) { return (p.seatLetter ? p.seatLetter + '·' : '') + p.name; }).join(', ');
    var rankIcons = { 1: '🥇', 2: '🥈', 3: '🥉' };
    var rows = ranking.map(function (p) {
      var isMe = p.id === view.you.id;
      return `<div class="rank-item r${p.rank}">
        <div class="rk">${rankIcons[p.rank] || p.rank}</div>
        <div class="rk-name">
          <div class="nm">${p.seatLetter ? '<span class="seat-letter" style="width:24px;height:24px;font-size:12px;border-radius:8px">' + p.seatLetter + '</span>' : ''}${p.isAI ? '🤖 ' : ''}${esc(p.name)}${isMe ? ' <span class="tag ok">나</span>' : ''}${p.rank === 1 ? ' <span class="tag host">👑 우승</span>' : ''}</div>
          <div class="meta">정답 ${p.hits}회 · 출제자 성공 ${p.setterWins}회 · ${state.laps}바퀴 완주</div>
        </div>
        ${p.word ? '<div class="rk-word">비밀 단어: ' + esc(p.word) + '</div>' : ''}
        <div class="rk-score">${p.score}<small>점</small></div>
      </div>`;
    }).join('');
    var actions = '';
    if (view.mode === 'ai') {
      actions = `<button class="btn btn-lg" id="replayBtn" type="button">🔁 한 판 더</button><button class="btn btn-soft btn-lg" id="homeBtn" type="button">🏠 로비로</button>`;
    } else {
      actions = `<button class="btn btn-lg" id="replayBtn" type="button">${view.you.isHost ? '🔁 같은 멤버로 한 판 더' : '⏳ 방장이 한 판 더 누르길 기다리는 중'}</button>` +
        (view.you.isHost ? '<button class="btn btn-soft btn-lg" id="homeBtn" type="button">🚪 방 닫고 나가기</button>' : '<button class="btn btn-soft btn-lg" id="homeBtn" type="button">🚪 방 나가기</button>') +
        (view.you.isHost ? '' : '<p class="next-hint" style="width:100%">방장이 “한 판 더”를 누르면 같은 방에서 새 게임이 시작돼요.</p>');
    }
    return `<div class="final-wrap" id="finalWrap">
      <div class="final-hero">
        <span class="final-crown">🏆</span>
        <h1 class="final-title">우승자 <span class="grad">${esc(winNames)}</span>!</h1>
        <p class="final-sub">${state.laps}바퀴 완주! 최종 점수 순위를 발표합니다.</p>
      </div>
      <div class="rank-list">${rows}</div>
      <div class="final-actions">${actions}</div>
    </div>`;
  }

  function renderFinal(container, view, handlers) {
    handlers = handlers || {};
    container.innerHTML = finalHTML(view);
    if (container._finalSig !== view.matchId) {
      container._finalSig = view.matchId;
      Sfx.victory();
    }
    var rp = container.querySelector('#replayBtn');
    if (rp) rp.addEventListener('click', function () { Sfx.click(); if (handlers.onReplay) handlers.onReplay(); });
    var hm = container.querySelector('#homeBtn');
    if (hm) hm.addEventListener('click', function () { Sfx.click(); if (handlers.onHome) handlers.onHome(); });
  }

  /* ═══════════════════════════ 홈 화면 ═══════════════════════════ */
  var screenEl;
  function heroDemoHTML() {
    return `<div class="hero-visual" aria-hidden="true">
      <div class="float-chip f3">“바람” <small><span class="ok">87%</span> · 아직 95% 미만!</small></div>
      <div class="float-chip f1">“인맥” <small><span class="ok">97% 🔥</span> · 95% 돌파!</small></div>
      <div class="float-chip f2">“끈” <small><span class="ok">96%</span> · 다의어 낚시 성공</small></div>
      <div class="demo-card">
        <div class="demo-top"><span>🤖 AI 판정</span><span class="demo-word">🔒 연줄</span></div>
        ${gaugeHTML(97)}
        <div class="demo-hints">
          <span class="demo-chip low">바람 <small>87%</small></span>
          <span class="demo-chip mid">하늘 <small>83%</small></span>
          <span class="demo-chip mid">실 <small>85%</small></span>
          <span class="demo-chip high">연날리기 <small>94%</small></span>
          <span class="demo-chip hit">인맥 <small>97% 💥</small></span>
        </div>
      </div>
    </div>`;
  }

  function renderHome() {
    if (screenEl._cleanup) { screenEl._cleanup(); screenEl._cleanup = null; }
    screenEl.innerHTML = `<div class="home" id="homeWrap">
      <section class="hero">
        <div>
          <span class="hero-eyebrow">🧠 친구들과 두뇌 서바이벌 · 2~8인</span>
          <h1><span class="pct-title">95%</span> <span class="grad">연관단어</span></h1>
          <p class="hero-sub">정답은 금지! 출제자의 힌트가 <b>AI 판정 95%</b>에 닿는 순간, 모두가 추리를 시작합니다.<br>🎲 서로 무관한 랜덤 단어 5개 중 하나를 골라 비밀 단어를 정하고, <b>95% 돌파</b>면 순서대로 맞히기 도전!</p>
          <div class="hero-cta">
            <button class="btn btn-lg" id="homeAi" type="button">🤖 AI 대결 바로 시작</button>
            <button class="btn btn-soft btn-lg" id="homeOnline" type="button">🌐 온라인 친구 방</button>
          </div>
          <div class="hero-bullets">
            <span class="pill-tag">🎲 랜덤 단어 5개 택1</span>
            <span class="pill-tag">🎯 95% 이상 즉시 맞히기</span>
            <span class="pill-tag">💡 라운드당 힌트 6개</span>
            <span class="pill-tag">🤖 6개 실패 → AI 필살기 힌트</span>
            <span class="pill-tag">🔥 최대 3라운드 · 1인 1회 추측</span>
          </div>
        </div>
        ${heroDemoHTML()}
      </section>

      <section class="mode-grid">
        <button class="mode-card ai" id="modeAi" type="button">
          <div class="mode-emoji">🤖</div>
          <h3>AI 대결</h3>
          <p>친구가 없어도 바로 한 판! 나 + AI 친구 1~7명, 최대 8인까지 AI 연관도 판정기와 두뇌 싸움.</p>
          <div class="mode-meta"><span class="pill-tag">2~8인</span><span class="pill-tag">난이도 3단계</span><span class="pill-tag">1~3바퀴</span></div>
          <span class="mode-cta">바로 플레이 <span class="arrow">→</span></span>
        </button>
        <button class="mode-card online" id="modeOnline" type="button">
          <div class="mode-emoji">🌐</div>
          <h3>온라인 친구 방</h3>
          <p>6자리 방 코드나 초대 링크로 친구를 부르세요. 위치를 허용하면 반경 5km 안의 열린 방도 찾아줘요.</p>
          <div class="mode-meta"><span class="pill-tag">2~8인</span><span class="pill-tag">6자리 코드</span><span class="pill-tag">📍 반경 5km</span></div>
          <span class="mode-cta">방 만들기 / 참가 <span class="arrow">→</span></span>
        </button>
      </section>

      <div class="section-title" id="howItWorks"><h2>🎮 이렇게 즐겨요</h2><button class="link-btn" id="howBtn" type="button">전체 규칙 보기</button></div>
      <section class="steps-grid">
        <div class="step-card"><span class="step-no">1</span><h4>랜덤 단어 5개 중 택1</h4><p>서로 전혀 연관 없는 <b>다양한 분야의 단어 5개</b>(2글자 이상)가 제시돼요. 그중 <b>1개를 선택</b>해 비밀 단어로 확정! 다른 사람에게는 <b>○○</b>로 가려져요.</p></div>
        <div class="step-card"><span class="step-no">2</span><h4>힌트 & AI 95% 판정</h4><p>참가자 순서대로 한 명씩 돌아가며 출제자! (최대 8인) 연관 힌트를 넣으면 AI가 <b>0~100%</b> 판정. <b>95% 이상</b>이면 힌트 종료 → 맞히기 전환. 아니면 최대 <b>6개</b>까지.</p></div>
        <div class="step-card"><span class="step-no">3</span><h4>6개 실패? AI 필살기</h4><p>힌트 6개가 모두 95% 미만이면 <b>AI가 95% 이상 핵심 힌트 1개를 무조건 자동 제공!</b> 그리고 모두 맞히기 단계로.</p></div>
        <div class="step-card"><span class="step-no">4</span><h4>1인 1회 추측 · 최대 3R</h4><p>순서대로 <b>1인 1번씩</b> 정답 도전! 먼저 맞히면 <b>+100점</b> & 바로 다음 참가자 턴. 아무도 못 맞히면 출제자 <b>+100점</b> & 같은 단어로 최대 3라운드, 다 못 맞히면 정답 공개 후 다음 참가자!</p></div>
      </section>

      <section class="engine-note">
        <span class="big">🧠</span>
        <div>
          <h4>AI 연관도 판정기 — 무료 모드 &amp; 선택 Gemini</h4>
          <p><b>기본 무료 모드</b>는 API 키 없이 100% 동작합니다. 한국어 위키백과 API 실시간 교차 검색 + 내장 연상·다의어·어근 사전으로 판정해요. 예를 들어 “연줄”에 “바람·하늘·실”은 연날리기라는 다른 뜻이 가능해 80%대에 머물고, “인맥·끈”은 95%를 돌파합니다. 방장이 원하면 <b>본인 Gemini API 키</b>를 넣어 생성형 AI 판정·힌트 생성을 켤 수 있어요. (키는 브라우저 localStorage에만 저장)</p>
        </div>
      </section>
      <p class="footer-note">95% 연관단어 · 정답을 말하지 말고, 마음을 이어라 · 🤖 AI 대결 &amp; 🌐 5km 온라인 친구 방</p>
    </div>`;

    function goAi() { Sfx.click(); renderAiSetup(1); }
    function goOnline() { Sfx.click(); if (window.WHOnline) WHOnline.openEntry(); }
    $('#homeAi').addEventListener('click', goAi);
    $('#modeAi').addEventListener('click', goAi);
    $('#homeOnline').addEventListener('click', goOnline);
    $('#modeOnline').addEventListener('click', goOnline);
    $('#howBtn').addEventListener('click', rulesModal);
  }

  /* ═══════════════════════════ AI 대결 세팅 ═══════════════════════════ */
  var AI_NAMES = ['민수', '지은', '도윤', '수아', '하준', '예린', '유나'];
  var setup = { step: 1, nick: '', n: 4, difficulty: 'normal', laps: 1, choices: null, selected: '' };

  function loadSetupDefaults() {
    try {
      var saved = JSON.parse(lsGet('whg.ai', '{}') || '{}');
      if (saved.n >= 2 && saved.n <= 8) setup.n = saved.n;
      if (saved.difficulty) setup.difficulty = saved.difficulty;
      if (saved.laps >= 1 && saved.laps <= 3) setup.laps = saved.laps;
    } catch (e) {}
    setup.nick = lsGet('whg.nick', '') || '승민';
  }
  function saveSetupDefaults() {
    lsSet('whg.nick', setup.nick);
    lsSet('whg.ai', JSON.stringify({ n: setup.n, difficulty: setup.difficulty, laps: setup.laps }));
  }

  /* 랜덤 단어 5개 선택 UI (AI 세팅 · 온라인 로비 공용) */
  function choicesHTML(choices, selected, opts) {
    opts = opts || {};
    if (!choices) {
      return `<div class="topic-card empty"><div class="judging-row"><span class="spinner"></span><span>랜덤 단어 5개를 뽑는 중…</span></div></div>`;
    }
    var optsHtml = (choices.options || []).map(function (w, i) {
      var on = w === selected;
      var label = choices.labels && choices.labels[i] ? choices.labels[i] : '';
      return `<button type="button" class="word-option${on ? ' on' : ''}" data-word="${esc(w)}" ${opts.disabled ? 'disabled' : ''}><span class="wo-word">${esc(w)}</span>${label ? '<span class="wo-cat">' + esc(label) + '</span>' : ''}${on ? '<span class="wo-check">✓</span>' : ''}</button>`;
    }).join('');
    return `<div class="topic-card">
      <div class="topic-head">
        <span class="topic-label">🎲 랜덤 단어 5개</span>
        <span class="topic-sub">서로 전혀 연관 없는 다양한 분야의 단어 5개! 그중 <b>1개를 클릭</b>해 나의 비밀 단어로 확정하세요.</span>
      </div>
      <div class="word-options">${optsHtml}</div>
    </div>`;
  }

  function aiSeatPreviewHTML(step) {
    var rows = '';
    for (var i = 0; i < setup.n; i++) {
      if (i === 0) {
        rows += `<div class="seat-mini me ready"><span class="seat-letter">A</span><div><div class="seat-name">${esc(setup.nick || '나')}</div><div class="seat-role">나 · 사람</div></div></div>`;
      } else {
        rows += `<div class="seat-mini"><span class="seat-letter">${CORE.SEAT_LETTERS[i]}</span><div><div class="seat-name">🤖 ${AI_NAMES[i - 1]}</div><div class="seat-role">AI 플레이어</div></div></div>`;
      }
    }
    return `<div class="seat-preview">${rows}</div>`;
  }

  function renderAiSetup(step) {
    loadSetupDefaultsOnce();
    setup.step = step || 1;
    if (setup.step === 2 && !setup.choices) { setup.choices = AI.topicChoices([]); setup.selected = ''; }
    var segN = [2, 3, 4, 5, 6, 7, 8].map(function (n) { return `<button type="button" data-n="${n}" class="${setup.n === n ? 'on' : ''}">${n}인</button>`; }).join('');
    var segD = [['easy', '😊 쉬움'], ['normal', '🙂 보통'], ['hard', '😈 어려움']].map(function (d) { return `<button type="button" data-d="${d[0]}" class="${setup.difficulty === d[0] ? 'on' : ''}">${d[1]}</button>`; }).join('');
    var segL = [1, 2, 3].map(function (l) { return `<button type="button" data-l="${l}" class="${setup.laps === l ? 'on' : ''}">${l}바퀴</button>`; }).join('');

    screenEl.innerHTML = `<div class="setup-wrap" style="max-width:780px;margin:0 auto">
      <button class="back-link" id="setupBack" type="button">← 홈으로</button>
      <div class="panel">
        <div class="panel-head">
          <h2>🤖 AI 대결 세팅 ${geminiBadgeHTML()}</h2>
          <p>나 + AI 친구들이 한 판! 인원·난이도·바퀴 수를 고르고, 나만의 비밀 단어를 정해요.</p>
        </div>
        <div id="aiStep1" class="${setup.step === 1 ? '' : 'hidden'}">
          <div class="form-block">
            <div class="form-label">내 닉네임</div>
            <input class="field" id="aiNick" type="text" maxlength="10" value="${esc(setup.nick)}" placeholder="예: 승민" autocomplete="off">
          </div>
          <div class="form-block">
            <div class="form-label">참가 인원 <small>나 + AI ${setup.n - 1}명 · 2~8인</small></div>
            <div class="seg" id="segN">${segN}</div>
          </div>
          <div class="form-block">
            <div class="form-label">AI 난이도 <small>AI 추측 실력이 달라져요</small></div>
            <div class="seg" id="segD">${segD}</div>
          </div>
          <div class="form-block">
            <div class="form-label">바퀴 수 <small>전원이 출제자 한 번씩 = 1바퀴</small></div>
            <div class="seg warm" id="segL">${segL}</div>
          </div>
          <div class="form-block">
            <div class="form-label">좌석 순서 <small>참가자 순서대로 한 명씩 출제자 (최대 8인)</small></div>
            ${aiSeatPreviewHTML(1)}
          </div>
          <div class="form-block">${geminiDetailsHTML('ai')}</div>
          <button class="btn btn-lg btn-block" id="aiNext" type="button">다음: 비밀 단어 정하기 →</button>
        </div>

        <div id="aiStep2" class="${setup.step === 2 ? '' : 'hidden'}">
          <div class="form-block">
            <div class="form-label">좌석 순서 <small>${setup.n}인 · ${setup.laps}바퀴 · AI ${{easy:'쉬움',normal:'보통',hard:'어려움'}[setup.difficulty]}</small></div>
            ${aiSeatPreviewHTML(2)}
          </div>
          <div class="form-block">
            <div class="form-label">내 비밀 단어 — 🎲 랜덤 단어 5개 중 택1 <small>2글자 이상 한글 · 1글자 금지</small></div>
            ${choicesHTML(setup.choices, setup.selected, { disabled: false })}
            <div class="field-msg ${setup.selected ? 'ok' : ''}" id="wordMsg">${setup.selected ? '✅ “' + esc(setup.selected) + '” 선택됨 — 시작 버튼을 누르거나 다른 단어를 골라 보세요.' : '단어 5개 중 하나를 클릭해 선택하세요. 맘에 안 들면 🎲 다시 뽑기!'}</div>
            <div class="field-row" style="margin-top:10px">
              <button class="btn btn-soft" id="aiReroll" type="button">🎲 다른 단어 5개 뽑기</button>
              <button class="btn" id="wordStart" type="button" ${setup.selected ? '' : 'disabled'}>${setup.selected ? '“' + esc(setup.selected) + '”로 확정하고 시작 →' : '단어를 먼저 선택해 주세요'}</button>
            </div>
          </div>
          <div class="note-box">💡 AI 친구들도 각자 서로 무관한 랜덤 단어 5개 중 하나를 골라 비밀 단어를 정해요. 내 차례가 끝나면 참가자 순서대로 다음 출제자로 넘어가고, 내 단어는 내가 출제자일 때 힌트로 설명해야 해요!</div>
          <div class="field-row" style="margin-top:16px">
            <button class="btn btn-soft" id="aiPrev" type="button">← 설정으로</button>
          </div>
        </div>
      </div>
    </div>`;

    screenEl.querySelector('#setupBack').addEventListener('click', function () { confirmLeaveToHome(); });
    if (window.WHOnline && WHOnline.isActive()) WHOnline.leave();

    // step 1 bindings
    var nickEl = screenEl.querySelector('#aiNick');
    if (nickEl) nickEl.addEventListener('input', function () { setup.nick = nickEl.value.slice(0, 10); });
    var segNEl = screenEl.querySelector('#segN');
    if (segNEl) segNEl.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-n]'); if (!b) return;
      setup.n = Number(b.getAttribute('data-n')); Sfx.click();
      renderAiSetup(1);
    });
    var segDEl = screenEl.querySelector('#segD');
    if (segDEl) segDEl.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-d]'); if (!b) return;
      setup.difficulty = b.getAttribute('data-d'); Sfx.click();
      renderAiSetup(1);
    });
    var segLEl = screenEl.querySelector('#segL');
    if (segLEl) segLEl.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-l]'); if (!b) return;
      setup.laps = Number(b.getAttribute('data-l')); Sfx.click();
      renderAiSetup(1);
    });
    bindGemini(screenEl, 'ai', function () {
      var h2 = screenEl.querySelector('.panel-head h2');
      if (h2) h2.innerHTML = '🤖 AI 대결 세팅 ' + geminiBadgeHTML();
    });
    var nextBtn = screenEl.querySelector('#aiNext');
    if (nextBtn) nextBtn.addEventListener('click', function () {
      setup.nick = (screenEl.querySelector('#aiNick').value || '').trim().slice(0, 10) || '플레이어';
      saveSetupDefaults();
      Sfx.click();
      renderAiSetup(2);
    });

    // step 2 bindings
    var prevBtn = screenEl.querySelector('#aiPrev');
    if (prevBtn) prevBtn.addEventListener('click', function () { Sfx.click(); renderAiSetup(1); });
    screenEl.querySelectorAll('.word-option').forEach(function (b) {
      b.addEventListener('click', function () {
        setup.selected = b.getAttribute('data-word') || '';
        Sfx.select();
        renderAiSetup(2);
      });
    });
    var rerollBtn = screenEl.querySelector('#aiReroll');
    if (rerollBtn) rerollBtn.addEventListener('click', function () {
      setup.choices = AI.topicChoices([]);
      setup.selected = '';
      Sfx.click();
      renderAiSetup(2);
    });
    var startBtn = screenEl.querySelector('#wordStart');
    if (startBtn) startBtn.addEventListener('click', function () {
      if (!setup.selected) { toast('단어 5개 중 하나를 먼저 선택해 주세요.', 'err'); return; }
      var res = AI.validateSecretWord(setup.selected);
      if (!res.ok) { toast(res.error, 'err'); return; }
      setup.nick = setup.nick || '플레이어';
      saveSetupDefaults();
      Sfx.click();
      startAiMatch(res.word);
    });
  }
  var setupDefaultsLoaded = false;
  function loadSetupDefaultsOnce() { if (!setupDefaultsLoaded) { setupDefaultsLoaded = true; loadSetupDefaults(); } }

  /* ═══════════════════════════ AI 대결 컨트롤러 ═══════════════════════════ */
  var aiMatch = null;
  var matchSeq = 0;
  /* AI 턴 템포(ms): 생각 중 → 공개 → 다음 행동까지 읽을 시간을 준다 */
  var AI_TEMPO = {
    hintThink: 1500,
    hintThinkNext: 1400,
    hintReveal: 1500,
    guessThink: 1650,
    guessThinkNext: 1500,
    guessReveal: 1450,
    strongThink: 1750,
    strongReveal: 1650
  };
  function setAiStatus(kind, p) {
    if (!aiMatch) return;
    aiMatch.aiStatus = (kind && p) ? { kind: kind, pid: p.id, name: p.name } : null;
  }

  function buildAiView() {
    var core = aiMatch.core;
    var pub = CORE.publicState(core);
    pub.source = pub.hints && pub.hints.length ? (pub.hints[pub.hints.length - 1].source || '') : '';
    return {
      mode: 'ai',
      matchId: aiMatch.matchId,
      you: { id: aiMatch.you.id, name: aiMatch.you.name, isHost: true },
      myWord: CORE.myWord(core, aiMatch.you.id),
      state: pub,
      online: null,
      aiStatus: aiMatch.aiStatus ? { kind: aiMatch.aiStatus.kind, pid: aiMatch.aiStatus.pid, name: aiMatch.aiStatus.name } : null,
      geminiOn: AI.gemini.isOn()
    };
  }
  function renderAiGame() {
    if (!aiMatch) return;
    var view = buildAiView();
    renderGame(screenEl, view, {
      onHint: humanSubmitHint,
      onGuess: humanSubmitGuess,
      onNext: aiNextTurn,
      onQuit: function () { confirmLeaveToHome('지금 게임을 그만할까요?'); }
    });
  }
  function renderAiFinish() {
    if (!aiMatch) return;
    var view = buildAiView();
    view.state = CORE.publicState(aiMatch.core);
    renderFinal(screenEl, view, {
      onReplay: function () { Sfx.click(); setup.choices = null; setup.selected = ''; renderAiSetup(2); },
      onHome: function () { aiMatch = null; goHome(); }
    });
  }
  function clearAiTimers() {
    if (!aiMatch) return;
    aiMatch.timers.forEach(function (t) { clearTimeout(t); });
    aiMatch.timers = [];
  }
  function aiLater(fn, ms) {
    var m = aiMatch;
    var t = setTimeout(function () { if (aiMatch === m) { try { fn(); } catch (e) { console.error(e); } } }, ms);
    m.timers.push(t);
    return t;
  }

  function startAiMatch(myWord) {
    clearAiTimers();
    var players = [{ id: 'me', name: setup.nick || '플레이어', isAI: false }];
    var words = {}; words['me'] = myWord;
    var used = [myWord];
    // AI 참가자들도 각자 '서로 무관한 랜덤 단어 5개 중 택1' 방식으로 비밀 단어를 고른다
    for (var i = 1; i < setup.n; i++) {
      var pick = AI.aiChooseWord(used);
      var w = pick && pick.word ? pick.word : AI.randomAiWord(used);
      if (!w) w = '사과' + i; // 안전장치(거의 발생 안 함)
      used.push(w); words['ai' + i] = w;
      players.push({ id: 'ai' + i, name: AI_NAMES[i - 1], isAI: true });
    }
    var core = CORE.createMatch({ players: players, laps: setup.laps, difficulty: setup.difficulty, words: words });
    setup.choices = null; setup.selected = '';
    aiMatch = { matchId: ++matchSeq, core: core, you: { id: 'me', name: setup.nick || '플레이어' }, timers: [], difficulty: setup.difficulty, laps: setup.laps, busy: false, aiStatus: null };
    renderAiGame();
    progressAi();
  }

  function progressAi() {
    if (!aiMatch) return;
    clearAiTimers();
    var st = aiMatch.core;
    if (st.phase === 'turnResult' || st.phase === 'finished' || st.finished) { setAiStatus(null); return; }
    if (st.phase === 'hint') {
      if (st.judging) return;
      var t = CORE.target(st);
      if (st.awaitingStrong) {
        setAiStatus('strong', t && t.isAI ? t : null);
        renderAiGame();
        aiLater(runAutoStrongHint, AI_TEMPO.strongThink);
        return;
      }
      if (t && t.isAI) {
        setAiStatus('hint', t);
        renderAiGame();
        aiLater(runAiTargetHint, st.hints.length === 0 ? AI_TEMPO.hintThink : AI_TEMPO.hintThinkNext);
      } else {
        setAiStatus(null);
      }
      return;
    }
    if (st.phase === 'guess') {
      var g = CORE.activeGuesser(st);
      if (g && g.isAI) {
        setAiStatus('guess', g);
        renderAiGame();
        aiLater(runAiGuess, (st.guesses || []).length === 0 ? AI_TEMPO.guessThink : AI_TEMPO.guessThinkNext);
      } else {
        setAiStatus(null);
      }
    }
  }

  function runAiTargetHint() {
    if (!aiMatch) return;
    var st = aiMatch.core;
    if (st.phase !== 'hint' || st.judging || st.awaitingStrong) return;
    var t = CORE.target(st);
    if (!t || !t.isAI) return;
    var idx = st.hints.length + 1;
    var pick = AI.aiPickHint(t.word, st.hints, idx, { difficulty: aiMatch.difficulty });
    var judged = { percent: pick.local.percent, reason: pick.local.reason, evidence: pick.local.evidence, relation: pick.local.relation, source: 'local', by: 'ai' };
    var res = CORE.submitHint(st, t.id, pick.text, judged);
    if (!res.ok) {
      // 방어: 어떤 이유로든 힌트를 못 내면 AI 자동 힌트로 전환
      st.awaitingStrong = st.hints.length >= CORE.MAX_HINTS;
      if (!st.awaitingStrong) {
        // 다른 후보 시도
        var rels = AI.relationsOf(t.word).filter(function (r) { return r.word !== t.word && !st.hints.some(function (h) { return h.text === r.word; }); });
        if (rels.length) {
          var r = rels[0];
          res = CORE.submitHint(st, t.id, r.word, { percent: r.score, reason: '연상 사전 연관어', evidence: [], relation: r.kind, source: 'local', by: 'ai' });
        }
      }
    }
    setAiStatus('hint-reveal', t);
    renderAiGame();
    // 힌트 공개를 읽을 시간을 준 뒤 다음 AI 행동(다음 힌트·추측)으로
    aiLater(progressAi, AI_TEMPO.hintReveal);
  }

  function runAutoStrongHint() {
    if (!aiMatch) return;
    var st = aiMatch.core;
    if (st.phase !== 'hint' || !st.awaitingStrong) return;
    var t = CORE.target(st);
    var used = st.hints.map(function (h) { return h.text; });
    var info = '라운드 ' + st.round;
    AI.suggestStrongHintSmart(t.word, { used: used, roundInfo: info }).then(function (res) {
      if (!aiMatch || aiMatch.core !== st) return;
      if (!res || !res.hint) res = { hint: AI.shapeHint(t.word), percent: 97, source: 'shape', reason: '🤖 AI가 정답의 초성과 글자 수를 알려주는 필살기 힌트를 제공했어요!', evidence: [] };
      var r = CORE.appendStrongHint(st, res);
      if (!r.ok) {
        CORE.appendStrongHint(st, { hint: AI.shapeHint(t.word), percent: 97, source: 'shape', reason: '🤖 AI 필살기 힌트!', evidence: [] });
      }
      setAiStatus('hint-reveal', t);
      renderAiGame();
      aiLater(progressAi, AI_TEMPO.strongReveal);
    }).catch(function () {
      if (!aiMatch || aiMatch.core !== st) return;
      CORE.appendStrongHint(st, { hint: AI.shapeHint(t.word), percent: 97, source: 'shape', reason: '🤖 AI 필살기 힌트!', evidence: [] });
      setAiStatus('hint-reveal', t);
      renderAiGame();
      aiLater(progressAi, AI_TEMPO.strongReveal);
    });
  }

  function runAiGuess() {
    if (!aiMatch) return;
    var st = aiMatch.core;
    if (st.phase !== 'guess') return;
    var g = CORE.activeGuesser(st);
    if (!g || !g.isAI) return;
    var t = CORE.target(st);
    var already = (st.guesses || []).map(function (x) { return x.text; });
    var d = AI.aiDecideGuess({ targetWord: t.word, hints: st.hints, difficulty: aiMatch.difficulty, alreadyGuessed: already });
    var res = CORE.submitGuess(st, g.id, d.guess, AI.compareGuess);
    if (!res.ok) { console.warn('AI guess failed:', res.error); return; }
    setAiStatus('guess-reveal', g);
    renderAiGame();
    // 추측 결과(정답/오답)를 읽을 시간을 준 뒤 다음으로
    aiLater(progressAi, AI_TEMPO.guessReveal);
  }

  function humanSubmitHint(text) {
    if (!aiMatch) return;
    var st = aiMatch.core;
    if (st.phase !== 'hint' || st.judging || st.awaitingStrong) return;
    var t = CORE.target(st);
    if (!t || t.id !== aiMatch.you.id) return;
    var cleaned = text.replace(/\s+/g, '');
    if (cleaned.length > 12) { toast('힌트는 12글자 이하로 입력해 주세요.', 'err'); renderAiGame(); return; }
    if (cleaned === t.word) { toast('정답 단어를 그대로 힌트로 쓸 수 없어요!', 'err'); renderAiGame(); return; }
    if (st.hints.some(function (h) { return h.text === cleaned; })) { toast('이번 라운드에서 이미 쓴 힌트예요. 다른 힌트를 주세요.', 'err'); renderAiGame(); return; }
    st.judging = { pid: t.id, text: cleaned };
    renderAiGame();
    Sfx.submit();
    var prev = st.hints.map(function (h) { return { text: h.text, percent: h.percent }; });
    AI.judgeSmart(t.word, cleaned, { previousHints: prev, round: st.round }).then(function (res) {
      if (!aiMatch || aiMatch.core !== st) return;
      st.judging = null;
      if (!res) res = AI.localJudge(t.word, cleaned);
      var judged = { percent: res.percent, reason: res.reason, evidence: res.evidence || [], relation: res.relation || '', source: res.source || 'local', by: 'human' };
      var r = CORE.submitHint(st, t.id, cleaned, judged);
      if (!r.ok) toast(r.error, 'err');
      renderAiGame();
      aiLater(progressAi, 1300);
    }).catch(function (err) {
      if (!aiMatch || aiMatch.core !== st) return;
      st.judging = null;
      var res = AI.localJudge(t.word, cleaned);
      var r = CORE.submitHint(st, t.id, cleaned, { percent: res.percent, reason: res.reason, evidence: res.evidence, relation: res.relation, source: 'local', by: 'human' });
      if (!r.ok) toast(r.error, 'err');
      renderAiGame();
      aiLater(progressAi, 1300);
    });
  }

  function humanSubmitGuess(text) {
    if (!aiMatch) return;
    var st = aiMatch.core;
    if (st.phase !== 'guess') return;
    var g = CORE.activeGuesser(st);
    if (!g || g.id !== aiMatch.you.id) return;
    var res = CORE.submitGuess(st, aiMatch.you.id, text, AI.compareGuess);
    if (!res.ok) { toast(res.error, 'err'); return; }
    Sfx.submit();
    renderAiGame();
    aiLater(progressAi, 1200);
  }

  function aiNextTurn() {
    if (!aiMatch) return;
    var st = aiMatch.core;
    if (st.phase !== 'turnResult') return;
    var r = CORE.nextTurn(st);
    if (!r.ok) { toast(r.error, 'err'); return; }
    setAiStatus(null);
    if (st.finished || st.phase === 'finished') renderAiFinish();
    else { renderAiGame(); progressAi(); }
  }

  /* ═══════════════════════════ 라우터/공통 ═══════════════════════════ */
  function isAiGameActive() { return !!(aiMatch && aiMatch.core && !aiMatch.core.finished && screenEl && screenEl.querySelector('.game-wrap')); }

  function confirmLeaveToHome(msg) {
    msg = msg || '홈으로 돌아갈까요? 지금 진행 중인 내용은 사라져요.';
    if (isAiGameActive() || (window.WHOnline && WHOnline.isActive())) {
      confirmModal('잠깐! 나갈까요?', msg, '나가기', function () { doGoHome(); }, true);
    } else doGoHome();
  }
  function doGoHome() {
    clearAiTimers();
    aiMatch = null;
    if (window.WHOnline && WHOnline.isActive()) WHOnline.leave(true);
    goHome();
  }
  function goHome() {
    if (window.WHOnline && WHOnline.isActive()) WHOnline.leave();
    clearAiTimers(); aiMatch = null;
    if (location.search) { try { history.replaceState(null, '', location.pathname); } catch (e) {} }
    renderHome();
    window.scrollTo(0, 0);
  }

  function init() {
    screenEl = document.getElementById('screen');
    updateSoundBtn();
    document.getElementById('soundBtn').addEventListener('click', toggleSound);
    document.getElementById('helpBtn').addEventListener('click', rulesModal);
    document.getElementById('brandBtn').addEventListener('click', function () {
      if (isAiGameActive() || (window.WHOnline && WHOnline.isActive())) confirmLeaveToHome(); else { Sfx.click(); goHome(); }
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

    // 초대 링크 ?room=CODE 로 들어온 경우
    var params = new URLSearchParams(location.search);
    var room = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (room && window.WHOnline) {
      window.WHOnline.openEntry(room);
    } else {
      goHome();
    }
  }

  /* 공개 API */
  window.WHUI = {
    esc: esc, toast: toast, openModal: openModal, closeModal: closeModal, rulesModal: rulesModal,
    confirmModal: confirmModal,
    gaugeHTML: gaugeHTML, tierOf: tierOf, animateGauge: animateGauge,
    gameHTML: gameHTML, renderGame: renderGame, renderFinal: renderFinal,
    geminiDetailsHTML: geminiDetailsHTML, bindGemini: bindGemini, geminiBadgeHTML: geminiBadgeHTML,
    choicesHTML: choicesHTML,
    Sfx: Sfx, soundOn: function () { return soundOn; }
  };
  window.WHApp = {
    init: init, goHome: goHome, renderHome: renderHome, renderAiSetup: renderAiSetup,
    startAiMatch: startAiMatch, setup: setup, aiSetup: setup,
    getScreen: function () { return screenEl; }
  };
  window.WH_AI_NAMES = AI_NAMES;
})();
