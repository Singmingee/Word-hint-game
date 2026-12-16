/* ═══════════════════════════════════════════════════════════════════
   95% 연관단어 — 온라인 친구 방 (js/online.js)
   · Firebase RTDB: /wordhintRooms/{6자리 코드}/...
   · 방장 권위(host-authoritative): 방장이 판정·진행, /state 로 공개 상태 배포
   · 비밀 단어는 /state 에 절대 평문으로 쓰지 않고 마스킹(○○)만 공개
     (각 참가자의 단어는 방장 메모리 + 해당 참가자에게만 개인 채널로 전달)
   · 6자리 방 코드 입장 · ?room=CODE 초대 링크 · 반경 5km 주변 방(Haversine)
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var AI = window.AIEngine;
  var CORE = window.WHCore;
  var FB = window.WHFB;
  var UI = window.WHUI;
  var LETTERS = CORE.SEAT_LETTERS;
  var MAX_PLAYERS = CORE.MAX_PLAYERS;

  var net = {
    active: false,
    mode: null,          // 'host' | 'guest'
    screen: 'entry',     // 'entry' | 'lobby' | 'game' | 'final'
    myId: '', myName: '', code: '',
    hostId: '',
    state: null, lastRev: -1,
    myWord: '',
    myChoices: null,     // 게스트: 내 랜덤 단어 5개 후보
    selected: '',        // 로비에서 클릭해 선택한 후보 단어
    pending: { hint: false, guess: false, word: false, next: false },
    pendingTimers: {},
    joining: false,
    geo: null,
    timers: [],
    pollBusy: false,
    host: null,
    invitedCode: ''
  };
  var outSeq = 0;
  function nowKey() {
    return ('0000000000000' + Date.now()).slice(-13) + '-' + ('000' + (++outSeq)).slice(-3);
  }
  function randId(prefix) {
    return prefix + Math.random().toString(36).slice(2, 8);
  }
  function makeCode() {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 6; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s;
  }
  function cleanCode(v) {
    return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }
  function sanitizeName(v) {
    var s = String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 10);
    return s || '플레이어';
  }
  function esc(s) { return UI.esc(s); }
  function screenEl() { return document.getElementById('screen'); }
  function later(fn, ms) { var t = setTimeout(function () { if (net.active || ms < 0) fn(); }, ms); net.timers.push(t); return t; }
  function clearTimers() { net.timers.forEach(clearTimeout); net.timers = []; }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function myPendingClear(which) {
    net.pending[which] = false;
    if (net.pendingTimers[which]) { clearTimeout(net.pendingTimers[which]); net.pendingTimers[which] = null; }
  }
  function setPending(which, ms) {
    net.pending[which] = true;
    if (net.pendingTimers[which]) clearTimeout(net.pendingTimers[which]);
    net.pendingTimers[which] = setTimeout(function () { net.pending[which] = false; if (net.active && net.screen === 'game') renderGameScreen(); }, ms || 8000);
  }
  function clearAllPending() { ['hint', 'guess', 'word', 'next'].forEach(myPendingClear); }

  /* ══════════════════════ 입장 화면 (entry) ══════════════════════ */
  function openEntry(autoCode) {
    leave(true);
    net.active = false; net.mode = null; net.screen = 'entry';
    net.invitedCode = cleanCode(autoCode || '');
    renderEntry();
    window.scrollTo(0, 0);
  }

  function renderEntry(errMsg) {
    var s = screenEl();
    var nick = lsGet('whg.nick', '') || '승민';
    s.innerHTML = `<div class="entry-wrap" style="max-width:720px;margin:0 auto">
      <button class="back-link" id="entryBack" type="button">← 홈으로</button>
      <div class="panel">
        <div class="panel-head">
          <h2>🌐 온라인 친구 방</h2>
          <p>6자리 방 코드나 초대 링크로 친구를 부르고, 최대 8명이 함께 즐겨요. 방장이 판정과 진행을 맡고, 모두의 비밀 단어는 안전하게 가려집니다.</p>
        </div>
        ${net.invitedCode ? `<div class="note-box" style="margin-bottom:14px">🔗 초대 코드 <b style="letter-spacing:.1em">${esc(net.invitedCode)}</b>가 입력됐어요! 닉네임을 정하고 <b>코드로 입장</b>을 눌러 주세요.</div>` : ''}
        <div class="form-block">
          <div class="form-label">내 닉네임 <small>최대 10글자</small></div>
          <input class="field" id="onNick" type="text" maxlength="10" value="${esc(nick)}" placeholder="예: 승민" autocomplete="off">
        </div>
        <div class="form-block">
          <div class="form-label">6자리 방 코드로 입장</div>
          <div class="field-row">
            <input class="field" id="onCode" type="text" maxlength="6" value="${esc(net.invitedCode)}" placeholder="예: K7M2QX" autocomplete="off" autocapitalize="characters" spellcheck="false" style="letter-spacing:.16em;font-weight:800;text-transform:uppercase">
            <button class="btn" id="onJoin" type="button">🔑 코드로 입장</button>
          </div>
        </div>
        <div class="field-msg err" id="entryMsg">${errMsg ? '❌ ' + esc(errMsg) : ''}</div>
        <div style="display:flex;align-items:center;gap:10px;margin:14px 0;color:var(--ink-3);font-size:13px"><span style="flex:1;height:1px;background:var(--line)"></span>또는<span style="flex:1;height:1px;background:var(--line)"></span></div>
        <button class="btn btn-hot btn-lg btn-block" id="onCreate" type="button">🚪 새 방 만들기 (6자리 코드 발급)</button>

        <div class="section-title" style="margin:26px 0 8px"><h2 style="font-size:19px">📍 내 주변 5km 열린 방</h2></div>
        <div style="display:flex;gap:9px;flex-wrap:wrap;align-items:center">
          <button class="btn btn-soft" id="onNearby" type="button">📍 주변 방 찾기</button>
          <span class="muted" style="font-size:12.5px">위치 권한을 허용하면 반경 5km 안의 대기 방을 거리와 함께 보여줘요. 거부해도 코드로 입장할 수 있어요.</span>
        </div>
        <div class="room-list" id="nearbyList"><div class="empty-box">아직 주변 방을 찾지 않았어요. “📍 주변 방 찾기”를 눌러 보세요.</div></div>
      </div>
    </div>`;

    var nickEl = s.querySelector('#onNick');
    var codeEl = s.querySelector('#onCode');
    var msgEl = s.querySelector('#entryMsg');
    s.querySelector('#entryBack').addEventListener('click', function () { if (window.WHApp) window.WHApp.goHome(); });
    codeEl.addEventListener('input', function () { codeEl.value = cleanCode(codeEl.value); });
    function getNick() {
      var n = sanitizeName(nickEl.value);
      nickEl.value = n; lsSet('whg.nick', n);
      return n;
    }
    function showErr(m) { msgEl.className = 'field-msg err'; msgEl.textContent = '❌ ' + m; }
    s.querySelector('#onCreate').addEventListener('click', function () {
      UI.Sfx.click();
      getNick();
      createRoom().catch(function (e) { showErr('방을 만들지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'); });
    });
    s.querySelector('#onJoin').addEventListener('click', function () { doJoinFromInput(); });
    codeEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doJoinFromInput(); } });
    nickEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); doJoinFromInput(); } });
    function doJoinFromInput() {
      var code = cleanCode(codeEl.value);
      if (code.length !== 6) { showErr('6자리 방 코드를 입력해 주세요.'); codeEl.focus(); return; }
      UI.Sfx.click();
      getNick();
      joinRoom(code).catch(function (e) { showErr('방에 입장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'); });
    }
    var nearbyBtn = s.querySelector('#onNearby');
    nearbyBtn.addEventListener('click', function () { requestNearby(nearbyBtn, s.querySelector('#nearbyList')); });
    if (net.invitedCode) { try { nickEl.focus(); } catch (e) {} }
  }

  function requestNearby(btn, listEl) {
    if (!net.geo && navigator.geolocation) {
      btn.disabled = true; btn.textContent = '📍 위치 확인 중…';
      navigator.geolocation.getCurrentPosition(function (pos) {
        net.geo = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        fetchNearby(btn, listEl);
      }, function () {
        btn.disabled = false; btn.textContent = '📍 주변 방 찾기';
        listEl.innerHTML = '<div class="empty-box">위치 권한이 없어 주변 방을 찾을 수 없어요. 위치 없이도 <b>6자리 코드</b>로 입장할 수 있어요!</div>';
      }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
    } else if (net.geo) {
      fetchNearby(btn, listEl);
    } else {
      listEl.innerHTML = '<div class="empty-box">이 브라우저는 위치를 지원하지 않아요. 6자리 코드로 입장해 주세요.</div>';
    }
  }
  function fetchNearby(btn, listEl) {
    btn.disabled = true; btn.textContent = '📍 주변 방 찾는 중…';
    FB.nearby(net.geo.lat, net.geo.lng).then(function (list) {
      btn.disabled = false; btn.textContent = '🔄 주변 방 새로고침';
      if (!list || !list.length) {
        listEl.innerHTML = '<div class="empty-box">반경 5km 안에 열린 방이 없어요. <b>새 방 만들기</b>로 첫 방장이 되어 보세요!</div>';
        return;
      }
      listEl.innerHTML = list.map(function (r) {
        var d = r.dist != null ? FB.fmtDist(r.dist) : '';
        return `<button class="room-item" type="button" data-room="${esc(r.code)}">
          <span class="ri-code">${esc(r.code)}</span>
          <span class="ri-info"><span class="ri-host">${esc(r.hostName)}의 방</span><span class="ri-sub">${r.playerCount}/${r.maxPlayers}명 · ${r.laps}바퀴</span></span>
          <span class="ri-dist">📍 ${esc(d)}</span>
        </button>`;
      }).join('');
      listEl.querySelectorAll('.room-item').forEach(function (b) {
        b.addEventListener('click', function () {
          var code = b.getAttribute('data-room');
          var nickEl = screenEl().querySelector('#onNick');
          var nick = nickEl ? sanitizeName(nickEl.value) : sanitizeName(lsGet('whg.nick', '승민'));
          if (nickEl) { nickEl.value = nick; lsSet('whg.nick', nick); }
          UI.Sfx.click();
          joinRoom(code).catch(function () {
            var m = screenEl().querySelector('#entryMsg');
            if (m) { m.className = 'field-msg err'; m.textContent = '❌ 방에 입장하지 못했어요. 다시 시도해 주세요.'; }
          });
        });
      });
    }).catch(function () {
      btn.disabled = false; btn.textContent = '📍 주변 방 찾기';
      listEl.innerHTML = '<div class="empty-box">주변 방 목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</div>';
    });
  }

  /* ══════════════════════ 방 만들기 (host) ══════════════════════ */
  function createRoom() {
    var nick = sanitizeName(lsGet('whg.nick', '승민'));
    net.myName = nick;
    net.mode = 'host';
    net.myId = randId('h');
    clearTimers();
    function attempt(tries) {
      var code = makeCode();
      return FB.getMeta(code).then(function (existing) {
        if (existing) {
          if (tries <= 0) throw new Error('code collision');
          return attempt(tries - 1);
        }
        net.code = code; net.hostId = net.myId;
        net.active = true; net.screen = 'lobby';
        net.state = null; net.lastRev = -1; net.myWord = ''; net.myChoices = null; net.selected = '';
        net.pending = { hint: false, guess: false, word: false, next: false };
        net.host = {
          rev: 0,
          selfId: net.myId,
          players: [{ id: net.myId, name: nick, seat: 0, seatLetter: 'A', word: '', choices: null, connected: true, lastSeen: Date.now() }],
          laps: 1,
          core: null,
          coreConnected: {},
          judgingBusy: false
        };
        net.host.players[0].choices = AI.topicChoices([]);
        var meta = {
          code: code, hostId: net.myId, hostName: nick, status: 'room',
          updatedAt: Date.now(), lat: null, lng: null,
          maxPlayers: MAX_PLAYERS, playerCount: 1, laps: 1, createdAt: Date.now()
        };
        return FB.putMeta(code, meta).then(function () {
          try { history.replaceState(null, '', location.pathname + '?room=' + code); } catch (e) {}
          // 위치는 방 목록(반경 5km)용 — 거부해도 코드 입장으로 방을 쓸 수 있음
          if (navigator.geolocation) {
            try {
              navigator.geolocation.getCurrentPosition(function (pos) {
                if (!net.active || net.mode !== 'host' || net.code !== code) return;
                FB.patchMeta(code, { lat: pos.coords.latitude, lng: pos.coords.longitude, updatedAt: Date.now() }).catch(function () {});
              }, function () {}, { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 });
            } catch (e) {}
          }
          startHostLoops();
          pushHostState();
          renderLobbyScreen();
        });
      });
    }
    return attempt(7).catch(function (e) { net.active = false; net.mode = null; throw e; });
  }

  function hostMetaPatch(extra) {
    if (!net.active || net.mode !== 'host') return Promise.resolve();
    var h = net.host;
    var base = {
      updatedAt: Date.now(), playerCount: h.players.length, laps: h.laps,
      status: h.core ? (h.core.finished ? 'ended' : 'playing') : 'room'
    };
    return FB.patchMeta(net.code, Object.assign(base, extra || {})).catch(function () {});
  }

  function startHostLoops() {
    hostPollIn();
    hostHeartbeat();
    hostSeenCheck();
  }
  function hostPollIn() {
    if (!net.active || net.mode !== 'host') return;
    FB.getIn(net.code).then(function (all) {
      if (!net.active || net.mode !== 'host') return;
      if (all && typeof all === 'object') {
        var entries = [];
        Object.keys(all).forEach(function (pid) {
          var box = all[pid];
          if (!box || typeof box !== 'object') return;
          Object.keys(box).forEach(function (key) { entries.push({ pid: pid, key: key, msg: box[key] }); });
        });
        entries.sort(function (a, b) { return a.key < b.key ? -1 : a.key > b.key ? 1 : 0; });
        entries.forEach(function (en) {
          FB.clearIn(net.code, en.pid, en.key).catch(function () {});
          try { handleGuestAction(en.pid, en.msg); } catch (e) { console.warn('action error', e); }
        });
      }
      net.timers.push(setTimeout(hostPollIn, 330));
    }).catch(function () {
      if (net.active && net.mode === 'host') net.timers.push(setTimeout(hostPollIn, 900));
    });
  }
  function hostHeartbeat() {
    if (!net.active || net.mode !== 'host') return;
    hostMetaPatch();
    if (net.state) { net.state.updatedAt = Date.now(); FB.putState(net.code, net.state).catch(function () {}); }
    net.timers.push(setTimeout(hostHeartbeat, 7000));
  }
  function hostSeenCheck() {
    if (!net.active || net.mode !== 'host') return;
    FB.getSeen(net.code).then(function (seen) {
      if (!net.active || !net.host) return;
      seen = seen || {};
      var h = net.host, changed = false, now = Date.now();
      if (!h.core) {
        // 로비: 오래 끊긴 참가자 정리
        var before = h.players.length;
        h.players.forEach(function (p) {
          if (p.id === h.selfId) { p.connected = true; return; }
          var last = seen[p.id] || p.lastSeen || 0;
          var conn = now - last < 15000;
          if (p.connected !== conn) { p.connected = conn; changed = true; }
        });
        h.players = h.players.filter(function (p) { return p.id === h.selfId || p.connected || now - (seen[p.id] || p.lastSeen || 0) < 60000; });
        if (h.players.length !== before) {
          h.players.forEach(function (p, i) { p.seat = i; p.seatLetter = LETTERS[i]; });
          changed = true;
        }
      }
      if (changed) { pushHostState(); hostMetaPatch(); }
    }).catch(function () {});
    net.timers.push(setTimeout(hostSeenCheck, 4000));
  }

  function hostFindPlayer(pid) {
    if (!net.host) return null;
    if (net.host.core) return CORE.playerById(net.host.core, pid);
    for (var i = 0; i < net.host.players.length; i++) if (net.host.players[i].id === pid) return net.host.players[i];
    return null;
  }
  function sendOut(pid, msg) {
    if (!net.active || net.mode !== 'host') return Promise.resolve();
    return FB.pushOut(net.code, pid, nowKey(), msg).catch(function () {});
  }

  function handleGuestAction(pid, msg) {
    if (!msg || !msg.t) return;
    if (msg.t === 'hello') { hostOnHello(pid, msg); return; }
    if (msg.t === 'ping') return;
    var h = net.host;
    var p = hostFindPlayer(pid);
    if (!p && !(h.core && msg.t === 'hello')) {
      sendOut(pid, { t: 'kick', msg: '방에서 나갔거나 없는 참가자예요.' });
      return;
    }
    if (msg.t === 'leave') { hostOnLeave(pid); return; }
    if (msg.t === 'setWord') { hostOnSetWord(pid, msg.word); return; }
    if (msg.t === 'reroll') { hostOnReroll(pid); return; }
    if (msg.t === 'hint') { hostOnHint(pid, msg.text); return; }
    if (msg.t === 'guess') { hostOnGuess(pid, msg.text); return; }
    if (msg.t === 'next') { hostOnNext(pid); return; }
  }

  function hostOnHello(pid, msg) {
    var h = net.host; if (!h) return;
    // 이미 게임 중이면 기존 참가자만 재접속 허용
    if (h.core) {
      var cp = CORE.playerById(h.core, pid);
      if (cp) {
        sendOut(pid, { t: 'welcome', pid: pid, code: net.code, rejoin: true });
        sendOut(pid, { t: 'word', word: cp.word });
      } else {
        sendOut(pid, { t: 'kick', msg: '이미 게임이 진행 중인 방이에요. 끝난 뒤에 다시 들어와 주세요.' });
      }
      return;
    }
    var name = sanitizeName(msg.name);
    var existing = null;
    for (var i = 0; i < h.players.length; i++) if (h.players[i].id === pid) existing = h.players[i];
    if (existing) {
      existing.name = name; existing.connected = true; existing.lastSeen = Date.now();
      sendOut(pid, { t: 'welcome', pid: pid, code: net.code, rejoin: true });
      if (existing.word) sendOut(pid, { t: 'word', word: existing.word });
      if (existing.choices) sendOut(pid, { t: 'choices', topic: existing.choices.topic, emoji: existing.choices.emoji, options: existing.choices.options, labels: existing.choices.labels || [] });
      pushHostState(); hostMetaPatch();
      return;
    }
    if (h.players.length >= MAX_PLAYERS) { sendOut(pid, { t: 'kick', msg: '방이 가득 찼어요 (최대 ' + MAX_PLAYERS + '명).' }); return; }
    var seat = h.players.length;
    var np = { id: pid, name: name, seat: seat, seatLetter: LETTERS[seat], word: '', choices: null, connected: true, lastSeen: Date.now() };
    h.players.push(np);
    sendOut(pid, { t: 'welcome', pid: pid, code: net.code });
    assignChoices(np);
    pushHostState(); hostMetaPatch();
  }

  /* 참가자에게 서로 무관한 랜덤 단어 5개를 배정 (다른 참가자의 단어·후보와 겹치지 않게) */
  function assignChoices(p) {
    var h = net.host; if (!h || !p) return null;
    var exclude = [];
    h.players.forEach(function (o) {
      if (o.id === p.id) return;
      if (o.word) exclude.push(o.word);
      if (o.choices && o.choices.options) exclude = exclude.concat(o.choices.options);
    });
    var c = AI.topicChoices(exclude);
    p.choices = c;
    if (p.id === h.selfId) net.myChoices = c;
    else sendOut(p.id, { t: 'choices', topic: c.topic, emoji: c.emoji, options: c.options, labels: c.labels || [] });
    return c;
  }
  function hostOnReroll(pid) {
    var h = net.host; if (!h || h.core) return;
    var p = null;
    for (var i = 0; i < h.players.length; i++) if (h.players[i].id === pid) p = h.players[i];
    if (!p) return;
    p.word = '';
    p.choices = null;
    if (pid === h.selfId) { net.myWord = ''; net.selected = ''; }
    assignChoices(p);
    pushHostState(); hostMetaPatch();
  }

  function hostOnLeave(pid) {
    var h = net.host; if (!h) return;
    if (h.core) {
      // 게임 중 나가도 자리는 유지(연결 끊김). 방장이 아닌 참가자는 lobby에서만 제거.
      sendOut(pid, { t: 'bye' });
      return;
    }
    var before = h.players.length;
    h.players = h.players.filter(function (p) { return p.id !== pid; });
    if (h.players.length !== before) {
      h.players.forEach(function (p, i) { p.seat = i; p.seatLetter = LETTERS[i]; });
      pushHostState(); hostMetaPatch();
    }
  }

  function hostOnSetWord(pid, raw) {
    var h = net.host; if (!h || h.core) return;
    var p = null;
    for (var i = 0; i < h.players.length; i++) if (h.players[i].id === pid) p = h.players[i];
    if (!p) return;
    var res = AI.validateSecretWord(raw);
    if (!res.ok) {
      if (pid !== h.selfId) sendOut(pid, { t: 'wordAck', ok: false, error: res.error });
      else UI.toast(res.error, 'err');
      return;
    }
    var word = res.word;
    // 본인 검증: 제시된 5개 후보 중 하나를 골랐는지 확인
    if (!p.choices || (p.choices.options || []).indexOf(word) < 0) {
      var offerErr = '제시된 5개 단어 중에서 골라 주세요.';
      if (pid !== h.selfId) sendOut(pid, { t: 'wordAck', ok: false, error: offerErr });
      else UI.toast(offerErr, 'err');
      if (pid === h.selfId) renderLobbyScreen();
      return;
    }
    for (var j = 0; j < h.players.length; j++) {
      if (h.players[j].id !== pid && h.players[j].word === word) {
        var errMsg = '다른 참가자가 이미 고른 단어예요. 다른 단어나 다시 뽑기로 정해 주세요.';
        if (pid !== h.selfId) sendOut(pid, { t: 'wordAck', ok: false, error: errMsg });
        else UI.toast(errMsg, 'err');
        if (pid === h.selfId) renderLobbyScreen();
        return;
      }
    }
    p.word = word; p.hasWord = true;
    if (pid !== h.selfId) sendOut(pid, { t: 'wordAck', ok: true, word: word });
    else { net.myWord = word; net.selected = ''; }
    pushHostState(); hostMetaPatch();
  }

  /* ── 방장: 상태 만들기 & 배포 ── */
  function buildHostPublicState() {
    var h = net.host;
    h.rev += 1;
    if (h.core) {
      var pub = CORE.publicState(h.core);
      pub.rev = h.rev;
      pub.code = net.code;
      pub.hostId = h.selfId;
      pub.hostName = (h.core.players[0] && h.core.players[0].name) || net.myName;
      pub.matchId = h.core.createdAt;
      pub.geminiOn = AI.gemini.isOn();
      pub.source = pub.hints && pub.hints.length ? (pub.hints[pub.hints.length - 1].source || '') : '';
      pub.laps = h.core.laps;
      pub.updatedAt = Date.now();
      return pub;
    }
    var players = h.players.map(function (p) {
      return {
        id: p.id, name: p.name, isAI: false, seat: p.seat, seatLetter: p.seatLetter,
        score: 0, hits: 0, setterWins: 0,
        hasWord: !!p.word, wordLen: p.word ? p.word.length : 0, wordMask: CORE.maskWord(p.word),
        connected: !!p.connected
      };
    });
    return {
      rev: h.rev, phase: 'lobby', code: net.code, hostId: h.selfId, hostName: net.myName,
      laps: h.laps, maxPlayers: MAX_PLAYERS, geminiOn: AI.gemini.isOn(),
      players: players, createdAt: h.createdAt || Date.now(), matchId: 0, updatedAt: Date.now()
    };
  }
  function pushHostState() {
    if (!net.active || net.mode !== 'host' || !net.host) return Promise.resolve();
    var prev = net.state;
    var st = buildHostPublicState();
    net.state = st;
    net.lastRev = st.rev;
    applyState(st, true, prev);
    return FB.putState(net.code, st).catch(function () {});
  }

  /* ══════════════════════ 방 참가 (guest) ══════════════════════ */
  function joinRoom(code) {
    code = cleanCode(code);
    var nick = sanitizeName(lsGet('whg.nick', '승민'));
    return FB.getMeta(code).then(function (meta) {
      if (!meta) throw new Error('not-found');
      if (meta.status === 'playing' || meta.status === 'ended') throw new Error('playing');
      if ((meta.playerCount || 1) >= (meta.maxPlayers || MAX_PLAYERS)) throw new Error('full');
      clearTimers();
      net.mode = 'guest';
      net.code = code; net.myName = nick; net.myId = randId('g');
      net.active = true; net.screen = 'joining'; net.state = null; net.lastRev = -1; net.myWord = ''; net.myChoices = null; net.selected = '';
      net.pending = { hint: false, guess: false, word: false, next: false };
      net.joining = true;
      try { history.replaceState(null, '', location.pathname + '?room=' + code); } catch (e) {}
      // 대기 화면
      var s = screenEl();
      s.innerHTML = `<div class="panel" style="max-width:520px;margin:9vh auto;text-align:center;padding:36px 24px">
        <div class="spinner" style="width:34px;height:34px;border-width:4px;margin:0 auto 14px"></div>
        <h2 style="margin:0 0 6px;font-size:22px">방 <span style="letter-spacing:.1em;color:var(--gold)">${esc(code)}</span>에 입장하는 중…</h2>
        <p class="muted" style="font-size:14px;margin:0">방장에게 참가 요청을 보내고 있어요.</p>
      </div>`;
      return FB.pushIn(code, net.myId, nowKey(), { t: 'hello', name: nick });
    }).then(function () {
      startGuestLoops();
      net.timers.push(setTimeout(function () {
        if (net.active && net.joining) {
          // 응답 없음
          leave(true);
          net.screen = 'entry'; net.invitedCode = code;
          renderEntry('방장의 응답이 없어요. 코드를 다시 확인하거나 잠시 후 다시 시도해 주세요.');
        }
      }, 8000));
    }).catch(function (e) {
      var m = String(e && e.message);
      if (m === 'not-found') throw new Error('그 코드의 방을 찾을 수 없어요. 코드를 다시 확인해 주세요.');
      if (m === 'playing') throw new Error('이미 게임이 진행 중인 방이에요. 끝난 뒤에 다시 입장해 주세요.');
      if (m === 'full') throw new Error('방이 가득 찼어요 (최대 ' + MAX_PLAYERS + '명).');
      throw e;
    });
  }

  function startGuestLoops() {
    guestPollState();
    guestPollOut();
    guestBeat();
  }
  function guestBeat() {
    if (!net.active || net.mode !== 'guest') return;
    FB.beatSeen(net.code, net.myId, Date.now()).catch(function () {});
    net.timers.push(setTimeout(guestBeat, 3500));
  }
  function guestPollOut() {
    if (!net.active || net.mode !== 'guest') return;
    FB.getOut(net.code, net.myId).then(function (box) {
      if (!net.active || net.mode !== 'guest') return;
      if (box && typeof box === 'object') {
        var keys = Object.keys(box).sort();
        keys.forEach(function (k) {
          FB.clearOut(net.code, net.myId, k).catch(function () {});
          handleOutMsg(box[k]);
        });
      }
      net.timers.push(setTimeout(guestPollOut, 380));
    }).catch(function () {
      if (net.active && net.mode === 'guest') net.timers.push(setTimeout(guestPollOut, 900));
    });
  }
  function guestPollState() {
    if (!net.active || net.mode !== 'guest') return;
    FB.getState(net.code).then(function (st) {
      if (!net.active || net.mode !== 'guest') return;
      net.missCount = 0;
      if (!st) {
        net.nullCount = (net.nullCount || 0) + 1;
        if (net.nullCount >= 5) {
          leave(true);
          net.screen = 'entry';
          renderEntry('방이 닫혔어요. 방장이 나갔거나 연결이 끊어졌어요.');
          return;
        }
      } else {
        net.nullCount = 0;
        if (st.rev !== net.lastRev) {
          net.lastRev = st.rev;
          var oldState = net.state;
          applyState(st, false, oldState);
        }
      }
      net.timers.push(setTimeout(guestPollState, 380));
    }).catch(function () {
      net.missCount = (net.missCount || 0) + 1;
      if (net.missCount >= 4) {
        leave(true); net.screen = 'entry'; renderEntry('방장과의 연결이 끊어졌어요. 방이 닫혔을 수 있어요.');
        return;
      }
      if (net.active && net.mode === 'guest') net.timers.push(setTimeout(guestPollState, 900));
    });
  }

  function handleOutMsg(msg) {
    if (!msg || !msg.t) return;
    if (msg.t === 'welcome') {
      net.joining = false;
      if (msg.pid) net.myId = msg.pid;
    } else if (msg.t === 'word') {
      net.myWord = msg.word || '';
      if (net.screen === 'lobby') renderLobbyScreen();
    } else if (msg.t === 'choices') {
      net.myChoices = { topic: msg.topic, emoji: msg.emoji, options: msg.options || [], labels: msg.labels || [] };
      net.selected = '';
      if (net.screen === 'lobby') renderLobbyScreen();
    } else if (msg.t === 'wordAck') {
      myPendingClear('word');
      if (msg.ok) { net.myWord = msg.word || ''; UI.Sfx.tick(); }
      else { UI.toast(msg.error || '그 단어는 쓸 수 없어요.', 'err'); }
      if (net.screen === 'lobby') renderLobbyScreen();
    } else if (msg.t === 'error') {
      clearAllPending();
      UI.toast(msg.msg || '요청을 처리하지 못했어요.', 'err');
      if (net.screen === 'game') renderGameScreen();
    } else if (msg.t === 'kick') {
      var m = msg.msg || '방에서 나가게 되었어요.';
      leave(true);
      net.screen = 'entry'; net.invitedCode = '';
      renderEntry(m);
    }
  }

  /* ══════════════════════ 게임 진행 (방장 권위) ══════════════════════ */
  function hostStartGame() {
    var h = net.host; if (!h || h.core) return;
    if (h.players.length < 2) { UI.toast('참가자가 2명 이상 모여야 시작할 수 있어요.', 'err'); return; }
    var missing = h.players.filter(function (p) { return !p.word; });
    if (missing.length) { UI.toast('아직 비밀 단어를 등록하지 않은 참가자가 있어요: ' + missing.map(function (p) { return p.name; }).join(', '), 'err'); return; }
    var words = {};
    h.players.forEach(function (p) { words[p.id] = p.word; });
    var core = CORE.createMatch({
      players: h.players.map(function (p) { return { id: p.id, name: p.name, isAI: false }; }),
      laps: h.laps || 1, difficulty: 'normal', words: words
    });
    h.core = core;
    h.judgingBusy = false;
    clearAllPending();
    UI.Sfx.win();
    pushHostState();
    hostMetaPatch({ status: 'playing' });
  }

  function reqError(pid, msg) {
    if (net.mode === 'host' && pid === net.myId) { UI.toast(msg, 'err'); if (net.screen === 'game') renderGameScreen(); }
    else sendOut(pid, { t: 'error', msg: msg });
  }

  function hostOnHint(pid, rawText) {
    var h = net.host; if (!h || !h.core) return;
    var core = h.core;
    if (core.phase !== 'hint' || core.judging || core.awaitingStrong) return;
    var t = CORE.target(core);
    if (!t || t.id !== pid) { reqError(pid, '지금은 내가 출제자가 아니에요.'); return; }
    var text = String(rawText == null ? '' : rawText).replace(/\s+/g, '');
    if (!text) { reqError(pid, '힌트 단어를 입력해 주세요.'); return; }
    if (text.length > 12) { reqError(pid, '힌트는 12글자 이하로 입력해 주세요.'); return; }
    if (text === t.word) { reqError(pid, '정답 단어를 그대로 힌트로 쓸 수 없어요!'); return; }
    if (core.hints.some(function (x) { return x.text === text; })) { reqError(pid, '이번 라운드에서 이미 쓴 힌트예요. 다른 힌트를 주세요.'); return; }

    core.judging = { pid: pid, text: text };
    pushHostState();
    var prev = core.hints.map(function (x) { return { text: x.text, percent: x.percent }; });
    AI.judgeSmart(t.word, text, { previousHints: prev, round: core.round }).then(function (res) {
      if (!h.core || h.core !== core) return;
      core.judging = null;
      if (!res) res = AI.localJudge(t.word, text);
      var by = (t.isAI ? 'ai' : 'human');
      var judged = { percent: res.percent, reason: res.reason, evidence: res.evidence || [], relation: res.relation || '', source: res.source || 'local', by: by };
      var r = CORE.submitHint(core, pid, text, judged);
      if (!r.ok) { reqError(pid, r.error); pushHostState(); return; }
      pushHostState();
      if (core.awaitingStrong) hostRunAutoStrong(core);
    }).catch(function () {
      if (!h.core || h.core !== core) return;
      core.judging = null;
      var lj = AI.localJudge(t.word, text);
      var r = CORE.submitHint(core, pid, text, { percent: lj.percent, reason: lj.reason, evidence: lj.evidence, relation: lj.relation, source: 'local', by: 'human' });
      if (!r.ok) reqError(pid, r.error);
      pushHostState();
      if (core.awaitingStrong) hostRunAutoStrong(core);
    });
  }

  function hostRunAutoStrong(core) {
    var h = net.host; if (!h || h.core !== core || core.phase !== 'hint' || !core.awaitingStrong) return;
    var t = CORE.target(core);
    var used = core.hints.map(function (x) { return x.text; });
    AI.suggestStrongHintSmart(t.word, { used: used, roundInfo: '라운드 ' + core.round }).then(function (res) {
      if (!h.core || h.core !== core) return;
      if (!res || !res.hint) res = { hint: AI.shapeHint(t.word), percent: 97, source: 'shape', reason: '🤖 AI가 정답의 초성과 글자 수를 알려주는 필살기 힌트를 제공했어요!', evidence: [] };
      var r = CORE.appendStrongHint(core, res);
      if (!r.ok) CORE.appendStrongHint(core, { hint: AI.shapeHint(t.word), percent: 97, source: 'shape', reason: '🤖 AI 필살기 힌트!', evidence: [] });
      pushHostState();
    }).catch(function () {
      if (!h.core || h.core !== core) return;
      CORE.appendStrongHint(core, { hint: AI.shapeHint(t.word), percent: 97, source: 'shape', reason: '🤖 AI 필살기 힌트!', evidence: [] });
      pushHostState();
    });
  }

  function hostOnGuess(pid, rawText) {
    var h = net.host; if (!h || !h.core) return;
    var core = h.core;
    if (core.phase !== 'guess') return;
    var g = CORE.activeGuesser(core);
    if (!g || g.id !== pid) { reqError(pid, '지금은 내 차례가 아니에요.'); return; }
    var text = String(rawText == null ? '' : rawText).trim().replace(/\s+/g, '');
    if (!text) { reqError(pid, '정답을 입력해 주세요.'); return; }
    if (text.length > 20) { reqError(pid, '정답은 20글자 이하로 입력해 주세요.'); return; }
    var r = CORE.submitGuess(core, pid, text, AI.compareGuess);
    if (!r.ok) { reqError(pid, r.error); return; }
    pushHostState();
  }

  function hostOnNext(pid) {
    var h = net.host; if (!h || !h.core) return;
    var core = h.core;
    if (core.phase !== 'turnResult') return;
    var r = CORE.nextTurn(core);
    if (!r.ok) return;
    if (core.finished) {
      pushHostState();
      hostMetaPatch({ status: 'ended' });
    } else {
      pushHostState();
    }
  }

  function hostOnReplay() {
    var h = net.host; if (!h) return;
    h.core = null;
    h.judgingBusy = false;
    h.players = h.players.map(function (p, i) {
      return { id: p.id, name: p.name, seat: i, seatLetter: LETTERS[i], word: '', choices: null, connected: p.connected !== false, lastSeen: p.lastSeen || Date.now() };
    });
    net.myWord = ''; net.selected = '';
    clearAllPending();
    net.pending = { hint: false, guess: false, word: false, next: false };
    pushHostState();
    // 새 판: 모두에게 서로 무관한 랜덤 단어 5개를 다시 배정
    h.players.forEach(function (p) { assignChoices(p); });
    if (net.active && net.mode === 'host' && net.state && net.state.phase === 'lobby') renderLobbyScreen();
    hostMetaPatch({ status: 'room' });
    UI.Sfx.click();
  }

  /* ══════════════════════ 상태 반영 & 화면 렌더 ══════════════════════ */
  function applyState(st, fromHost, prevArg) {
    if (!net.active && !fromHost) return;
    var prev = prevArg || (net.state && net.state !== st ? net.state : null);
    net.state = st;
    net.lastRev = st.rev;

    // 게스트: 내 참가 확인 → joining 해제
    if (net.mode === 'guest' && net.joining && st.players && st.players.some(function (p) { return p.id === net.myId; })) {
      net.joining = false;
    }

    // 게스트: pending 해제 판단 (이전 상태와 비교)
    if (net.mode === 'guest') {
      var prevHints = prev ? (prev.hints || []).length : 0;
      if (net.pending.hint && (st.judging || (st.hints || []).length > prevHints || st.phase !== 'hint')) myPendingClear('hint');
      if (net.pending.guess && (((st.guesses || []).length > prevGuesses) || st.phase !== 'guess')) myPendingClear('guess');
      if (net.pending.next && (st.phase !== 'turnResult' || !st.result)) myPendingClear('next');
      if (net.pending.word && (st.phase !== 'lobby' || mySubmittedWord(st))) myPendingClear('word');
    }
    function mySubmittedWord(s2) {
      var found = false;
      (s2.players || []).forEach(function (p) { if (p.id === net.myId && p.hasWord) found = true; });
      return found;
    }

    // 로비로 돌아온 경우(한 판 더) 내 단어·선택 초기화
    var myPub = null;
    (st.players || []).forEach(function (p) { if (p.id === net.myId) myPub = p; });
    if (st.phase === 'lobby') {
      if (prev && prev.phase !== 'lobby') { net.selected = ''; net.myWord = ''; }
      if (myPub && !myPub.hasWord) net.myWord = '';
    }

    if (st.phase === 'lobby') {
      net.screen = 'lobby';
      clearAllPending();
      renderLobbyScreen();
    } else if (st.phase === 'finished') {
      net.screen = 'final';
      renderFinalScreen();
    } else {
      if (net.screen !== 'game') { clearAllPending(); }
      net.screen = 'game';
      renderGameScreen();
    }
  }

  function buildView() {
    var st = net.state;
    var isHost = net.mode === 'host';
    var myWord = '';
    if (isHost && net.host && net.host.core) myWord = CORE.myWord(net.host.core, net.myId);
    else if (!isHost) myWord = net.myWord || '';
    return {
      mode: 'online',
      matchId: 'on-' + net.code + '-' + (st.matchId || st.createdAt || 0),
      you: { id: net.myId, name: net.myName, isHost: isHost },
      myWord: myWord,
      state: st,
      online: { code: net.code },
      pending: { hint: net.pending.hint, guess: net.pending.guess, next: net.pending.next },
      geminiOn: !!st.geminiOn
    };
  }

  function gameHandlers() {
    var isHost = net.mode === 'host';
    return {
      onHint: function (text) {
        if (isHost) { hostOnHint(net.myId, text); }
        else {
          if (net.pending.hint) return;
          setPending('hint', 9000);
          FB.pushIn(net.code, net.myId, nowKey(), { t: 'hint', text: text }).catch(function () { myPendingClear('hint'); UI.toast('요청을 보내지 못했어요.', 'err'); });
          renderGameScreen();
        }
      },
      onGuess: function (text) {
        if (isHost) { hostOnGuess(net.myId, text); }
        else {
          if (net.pending.guess) return;
          setPending('guess', 6000);
          FB.pushIn(net.code, net.myId, nowKey(), { t: 'guess', text: text }).catch(function () { myPendingClear('guess'); UI.toast('요청을 보내지 못했어요.', 'err'); });
          renderGameScreen();
        }
      },
      onNext: function () {
        if (isHost) hostOnNext(net.myId);
        else {
          if (net.pending.next) return;
          setPending('next', 5000);
          FB.pushIn(net.code, net.myId, nowKey(), { t: 'next' }).catch(function () { myPendingClear('next'); });
        }
      },
      onQuit: function () { confirmLeaveRoom(); }
    };
  }

  function renderGameScreen() {
    if (!net.state) return;
    var s = screenEl();
    if (!s) return;
    UI.renderGame(s, buildView(), gameHandlers());
  }

  function renderFinalScreen() {
    var s = screenEl();
    if (!s || !net.state) return;
    var isHost = net.mode === 'host';
    UI.renderFinal(s, buildView(), {
      onReplay: function () {
        if (isHost) hostOnReplay();
        else UI.toast('방장이 “한 판 더”를 누르면 새 게임이 시작돼요.');
      },
      onHome: function () { confirmLeaveRoom(); }
    });
  }

  /* ══════════════════════ 로비 화면 ══════════════════════ */
  function preserveFocus(s, render) {
    var active = document.activeElement;
    var keep = null;
    if (active && s.contains(active) && active.id) {
      keep = { id: active.id, value: active.value };
      try { keep.s = active.selectionStart; keep.e = active.selectionEnd; } catch (e) {}
    }
    render();
    if (keep) {
      var el = document.getElementById(keep.id);
      if (el && s.contains(el)) {
        if ('value' in el) el.value = keep.value;
        try { el.focus({ preventScroll: true }); if (keep.s != null) el.setSelectionRange(keep.s, keep.e); } catch (e) {}
      }
    }
  }

  function renderLobbyScreen() {
    var st = net.state; if (!st) return;
    var s = screenEl(); if (!s) return;
    var isHost = net.mode === 'host';
    var players = st.players || [];
    var me = null; players.forEach(function (p) { if (p.id === net.myId) me = p; });
    var myWord = isHost ? (net.host && net.host.players.find(function (p) { return p.id === net.myId; }) || {}).word || '' : net.myWord || '';
    if (isHost && net.host) {
      // 호스트 화면의 내 단어는 방장 메모리에서
      var hp = net.host.players.find(function (p) { return p.id === net.myId; });
      myWord = hp ? hp.word : '';
    }
    var link = location.origin + location.pathname + '?room=' + net.code;
    var allReady = players.length >= 2 && players.every(function (p) { return p.hasWord; });
    var slots = '';
    for (var i = 0; i < MAX_PLAYERS; i++) {
      var p = players[i];
      if (p) {
        var tags = '';
        if (p.id === st.hostId) tags += '<span class="tag host">👑 방장</span>';
        if (p.id === net.myId) tags += '<span class="tag">나</span>';
        tags += p.hasWord ? '<span class="tag ok">✓ 단어 등록</span>' : '<span class="tag wait">단어 대기</span>';
        if (!isHost && !p.connected) tags += '<span class="tag no">연결 끊김</span>';
        slots += `<div class="lobby-item ${p.hasWord ? 'ready' : ''}">
          <span class="seat-letter">${p.seatLetter}</span>
          <span class="li-name">${esc(p.name)}</span>
          <span class="li-tags">${tags}</span>
        </div>`;
      } else {
        slots += `<div class="lobby-item" style="opacity:.45;border-style:dashed"><span class="seat-letter">${LETTERS[i]}</span><span class="li-name muted">친구를 기다리는 중…</span><span class="li-tags"><span class="tag wait">빈 자리</span></span></div>`;
      }
    }
    var myChoices = null;
    if (isHost && net.host) {
      var hp0 = net.host.players.find(function (p) { return p.id === net.myId; });
      myChoices = hp0 ? hp0.choices : null;
    } else {
      myChoices = net.myChoices;
    }
    var wordBox;
    if (myWord) {
      wordBox = `<div class="big-word-ok">🔒 내 비밀 단어: <b>${esc(myWord)}</b> <span class="muted" style="font-weight:600;font-size:12.5px">— 나만 볼 수 있어요</span>
          <button class="link-btn" id="lobbyReroll" type="button" style="margin-left:auto">🎲 다른 단어 5개 뽑기</button></div>`;
    } else {
      var dis = net.pending.word;
      wordBox = `${UI.choicesHTML(myChoices, net.selected, { disabled: dis })}
        <div class="field-msg ${net.selected ? 'ok' : ''}" id="lobbyWordMsg">${net.selected ? '✅ “' + esc(net.selected) + '” 선택됨 — ‘이 단어로 확정’을 눌러 주세요.' : (myChoices ? '서로 무관한 단어 5개 중 하나를 클릭해 선택하세요. 맘에 안 들면 🎲 다시 뽑기!' : '방장이 랜덤 단어 5개를 뽑고 있어요…')}</div>
        <div class="field-row" style="margin-top:10px">
          <button class="btn btn-soft" id="lobbyReroll" type="button">🎲 다시 뽑기</button>
          <button class="btn" id="lobbyConfirm" type="button" ${(net.selected && !dis) ? '' : 'disabled'}>${dis ? '확인 중…' : (net.selected ? '“' + esc(net.selected) + '”로 확정' : '단어를 먼저 선택해 주세요')}</button>
        </div>`;
    }
    var hostBox = isHost ? `
      <div class="form-block">
        <div class="form-label">바퀴 수 <small>전원이 출제자 한 번씩 = 1바퀴</small></div>
        <div class="seg warm" id="olSegL">${[1, 2, 3].map(function (l) { return `<button type="button" data-l="${l}" class="${(st.laps || 1) === l ? 'on' : ''}">${l}바퀴</button>`; }).join('')}</div>
      </div>
      <div class="form-block">${UI.geminiDetailsHTML('ol')}</div>
      <button class="btn btn-lg btn-block ${allReady ? 'btn-hot' : ''}" id="lobbyStart" type="button" ${allReady ? '' : 'disabled'}>🚀 게임 시작 (${players.length}명)</button>
      <p class="action-note" id="lobbyStartNote">${allReady ? '모두 준비 완료! 시작하면 참가자 순서대로 한 명씩 출제자 턴이 시작돼요. (최대 8인)' : players.length < 2 ? '참가자가 2명 이상 모여야 시작할 수 있어요. 코드를 공유해 보세요!' : '아직 단어를 등록하지 않은 참가자가 있어요. 모두 등록하면 시작할 수 있어요.'}</p>
    ` : `
      <div class="note-box">⏳ 방장이 게임을 시작하길 기다리는 중…<br>내 비밀 단어를 등록해 두면 준비 완료! (${(st.laps || 1)}바퀴 · 최대 ${MAX_PLAYERS}명)</div>
    `;

    preserveFocus(s, function () {
      s.innerHTML = `<div class="setup-wrap" style="max-width:980px;margin:0 auto">
        <button class="back-link" id="lobbyBack" type="button">← 나가기</button>
        <div class="panel">
          <div class="panel-head">
            <h2>🌐 온라인 친구 방 ${UI.geminiBadgeHTML()}</h2>
            <p>아래 6자리 코드나 초대 링크를 친구에게 보내면 바로 이 방으로 들어올 수 있어요. ${isHost ? '방장인 내가 판정과 진행을 맡아요.' : '방장이 판정과 진행을 맡아요.'}</p>
          </div>
          <div class="code-display">
            <div><div class="label">ROOM CODE · 6자리</div><div class="code" id="lobbyCode">${esc(net.code)}</div></div>
            <div class="invite-row">
              <button class="btn btn-sm" id="copyCodeBtn" type="button">📋 코드 복사</button>
              <button class="btn btn-soft btn-sm" id="copyLinkBtn" type="button">🔗 초대 링크 복사</button>
              <div class="invite-link" id="inviteLinkText">${esc(link)}</div>
            </div>
          </div>
          <div class="lobby-grid" style="margin-top:18px">
            <div>
              <div class="form-label">참가자 <small>${players.length} / ${MAX_PLAYERS}명 · 좌석 순서대로 출제자</small></div>
              <div class="lobby-list">${slots}</div>
              <div class="form-block" style="margin-top:18px">
                <div class="form-label">내 비밀 단어 — 🎲 랜덤 단어 5개 중 택1 <small>2글자 이상 한글 · 1글자 금지</small></div>
                ${wordBox}
              </div>
              ${isHost ? hostBox : '<div style="margin-top:16px"><button class="btn btn-soft btn-block" id="lobbyLeave2" type="button">🚪 방 나가기</button></div>'}
            </div>
            <div>
              <div class="side-card">
                <h4>📌 방 규칙</h4>
                <p class="side-tip" style="margin-top:0">· 2~8명 · 각자 <b>서로 무관한 랜덤 단어 5개 중 1개</b> 선택<br>· 힌트 <b>95% 이상</b>이면 즉시 맞히기!<br>· 라운드당 힌트 <b>최대 6개</b> · 6개 모두 95% 미만이면 <b>AI가 95%+ 힌트 자동 제공</b><br>· 출제자는 참가자 순서대로 한 명씩!<br>· 맞히기 <b>순서대로 1인 1회</b> · 먼저 맞히면 <b>+100점</b> & 다음 참가자 턴<br>· 아무도 못 맞히면 출제자 <b>+100점</b> · 최대 <b>3라운드</b><br>· 전원 ${st.laps || 1}바퀴 후 최종 순위 발표!</p>
              </div>
              ${isHost ? '<div class="side-card" style="margin-top:12px"><h4>👑 방장 팁</h4><p class="side-tip" style="margin-top:0">· 비밀 단어는 <b>/state에 마스킹(○○)</b>으로만 공개되고, 각 참가자 본인에게만 보여요.<br>· 방을 닫고 나가면 방 코드가 사라져요.</p></div>' : ''}
            </div>
          </div>
        </div>
      </div>`;
    });

    // bind
    s.querySelector('#lobbyBack').addEventListener('click', function () { confirmLeaveRoom(); });
    var leave2 = s.querySelector('#lobbyLeave2');
    if (leave2) leave2.addEventListener('click', function () { confirmLeaveRoom(); });
    function copyText(text, label) {
      var done = function () { UI.toast(label + ' 복사했어요!', 'ok'); UI.Sfx.tick(); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(function () { fallbackCopy(text, done); });
      } else fallbackCopy(text, done);
    }
    function fallbackCopy(text, done) {
      try {
        var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); done();
      } catch (e) { UI.toast('복사하지 못했어요. 코드를 직접 입력해 주세요.', 'err'); }
    }
    s.querySelector('#copyCodeBtn').addEventListener('click', function () { copyText(net.code, '방 코드'); });
    s.querySelector('#copyLinkBtn').addEventListener('click', function () { copyText(link, '초대 링크'); });

    var wordForm = s.querySelector('#lobbyWordForm');
    var wordInput = s.querySelector('#lobbyWordInput');
    var wordMsg = s.querySelector('#lobbyWordMsg');
    if (wordInput) {
      wordInput.addEventListener('input', function () {
        var v = wordInput.value;
        if (!v.trim()) { wordMsg.className = 'field-msg'; wordMsg.textContent = '예: 연줄, 사과, 고양이 — 2글자 이상 한글이어야 해요.'; wordInput.classList.remove('err'); return; }
        var r = AI.validateSecretWord(v);
        if (r.ok) { wordMsg.className = 'field-msg ok'; wordMsg.textContent = '✅ “' + r.word + '” (' + r.word.length + '글자) — 등록 버튼을 눌러 주세요.'; wordInput.classList.remove('err'); }
        else { wordMsg.className = 'field-msg err'; wordMsg.textContent = '❌ ' + r.error; wordInput.classList.add('err'); }
      });
      wordInput.addEventListener('focus', function () { try { wordInput.select(); } catch (e) {} });
    }
    if (wordForm) wordForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var raw = wordInput.value;
      var res = AI.validateSecretWord(raw);
      if (!res.ok) {
        wordMsg.className = 'field-msg err'; wordMsg.textContent = '❌ ' + res.error;
        wordInput.classList.add('err'); wordInput.classList.add('shake'); setTimeout(function () { wordInput.classList.remove('shake'); }, 350);
        wordInput.focus(); return;
      }
      if (isHost) hostOnSetWord(net.myId, res.word);
      else {
        if (net.pending.word) return;
        setPending('word', 6000);
        FB.pushIn(net.code, net.myId, nowKey(), { t: 'setWord', word: res.word }).catch(function () { myPendingClear('word'); UI.toast('요청을 보내지 못했어요.', 'err'); });
        renderLobbyScreen();
      }
    });
    var editWord = s.querySelector('#lobbyEditWord');
    if (editWord) editWord.addEventListener('click', function () {
      // 단어 지우고 다시 입력
      if (isHost && net.host) {
        var hp = net.host.players.find(function (p) { return p.id === net.myId; });
        if (hp) hp.word = '';
        net.myWord = '';
        pushHostState(); hostMetaPatch();
      } else {
        net.myWord = '';
        // 새 단어를 제출하면 host가 덮어쓴다
        renderLobbyScreen();
      }
    });

    // 랜덤 단어 5개 선택 UI (본인 검증은 방장이 다시 한번 확인)
    s.querySelectorAll('.word-option').forEach(function (b) {
      b.addEventListener('click', function () {
        if (net.pending.word) return;
        net.selected = b.getAttribute('data-word') || '';
        UI.Sfx.select();
        renderLobbyScreen();
      });
    });
    var lobbyConfirm = s.querySelector('#lobbyConfirm');
    if (lobbyConfirm) lobbyConfirm.addEventListener('click', function () {
      if (!net.selected) { UI.toast('단어 5개 중 하나를 먼저 선택해 주세요.', 'err'); return; }
      var word = net.selected;
      if (isHost) hostOnSetWord(net.myId, word);
      else {
        if (net.pending.word) return;
        setPending('word', 6000);
        FB.pushIn(net.code, net.myId, nowKey(), { t: 'setWord', word: word }).catch(function () { myPendingClear('word'); UI.toast('요청을 보내지 못했어요.', 'err'); });
        renderLobbyScreen();
      }
    });
    s.querySelectorAll('#lobbyReroll').forEach(function (rb) {
      rb.addEventListener('click', function () {
        net.selected = '';
        UI.Sfx.click();
        if (isHost && net.host) {
          hostOnReroll(net.myId);
        } else {
          if (net.myWord) { net.myWord = ''; renderLobbyScreen(); }
          FB.pushIn(net.code, net.myId, nowKey(), { t: 'reroll' }).catch(function () { UI.toast('요청을 보내지 못했어요.', 'err'); });
        }
      });
    });

    if (isHost) {
      var segL = s.querySelector('#olSegL');
      if (segL) segL.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-l]'); if (!b) return;
        if (!net.host) return;
        net.host.laps = Number(b.getAttribute('data-l'));
        UI.Sfx.click();
        pushHostState(); hostMetaPatch();
      });
      UI.bindGemini(s, 'ol', function () { if (net.active && net.mode === 'host' && net.state && net.state.phase === 'lobby') { pushHostState(); } });
      var startBtn = s.querySelector('#lobbyStart');
      if (startBtn) startBtn.addEventListener('click', function () { UI.Sfx.click(); hostStartGame(); });
    }
  }

  /* ══════════════════════ 나가기 / 정리 ══════════════════════ */
  function confirmLeaveRoom() {
    var isHost = net.mode === 'host';
    UI.confirmModal('방을 나갈까요?', isHost ? '방장이 나가면 방이 닫히고 친구들도 나가게 돼요.' : '방에서 나가면 로비에서 사라져요.', '나가기', function () { leaveToHome(); }, true);
  }
  function leaveToHome() {
    var wasHost = net.mode === 'host', code = net.code, myId = net.myId;
    if (net.active && net.mode === 'guest') {
      try { FB.pushIn(code, myId, nowKey(), { t: 'leave' }); } catch (e) {}
    }
    leave(true);
    if (window.WHApp) window.WHApp.goHome(); else { net.screen = 'entry'; renderEntry(); }
  }

  /* silent=true 이면 렌더/토스트 없이 정리만 */
  function leave(silent) {
    var wasActive = net.active, mode = net.mode, code = net.code, myId = net.myId;
    clearTimers();
    clearAllPending();
    if (wasActive && code) {
      try {
        if (mode === 'host') FB.deleteRoomKeepalive(code);
        else {
          FB.del(FB.roomPath(code) + '/relay/in/' + myId).catch(function () {});
          FB.del(FB.roomPath(code) + '/relay/out/' + myId).catch(function () {});
          FB.del(FB.roomPath(code) + '/seen/' + myId).catch(function () {});
        }
      } catch (e) {}
    }
    net.active = false; net.mode = null; net.code = ''; net.myId = ''; net.host = null; net.state = null; net.lastRev = -1;
    net.screen = 'entry'; net.myWord = ''; net.myChoices = null; net.selected = ''; net.joining = false; net.geo = net.geo; // 위치는 세션 동안 유지
    if (location.search) { try { history.replaceState(null, '', location.pathname); } catch (e) {} }
  }

  /* 브라우저 탭을 닫으면 방장은 방 삭제 */
  window.addEventListener('pagehide', function () {
    if (net.active && net.mode === 'host' && net.code) {
      try { FB.deleteRoomKeepalive(net.code); } catch (e) {}
    }
  });
  window.addEventListener('beforeunload', function () {
    if (net.active && net.mode === 'host' && net.code) {
      try { FB.deleteRoomKeepalive(net.code); } catch (e) {}
    }
  });

  window.WHOnline = {
    openEntry: openEntry,
    leave: leave,
    isActive: function () { return !!net.active; },
    getInfo: function () {
      return {
        active: net.active, mode: net.mode, screen: net.screen, code: net.code, myId: net.myId, myName: net.myName,
        state: net.state, myWord: net.myWord, players: net.state ? net.state.players : null
      };
    }
  };
})();
