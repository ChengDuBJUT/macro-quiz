/* 宏观经济学 · 复习站 —— 交互逻辑
   约定：开关/会话状态用内存，内容数据（进度/收藏）用 localStorage。 */
(function () {
  'use strict';

  var REVIEW = Array.isArray(window.REVIEW_DATA) ? window.REVIEW_DATA : [];
  var BANK = Array.isArray(window.PPT_QUESTIONS) ? window.PPT_QUESTIONS : [];
  var META = window.BANK_META || null;
  var CHAPTERS = REVIEW.slice().sort(function (a, b) { return a.chapter - b.chapter; });
  var BY_ID = {};
  BANK.forEach(function (q) { BY_ID[q.id] = q; });

  var TYPE_LABEL = { single: '单选题', multiple: '多选题', blank: '填空题', code: '编程题', essay: '简答题' };
  function isSelfType(q) { return !!q && (q.type === 'code' || q.type === 'essay'); }

  /* ---------------- localStorage ---------------- */
  var PROGRESS_KEY = 'macq-progress-v1';
  var FAV_KEY = 'macq-fav-v1';
  var THEME_KEY = 'macq-theme';
  var OPTS_KEY = 'macq-opt-shuffle-v1';

  function loadJSON(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; }
    catch (e) { return fallback; }
  }
  var progress = loadJSON(PROGRESS_KEY, {});   // { qid: { a:1, ok:0|1, peek:0|1, t:ts } }
  var favs = loadJSON(FAV_KEY, []);            // [qid]
  var NOTES_KEY = 'macq-notes-v1';
  var notes = loadJSON(NOTES_KEY, {});         // { qid: '笔记正文' }
  var noteTimer = null;
  var pendingNote = null;
  var noteOpenId = null;      // 当前展开笔记面板的题 id（不持久化）
  var lastRenderedQid = null; // 换题即收起笔记面板

  // 编程 / 问答的作答草稿：这类题没法自动判分，但写的过程值钱，先落盘
  var DRAFT_KEY = 'macq-draft-v1';
  var drafts = loadJSON(DRAFT_KEY, {});   // { qid: '我写的答题要点' }
  var draftTimer = null;
  var draftPending = null;

  function saveDrafts() {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts)); return true; }
    catch (e) { return false; }
  }
  function flushDraft() {
    if (!draftPending) return;
    var p = draftPending;
    draftPending = null;
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
    if (p.value) drafts[p.id] = p.value; else delete drafts[p.id];
    saveDrafts();
  }

  // 选项乱序（默认开）：题库里 A 做答案的比例偏高，每次打开都换个位置，避免背「选 A」
  var optShuffle = (function () {
    try { var v = localStorage.getItem(OPTS_KEY); return v === null ? true : v === '1'; }
    catch (e) { return true; }
  })();

  function saveNotes() {
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
      updateNoteCount();
      return true;
    } catch (e) { return false; }
  }
  function noteCount() {
    return Object.keys(notes).filter(function (k) { return !!notes[k]; }).length;
  }
  /* 输入框失焦 / 换题时立刻把待写内容落盘，避免防抖窗口内丢字 */
  function flushNote() {
    if (!pendingNote) return;
    var p = pendingNote;
    pendingNote = null;
    if (noteTimer) { clearTimeout(noteTimer); noteTimer = null; }
    if (p.value) notes[p.id] = p.value; else delete notes[p.id];
    saveNotes();
  }

  function saveProgress() {
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress)); }
    catch (e) { alert('进度保存失败（浏览器存储不可用或已满），建议先导出备份。'); }
  }
  function saveFavs() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); }
    catch (e) { alert('收藏保存失败，建议先导出备份。'); }
  }
  function isFav(id) { return favs.indexOf(id) !== -1; }
  function toggleFav(id) {
    var i = favs.indexOf(id);
    if (i === -1) favs.push(id); else favs.splice(i, 1);
    saveFavs(); updateFavCounts();
    return isFav(id);
  }
  function wrongIds() {
    return BANK.filter(function (q) {
      var p = progress[q.id]; return p && p.a && !p.ok;
    }).map(function (q) { return q.id; });
  }
  function updateFavCounts() {
    var f = document.getElementById('chip-fav-n'); if (f) f.textContent = favs.filter(function (id) { return BY_ID[id]; }).length;
    var w = document.getElementById('chip-wrong-n'); if (w) w.textContent = wrongIds().length;
    var wb = document.getElementById('wrong-btn-n'); if (wb) wb.textContent = wrongIds().length;
  }

  /* ---------------- 工具 ---------------- */
  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // 选项过滤：只保留「有内容」的选项，避免切碎/空选项导致 answer 字母错位
  function isChoice(q) { return !!q && (q.type === 'single' || q.type === 'multiple'); }
  function optionList(q) {
    if (!isChoice(q) || !Array.isArray(q.options)) return [];
    return q.options.filter(function (o) { return /^[A-Za-z][.、．)]\s*\S/.test(String(o).trim()); });
  }

  /* ---------------- 选项乱序 ----------------
     库里 A 做答案的题明显偏多（452 道单选里 A 占 149），光靠位置就能蒙对。
     做法：进会话时把每道单选题「投影」成一份副本——选项重排、答案字母跟着搬位置，
     其余逻辑（判分 / 看答案 / 问 AI / 快捷键）全部照旧，因为副本本身就是自洽的。
     已答过的题沿用当初那次的顺序（progress.o），这样「你的答案」还能指对选项。 */
  var LETTERS = 'ABCDEFGH';

  function seqOrder(n) {
    var a = [];
    for (var i = 0; i < n; i++) a.push(i);
    return a;
  }
  function optShuffleOn() { return optShuffle; }
  function setOptShuffle(on) {
    optShuffle = !!on;
    try { localStorage.setItem(OPTS_KEY, optShuffle ? '1' : '0'); } catch (e) {}
    syncOptShuffleUI();
  }
  function syncOptShuffleUI() {
    ['quiz-opt-shuffle', 'p-opt-shuffle'].forEach(function (id) {
      var el = byId(id); if (el) el.checked = optShuffle;
    });
  }
  function optBodies(q) {
    return optionList(q).map(function (o) { return String(o).replace(/^[A-Za-z][.、．)]\s*/, ''); });
  }
  // 旧答案字母 -> 乱序后的新字母。单选传字符串，多选传数组；两者都按 order 映射
  function remapAnswer(answer, order) {
    function move(letter) {
      var oldIdx = String(letter == null ? '' : letter).toUpperCase().charCodeAt(0) - 65;
      var pos = order.indexOf(oldIdx);
      return pos >= 0 ? LETTERS.charAt(pos) : letter;
    }
    if (Array.isArray(answer)) return answer.map(move).sort();
    return move(answer);
  }
  function presentQuestion(q) {
    if (!q || q._presented || !isChoice(q)) return q;
    var bodies = optBodies(q);
    if (bodies.length < 2) return q;
    var p = progress[q.id];
    var order;
    if (p && p.a) {
      // 已经答过：有记录就还原本来的顺序，没有（老数据）就当它是题库原序
      order = (Array.isArray(p.o) && p.o.length === bodies.length) ? p.o.slice() : seqOrder(bodies.length);
    } else if (!optShuffleOn()) {
      order = seqOrder(bodies.length);
    } else {
      var base = seqOrder(bodies.length).join('');
      order = shuffle(seqOrder(bodies.length));
      for (var t = 0; t < 6 && order.join('') === base; t++) order = shuffle(order);
    }
    var copy = {};
    for (var k in q) if (Object.prototype.hasOwnProperty.call(q, k)) copy[k] = q[k];
    copy.options = order.map(function (src, i) { return LETTERS.charAt(i) + '. ' + bodies[src]; });
    copy.answer = remapAnswer(q.answer, order);
    copy._order = order;
    copy._presented = true;
    return copy;
  }
  // 填空归一化：去掉中英文分隔符与空白，小写化（等价写法判定）
  function normBlank(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[，,、；;/｜|]/g, '')
      .replace(/[\s\u3000]/g, '')
      .replace(/[。．.]$/, '');
  }
  function judge(q, userAns, peeked) {
    if (peeked) return false;                 // 看答案按未掌握计入已答，不计入答对
    if (q.type === 'single') return String(userAns || '') === String(q.answer || '');
    if (q.type === 'multiple') {
      var right = Array.isArray(q.answer) ? q.answer.slice().sort().join('') : String(q.answer || '');
      var mine = Array.isArray(userAns) ? userAns.slice().sort().join('') : String(userAns || '').split('').sort().join('');
      return right.length > 0 && right === mine;
    }
    if (q.type === 'blank') {
      var u = normBlank(userAns);
      if (!u) return false;
      var accepts = Array.isArray(q.answer) ? q.answer : [q.answer];
      for (var i = 0; i < accepts.length; i++) if (normBlank(accepts[i]) === u) return true;
      return false;
    }
    return false;
  }
  function chapterTitle(n) {
    for (var i = 0; i < CHAPTERS.length; i++) if (CHAPTERS[i].chapter === n) return CHAPTERS[i].title;
    return '第' + n + '章';
  }

  /* ---------------- 视图切换 ---------------- */
  function setScopeNote(show) {
    var el = document.querySelector('.scope-note');
    if (el) el.classList.toggle('hidden', !show);
  }

  function setView(name) {
    ['review', 'quiz', 'stats', 'essay'].forEach(function (v) {
      var el = byId('view-' + v); if (el) el.classList.toggle('active', v === name);
      var btn = byId('nav-' + v); if (btn) btn.classList.toggle('active', v === name);
    });
    if (name === 'review') renderReviewHome();
    if (name === 'stats') renderStats();
    if (name === 'quiz') updateFavCounts();
    if (name === 'essay') renderBig();
    // 做题时收起顶部的范围说明，腾出空间；回到自测首页再显示
    setScopeNote(!(name === 'quiz' && !byId('quiz-card').classList.contains('hidden')));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- 章节精读 ---------------- */
  function chapterStats(ch) {
    var qs = BANK.filter(function (q) { return q.chapter === ch.chapter; });
    var done = qs.filter(function (q) { var p = progress[q.id]; return p && p.a; }).length;
    return { total: qs.length, done: done };
  }
  function renderReviewHome() {
    byId('review-home').classList.remove('hidden');
    byId('review-detail').classList.add('hidden');
    var doneAll = BANK.filter(function (q) { var p = progress[q.id]; return p && p.a; }).length;
    var okAll = BANK.filter(function (q) { var p = progress[q.id]; return p && p.ok; }).length;
    var points = CHAPTERS.reduce(function (s, c) { return s + (c.sections || []).reduce(function (t, sec) { return t + (sec.points || []).length; }, 0); }, 0);
    byId('review-stats').innerHTML = [
      stat(CHAPTERS.length, '章节'),
      stat(points, '知识点'),
      stat(BANK.length, '自测题'),
      stat(okAll + ' / ' + doneAll, '答对 / 已答')
    ].join('');
    byId('chapter-grid').innerHTML = CHAPTERS.map(function (c) {
      var s = chapterStats(c);
      var pct = s.total ? Math.round(s.done / s.total * 100) : 0;
      var secN = (c.sections || []).length;
      return '<button type="button" class="chapter-card" data-ch="' + c.chapter + '">' +
        '<div class="ch-no">CHAPTER ' + String(c.chapter).padStart(2, '0') + '</div>' +
        '<div class="ch-title">' + esc(c.title) + '</div>' +
        '<div class="ch-meta"><span>' + secN + ' 小节</span><span>' + s.total + ' 题</span><span>已练 ' + pct + '%</span></div>' +
        '<div class="ch-bar"><i style="width:' + pct + '%"></i></div>' +
        '</button>';
    }).join('');
  }
  function stat(n, label) {
    return '<div class="stat"><div class="stat-n">' + esc(n) + '</div><div class="stat-l">' + esc(label) + '</div></div>';
  }
  function openChapter(chNo) {
    var c = null;
    CHAPTERS.forEach(function (x) { if (x.chapter === chNo) c = x; });
    if (!c) return;
    byId('review-home').classList.add('hidden');
    var detail = byId('review-detail'); detail.classList.remove('hidden');
    detail.setAttribute('data-current-ch', chNo);

    var html = '<div class="detail-head">' +
      '<h2>第 ' + chNo + ' 章 · ' + esc(c.title) + '</h2>' +
      '<div class="sub">' + (c.sections || []).length + ' 小节 · ' + chapterStats(c).total + ' 道自测题</div></div>';

    if ((c.goals || []).length) {
      html += '<div class="goal-box"><h4>学习目标</h4><ul>' +
        c.goals.map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul></div>';
    }
    if ((c.hiddenSections || []).length) {
      var hid = c.hiddenSections;
      var ids = hid.map(function (h) { return h.id; }).join('、');
      var full = hid.map(function (h) { return h.id + ' ' + h.title; }).join(' / ');
      html += '<p class="scope-hidden" title="' + esc(full) + '">已按期末范围隐藏 ' + hid.length +
        ' 个未考小节：' + esc(ids) + '（悬停看标题）</p>';
    }
    if (c.ideology) {
      html += '<div class="goal-box" style="border-left-color:var(--cinnabar)"><h4 style="color:var(--cinnabar)">思政内涵</h4><div style="font-size:14px">' + esc(c.ideology) + '</div></div>';
    }

    (c.sections || []).forEach(function (sec) {
      html += '<div class="section-block' + (sec.exam === 'core' ? ' is-core' : '') + '">' +
        '<div class="section-head"><h3>' + esc(sec.id + '  ' + sec.title) + '</h3>' +
        (sec.exam === 'core' ? '<span class="exam-tag">考纲重点</span>' : '') +
        (sec.pageRange ? '<span class="page-tag">课件 P' + esc(sec.pageRange) + '</span>' : '') + '</div>' +
        (sec.summary ? '<p class="section-summary">' + esc(sec.summary) + '</p>' : '');
      if ((sec.points || []).length) {
        html += '<ul class="point-list">' + sec.points.map(function (p) {
          return '<li><span class="point-term">' + esc(p.term) + '</span>' +
            '<span class="point-desc">：' + esc(p.desc) + '</span>' +
            (p.page ? '<span class="point-page">P' + esc(p.page) + '</span>' : '') + '</li>';
        }).join('') + '</ul>';
      }
      if ((sec.code || []).length) {
        html += sec.code.map(function (code) { return '<pre class="code-box">' + esc(code) + '</pre>'; }).join('');
      }
      if ((sec.tips || []).length) {
        html += '<div class="tips-box">' + sec.tips.map(function (t) { return '<div class="tip">' + esc(t) + '</div>'; }).join('') + '</div>';
      }
      html += '</div>';
    });
    byId('review-detail-body').innerHTML = html;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- 自测 ---------------- */
  var session = { list: [], idx: 0, answered: 0, correct: 0, peeked: 0, revealed: false, userAns: null };

  function quizFilters() {
    var ch = byId('quiz-chapter').value;
    var type = byId('quiz-type').value;
    var scopeEl = byId('quiz-scope');
    var scope = scopeEl ? scopeEl.value : 'all';
    var shufEl = byId('quiz-shuffle');
    var shuffleOn = shufEl ? shufEl.checked : true;
    var mode = 'all';
    var chips = byId('quiz-modes').querySelectorAll('.chip');
    chips.forEach(function (c) { if (c.classList.contains('active')) mode = c.getAttribute('data-mode'); });
    return { ch: ch, type: type, mode: mode, scope: scope, shuffle: shuffleOn };
  }
  function filteredQuestions() {
    var f = quizFilters();
    var list = BANK.filter(function (q) {
      if (f.ch !== 'all' && String(q.chapter) !== f.ch) return false;
      if (f.type !== 'all' && q.type !== f.type) return false;
      if (f.mode === 'favorites' && !isFav(q.id)) return false;
      if (f.mode === 'wrong' && wrongIds().indexOf(q.id) === -1) return false;
      if (f.scope === 'fresh' && progress[q.id] && progress[q.id].a) return false;
      if (f.scope === 'done' && !(progress[q.id] && progress[q.id].a)) return false;
      return true;
    });
    return list;
  }
  function quizLimit() {
    var el = byId('quiz-limit');
    return el ? el.value : 'all';
  }
  // 题池（当前筛选下全部题）与本次抽题量分开显示，避免误以为是总上限
  function updateFilterCount() {
    var el = byId('filter-count'); if (!el) return;
    var pool = filteredQuestions().length;
    var lim = quizLimit();
    var size = (!lim || lim === 'all') ? pool : Math.min(Number(lim), pool);
    el.textContent = '题池 ' + pool + ' 题 · 本组 ' + size + ' 题';
  }

  /* 练习页工具栏：与首页筛选共用同一份状态（首页控件是权威，练习工具栏镜像它） */
  function setQuizMode(mode) {
    ['quiz-modes', 'practice-modes'].forEach(function (id) {
      var box = byId(id); if (!box) return;
      box.querySelectorAll('.chip').forEach(function (c) {
        c.classList.toggle('active', c.getAttribute('data-mode') === mode);
      });
    });
  }
  function currentMode() {
    var mode = 'all';
    byId('quiz-modes').querySelectorAll('.chip').forEach(function (c) {
      if (c.classList.contains('active')) mode = c.getAttribute('data-mode');
    });
    return mode;
  }
  function updateNoteCount() {
    var n = noteCount();
    var a = byId('p-notes-n'); if (a) a.textContent = n;
    var b = byId('notes-n'); if (b) b.textContent = n;
  }
  function syncPracticeToolbar() {
    if (!byId('p-chapter')) return;
    byId('p-chapter').value = byId('quiz-chapter').value;
    byId('p-type').value = byId('quiz-type').value;
    byId('p-scope').value = byId('quiz-scope').value;
    if (byId('p-limit')) byId('p-limit').value = byId('quiz-limit').value;
    byId('p-shuffle').checked = byId('quiz-shuffle').checked;
    syncOptShuffleUI();
    setQuizMode(currentMode());
    updateNoteCount();
  }
  /* 练习中改了筛选 → 写回首页控件 → 按新条件重新抽题 */
  function applyPracticeFilter() {
    byId('quiz-chapter').value = byId('p-chapter').value;
    byId('quiz-type').value = byId('p-type').value;
    byId('quiz-scope').value = byId('p-scope').value;
    if (byId('p-limit')) byId('quiz-limit').value = byId('p-limit').value;
    byId('quiz-shuffle').checked = byId('p-shuffle').checked;
    updateFilterCount();
    startQuiz();
  }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  // 每组抽题：优先未做过的题，不足再补已做过的；ordered=true 时保持题库原顺序
  // 注意：limit='all' 只是「不截断」，随机顺序照样要打乱
  function sampleQuestions(list, limit, ordered) {
    var useAll = (!limit || limit === 'all' || Number(limit) >= list.length);
    var fresh = [], done = [];
    list.forEach(function (q) {
      var p = progress[q.id];
      (p && p.a ? done : fresh).push(q);
    });
    var out = ordered ? fresh.concat(done) : shuffle(fresh).concat(shuffle(done));
    return useAll ? out : out.slice(0, Number(limit));
  }
  function renderEmptyState() {
    var mode = currentMode();
    var icon = mode === 'favorites' ? '♡' : (mode === 'wrong' ? '✓' : '—');
    var msg = mode === 'favorites'
      ? '还没有收藏任何题。做题时点题卡右上角「♡ 收藏」，题目就会出现在这里。'
      : (mode === 'wrong'
        ? '错题本是空的。答错的题、以及点「不会 · 看答案」的题会自动进来。'
        : '当前筛选条件下没有题目，把章节 / 题型 / 范围放宽一点再试。');
    byId('question-card').innerHTML =
      '<div class="empty-state"><div class="empty-icon">' + icon + '</div><p>' + msg + '</p>' +
      '<p class="tiny-note">也可以点上方「全部练习」回到全部题目。</p></div>';
    var act = byId('quiz-actions');
    if (act) act.classList.add('hidden');
    var kbd = document.querySelector('.kbd-hint');
    if (kbd) kbd.classList.add('hidden');
  }

  function startQuiz(list) {
    var qs = list || filteredQuestions();
    if (!qs.length) {
      if (!byId('quiz-card').classList.contains('hidden')) {
        renderEmptyState();
      } else {
        alert('当前筛选条件下没有题目，换个条件试试。');
      }
      return;
    }
    // 显式传入的列表（如「只重做错题」「刷本章」）不抽样，只对筛选结果抽
    if (!list) {
      var f = quizFilters();
      qs = sampleQuestions(qs, quizLimit(), !f.shuffle);
    }
    flushNote(); flushDraft();
    session = { list: qs.map(presentQuestion), idx: 0, answered: 0, correct: 0, peeked: 0, revealed: false, userAns: null, wasAnswered: false, pendingAns: null, pendingText: '' };
    noteOpenId = null; lastRenderedQid = null;
    byId('quiz-home').classList.add('hidden');
    byId('quiz-summary').classList.add('hidden');
    byId('quiz-card').classList.remove('hidden');
    setScopeNote(false);
    syncPracticeToolbar();
    renderQuestion();
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); }
  }
  function qTypeLabel(q) { return TYPE_LABEL[(q || {}).type] || '题目'; }

  function updateScore() {
    var idx = session.idx + 1, len = session.list.length;
    var el = byId('quiz-progress');
    if (el) el.textContent = idx + ' / ' + len;
    var fill = byId('progress-fill');
    if (fill) fill.style.width = (len ? (idx / len) * 100 : 0) + '%';
    var rate = session.answered ? Math.round((session.correct / session.answered) * 100) : null;
    var st = byId('score-text');
    if (st) {
      st.textContent = '答对 ' + session.correct + ' / 已答 ' + session.answered +
        ' · 正确率 ' + (rate == null ? '—' : rate + '%');
    }
  }

  function setAnswerControls(allowAnswer) {
    var submit = byId('btn-submit'), peek = byId('btn-peek');
    var prev = byId('btn-prev'), next = byId('btn-next');
    var selfType = isSelfType(session.list[session.idx]);
    if (submit) {
      submit.disabled = !allowAnswer;
      submit.textContent = selfType ? '对照参考答案' : '提交';
    }
    if (peek) {
      peek.disabled = !allowAnswer;
      peek.classList.toggle('hidden', selfType);   // 编程/问答本来就靠展开答案自评，不需要两个按钮
    }
    if (prev) prev.disabled = session.idx <= 0;
    if (next) next.disabled = session.idx >= session.list.length - 1;
  }

  function renderQuestion() {
    var q = session.list[session.idx];
    if (!q) return finishQuiz();
    flushNote(); flushDraft();
    var act = byId('quiz-actions');
    if (act) act.classList.remove('hidden');
    var kbd = document.querySelector('.kbd-hint');
    if (kbd) kbd.classList.remove('hidden');

    var p = progress[q.id];
    var wasAnswered = !!(p && p.a);
    session.revealed = wasAnswered;
    session.wasAnswered = wasAnswered;
    session.userAns = wasAnswered ? (p.peek ? null : (p.u || null)) : null;
    /* 换题（含刷新后首次渲染）就收起笔记面板，内容仍在、下次点开自动带出 */
    if (lastRenderedQid !== q.id) {
      noteOpenId = null; lastRenderedQid = q.id;
      session.pendingAns = null; session.pendingText = '';
    }

    var favOn = isFav(q.id);
    var noteOn = noteOpenId === q.id;
    var html = '';
    html += '<div class="meta-row"><span id="quiz-progress"></span>' +
      '<span class="score-pill" id="score-text"></span></div>';
    html += '<div class="progress-bar"><span id="progress-fill"></span></div>';

    html += '<div class="q-head"><div class="q-head-left">';
    html += '<span class="q-type">' + qTypeLabel(q) + '</span>';
    html += '<span class="q-chapter">第 ' + q.chapter + ' 章 · ' + esc(chapterTitle(q.chapter)) + '</span>';
    if (q.level) html += '<span class="q-level lv-' + esc(q.level) + '">' + esc(q.level) + '</span>';
    if (q.page) html += '<span class="src-tag">课件 P' + esc(q.page) + '</span>';
    html += '</div><div class="q-head-actions">';
    html += '<button type="button" class="note-toggle-btn' + (noteOn ? ' on' : '') +
      (notes[q.id] ? ' has-note' : '') + '" id="toggle-notes" aria-pressed="' + (noteOn ? 'true' : 'false') +
      '" title="给这道题记笔记，只存在这台设备；再点一次关闭"><span>📝</span> 笔记' +
      (notes[q.id] ? '<i class="note-dot" aria-hidden="true"></i>' : '') + '</button>';
    html += '<button type="button" class="fav-btn' + (favOn ? ' on' : '') + '" id="btn-quiz-fav" aria-pressed="' +
      (favOn ? 'true' : 'false') + '"><span class="heart">' + (favOn ? '♥' : '♡') + '</span> ' +
      (favOn ? '已收藏' : '收藏') + '</button>';
    html += '</div></div>';

    html += '<p class="q-stem">' + esc(q.stem) + '</p>';

    /* 笔记面板默认收起；内容按题 id 存本机，下次做到同一题自动带出 */
    if (noteOn) html += notePanelHtml(q);

    if (isChoice(q)) {
      var opts = optionList(q);
      var isMulti = q.type === 'multiple';
      var picked = wasAnswered ? session.userAns : (session.pendingAns || null);
      var pickedStr = Array.isArray(picked) ? picked.join('') : String(picked || '');
      if (isMulti) {
        html += '<p class="multi-hint">多选题：可同时选多个选项，选完点「提交」</p>';
      }
      html += '<div class="options' + (isMulti ? ' is-multi' : '') + '" id="options">' + opts.map(function (o) {
        var key = o.charAt(0).toUpperCase();
        var sel = isMulti ? pickedStr.toUpperCase().indexOf(key) >= 0 : pickedStr.toUpperCase() === key;
        return '<div class="option' + (sel ? ' selected' : '') + '" data-key="' + key + '">' +
          '<span class="opt-key">' + (isMulti ? '<span class="multi-box"></span>' : key + '.') + '</span>' +
          '<span class="opt-body">' + esc(o.replace(/^[A-Za-z][.、．)]\s*/, '')) + '</span></div>';
      }).join('') + '</div>';
    } else if (isSelfType(q)) {
      // 编程 / 问答：自己写，再对照参考答案自评
      var drafted = drafts[q.id] || (wasAnswered && p.u ? p.u : '') || '';
      html += '<div class="self-answer">' +
        '<div class="self-answer-head"><span>我的作答</span>' +
        '<span class="self-hint">' +
        (q.type === 'code' ? '在这里写 SQL，写完点「对照参考答案」自评' : '先自己列要点，再对照参考答案自评') +
        ' · 草稿自动存在本机</span></div>' +
        '<textarea class="code-input" id="code-input" spellcheck="false" ' +
        'placeholder="' + (q.type === 'code' ? '-- 在这里写 SQL…' : '① … ② … ③ …') + '">' +
        esc(drafted) + '</textarea></div>';
    } else {
      var typed = wasAnswered && !p.peek ? (p.u || '') : (session.pendingText || '');
      html += '<input type="text" class="blank-input" id="blank-input" placeholder="输入答案，多个空用 / 或逗号分隔" autocomplete="off" value="' +
        esc(typed) + '" />';
    }
    html += '<div class="answer-panel hidden" id="answer-panel"></div>';
    byId('question-card').innerHTML = html;

    bindNoteEditor(q);
    bindNoteToggle(q);
    bindFavButton(q);
    bindOptionPicks();
    byId('quiz-hint').classList.add('hidden');
    hideAiHint();
    if (wasAnswered) showAnswer(true);
    updateScore();
    setAnswerControls(!wasAnswered);
  }

  function notePanelHtml(q) {
    var nv = notes[q.id] || '';
    return '<div class="note-area" id="note-area">' +
      '<div class="note-head"><b>📝 我的笔记</b><span class="note-status" id="note-status">' +
      (nv ? '已保存' : '') + '</span></div>' +
      '<textarea id="note-input" class="note-input" placeholder="记下这题的坑 / 记法 / 为什么错，下次做到会自动显示…">' +
      esc(nv) + '</textarea>' +
      '<div class="note-foot"><span class="note-count" id="note-count">' + nv.length +
      ' 字 · 只存在这台设备</span><button type="button" class="note-clear" id="note-clear"' +
      (nv ? '' : ' disabled') + '>删除这条</button></div></div>';
  }

  /* 切换笔记面板：局部插入/移除，不重渲染题目，避免丢掉已选的选项 */
  function bindNoteToggle(q) {
    var btn = byId('toggle-notes');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var existing = byId('note-area');
      if (existing) {
        flushNote();
        var hadNote = !!notes[q.id];
        existing.parentNode.removeChild(existing);
        noteOpenId = null;
        btn.classList.remove('on');
        btn.setAttribute('aria-pressed', 'false');
        btn.classList.toggle('has-note', hadNote);
        return;
      }
      flushNote();
      noteOpenId = q.id;
      var stem = byId('question-card').querySelector('.q-stem');
      var tmp = document.createElement('div');
      tmp.innerHTML = notePanelHtml(q);
      stem.insertAdjacentElement('afterend', tmp.firstElementChild);
      bindNoteEditor(q);
      btn.classList.add('on');
      btn.setAttribute('aria-pressed', 'true');
      var ta = byId('note-input');
      if (ta) ta.focus();
    });
  }

  function bindNoteEditor(q) {
    var input = byId('note-input');
    if (!input) return;
    var status = byId('note-status');
    var count = byId('note-count');
    var clear = byId('note-clear');
    var toggle = byId('toggle-notes');

    function afterSave(saved) {
      if (toggle) toggle.classList.toggle('has-note', !!notes[q.id]);
      if (saved) flushNote();
    }

    input.addEventListener('input', function () {
      var val = input.value;
      pendingNote = { id: q.id, value: val };
      if (status) status.textContent = '输入中…';
      if (count) count.textContent = val.length + ' 字 · 只存在这台设备';
      if (clear) clear.disabled = !val;
      if (noteTimer) clearTimeout(noteTimer);
      noteTimer = setTimeout(function () {
        if (!pendingNote) return;
        var pp = pendingNote;
        pendingNote = null; noteTimer = null;
        if (pp.value) notes[pp.id] = pp.value; else delete notes[pp.id];
        var ok = saveNotes();
        if (status) status.textContent = ok ? (pp.value ? '已保存' : '已删除') : '保存失败';
        if (toggle) toggle.classList.toggle('has-note', !!notes[q.id]);
      }, 350);
    });
    input.addEventListener('blur', function () {
      flushNote();
      if (count) count.textContent = input.value.length + ' 字 · 只存在这台设备';
      if (toggle) toggle.classList.toggle('has-note', !!notes[q.id]);
    });

    if (clear) {
      clear.addEventListener('click', function () {
        if (!notes[q.id]) return;
        if (!confirm('删除这道题的笔记？（其他题的笔记不受影响）')) return;
        delete notes[q.id];
        saveNotes();
        input.value = '';
        pendingNote = null;
        if (status) status.textContent = '已删除';
        if (count) count.textContent = '0 字 · 只存在这台设备';
        clear.disabled = true;
        if (toggle) toggle.classList.remove('has-note');
      });
    }
  }

  function bindFavButton(q) {
    var favBtn = byId('btn-quiz-fav');
    if (!favBtn) return;
    favBtn.addEventListener('click', function () {
      var on = toggleFav(q.id);
      favBtn.classList.toggle('on', on);
      favBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      favBtn.innerHTML = '<span class="heart">' + (on ? '♥' : '♡') + '</span> ' + (on ? '已收藏' : '收藏');
    });
  }

  function bindOptionPicks() {
    var box = byId('question-card');
    if (!box) return;
    var curQ = session.list[session.idx];
    var isMulti = curQ && curQ.type === 'multiple';
    box.querySelectorAll('.option').forEach(function (opt) {
      opt.addEventListener('click', function () {
        if (session.revealed) return;
        var key = opt.getAttribute('data-key');
        if (isMulti) {
          opt.classList.toggle('selected');
          var keys = Array.prototype.slice.call(box.querySelectorAll('.option.selected'))
            .map(function (o) { return o.getAttribute('data-key'); }).sort();
          session.pendingAns = keys;
        } else {
          box.querySelectorAll('.option').forEach(function (o) { o.classList.remove('selected'); });
          opt.classList.add('selected');
          session.pendingAns = key;
        }
        byId('quiz-hint').classList.add('hidden');
      });
    });
    var blank = byId('blank-input');
    if (blank) {
      blank.addEventListener('input', function () { session.pendingText = blank.value; });
      blank.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); if (!session.revealed) recordAnswer(false); }
      });
    }
    var code = byId('code-input');
    if (code) {
      var q = session.list[session.idx];
      code.addEventListener('input', function () {
        draftPending = { id: q.id, value: code.value };
        if (draftTimer) clearTimeout(draftTimer);
        draftTimer = setTimeout(flushDraft, 400);
      });
      code.addEventListener('blur', flushDraft);
    }
  }

  function collectAnswer() {
    var q = session.list[session.idx];
    if (q.type === 'blank') {
      var el = byId('blank-input'); return el ? el.value.trim() : '';
    }
    if (isSelfType(q)) {
      var code = byId('code-input');
      return code ? code.value.trim() : '';
    }
    var sels = byId('question-card').querySelectorAll('.option.selected');
    if (q.type === 'multiple') {
      return Array.prototype.slice.call(sels).map(function (o) {
        return o.getAttribute('data-key');
      }).sort().join('');
    }
    return sels.length ? sels[0].getAttribute('data-key') : '';
  }
  function selfGradeHtml() {
    return '<div class="self-grade"><span class="sg-q">对照完参考答案，这题你算做出来了吗？</span>' +
      '<button type="button" class="sg-btn ok" data-grade="1">✓ 会做</button>' +
      '<button type="button" class="sg-btn no" data-grade="0">✗ 不会，进错题本</button></div>';
  }

  function showAnswer(fromHistory) {
    var q = session.list[session.idx];
    var p = progress[q.id] || {};
    var graded = !!p.a;
    var selfType = isSelfType(q);
    var ok = !!p.ok, peeked = !!p.peek;
    var panel = byId('answer-panel'); if (!panel) return;
    panel.classList.remove('hidden');

    var verdict, vcls;
    if (selfType && !graded) { verdict = '参考答案已展开 · 请自评'; vcls = 'peek'; }
    else if (selfType) { verdict = ok ? '✓ 自评：会做' : '✗ 自评：没做出来（已进错题本）'; vcls = ok ? 'ok' : 'no'; }
    else if (peeked) { verdict = '不会 · 已看答案'; vcls = 'peek'; }
    else if (ok) { verdict = '✓ 回答正确'; vcls = 'ok'; }
    else { verdict = '✗ 回答不正确'; vcls = 'no'; }

    var right;
    if (q.type === 'single') {
      right = optionList(q).filter(function (o) {
        return o.charAt(0).toUpperCase() === String(q.answer).toUpperCase();
      })[0] || String(q.answer);
    } else if (q.type === 'multiple') {
      var rightKeys = Array.isArray(q.answer) ? q.answer.map(function (x) { return String(x).toUpperCase(); }) : String(q.answer || '').split('');
      right = optionList(q).filter(function (o) {
        return rightKeys.indexOf(o.charAt(0).toUpperCase()) >= 0;
      }).join('　') || q.answerText || rightKeys.join('、');
    } else {
      right = q.answerText || (Array.isArray(q.answer) ? q.answer.join(' / ') : String(q.answer || ''));
    }

    var html = '<div class="verdict ' + vcls + '">' + verdict + '</div>';
    if (selfType) {
      html += '<div class="box answer-box"><strong>参考答案</strong>' +
        '<pre class="ref-block">' + esc(right) + '</pre></div>';
    } else {
      html += '<div class="box answer-box"><strong>正确答案</strong>' + esc(right) + '</div>';
    }
    if (p.u && (!peeked || selfType)) {
      var mine = String(p.u);
      if (q.type === 'single') {
        var hit = optionList(q).filter(function (o) {
          return o.charAt(0).toUpperCase() === mine.toUpperCase();
        })[0];
        mine = hit || mine;
      } else if (q.type === 'multiple') {
        var mineKeys = mine.toUpperCase().split('');
        var mineHits = optionList(q).filter(function (o) {
          return mineKeys.indexOf(o.charAt(0).toUpperCase()) >= 0;
        });
        if (mineHits.length) mine = mineHits.join('　');
      }
      if (selfType) {
        html += '<div class="box"><strong>我的作答</strong><pre class="ref-block mine">' + esc(mine) + '</pre></div>';
      } else {
        html += '<div class="box"><strong>你的答案</strong>' + esc(mine) + '</div>';
      }
    }
    if (q.analysis) {
      var ana = String(q.analysis).replace(/^(【?解析】?|分析)\s*[:：]\s*/, '');
      // 逐选项解析按原始题号写字母，选项乱序后把字母搬到当前位置，避免与正确答案对不上
      if (q._order && isChoice(q)) {
        ana = ana.replace(/(^|\n)([A-H])\.\s/g, function (m, pre, letter) {
          return pre + remapAnswer(letter, q._order) + '. ';
        });
      }
      html += '<div class="box"><strong>' + (selfType ? '思路 / 易错点' : '解析') + '</strong>' + esc(ana) + '</div>';
    }
    html += '<p class="src">依据：第 ' + q.chapter + ' 章' +
      (q.page ? ' · 课件 P' + esc(q.page) : ' · 教材第 ' + q.chapter + ' 章题库') + '</p>';
    if (selfType && !graded) html += selfGradeHtml();
    panel.innerHTML = html;

    if (selfType && !graded) {
      panel.querySelectorAll('.sg-btn').forEach(function (b) {
        b.addEventListener('click', function () { recordSelfGrade(b.getAttribute('data-grade') === '1'); });
      });
    }

    // 选项着色：正确项标绿，选错的标红（多选按集合判断）
    var rightKeys = q.type === 'multiple'
      ? (Array.isArray(q.answer) ? q.answer.map(function (x) { return String(x).toUpperCase(); }) : [])
      : [String(q.answer).toUpperCase()];
    var mineKeys = q.type === 'multiple' ? String(p.u || '').toUpperCase().split('') : [String(p.u).toUpperCase()];
    byId('question-card').querySelectorAll('.option').forEach(function (o) {
      var key = o.getAttribute('data-key');
      o.classList.remove('correct', 'wrong');
      if (rightKeys.indexOf(key) >= 0) o.classList.add('correct');
      else if (mineKeys.indexOf(key) >= 0) o.classList.add('wrong');
      o.style.pointerEvents = 'none';
    });
  }

  /* 编程 / 问答只能自评：先把参考答案亮出来，再让用户点「会做 / 不会」 */
  function recordSelfGrade(ok) {
    var q = session.list[session.idx];
    if (!isSelfType(q)) return;
    var u = collectAnswer();
    flushDraft();
    var existed = progress[q.id] && progress[q.id].a;
    if (!existed) {
      progress[q.id] = { a: 1, ok: ok ? 1 : 0, peek: 0, u: u, t: Date.now(), self: 1 };
      saveProgress();
      session.answered++; if (ok) session.correct++;
    } else {
      ok = !!progress[q.id].ok;
    }
    session.userAns = u; session.revealed = true;
    showAnswer(false);
    updateScore(); setAnswerControls(false); updateFavCounts();
  }
  /* 编程 / 问答：点「对照参考答案」只展开答案，判分交给用户自己点「会做 / 不会」 */
  function revealSelf() {
    var q = session.list[session.idx];
    flushDraft();
    session.userAns = collectAnswer();
    session.revealed = true;
    showAnswer(!!(progress[q.id] && progress[q.id].a));
    setAnswerControls(false);
    updateScore();
    return true;
  }

  function recordAnswer(peeked) {
    var q = session.list[session.idx];
    if (isSelfType(q)) return revealSelf();
    var u = peeked ? '' : collectAnswer();
    if (!peeked && !u) { byId('quiz-hint').textContent = '请先作答，或点「不会 · 看答案」。'; byId('quiz-hint').classList.remove('hidden'); return false; }
    var ok = judge(q, u, peeked);
    var existed = progress[q.id] && progress[q.id].a;
    if (!existed) {
      progress[q.id] = { a: 1, ok: ok ? 1 : 0, peek: peeked ? 1 : 0, u: u, o: q._order ? q._order.slice() : undefined, t: Date.now() };
      saveProgress();
      session.answered++; if (ok) session.correct++; if (peeked) session.peeked++;
    } else {
      // 已答过的题不重复计分，仅保留首次结果
      ok = !!progress[q.id].ok; peeked = !!progress[q.id].peek;
    }
    session.userAns = u; session.revealed = true;
    showAnswer(false);
    updateScore();
    setAnswerControls(false);
    updateFavCounts();
    return true;
  }

  function go(delta) {
    if (!session.list.length) return;
    var t = session.idx + delta;
    if (t < 0 || t >= session.list.length) return;
    session.idx = t;
    renderQuestion();
  }

  function finishQuiz() {
    flushNote();
    byId('quiz-card').classList.add('hidden');
    byId('quiz-home').classList.add('hidden');
    byId('quiz-summary').classList.remove('hidden');
    setScopeNote(true);
    var rate = session.answered ? Math.round(session.correct / session.answered * 100) : 0;
    byId('summary-box').innerHTML = '<div class="big">' + rate + '%</div>' +
      '<div class="row"><span>本次作答 ' + session.answered + ' 题</span><span>答对 ' + session.correct + ' 题</span>' +
      '<span>看答案 ' + session.peeked + ' 题</span></div>' +
      '<p class="tiny-note">百分比按本次作答计；「不会 · 看答案」按未掌握计入已答、不计入答对。错题已进错题本，可点「只重做错题」二轮。</p>';
    byId('btn-retry-wrong-2').classList.toggle('hidden', wrongIds().length === 0);
    // 分组练习时补「再来一组」：接着从题池里抽没做过的题，不至于以为题库只有 30 道
    var groupBtn = byId('btn-next-group');
    if (groupBtn) {
      var lim = quizLimit();
      var left = filteredQuestions().filter(function (q) {
        var p = progress[q.id]; return !(p && p.a);
      }).length;
      var grouped = lim && lim !== 'all';
      groupBtn.classList.toggle('hidden', !grouped);
      groupBtn.disabled = left === 0;
      groupBtn.textContent = left === 0 ? '题池已刷完 ✓' : ('再来一组（剩 ' + left + ' 题没做）→');
    }
  }

  /* ---------------- 问 AI（DeepSeek / 千问） ---------------- */
  // 两家官网都能把 ?q= 的内容自动填进输入框；DeepSeek 额度用完可以换千问接着问
  var AI_TARGETS = [
    { key: 'deepseek', name: 'DeepSeek', bare: 'https://chat.deepseek.com/', autoSend: false },
    { key: 'qwen', name: '千问', bare: 'https://www.qianwen.com/', autoSend: true }
  ];
  // 分级上限：先按完整长度发，超了再逐级压缩，尽量保住「自动填入输入框」
  var AI_CAPS = [
    { q: 1600, ans: 520, opt: 400 },
    { q: 900, ans: 300, opt: 260 },
    { q: 500, ans: 180, opt: 180 },
    { q: 260, ans: 100, opt: 120 }
  ];
  var AI_URL_BUDGET = 6000;   // 实测官网能吃下约 1.7KB 的 ?q=，留足余量

  function aiTarget(key) {
    for (var i = 0; i < AI_TARGETS.length; i++) {
      if (AI_TARGETS[i].key === key) return AI_TARGETS[i];
    }
    return AI_TARGETS[0];
  }

  function clipText(s, max) {
    s = String(s == null ? '' : s);
    if (s.length <= max) return s;
    return s.slice(0, max) + '…（后面还有 ' + (s.length - max) + ' 字，已省略）';
  }

  // 把我的作答还原成可读文本：选择题带上选项内容
  function myAnswerText(q, p) {
    if (!p || !p.a) return '';
    if (q.type === 'single') {
      if (!p.u) return '';
      var hit = optionList(q).filter(function (o) {
        return o.charAt(0).toUpperCase() === String(p.u).toUpperCase();
      })[0];
      return hit || String(p.u);
    }
    if (q.type === 'multiple') {
      var keys = String(p.u || '').toUpperCase().split('');
      var hits = optionList(q).filter(function (o) { return keys.indexOf(o.charAt(0).toUpperCase()) >= 0; });
      return hits.length ? hits.join('　') : String(p.u || '').trim();
    }
    return String(p.u || '').trim();
  }

  function buildAiPrompt(q, cap) {
    var p = progress[q.id];
    var answered = !!(p && p.a);
    var mine = answered ? myAnswerText(q, p) : '';
    var ref;
    if (q.type === 'single') {
      ref = String(q.answer || '');
    } else if (q.type === 'multiple') {
      var rk = Array.isArray(q.answer) ? q.answer.map(function (x) { return String(x).toUpperCase(); }) : [];
      var hits = optionList(q).filter(function (o) { return rk.indexOf(o.charAt(0).toUpperCase()) >= 0; });
      ref = (hits.join('　') || q.answerText || rk.join('、'));
    } else {
      ref = String(q.answerText || (q.answer || []).join(' / '));
    }
    ref = String(ref).trim();
    var hasRef = !!ref;
    var L = [];

    L.push(answered
      ? '我在复习宏观经济学课程，这道题我已经做过了。请像助教一样帮我把这道题讲透，别再替我重答一遍。'
      : '我在复习宏观经济学课程，这道题还没动笔。请像助教一样点一下我思路，先别把答案直接给我。');
    L.push('');
    L.push('第' + q.chapter + '章 ' + String(chapterTitle(q.chapter)).trim() + ' · ' + qTypeLabel(q));
    L.push(clipText(String(q.stem || '').trim(), cap.q));

    var opts = optionList(q);
    if (opts.length) {
      L.push('');
      L.push('选项：');
      opts.forEach(function (o) { L.push(clipText(String(o), cap.opt)); });
    }

    if (answered) {
      L.push('');
      if (mine) {
        L.push('我的答案：' + clipText(mine, cap.ans));
      } else {
        L.push(hasRef ? '我的答案：这题我没作答，直接看了参考答案。' : '我的答案：这题我没作答。');
      }
      if (hasRef) {
        L.push('');
        L.push('参考答案：' + clipText(ref, cap.ans));
      }
      if (q.analysis) {
        L.push('');
        L.push('题目解析：' + clipText(String(q.analysis), cap.ans));
      }
    }

    L.push('');
    if (!answered) {
      L.push('只讲思路和关键提示，不要写出最终答案；中文口语，讲几句给我方向就行。');
    } else if (mine && hasRef) {
      L.push('请先自己对比我的答案和参考答案，再按下面的顺序讲：');
      L.push('- 两个答案对不上：指出我错在哪，我大概是把哪个概念弄混了，那个概念本来的意思是什么；');
      L.push('- 两个答案对得上（或者我是蒙对的）：讲清这题背后真正的道理，以及最容易栽跟头的地方。');
      L.push('不要抄题目原文，也别套「答案：」「分点说明」这类模板。');
      L.push('像坐在旁边讲题那样，中文口语，三四段话就够。');
    } else if (mine) {
      L.push('这题没有标准答案，请你直接看我的答案：说清哪里对、哪里不到位或者漏了什么，再补上我没想到的点。中文口语，三四段话。');
    } else {
      L.push('这题我没做出来，直接看的答案，所以别讲「你错在哪」，讲清这题该从哪儿想起、为什么会走到参考答案这条路，再点一下最容易想岔的地方。中文口语，三四段话。');
    }
    return L.join('\n');
  }

  // 逐级压缩：优先保住「官网自动填入」，压到最短仍超限才退回裸链接走粘贴
  function pickPrompt(q) {
    var last = null;
    for (var i = 0; i < AI_CAPS.length; i++) {
      last = buildAiPrompt(q, AI_CAPS[i]);
      if (encodeURIComponent(last).length + 28 <= AI_URL_BUDGET) {
        return { prompt: last, autoFill: true, level: i, compressed: i > 0 };
      }
    }
    return { prompt: last, autoFill: false, level: AI_CAPS.length - 1, compressed: true };
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return legacyCopy(text); }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function showAiHint(msg, kind) {
    var el = byId('ai-hint');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden', 'bad');
    if (kind === 'bad') el.classList.add('bad');
  }
  function hideAiHint() {
    var el = byId('ai-hint');
    if (!el) return;
    el.classList.add('hidden');
    el.textContent = '';
    el.classList.remove('bad');
  }

  function askAI(key) {
    var t = aiTarget(key);
    var q = session.list[session.idx];
    if (!q) return;
    var p = progress[q.id];
    var answered = !!(p && p.a);
    var built = pickPrompt(q);
    var prompt = built.prompt;
    var url = t.bare;
    if (built.autoFill) url = t.bare + '?q=' + encodeURIComponent(prompt);
    var win = window.open(url, '_blank');
    if (win) { try { win.opener = null; } catch (e) {} }
    copyText(prompt).then(function (ok) {
      if (!ok) {
        showAiHint('自动复制被浏览器拦截，请手动复制下面的内容（Ctrl/⌘ + C）：' + prompt, 'bad');
        return;
      }
      if (!built.autoFill) {
        showAiHint('这题内容比较长，已复制到剪贴板：在「' + t.name + '」里粘贴（Ctrl/⌘ + V）发送即可。');
      } else if (t.autoSend) {
        showAiHint('已打开「' + t.name + '」：' +
          (answered ? '问题已经直接发过去了，等它回答就行。' : '这题你还没作答，问题已直接发出去、只让它给思路。') +
          '（如果停在空白输入框，说明没登录，按 Ctrl/⌘ + V 粘贴再发送）');
      } else if (answered) {
        showAiHint('已打开「' + t.name + '」：题目、你的答案、参考答案都填进输入框了，按 Enter 发送。' +
          '（没填入就 Ctrl/⌘ + V 粘贴）' + (built.compressed ? '（题太长，答案做了截断）' : ''));
      } else {
        showAiHint('已打开「' + t.name + '」：这题你还没作答，所以只让它给思路。做完再点一次，它就会针对你的答案讲。' +
          '（填进输入框后按 Enter；没填入就 Ctrl/⌘ + V 粘贴）');
      }
    });
    if (!win) showAiHint('浏览器拦截了新标签页，请允许本站弹窗后重试。', 'bad');
  }

  /* ---------------- 笔记导出 / 导入 ---------------- */
  function exportNotes() {
    flushNote();
    var ids = Object.keys(notes).filter(function (k) { return !!notes[k]; });
    if (!ids.length) { alert('还没有任何笔记。在题目页点「📝 笔记」写点东西再导出。'); return; }
    var payload = {
      app: 'macro-quiz', kind: 'notes', version: 1,
      exportedAt: new Date().toISOString(), count: ids.length, notes: {}
    };
    ids.forEach(function (id) {
      payload.notes[id] = { stem: (BY_ID[id] || {}).stem || '', note: notes[id] };
    });
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    var d = new Date();
    var stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    a.href = URL.createObjectURL(blob);
    a.download = 'macro-quiz-notes-' + stamp + '.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  function importNotes(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var data;
      try { data = JSON.parse(reader.result); }
      catch (e) { alert('文件不是合法的 JSON，导入失败。'); return; }
      var src = data && data.notes;
      if (!src || typeof src !== 'object') { alert('这个文件里没有笔记数据（需要本站「导出笔记」生成的 .json）。'); return; }
      var n = 0, skipped = 0;
      Object.keys(src).forEach(function (id) {
        var v = src[id];
        var text = (v && typeof v === 'object') ? v.note : v;
        if (typeof text !== 'string' || !text) { skipped++; return; }
        if (!BY_ID[id]) { skipped++; return; }
        notes[id] = text; n++;
      });
      if (!n) { alert('没有可导入的笔记（题库里找不到对应题目）。'); return; }
      if (!saveNotes()) { alert('笔记写入浏览器存储失败，可能空间已满。'); return; }
      alert('已导入 ' + n + ' 条笔记' + (skipped ? '，跳过 ' + skipped + ' 条（空内容或题目不匹配）' : '') + '。');
      if (session && session.list.length) { noteOpenId = null; renderQuestion(); }
    };
    reader.readAsText(file, 'utf-8');
  }

  /* ---------------- 考试大题（问答题 + 六个实验） ---------------- */
  var BIG = (window.EXAM_BIG && Array.isArray(window.EXAM_BIG.groups)) ? window.EXAM_BIG : { groups: [] };
  var BIG_DRAFT_KEY = 'macq-bigdraft-v1';
  var BIG_DONE_KEY = 'macq-bigdone-v1';
  var bigDraft = loadJSON(BIG_DRAFT_KEY, {});   // { itemId: 草稿文本 }
  var bigDone = loadJSON(BIG_DONE_KEY, {});     // { itemId: true }
  var bigTab = 'all';
  var bigTimer = null;
  var bigPending = null;
  var BIG_ITEMS = {};   // id -> item，导入备份时用来校验
  BIG.groups.forEach(function (g) {
    (g.items || []).forEach(function (it) { BIG_ITEMS[it.id] = it; });
  });

  function bigAllItems() {
    var out = [];
    BIG.groups.forEach(function (g) { (g.items || []).forEach(function (it) { out.push({ g: g, it: it }); }); });
    return out;
  }
  function saveBigStore(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); } catch (e) {}
  }
  function flushBigDraft() {
    if (!bigPending) return;
    var p = bigPending; bigPending = null;
    if (bigTimer) { clearTimeout(bigTimer); bigTimer = null; }
    if (p.value && p.value.trim()) bigDraft[p.id] = p.value; else delete bigDraft[p.id];
    saveBigStore(BIG_DRAFT_KEY, bigDraft);
  }
  function bigDoneCount() {
    return Object.keys(bigDone).filter(function (k) { return bigDone[k]; }).length;
  }
  function renderBigStats() {
    var all = bigAllItems();
    var drafted = Object.keys(bigDraft).filter(function (k) { return bigDraft[k]; }).length;
    byId('big-stats').innerHTML = [
      stat(all.length, '大题'),
      stat(BIG.groups.length, '分组'),
      stat(drafted, '写过草稿'),
      stat(bigDoneCount(), '已掌握')
    ].join('');
  }
  function renderBigTabs() {
    var html = '<button type="button" class="chip' + (bigTab === 'all' ? ' active' : '') +
      '" data-tab="all">全部 <span class="chip-n">' + bigAllItems().length + '</span></button>';
    html += BIG.groups.map(function (g) {
      var done = (g.items || []).filter(function (it) { return bigDone[it.id]; }).length;
      return '<button type="button" class="chip' + (bigTab === g.id ? ' active' : '') + '" data-tab="' + g.id + '">' +
        esc(g.short || g.title) + ' <span class="chip-n">' + done + '/' + (g.items || []).length + '</span></button>';
    }).join('');
    byId('big-tabs').innerHTML = html;
  }
  function bigCardHtml(g, it, idx) {
    var done = !!bigDone[it.id];
    var draft = bigDraft[it.id] || '';
    var html = '<article class="big-card' + (done ? ' done' : '') + '" data-id="' + it.id + '">';
    html += '<div class="big-head"><div class="big-head-l">' +
      '<span class="big-tag">' + esc(g.tag || (g.kind === 'qa' ? '问答题' : '编程题')) + '</span>' +
      (g.kind === 'qa' ? '' : '<span class="big-src">' + esc(g.title) + '</span>') + '</div>' +
      '<button type="button" class="big-done-btn' + (done ? ' on' : '') + '" aria-pressed="' + (done ? 'true' : 'false') + '">' +
      (done ? '✓ 已掌握' : '标记已掌握') + '</button></div>';
    html += '<h3 class="big-title">' + idx + '. ' + esc(it.title) + '</h3>';
    html += '<p class="big-ask">' + esc(it.ask) + '</p>';
    html += '<textarea class="big-draft" rows="3" placeholder="' +
      (g.kind === 'qa' ? '先写自己的要点，再对照参考答案…' : '先自己写 SQL，再对照参考答案…') +
      '">' + esc(draft) + '</textarea>';
    html += '<div class="big-actions"><button type="button" class="btn btn-sm big-reveal">看参考答案</button>' +
      '<span class="big-hint">' + (it.points ? '要点 ' + it.points.length + ' 条' : '') +
      (it.sql ? (it.points ? ' · ' : '') + it.sql.length + ' 种写法' : '') + '</span></div>';
    html += '<div class="big-answer hidden">';
    if (it.points && it.points.length) {
      html += '<div class="big-points"><h4>答题要点</h4><ul>' +
        it.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul></div>';
    }
    if (it.answer) html += '<div class="big-answer-text">' + esc(it.answer).replace(/\n/g, '<br>') + '</div>';
    if (it.sql && it.sql.length) {
      html += it.sql.map(function (s) {
        return '<pre class="sql-block"><code>' + esc(s) + '</code></pre>';
      }).join('');
    }
    if (it.note) html += '<p class="big-note">💡 ' + esc(it.note) + '</p>';
    html += '</div></article>';
    return html;
  }
  function renderSyllabus() {
    var box = byId('syllabus'); if (!box) return;
    var rows = BIG.syllabus || [];
    if (!rows.length) { box.classList.add('hidden'); return; }
    var html = '<div class="syl-head"><h3>章节速览</h3>' +
      '<p class="tiny-note">按章梳理的复习主线，点任意一行直接跳到对应章节的简答题。</p></div>' +
      '<div class="syl-rows">' + rows.map(function (r) {
        var chs = (r.chapters || []).map(function (c) { return '第' + c + '章'; }).join(' / ');
        return '<button type="button" class="syl-row" data-qa="' + r.qa + '">' +
          '<span class="syl-no">' + r.no + '</span>' +
          '<span class="syl-name">' + esc(r.name) + '</span>' +
          '<span class="syl-meta"><i class="syl-ch">' + esc(chs) + '</i>' +
          '<i class="syl-hit' + (r.hits ? '' : ' zero') + '">' + (r.hits || 0) + ' 题</i>' +
          '<i class="syl-go">问答题 →</i></span></button>';
      }).join('') + '</div>';
    box.innerHTML = html;
  }
  function jumpToBig(qaId) {
    bigTab = 'qa';
    renderBig();
    var card = document.querySelector('.big-card[data-id="' + qaId + '"]');
    if (!card) return;
    var box = card.querySelector('.big-answer');
    if (box && box.classList.contains('hidden')) card.querySelector('.big-reveal').click();
    card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    card.classList.add('flash');
    setTimeout(function () { card.classList.remove('flash'); }, 1800);
  }
  function renderBig() {
    if (!byId('big-list')) return;
    renderSyllabus();
    renderBigStats();
    renderBigTabs();
    var groups = BIG.groups.filter(function (g) { return bigTab === 'all' || g.id === bigTab; });
    if (!groups.length) {
      byId('big-list').innerHTML = '<p class="tiny-note">这个分组还没有内容。</p>';
      return;
    }
    var html = '';
    groups.forEach(function (g) {
      if (bigTab === 'all') {
        html += '<div class="big-group-head"><h3>' + esc(g.title) + '</h3>' +
          (g.desc ? '<p class="tiny-note">' + esc(g.desc) + '</p>' : '') + '</div>';
      }
      html += (g.items || []).map(function (it, i) { return bigCardHtml(g, it, i + 1); }).join('');
    });
    byId('big-list').innerHTML = html;
  }
  function bindBig() {
    var tabs = byId('big-tabs');
    if (tabs) {
      tabs.addEventListener('click', function (e) {
        var chip = e.target.closest('.chip'); if (!chip) return;
        flushBigDraft();
        bigTab = chip.getAttribute('data-tab');
        renderBig();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
    var syl = byId('syllabus');
    if (syl) {
      syl.addEventListener('click', function (e) {
        var row = e.target.closest('.syl-row'); if (!row) return;
        jumpToBig(row.getAttribute('data-qa'));
      });
    }
    var list = byId('big-list');
    if (!list) return;
    list.addEventListener('click', function (e) {
      var card = e.target.closest('.big-card'); if (!card) return;
      var id = card.getAttribute('data-id');
      if (e.target.closest('.big-reveal')) {
        var box = card.querySelector('.big-answer');
        var btn = e.target.closest('.big-reveal');
        var closed = box.classList.toggle('hidden');
        btn.textContent = closed ? '看参考答案' : '收起参考答案';
        return;
      }
      if (e.target.closest('.big-done-btn')) {
        var on = !bigDone[id];
        if (on) bigDone[id] = true; else delete bigDone[id];
        saveBigStore(BIG_DONE_KEY, bigDone);
        card.classList.toggle('done', on);
        var b = e.target.closest('.big-done-btn');
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.textContent = on ? '✓ 已掌握' : '标记已掌握';
        renderBigStats(); renderBigTabs();
      }
    });
    list.addEventListener('input', function (e) {
      var ta = e.target.closest('.big-draft'); if (!ta) return;
      var card = ta.closest('.big-card');
      bigPending = { id: card.getAttribute('data-id'), value: ta.value };
      if (bigTimer) clearTimeout(bigTimer);
      bigTimer = setTimeout(function () {
        flushBigDraft();
        renderBigStats();
      }, 400);
    });
    list.addEventListener('focusout', function (e) {
      if (e.target.closest('.big-draft')) { flushBigDraft(); renderBigStats(); }
    });
  }

  /* 题库换了之后，范围说明与题量提示都按实际数据算，避免写死的数字跟题库对不上 */
  function renderBankMeta() {
    var c = { single: 0, multiple: 0, blank: 0, code: 0, essay: 0 };
    BANK.forEach(function (q) { if (c[q.type] != null) c[q.type]++; });
    var note = byId('scope-note-text');
    if (note) {
      note.innerHTML = '题库共 <b>' + BANK.length + '</b> 道：单选 ' + c.single +
        ' · 多选 ' + c.multiple + ' · 填空 ' + c.blank + ' · 简答 ' + c.essay +
        '（覆盖马工程教材第 9–16 章）；选择 / 多选 / 填空即时判分，简答对照参考答案自评；「考试大题」按章整理简答与多选。';
    }
    var tip = byId('quiz-tip');
    if (tip) {
      tip.textContent = '「题量」只决定一次做多少题，题库是当前筛选下的全部题目（共 ' + BANK.length +
        ' 道）。选 20/30/50/100 就是分组练，一组做完点「再来一组」接着刷没做过的。单选 / 多选 / 填空即时判分；' +
        '简答写完点「对照参考答案」，自己点「会做 / 不会」——点「不会」自动进错题本。';
    }
  }

  /* ---------------- 统计 ---------------- */
  function renderStats() {
    var answered = BANK.filter(function (q) { var p = progress[q.id]; return p && p.a; });
    var ok = answered.filter(function (q) { return progress[q.id].ok; });
    var peek = answered.filter(function (q) { return progress[q.id].peek; });
    var rate = answered.length ? Math.round(ok.length / answered.length * 100) : 0;
    byId('stats-overview').innerHTML = [
      stat(BANK.length, '题库总量'), stat(answered.length, '已答题数'),
      stat(ok.length, '答对题数'), stat(rate + '%', '正确率')
    ].join('');

    byId('stats-chapters').innerHTML = CHAPTERS.map(function (c) {
      var qs = BANK.filter(function (q) { return q.chapter === c.chapter; });
      var done = qs.filter(function (q) { var p = progress[q.id]; return p && p.a; });
      var good = done.filter(function (q) { return progress[q.id].ok; });
      var pct = qs.length ? Math.round(done.length / qs.length * 100) : 0;
      var acc = done.length ? Math.round(good.length / done.length * 100) : 0;
      return '<div class="stat-chapter"><div class="row1"><b>第 ' + c.chapter + ' 章 · ' + esc(c.title) + '</b>' +
        '<span class="rate">已练 ' + done.length + '/' + qs.length + ' · 正确率 ' + acc + '%</span></div>' +
        '<div class="bar"><i style="width:' + pct + '%"></i></div></div>';
    }).join('');
  }

  function exportData() {
    flushDraft();
    var data = { app: 'macro-quiz', version: 3, exportedAt: new Date().toISOString(), progress: progress, favs: favs,
      drafts: drafts, bigDraft: bigDraft, bigDone: bigDone };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ppt-review-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click(); URL.revokeObjectURL(a.href);
  }
  function importData(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var d = JSON.parse(reader.result);
        if (!d || typeof d !== 'object') throw new Error('bad');
        if (d.progress && typeof d.progress === 'object') {
          Object.keys(d.progress).forEach(function (id) {
            if (BY_ID[id]) progress[id] = d.progress[id];   // 同题以备份为准
          });
        }
        if (Array.isArray(d.favs)) {
          d.favs.forEach(function (id) { if (BY_ID[id] && favs.indexOf(id) === -1) favs.push(id); });
        }
        if (d.drafts && typeof d.drafts === 'object') {
          Object.keys(d.drafts).forEach(function (id) { if (BY_ID[id]) drafts[id] = String(d.drafts[id]); });
          saveDrafts();
        }
        if (d.bigDraft && typeof d.bigDraft === 'object') {
          Object.keys(d.bigDraft).forEach(function (id) { if (BIG_ITEMS[id]) bigDraft[id] = String(d.bigDraft[id]); });
          saveBigStore(BIG_DRAFT_KEY, bigDraft);
        }
        if (d.bigDone && typeof d.bigDone === 'object') {
          Object.keys(d.bigDone).forEach(function (id) { if (BIG_ITEMS[id] && d.bigDone[id]) bigDone[id] = true; });
          saveBigStore(BIG_DONE_KEY, bigDone);
        }
        saveProgress(); saveFavs(); renderStats(); updateFavCounts(); renderBig();
        alert('导入完成。');
      } catch (e) { alert('导入失败：文件不是有效的备份 JSON。'); }
    };
    reader.readAsText(file);
  }

  /* ---------------- 主题 ---------------- */
  var THEME_KEY_LOCAL = THEME_KEY;
  function applyTheme(dark) {
    if (dark) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
    var btn = byId('theme-toggle'); if (btn) btn.textContent = dark ? '☀️' : '🌙';
  }
  function initTheme() {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark');
    byId('theme-toggle').addEventListener('click', function () {
      var dark = document.documentElement.getAttribute('data-theme') !== 'dark';
      applyTheme(dark);
      try { localStorage.setItem(THEME_KEY_LOCAL, dark ? 'dark' : 'light'); } catch (e) {}
    });
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', function (e) {
        var saved = null; try { saved = localStorage.getItem(THEME_KEY_LOCAL); } catch (err) {}
        if (!saved) applyTheme(e.matches);
      });
    }
  }

  /* ---------------- 事件绑定 ---------------- */
  function bind() {
    byId('top-nav').addEventListener('click', function (e) {
      var btn = e.target.closest('.nav-btn'); if (btn) setView(btn.getAttribute('data-view'));
    });
    byId('chapter-grid').addEventListener('click', function (e) {
      var card = e.target.closest('.chapter-card'); if (card) openChapter(Number(card.getAttribute('data-ch')));
    });
    byId('btn-review-back').addEventListener('click', renderReviewHome);
    byId('btn-study-chapter').addEventListener('click', function () {
      var ch = byId('review-detail').getAttribute('data-current-ch');
      byId('quiz-chapter').value = ch;
      setView('quiz'); updateFilterCount(); startQuiz();
    });

    byId('quiz-modes').addEventListener('click', function (e) {
      var chip = e.target.closest('.chip'); if (!chip) return;
      byId('quiz-modes').querySelectorAll('.chip').forEach(function (c) { c.classList.remove('active'); });
      chip.classList.add('active'); updateFilterCount();
    });
    byId('quiz-chapter').addEventListener('change', updateFilterCount);
    byId('quiz-type').addEventListener('change', updateFilterCount);
    ['quiz-scope', 'quiz-limit'].forEach(function (id) {
      var el = byId(id); if (el) el.addEventListener('change', updateFilterCount);
    });
    byId('quiz-opt-shuffle').addEventListener('change', function () { setOptShuffle(this.checked); });
    byId('btn-quiz-start').addEventListener('click', function () { startQuiz(); });
    byId('btn-quiz-wrong').addEventListener('click', function () {
      var ids = wrongIds();
      if (!ids.length) { alert('错题本是空的——先做几道题，答错的会自动进来。'); return; }
      startQuiz(ids.map(function (id) { return BY_ID[id]; }).filter(Boolean));
    });

    // 练习页工具栏
    byId('practice-modes').addEventListener('click', function (e) {
      var chip = e.target.closest('.chip');
      if (!chip) return;
      setQuizMode(chip.getAttribute('data-mode'));
      applyPracticeFilter();
    });
    ['p-chapter', 'p-type', 'p-scope', 'p-limit'].forEach(function (id) {
      var el = byId(id); if (el) el.addEventListener('change', applyPracticeFilter);
    });
    byId('p-shuffle').addEventListener('change', applyPracticeFilter);
    byId('p-opt-shuffle').addEventListener('change', function () {
      setOptShuffle(this.checked);
      applyPracticeFilter();
    });
    byId('btn-p-restart').addEventListener('click', function () { startQuiz(); });
    byId('btn-p-notes-export').addEventListener('click', exportNotes);
    byId('btn-p-notes-import').addEventListener('click', function () { byId('notes-file').click(); });
    byId('btn-quiz-exit').addEventListener('click', function () {
      flushNote();
      byId('quiz-card').classList.add('hidden'); byId('quiz-home').classList.remove('hidden');
      setScopeNote(true);
      updateFavCounts(); updateFilterCount(); renderStats();
    });
    byId('btn-quiz-finish').addEventListener('click', function () { finishQuiz(); });
    byId('btn-submit').addEventListener('click', function () { recordAnswer(false); });
    byId('btn-peek').addEventListener('click', function () { recordAnswer(true); });
    byId('btn-next').addEventListener('click', function () { go(1); });
    byId('btn-prev').addEventListener('click', function () { go(-1); });
    byId('btn-ai-ds').addEventListener('click', function () { askAI('deepseek'); });
    byId('btn-ai-qw').addEventListener('click', function () { askAI('qwen'); });

    // 快捷键：1-4 选项 / Enter 提交或下一题 / 0 看答案 / ←→ 翻题
    document.addEventListener('keydown', function (e) {
      if (byId('quiz-card').classList.contains('hidden')) return;
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'textarea') return;   // 编程作答区 / 笔记里回车就是换行
      if (tag === 'input' && e.target.type === 'text') {
        if (e.key === 'Enter') { e.preventDefault(); if (!session.revealed) recordAnswer(false); else go(1); }
        return;
      }
      if (tag === 'input' || tag === 'select') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var cur = session.list[session.idx];
      if (/^[1-8]$/.test(e.key) && !session.revealed && cur && isChoice(cur)) {
        var opt = byId('question-card').querySelector('.option[data-key="' + LETTERS[Number(e.key) - 1] + '"]');
        if (opt) { opt.click(); }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!session.revealed) recordAnswer(false); else go(1);
      } else if (e.key === '0') {
        e.preventDefault(); if (!session.revealed) recordAnswer(true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault(); go(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault(); go(1);
      }
    });

    byId('btn-retry').addEventListener('click', function () { startQuiz(session.list); });
    byId('btn-next-group').addEventListener('click', function () {
      if (byId('btn-next-group').disabled) return;
      setView('quiz'); startQuiz();
    });
    byId('btn-retry-wrong-2').addEventListener('click', function () {
      var ids = wrongIds();
      if (!ids.length) return;
      setView('quiz'); startQuiz(ids.map(function (id) { return BY_ID[id]; }).filter(Boolean));
    });
    byId('btn-summary-home').addEventListener('click', function () {
      byId('quiz-summary').classList.add('hidden'); byId('quiz-home').classList.remove('hidden');
      setScopeNote(true);
      updateFavCounts(); updateFilterCount(); renderStats();
    });

    byId('btn-notes-export').addEventListener('click', exportNotes);
    byId('btn-notes-import').addEventListener('click', function () { byId('notes-file').click(); });
    byId('notes-file').addEventListener('change', function () {
      if (this.files && this.files[0]) importNotes(this.files[0]);
      this.value = '';
    });

    byId('btn-export').addEventListener('click', exportData);
    byId('btn-import').addEventListener('click', function () { byId('import-file').click(); });
    byId('import-file').addEventListener('change', function () {
      if (this.files && this.files[0]) importData(this.files[0]);
      this.value = '';
    });
    byId('btn-reset').addEventListener('click', function () {
      if (!confirm('确定清空所有进度、收藏和错题记录？此操作不可撤销，建议先导出备份。')) return;
      progress = {}; favs = []; drafts = {}; saveProgress(); saveFavs(); saveDrafts();
      renderStats(); updateFavCounts();
    });
  }

  /* ---------------- 初始化 ---------------- */
  function init() {
    // 章节下拉
    var sel = byId('quiz-chapter');
    var psel = byId('p-chapter');
    CHAPTERS.forEach(function (c) {
      var o = document.createElement('option'); o.value = String(c.chapter);
      o.textContent = '第 ' + c.chapter + ' 章 · ' + c.title; sel.appendChild(o);
      var o2 = document.createElement('option'); o2.value = String(c.chapter);
      o2.textContent = '第 ' + c.chapter + ' 章'; psel.appendChild(o2);
    });
    initTheme(); bind(); bindBig(); syncOptShuffleUI(); updateFavCounts(); updateFilterCount(); updateNoteCount(); renderReviewHome(); renderBig(); renderBankMeta();
    // 对外暴露，便于自动化验收
    window.PPR = {
      setView: setView, startQuiz: startQuiz, openChapter: openChapter,
      getProgress: function () { return progress; },
      getBank: function () { return BANK; },
      getChapters: function () { return CHAPTERS; },
      judge: judge, normBlank: normBlank,
      getNotes: function () { return notes; },
      syncPracticeToolbar: syncPracticeToolbar,
      getSession: function () { return session; },
      go: go, askAI: askAI, buildPrompt: function (q) { return pickPrompt(q || session.list[session.idx]); },
      renderQuestion: renderQuestion,
      getOptShuffle: function () { return optShuffle; },
      setOptShuffle: setOptShuffle,
      presentQuestion: presentQuestion,
      getDrafts: function () { return drafts; },
      revealSelf: revealSelf,
      recordSelfGrade: recordSelfGrade,
      typeOf: function (id) { return (BY_ID[id] || {}).type; }
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
