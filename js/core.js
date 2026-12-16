/* ═══════════════════════════════════════════════════════════════════
   95% 연관단어 — 게임 규칙 상태 머신 (js/core.js)
   ───────────────────────────────────────────────────────────────────
   AI 대결과 온라인 방이 같은 규칙 엔진을 공유합니다.
   · 참가자 2~8인, 각자 2글자 이상 한글 비밀 단어 1개
   · 출제자 순서 참가자 순서대로 한 명씩 (좌석 A~H) / 라운드당 힌트 최대 6개 / 95% 이상이면 맞히기 전환
   · 6개 모두 95% 미만이면 AI가 95%+ 힌트 1개 자동 제공
   · 맞히기: 나머지 참가자 1인 1회, 맞히면 +100점 & 다음 사람 턴
   · 아무도 못 맞히면 출제자 +100점, 같은 단어로 최대 3라운드
   · 3라운드까지 못 맞히면 정답 공개 후 다음 사람 턴
   · 전원 1바퀴(설정한 바퀴 수) 후 우승자·순위표 발표
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var SEAT_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  var POINTS = 100;
  var MAX_HINTS = 6;
  var MAX_ROUNDS = 3;
  var MIN_PLAYERS = 2;
  var MAX_PLAYERS = 8;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ''); }

  /* ── 게임 생성 (비밀 단어는 이미 등록된 상태) ── */
  function createMatch(opts) {
    var playersIn = opts.players || [];
    if (playersIn.length < MIN_PLAYERS || playersIn.length > MAX_PLAYERS) {
      throw new Error('참가자는 2~8명이어야 합니다.');
    }
    var words = opts.words || {};
    var players = playersIn.map(function (p, i) {
      return {
        id: p.id,
        name: p.name,
        isAI: !!p.isAI,
        seat: i,
        seatLetter: SEAT_LETTERS[i],
        score: 0,
        hits: 0,          // 정답을 맞힌 횟수
        setterWins: 0,    // 출제자로서 점수를 얻은 횟수
        word: String(words[p.id] || '')
      };
    });
    var st = {
      createdAt: opts.createdAt || Date.now(),
      laps: Math.max(1, Math.min(3, Number(opts.laps) || 1)),
      difficulty: opts.difficulty || 'normal',
      players: players,
      lap: 0,
      targetIdx: 0,
      round: 1,
      phase: 'hint',        // hint | guess | turnResult | finished
      hints: [],
      guessQueue: [],       // 맞히기 순서(출제자 제외, 다음 사람부터 한 바퀴)
      guessTurn: 0,         // 현재 guessQueue 인덱스
      guesses: [],          // [{pid,name,seatLetter,text,correct}]
      result: null,
      reveal: null,         // {pid, word} — 턴 종료/공개 시에만
      judging: null,        // {pid, text} — AI 판정 중 표시용
      awaitingStrong: false,
      finished: false,
      ranking: null
    };
    return st;
  }

  function target(st) { return st.players[st.targetIdx]; }
  function playerById(st, pid) {
    for (var i = 0; i < st.players.length; i++) if (st.players[i].id === pid) return st.players[i];
    return null;
  }
  function playerIndex(st, pid) {
    for (var i = 0; i < st.players.length; i++) if (st.players[i].id === pid) return i;
    return -1;
  }
  function hintCount(st) { return st.hints.length; }

  /* 다음 추측 순서: 출제자 다음 사람부터 한 바퀴 (출제자 제외) */
  function makeGuessQueue(st) {
    var n = st.players.length, q = [];
    for (var k = 1; k < n; k++) q.push(st.players[(st.targetIdx + k) % n].id);
    return q;
  }
  function activeGuesser(st) {
    if (st.phase !== 'guess') return null;
    var pid = st.guessQueue[st.guessTurn];
    return pid ? playerById(st, pid) : null;
  }

  /* ── 힌트 제출 ───────────────────────────────────────────────
     judged: {percent, reason, evidence[], relation, source}       */
  function submitHint(st, pid, textIn, judged) {
    if (st.phase !== 'hint') return { ok: false, error: '지금은 힌트 단계가 아니에요.' };
    var t = target(st);
    if (!t || t.id !== pid) return { ok: false, error: '지금은 내가 출제자가 아니에요.' };
    if (st.awaitingStrong) return { ok: false, error: 'AI 힌트를 준비하고 있어요.' };
    var text = clean(textIn);
    if (!text) return { ok: false, error: '힌트 단어를 입력해 주세요.' };
    if (text.length < 1) return { ok: false, error: '힌트 단어를 입력해 주세요.' };
    if (text.length > 12) return { ok: false, error: '힌트는 12글자 이하로 입력해 주세요.' };
    if (text === clean(t.word)) return { ok: false, error: '정답 단어를 그대로 힌트로 쓸 수 없어요!' };
    for (var i = 0; i < st.hints.length; i++) {
      if (clean(st.hints[i].text) === text) return { ok: false, error: '이번 라운드에서 이미 쓴 힌트예요. 다른 힌트를 주세요.' };
    }
    if (st.hints.length >= MAX_HINTS) return { ok: false, error: '이미 힌트 6개를 다 썼어요.' };
    if (!judged || typeof judged.percent !== 'number') return { ok: false, error: '판정 결과가 없어요.' };

    var pct = Math.max(0, Math.min(100, Math.round(judged.percent)));
    var hint = {
      text: text,
      percent: pct,
      by: judged.by || 'human',
      reason: judged.reason || '',
      evidence: Array.isArray(judged.evidence) ? judged.evidence.slice(0, 4) : [],
      relation: judged.relation || '',
      source: judged.source || 'local'
    };
    st.hints.push(hint);
    st.judging = null;

    if (pct >= 95) {
      enterGuessPhase(st);
      return { ok: true, event: 'hit95', hint: hint };
    }
    if (st.hints.length >= MAX_HINTS) {
      st.awaitingStrong = true;
      return { ok: true, event: 'needStrongHint', hint: hint };
    }
    return { ok: true, event: 'continue', hint: hint };
  }

  /* AI 필살기 힌트(95%+) 추가 → 맞히기 단계 전환 */
  function appendStrongHint(st, judged) {
    if (st.phase !== 'hint') return { ok: false, error: '힌트 단계가 아니에요.' };
    if (!st.awaitingStrong) return { ok: false, error: '아직 자동 힌트가 필요하지 않아요.' };
    var pct = Math.max(95, Math.min(99, Math.round(Number(judged && judged.percent) || 95)));
    var hint = {
      text: clean(judged.hint || judged.text || ''),
      percent: pct,
      by: 'auto',
      reason: judged.reason || 'AI가 95% 이상의 핵심 힌트를 자동 제공했어요.',
      evidence: Array.isArray(judged.evidence) ? judged.evidence.slice(0, 4) : [],
      relation: 'auto',
      source: judged.source || 'dict'
    };
    if (!hint.text) return { ok: false, error: 'AI 힌트 생성에 실패했어요.' };
    st.hints.push(hint);
    st.awaitingStrong = false;
    st.judging = null;
    enterGuessPhase(st);
    return { ok: true, event: 'autoHint', hint: hint };
  }

  function enterGuessPhase(st) {
    st.guessQueue = makeGuessQueue(st);
    st.guessTurn = 0;
    st.guesses = [];
    st.phase = 'guess';
  }

  /* ── 정답 추측 (순서대로 1인 1회) ─────────────────────────────
     먼저 맞힌 사람이 나오면 즉시 그 사람 득점 → 다음 출제자 턴.
     compareFn(guess, answer) -> boolean */
  function submitGuess(st, pid, textIn, compareFn) {
    if (st.phase !== 'guess') return { ok: false, error: '지금은 맞히기 단계가 아니에요.' };
    var g = activeGuesser(st);
    if (!g || g.id !== pid) return { ok: false, error: '지금은 내 차례가 아니에요.' };
    var text = clean(textIn);
    if (!text) return { ok: false, error: '정답을 입력해 주세요.' };
    if (text.length > 20) return { ok: false, error: '정답은 20글자 이하로 입력해 주세요.' };
    var t = target(st);
    var correct = compareFn ? !!compareFn(text, t.word) : (text === clean(t.word));
    st.guesses.push({ pid: g.id, name: g.name, seatLetter: g.seatLetter, text: text, correct: correct });

    if (correct) {
      g.score += POINTS;
      g.hits += 1;
      st.result = {
        type: 'guessed',
        targetId: t.id, targetName: t.name, targetSeat: t.seatLetter,
        guesserId: g.id, guesserName: g.name, guesserSeat: g.seatLetter,
        winnerIds: [g.id], winnerNames: [g.name], winnerSeats: [g.seatLetter],
        word: t.word, points: POINTS, round: st.round,
        guesses: st.guesses.map(function (x) { return { pid: x.pid, name: x.name, seatLetter: x.seatLetter, text: x.text, correct: x.correct }; })
      };
      st.reveal = { pid: t.id, word: t.word };
      st.phase = 'turnResult';
      st.guessTurn += 1;
      return { ok: true, correct: true, result: st.result };
    }

    st.guessTurn += 1;
    if (st.guessTurn < st.guessQueue.length) {
      return { ok: true, correct: false, nextGuesserId: st.guessQueue[st.guessTurn], done: false };
    }
    // 아무도 못 맞힘 → 출제자 +100점
    t.score += POINTS;
    t.setterWins += 1;
    var finalRound = st.round >= MAX_ROUNDS;
    st.result = {
      type: finalRound ? 'revealed' : 'failed',
      targetId: t.id, targetName: t.name, targetSeat: t.seatLetter,
      word: t.word, points: POINTS, round: st.round,
      finalRound: finalRound,
      guesses: st.guesses.map(function (x) { return { pid: x.pid, name: x.name, seatLetter: x.seatLetter, text: x.text, correct: x.correct }; })
    };
    st.reveal = { pid: t.id, word: t.word };
    st.phase = 'turnResult';
    return { ok: true, correct: false, allFailed: true, result: st.result };
  }

  /* ── 턴 결과 후 진행 ────────────────────────────────────────
     · failed(라운드 1·2 실패) → 같은 출제자, 라운드+1, 힌트/추측 초기화
     · guessed / revealed(3라운드 실패) → 다음 사람 턴 (바퀴 수 계산)   */
  function nextTurn(st) {
    if (st.phase !== 'turnResult' || !st.result) return { ok: false, error: '턴 결과 화면이 아니에요.' };
    if (st.result.type === 'failed') {
      st.round += 1;
      st.hints = [];
      st.guesses = [];
      st.guessQueue = [];
      st.guessTurn = 0;
      st.result = null;
      st.reveal = null;
      st.judging = null;
      st.awaitingStrong = false;
      st.phase = 'hint';
      return { ok: true, event: 'nextRound', round: st.round, targetId: target(st).id };
    }
    // 다음 출제자
    var n = st.players.length;
    st.targetIdx += 1;
    if (st.targetIdx >= n) { st.targetIdx = 0; st.lap += 1; }
    if (st.lap >= st.laps) {
      st.phase = 'finished';
      st.finished = true;
      st.result = null;
      st.reveal = null;
      st.judging = null;
      st.hints = [];
      st.guesses = [];
      st.guessQueue = [];
      st.guessTurn = 0;
      st.ranking = buildRanking(st);
      return { ok: true, event: 'finished', ranking: st.ranking };
    }
    st.round = 1;
    st.hints = [];
    st.guesses = [];
    st.guessQueue = [];
    st.guessTurn = 0;
    st.result = null;
    st.reveal = null;
    st.judging = null;
    st.awaitingStrong = false;
    st.phase = 'hint';
    return { ok: true, event: 'nextTarget', targetId: target(st).id, targetIdx: st.targetIdx };
  }

  /* 순위: 점수 → 맞힌 횟수 → 출제자 성공 → 빠른 좌석 */
  function buildRanking(st) {
    var arr = st.players.map(function (p, i) {
      return { id: p.id, name: p.name, seat: i, seatLetter: p.seatLetter, isAI: p.isAI, score: p.score, hits: p.hits, setterWins: p.setterWins, word: p.word };
    });
    arr.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (b.hits !== a.hits) return b.hits - a.hits;
      if (b.setterWins !== a.setterWins) return b.setterWins - a.setterWins;
      return a.seat - b.seat;
    });
    var rank = 1;
    arr.forEach(function (p, i) {
      if (i > 0) {
        var prev = arr[i - 1];
        if (p.score !== prev.score) rank = i + 1;
      }
      p.rank = rank;
    });
    return arr;
  }

  function maskWord(word) {
    var w = String(word || '');
    return w ? new Array(w.length + 1).join('○') : '';
  }

  /* ── 공개 상태(비밀 단어 마스킹!) ────────────────────────────
     · 플레이어의 비밀 단어는 절대 그대로 넣지 않는다.
     · 정답 공개(reveal) 또는 게임 종료 시에만 공개한다.          */
  function publicState(st) {
    var t = target(st);
    var out = {
      laps: st.laps,
      difficulty: st.difficulty,
      lap: st.lap,
      targetIdx: st.targetIdx,
      targetId: t ? t.id : null,
      round: st.round,
      phase: st.phase,
      hints: st.hints.map(function (h) {
        return { text: h.text, percent: h.percent, by: h.by, reason: h.reason, evidence: h.evidence || [], relation: h.relation || '', source: h.source || '' };
      }),
      guessQueue: st.guessQueue.slice(),
      guessTurn: st.guessTurn,
      guesses: st.guesses.map(function (g) { return { pid: g.pid, name: g.name, seatLetter: g.seatLetter, text: g.text, correct: g.correct }; }),
      result: st.result ? clone(st.result) : null,
      reveal: st.reveal ? { pid: st.reveal.pid, word: st.reveal.word } : null,
      judging: st.judging ? { pid: st.judging.pid, text: st.judging.text } : null,
      awaitingStrong: !!st.awaitingStrong,
      finished: !!st.finished,
      ranking: st.ranking ? st.ranking.map(function (p) { return { id: p.id, name: p.name, seat: p.seat, seatLetter: p.seatLetter, isAI: p.isAI, score: p.score, hits: p.hits, setterWins: p.setterWins, rank: p.rank, word: p.word }; }) : null,
      players: st.players.map(function (p) {
        return {
          id: p.id, name: p.name, isAI: !!p.isAI, seat: p.seat, seatLetter: p.seatLetter,
          score: p.score, hits: p.hits, setterWins: p.setterWins,
          hasWord: !!p.word,
          wordLen: p.word ? p.word.length : 0,
          wordMask: maskWord(p.word)
        };
      })
    };
    return out;
  }

  function myWord(st, pid) {
    var p = playerById(st, pid);
    return p ? p.word : '';
  }

  window.WHCore = {
    SEAT_LETTERS: SEAT_LETTERS,
    POINTS: POINTS,
    MAX_HINTS: MAX_HINTS,
    MAX_ROUNDS: MAX_ROUNDS,
    MIN_PLAYERS: MIN_PLAYERS,
    MAX_PLAYERS: MAX_PLAYERS,
    createMatch: createMatch,
    target: target,
    playerById: playerById,
    playerIndex: playerIndex,
    activeGuesser: activeGuesser,
    hintCount: hintCount,
    submitHint: submitHint,
    appendStrongHint: appendStrongHint,
    submitGuess: submitGuess,
    nextTurn: nextTurn,
    buildRanking: buildRanking,
    publicState: publicState,
    myWord: myWord,
    maskWord: maskWord,
    clone: clone
  };
})();
