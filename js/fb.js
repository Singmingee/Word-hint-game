/* Firebase Realtime Database 연동 (REST) — 95% 연관단어 전용
   · /wordhintRooms/{code}/meta   — 방 목록·주변 5km 검색용 공개 정보
   · /wordhintRooms/{code}/state  — 방장이 쓰는 공개 게임 상태(비밀 단어는 마스킹!)
   · /wordhintRooms/{code}/relay/in/{pid}  — 참가자 → 방장 행동
   · /wordhintRooms/{code}/relay/out/{pid} — 방장 → 참가자 개인 메시지(내 비밀 단어 등)
   · /wordhintRooms/{code}/seen/{pid}      — 참가자 하트비트
   기존 card-game / gacha-game 데이터는 절대 건드리지 않습니다.        */
(function () {
  'use strict';
  var BASE = 'https://card-game-e5dc6-default-rtdb.firebaseio.com';
  var ROOT = '/wordhintRooms';
  var TTL = 60000;       // 60초 이상 갱신 없는 방은 목록에서 제외
  var MAX_RANGE = 5000;  // 반경 5km

  function url(path) {
    var q = path.indexOf('?');
    if (q >= 0) return BASE + path.slice(0, q) + '.json?' + path.slice(q + 1);
    return BASE + path + '.json';
  }
  function req(path, opts) {
    opts = opts || {};
    opts.cache = 'no-store';
    return fetch(url(path), opts).then(function (r) {
      if (!r.ok) throw new Error('firebase ' + r.status);
      return r.text().then(function (t) { return t ? JSON.parse(t) : null; });
    });
  }
  function get(path) { return req(path, { method: 'GET' }); }
  function put(path, val) {
    return req(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(val) });
  }
  function patch(path, val) {
    return req(path, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(val) });
  }
  function del(path) { return req(path, { method: 'DELETE' }); }
  function delKeepalive(path) {
    try { return fetch(url(path), { method: 'DELETE', keepalive: true }).catch(function () {}); }
    catch (e) { return Promise.resolve(); }
  }

  function roomPath(code) { return ROOT + '/' + code; }

  /* ── 방 ── */
  function getMeta(code) { return get(roomPath(code) + '/meta'); }
  function putMeta(code, meta) { return put(roomPath(code) + '/meta', meta); }
  function patchMeta(code, extra) { return patch(roomPath(code) + '/meta', extra); }
  function getState(code) { return get(roomPath(code) + '/state'); }
  function putState(code, state) { return put(roomPath(code) + '/state', state); }
  function deleteRoom(code) { return del(roomPath(code)); }
  function deleteRoomKeepalive(code) { return delKeepalive(roomPath(code)); }

  /* ── 릴레이 ── */
  function pushIn(code, pid, key, msg) { return put(roomPath(code) + '/relay/in/' + pid + '/' + key, msg); }
  function getIn(code) { return get(roomPath(code) + '/relay/in'); }
  function clearIn(code, pid, key) { return del(roomPath(code) + '/relay/in/' + pid + '/' + key); }
  function pushOut(code, pid, key, msg) { return put(roomPath(code) + '/relay/out/' + pid + '/' + key, msg); }
  function getOut(code, pid) { return get(roomPath(code) + '/relay/out/' + pid); }
  function clearOut(code, pid, key) { return del(roomPath(code) + '/relay/out/' + pid + '/' + key); }
  function beatSeen(code, pid, ts) { return put(roomPath(code) + '/seen/' + pid, ts); }
  function getSeen(code) { return get(roomPath(code) + '/seen'); }

  function distance(lat1, lng1, lat2, lng2) {
    var R = 6371000;
    var toRad = function (d) { return d * Math.PI / 180; };
    var dLat = toRad(lat2 - lat1), dLng = toRad(lng2 - lng1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  function fmtDist(m) {
    if (m == null) return '';
    if (m < 1000) return Math.round(m / 10) * 10 + 'm';
    return (m / 1000).toFixed(1) + 'km';
  }

  /* 주변 5km 열린 방 목록: shallow 로 방 코드만 얻고 meta 만 읽는다 */
  function nearby(lat, lng) {
    return get(ROOT + '?shallow=true').then(function (keys) {
      if (!keys || typeof keys !== 'object') return [];
      var codes = Object.keys(keys).filter(function (k) { return k !== '_probe'; });
      return Promise.all(codes.map(function (code) {
        return getMeta(code).then(function (m) { return m ? { code: code, meta: m } : null; }).catch(function () { return null; });
      }));
    }).then(function (list) {
      var now = Date.now();
      var out = [];
      (list || []).forEach(function (it) {
        if (!it || !it.meta) return;
        var m = it.meta;
        if (m.status !== 'room') return;
        if (!m.updatedAt || now - m.updatedAt > TTL) return;
        var d = null;
        if (lat != null && lng != null && m.lat != null && m.lng != null) {
          d = distance(lat, lng, m.lat, m.lng);
          if (d > MAX_RANGE) return;
        } else if (lat != null && lng != null) {
          // 좌표가 없는 방은 주변 목록에 표시하지 않음(코드 입장만)
          return;
        }
        out.push({
          code: it.code,
          hostName: m.hostName || '방장',
          playerCount: m.playerCount || 1,
          maxPlayers: m.maxPlayers || 6,
          laps: m.laps || 1,
          dist: d,
          updatedAt: m.updatedAt
        });
      });
      out.sort(function (a, b) {
        if (a.dist == null && b.dist == null) return b.updatedAt - a.updatedAt;
        if (a.dist == null) return 1;
        if (b.dist == null) return -1;
        return a.dist - b.dist;
      });
      return out;
    });
  }

  window.WHFB = {
    BASE: BASE, ROOT: ROOT, TTL: TTL, MAX_RANGE: MAX_RANGE,
    get: get, put: put, patch: patch, del: del,
    roomPath: roomPath,
    getMeta: getMeta, putMeta: putMeta, patchMeta: patchMeta,
    getState: getState, putState: putState,
    deleteRoom: deleteRoom, deleteRoomKeepalive: deleteRoomKeepalive,
    pushIn: pushIn, getIn: getIn, clearIn: clearIn,
    pushOut: pushOut, getOut: getOut, clearOut: clearOut,
    beatSeen: beatSeen, getSeen: getSeen,
    nearby: nearby, distance: distance, fmtDist: fmtDist
  };
})();
