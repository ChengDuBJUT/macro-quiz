/* 宏观经济学复习站验收：node tools/check_macro.js [url]
   覆盖：数据层 / 章节精读 / 公式与对比表 / 单选判分 / 填空判分 / 多选简答自评 /
        看答案 / 收藏 / 错题 / 选项乱序 / 统计 / 大题 / AI prompt / 控制台零错误 */
const puppeteer = require('C:/Users/djej/.workbuddy/binaries/node/workspace/node_modules/puppeteer');
const URL = process.argv[2] || 'http://127.0.0.1:8899/index.html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = [], bad = [];
function check(cond, label, detail) {
  (cond ? ok : bad).push(label + (detail !== undefined ? ' → ' + detail : ''));
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true, args: ['--no-sandbox']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1360, height: 1000 });
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await sleep(400);

  // ---------- 1. 数据层 ----------
  const d = await page.evaluate(() => {
    const R = window.REVIEW_DATA || [], Q = window.PPT_QUESTIONS || [], B = window.EXAM_BIG || {}, M = window.BANK_META || {};
    return {
      chapters: R.length,
      chapterIds: R.map(c => c.chapter),
      sections: R.reduce((s, c) => s + (c.sections || []).length, 0),
      points: R.reduce((s, c) => s + c.sections.reduce((t, x) => t + (x.points || []).length, 0), 0),
      formulaSections: R.reduce((s, c) => s + c.sections.filter(x => (x.code || []).length).length, 0),
      mindSections: R.filter(c => c.sections.some(x => x.title.includes('知识地图'))).length,
      total: Q.length,
      single: Q.filter(q => q.type === 'single').length,
      multiple: Q.filter(q => q.type === 'multiple').length,
      blank: Q.filter(q => q.type === 'blank').length,
      essay: Q.filter(q => q.type === 'essay').length,
      covered: new Set(Q.map(q => q.chapter)).size,
      uniqueIds: new Set(Q.map(q => q.id)).size,
      badOpts: Q.filter(q => (q.type === 'single' || q.type === 'multiple') && q.options.some(o => !/^[A-Z]\.\s*\S/.test(o))).length,
      badAns: Q.filter(q => q.type === 'single' && !/[A-H]/.test(q.answer)).length,
      badMultiAns: Q.filter(q => q.type === 'multiple' &&
        (!Array.isArray(q.answer) || q.answer.length < 2 || q.answer.some(x => !/^[A-H]$/.test(x)))).length,
      noAnalysis: Q.filter(q => !q.analysis).length,
      fullParen: Q.filter(q => q.type === 'blank' && /（[^）]+）/.test(q.answerText || '')).length,
      fullParenOk: Q.filter(q => q.type === 'blank' && /（[^）]+）/.test(q.answerText || '') &&
        Array.isArray(q.answer) &&
        [...q.answerText.matchAll(/（([^）]+)）/g)].every(m =>
          q.answer.some(a => a.split(/[；;]/).some(part => part.trim() === m[1].trim()))) &&
        q.answer.some(a => !/（[^）]+）/.test(a))).length,
      halfParen: Q.filter(q => q.type === 'blank' && /\([^)]+\)/.test(q.answerText || '')).length,
      halfParenOk: Q.filter(q => q.type === 'blank' && /\([^)]+\)/.test(q.answerText || '') &&
        q.answer.every(a => /\([^)]+\)/.test(a))).length,
      bigGroups: (B.groups || []).length,
      bigTags: (B.groups || []).map(g => g.tag || '').join(','),
      bigHasMulti: JSON.stringify(B).includes('多选'),
      bigItemIds: new Set((B.groups || []).reduce((a, g) => a.concat((g.items || []).map(i => i.id)), [])).size,
      bigItems: (B.groups || []).reduce((s, g) => s + (g.items || []).length, 0),
      metaCounts: M.counts, metaTotal: M.total,
      hasMysqlText: document.body.innerText.includes('MySQL')
    };
  });
  check(d.chapters === 8, '8 个章节', d.chapters);
  check(d.chapterIds.join(',') === '9,10,11,12,13,14,15,16', '章号 9–16', d.chapterIds.join(','));
  check(d.total === 157, '题库 157 题', d.total);
  check(d.single === 84 && d.multiple === 16 && d.blank === 21 && d.essay === 36,
    '题型分布 84/16/21/36', [d.single, d.multiple, d.blank, d.essay].join('/'));
  check(d.covered === 8, '题库覆盖全部 8 章', d.covered);
  check(d.uniqueIds === d.total, '题目 ID 唯一', d.uniqueIds);
  check(d.badOpts === 0, '选择题选项均带字母前缀', d.badOpts);
  check(d.badAns === 0, '单选答案为字母', d.badAns);
  check(d.badMultiAns === 0, '多选答案为≥2个字母数组', d.badMultiAns);
  check(d.noAnalysis === 0, '每题都有解析', d.noAnalysis);
  check(d.fullParen === 3 && d.fullParen === d.fullParenOk,
    '全角括号内外两种写法都算对', d.fullParenOk + '/' + d.fullParen);
  check(d.halfParen === 1 && d.halfParen === d.halfParenOk,
    '半角语法括号保留', d.halfParenOk + '/' + d.halfParen);
  check(d.points > 100, '知识点数量 >100', d.points);
  check(d.formulaSections === 8, '8 章都有公式速查', d.formulaSections);
  check(d.mindSections === 8, '8 章都有知识地图', d.mindSections);
  check(d.bigGroups === 3 && d.bigItems === 37 && d.bigItemIds === 37, '大题 3 组 37 题', d.bigGroups + '/' + d.bigItems);
  check(d.bigTags === '名词解释,计算题,论述题', '大题按名解/计算/论述分组', d.bigTags);
  check(!d.bigHasMulti, '大题不含多选题');
  check(d.metaTotal === d.total, '元信息题量一致', d.metaTotal);
  check(!d.hasMysqlText, '页面无 MySQL 残留文案');

  // ---------- 2. 章节精读 ----------
  await page.evaluate(() => window.PPR.openChapter(9));
  await sleep(200);
  const rev = await page.evaluate(() => {
    const el = document.getElementById('review-detail-body');
    return {
      visible: !document.getElementById('review-detail').classList.contains('hidden'),
      title: el.querySelector('.detail-head h2') ? el.querySelector('.detail-head h2').textContent : '',
      sections: el.querySelectorAll('.section-block').length,
      points: el.querySelectorAll('.point-list li').length,
      tips: el.querySelectorAll('.tips-box .tip').length,
      codes: el.querySelectorAll('pre.code-box').length,
      text: el.innerText.slice(0, 200)
    };
  });
  check(rev.visible, '章节详情页可见');
  check(rev.sections >= 5, '第9章小节数 >=5', rev.sections);
  check(rev.points > 0, '第9章知识点已渲染', rev.points);
  check(rev.tips > 0, '第9章详解/例子已渲染', rev.tips);
  check(rev.codes > 0, '第9章公式已渲染', rev.codes);
  check(rev.title.includes('宏观经济'), '章节标题正确', rev.title);

  // ---------- 3. 单选：答对 / 答错 / 看答案 ----------
  await page.evaluate(() => {
    document.getElementById('btn-review-back').click();
    window.PPR.setView('quiz');
    document.getElementById('quiz-chapter').value = 'all';
    document.getElementById('quiz-type').value = 'single';
    const singles = window.PPR.getBank().filter(q => q.type === 'single');
    window.PPR.startQuiz(singles.slice(0, 3));
  });
  await sleep(250);
  const q1 = await page.evaluate(() => {
    const s = window.PPR.getSession(), q = s.list[s.idx];
    return { type: q.type, answer: q.answer, opts: document.querySelectorAll('#options .option').length,
             stem: document.querySelector('.q-stem').textContent.slice(0, 40) };
  });
  check(q1.type === 'single', '练习首题为单选', q1.type);
  check(q1.opts >= 4, '单选项渲染', q1.opts);
  // 用已答记录锁定乱序：先取当前展示副本答案，点它
  await page.evaluate(() => {
    const s = window.PPR.getSession(), q = s.list[s.idx];
    const el = document.querySelector('#options .option[data-key="' + q.answer + '"]');
    el.click();
    document.getElementById('btn-submit').click();
  });
  await sleep(150);
  const r1 = await page.evaluate(() => ({
    verdict: document.querySelector('#answer-panel .verdict').textContent,
    correct: (document.querySelector('#answer-panel .verdict').className || '').includes('ok'),
    progress: Object.keys(window.PPR.getProgress()).length,
    ansText: document.querySelector('#answer-panel .answer-box').textContent
  }));
  check(/✓ 回答正确/.test(r1.verdict), '单选答对判定', r1.verdict);
  check(r1.progress === 1, '进度已记录', r1.progress);

  // 翻到下一题，点「不会·看答案」
  await page.evaluate(() => { window.PPR.go(1); document.getElementById('btn-peek').click(); });
  await sleep(150);
  const r2 = await page.evaluate(() => ({
    verdict: document.querySelector('#answer-panel .verdict').textContent,
    progress: Object.keys(window.PPR.getProgress()).length,
    wrongChip: document.getElementById('chip-wrong-n').textContent
  }));
  check(/不会 · 已看答案/.test(r2.verdict), '看答案判定', r2.verdict);
  check(Number(r2.wrongChip) >= 1, '看答案进错题本', r2.wrongChip);

  // ---------- 3.5 多选：点选 / 全对判分 / 少选判错 / 乱序 ----------
  await page.evaluate(() => {
    const ms = window.PPR.getBank().filter(q => q.type === 'multiple');
    window.PPR.startQuiz(ms.slice(0, 1));
  });
  await sleep(200);
  const m1 = await page.evaluate(() => {
    const s = window.PPR.getSession(), q = s.list[s.idx];
    return {
      type: q.type, isMulti: document.getElementById('options').classList.contains('is-multi'),
      optCount: document.querySelectorAll('#options .option').length,
      hint: (document.querySelector('.multi-hint') || {}).textContent || '',
      boxes: document.querySelectorAll('.multi-box').length,
      answerKeys: q.answer.slice()
    };
  });
  check(m1.type === 'multiple', '练习首题为多选', m1.type);
  check(m1.isMulti && m1.boxes > 0, '多选显示方框样式', m1.boxes);
  check(m1.optCount >= 4, '多选项渲染', m1.optCount);
  check(m1.hint.includes('多选'), '多选提示文案', m1.hint.slice(0, 30));
  // 全选对
  await page.evaluate(() => {
    const q = window.PPR.getSession().list[0];
    q.answer.forEach(k => document.querySelector('#options .option[data-key="' + k + '"]').click());
    document.getElementById('btn-submit').click();
  });
  await sleep(120);
  const m2 = await page.evaluate(() => ({
    verdict: document.querySelector('#answer-panel .verdict').textContent,
    correctCount: document.querySelectorAll('#options .option.correct').length,
    mine: document.querySelector('#answer-panel .box').textContent.slice(0, 40)
  }));
  check(/✓ 回答正确/.test(m2.verdict), '多选全对判定', m2.verdict);
  check(m2.correctCount >= 2, '多选正确项标绿', m2.correctCount);
  // 少选判错：换一道没做过的多选题（第 2、3 题里挑），只选一个正确项
  await page.evaluate(() => {
    const p = window.PPR.getProgress();
    const ms = window.PPR.getBank().filter(q => q.type === 'multiple' && !p[q.id]);
    window.PPR.startQuiz(ms.slice(0, 1));
  });
  await sleep(180);
  const m3 = await page.evaluate(() => {
    const q = window.PPR.getSession().list[0];
    document.querySelector('#options .option[data-key="' + q.answer[0] + '"]').click();
    document.getElementById('btn-submit').click();
    return { verdict: document.querySelector('#answer-panel .verdict').textContent,
             wrongCount: document.querySelectorAll('#options .option.wrong').length,
             full: q.answer.length };
  });
  check(/✗ 回答不正确/.test(m3.verdict), '多选少选判错', m3.verdict + '（应选项 ' + m3.full + ' 个）');
  // 乱序后答案跟着字母搬家
  const m4 = await page.evaluate(() => {
    const q = window.PPR.getBank().find(x => x.type === 'multiple');
    window.PPR.setOptShuffle(true);
    // 清掉该答题记录，强制重新乱序
    const p = window.PPR.getProgress(); delete p[q.id];
    const v = window.PPR.presentQuestion(q);
    return { base: q.answer.slice().sort().join(''), got: v.answer.slice().sort().join(''),
             sameCount: v.answer.length, orderLen: (v._order || []).length };
  });
  check(m4.got.length === m4.base.length && m4.orderLen >= 4, '多选乱序后答案数量不变', m4.base + '->' + m4.got);
  check(/^[A-H]+$/.test(m4.got), '多选乱序答案为字母', m4.got);

  // ---------- 4. 填空判分 ----------
  await page.evaluate(() => {
    const blanks = window.PPR.getBank().filter(q => q.type === 'blank');
    window.PPR.startQuiz(blanks.slice(0, 1));
  });
  await sleep(200);
  const blankRes = await page.evaluate(() => {
    const q = window.PPR.getSession().list[0];
    const input = document.getElementById('blank-input');
    input.value = Array.isArray(q.answer) ? q.answer[0] : q.answer;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btn-submit').click();
    return {
      verdict: document.querySelector('#answer-panel .verdict').textContent,
      norm: window.PPR.normBlank('实际 GDP') === window.PPR.normBlank('实际GDP')
    };
  });
  check(/✓ 回答正确/.test(blankRes.verdict), '填空答对判定', blankRes.verdict);
  check(blankRes.norm, '填空归一化忽略空格');

  // 全角括号内外等价：写括号里的文字也判对（10-15）
  await page.evaluate(() => window.PPR.startQuiz([window.PPR.getBank().find(x => x.id === '10-15')]));
  await sleep(180);
  const innerRes = await page.evaluate(() => {
    const input = document.getElementById('blank-input');
    input.value = '复利贴现的年数';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btn-submit').click();
    return document.querySelector('#answer-panel .verdict').textContent;
  });
  check(/✓ 回答正确/.test(innerRes), '写全角括号内的写法判对', innerRes);

  // 半角语法括号不能省（10-12：1/(1−b)）
  await page.evaluate(() => window.PPR.startQuiz([window.PPR.getBank().find(x => x.id === '10-12')]));
  await sleep(180);
  const halfRes = await page.evaluate(() => {
    const input = document.getElementById('blank-input');
    input.value = '1/1−b';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('btn-submit').click();
    return document.querySelector('#answer-panel .verdict').textContent;
  });
  check(/✗ 回答不正确/.test(halfRes), '省略半角语法括号判错', halfRes);

  // ---------- 5. 简答自评 ----------
  await page.evaluate(() => {
    const essays = window.PPR.getBank().filter(q => q.type === 'essay');
    window.PPR.startQuiz(essays.slice(0, 2));
  });
  await sleep(200);
  const es = await page.evaluate(() => {
    const ta = document.getElementById('code-input');
    const hasTa = !!ta;
    if (ta) { ta.value = '我的作答要点'; ta.dispatchEvent(new Event('input', { bubbles: true })); }
    document.getElementById('btn-submit').click();
    return { hasTa, verdict: document.querySelector('#answer-panel .verdict').textContent,
             selfBtns: document.querySelectorAll('#answer-panel .sg-btn').length,
             ref: document.querySelector('#answer-panel .answer-box').textContent.slice(0, 60),
             btnText: document.getElementById('btn-submit').textContent };
  });
  check(es.hasTa, '简答有多行作答框');
  check(/参考答案已展开/.test(es.verdict), '简答先展开答案待自评', es.verdict);
  check(es.selfBtns === 2, '自评按钮 会做/不会', es.selfBtns);
  check(es.btnText.includes('对照参考答案'), '提交按钮文案正确', es.btnText);
  await page.evaluate(() => document.querySelector('#answer-panel .sg-btn.no').click());
  await sleep(120);
  const es2 = await page.evaluate(() => ({
    verdict: document.querySelector('#answer-panel .verdict').textContent,
    mineSaved: Object.values(window.PPR.getProgress()).some(p => p.self && p.ok === 0)
  }));
  check(/自评：没做出来/.test(es2.verdict), '自评"不会"判定', es2.verdict);
  check(es2.mineSaved, '自评结果写入进度');

  // ---------- 6. 选项乱序 ----------
  const shuf = await page.evaluate(() => {
    const q = window.PPR.getBank().find(x => x.type === 'single');
    const a = window.PPR.presentQuestion(q), b = window.PPR.presentQuestion(q);
    return { base: q.options.map(o => o.slice(0, 1)).join(''),
             a: a.options.map(o => o.slice(0, 1)).join(''),
             answerA: a.answer, hasOrder: Array.isArray(a._order) };
  });
  check(shuf.hasOrder, '乱序副本带顺序记录');
  check(/[A-H]/.test(shuf.answerA), '乱序后答案是字母', shuf.answerA);

  // ---------- 7. 统计 / 大题 / AI prompt ----------
  await page.evaluate(() => window.PPR.setView('stats'));
  await sleep(150);
  const st = await page.evaluate(() => ({
    cards: document.querySelectorAll('#stats-overview .stat').length,
    chapters: document.querySelectorAll('#stats-chapters .stat-chapter').length,
    text: document.getElementById('stats-chapters').innerText.slice(0, 80)
  }));
  check(st.cards === 4, '统计概览 4 项', st.cards);
  check(st.chapters === 8, '统计覆盖 8 章', st.chapters);

  await page.evaluate(() => window.PPR.setView('essay'));
  await sleep(150);
  const big = await page.evaluate(() => ({
    groups: document.querySelectorAll('#big-tabs .chip').length,
    cards: document.querySelectorAll('#big-list .big-card').length,
    stats: document.querySelectorAll('#big-stats .stat').length,
    tags: [...new Set([...document.querySelectorAll('#big-list .big-tag')].map(e => e.textContent))].join(','),
    noSyllabus: document.getElementById('syllabus').classList.contains('hidden')
  }));
  check(big.groups === 4, '大题 tab 含全部+3题型', big.groups);
  check(big.cards === 37, '大题卡片 37', big.cards);
  check(big.tags === '名词解释,计算题,论述题', '大题卡片标签为名解/计算/论述', big.tags);
  check(big.noSyllabus, '空考纲自查已隐藏');

  const ai = await page.evaluate(() => {
    const q = window.PPR.getBank().find(x => x.type === 'single');
    const p = window.PPR.buildPrompt(q);
    const t = (p && p.prompt) || String(p || '');
    return { hasCourse: t.includes('宏观经济学'), hasQ: t.includes(q.stem.slice(0, 20)), noMysql: !t.includes('MySQL') };
  });
  check(ai.hasCourse && ai.hasQ && ai.noMysql, 'AI prompt 文案正确');

  check(errs.length === 0, '控制台无错误', errs.slice(0, 3).join(' | '));

  await browser.close();
  console.log('\n========== 宏观经济学复习站验收 ==========');
  console.log('通过 ' + ok.length + ' 项');
  ok.forEach(x => console.log('  ✓ ' + x));
  if (bad.length) {
    console.log('\n失败 ' + bad.length + ' 项');
    bad.forEach(x => console.log('  ✗ ' + x));
    process.exit(1);
  } else {
    console.log('\n全部通过 ✓');
  }
})().catch(e => { console.error(e); process.exit(1); });
