#!/usr/bin/env python3
"""最小文案适配：把 MySQL 站点模板的写死文案改成宏观经济学版。不动任何布局/交互。"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def patch(path, pairs):
    p = os.path.join(ROOT, path)
    with open(p, "r", encoding="utf-8") as f:
        s = f.read()
    for old, new in pairs:
        if old not in s:
            print("  [警告] 未找到:", old[:60])
            continue
        s = s.replace(old, new)
    with open(p, "w", encoding="utf-8") as f:
        f.write(s)
    print("  已适配", path)


patch("index.html", [
    ("<title>MySQL 课件精读 · 复习站</title>", "<title>宏观经济学 · 复习站</title>"),
    ("<h1>MySQL 课件精读 · 复习站</h1>", "<h1>宏观经济学 · 复习站</h1>"),
    ("《数据库技术与应用》第 1–7 章 · 精读梳理 + 考纲题库（选择 / 填空 / 编程 / 问答）",
     "马工程《西方经济学（第二版）下册》· 第 9–16 章 · 章节精读 + 题库（单选 / 填空 / 多选 / 简答）"),
    ("按章浏览 PPT 的结构化知识点：学习目标、各小节要点、关键代码与易错提示，每条都标注课件页码，方便回查原 PPT。",
     "按章浏览教材的结构化知识点：学习目标、各小节要点、公式速查、易混概念对比表与本章知识地图，先读懂章节再刷题。"),
    ("选择 / 填空即时判分；编程 / 问答先自己写，再对照参考答案自评「会做 / 不会」。错题、收藏、草稿和进度只存本机浏览器，不上传。",
     "单选 / 填空即时判分；多选 / 简答先自己写，再对照参考答案自评「会做 / 不会」。错题、收藏、草稿和进度只存本机浏览器，不上传。"),
    ('            <option value="code">编程题</option>\n', ''),
    ("选择 / 填空即时判分；编程 / 问答写完点「对照参考答案」自评。",
     "单选 / 填空即时判分；多选 / 简答写完点「对照参考答案」自评。"),
    ('                <option value="code">编程</option>\n', ''),
    ("期末大题的来源：问答题 20 分（老师复习 PPT 点名的考点）+ 编程题 60 分（六个实验）。先自己写一遍，再展开参考答案对照——写不出来的地方就是明天的复习重点。",
     "按章整理的简答与多选题：先自己写一遍答题要点，再展开参考答案对照——写不出来的地方就是明天的复习重点。"),
    ("数据源：按期末考纲重编的题库（同学整理）+ 课件第 1–7 章精读 + 实验一~六作业",
     "数据源：宏观经济学复习平台 data.js（依据马工程《西方经济学》下册第 9–16 章编写）"),
])

patch("app.js", [
    ("/* MySQL 课件精读 · 复习站 —— 交互逻辑", "/* 宏观经济学 · 复习站 —— 交互逻辑"),
    ("var TYPE_LABEL = { single: '单选题', blank: '填空题', code: '编程题', essay: '问答题' };",
     "var TYPE_LABEL = { single: '单选题', blank: '填空题', code: '编程题', essay: '简答/多选题' };"),
    ("var drafts = loadJSON(DRAFT_KEY, {});   // { qid: '我写的 SQL / 答题要点' }",
     "var drafts = loadJSON(DRAFT_KEY, {});   // { qid: '我写的答题要点' }"),
    ("'我在复习 MySQL 数据库课程，这道题我已经做过了。请像助教一样帮我把这道题讲透，别再替我重答一遍。'",
     "'我在复习宏观经济学课程，这道题我已经做过了。请像助教一样帮我把这道题讲透，别再替我重答一遍。'"),
    ("'我在复习 MySQL 数据库课程，这道题还没动笔。请像助教一样点一下我思路，先别把答案直接给我。'",
     "'我在复习宏观经济学课程，这道题还没动笔。请像助教一样点一下我思路，先别把答案直接给我。'"),
    ("L.push('课件解析：' + clipText(String(q.analysis), cap.ans));",
     "L.push('题目解析：' + clipText(String(q.analysis), cap.ans));"),
    ("'这题没有课件标准答案，请你直接看我的答案：说清哪里对、哪里不到位或者漏了什么，再补上我没想到的点。中文口语，三四段话。'",
     "'这题没有标准答案，请你直接看我的答案：说清哪里对、哪里不到位或者漏了什么，再补上我没想到的点。中文口语，三四段话。'"),
    ("app: 'mysql-quiz', kind: 'notes', version: 1,", "app: 'macro-quiz', kind: 'notes', version: 1,"),
    ("a.download = 'mysql-quiz-notes-' + stamp + '.json';", "a.download = 'macro-quiz-notes-' + stamp + '.json';"),
    ("(q.page ? ' · 课件 P' + esc(q.page) : ' · 题库（按期末考纲重编）')",
     "(q.page ? ' · 课件 P' + esc(q.page) : ' · 教材第 ' + q.chapter + ' 章题库')"),
    # renderBankMeta 整段替换（避免写死的 53 道/1–7 章）
    ("note.innerHTML = '题库换成按考纲重编的 <b>' + BANK.length + '</b> 道：单选 ' + c.single +\n"
     "        ' · 填空 ' + c.blank + ' · 编程 ' + c.code + ' · 问答 ' + c.essay +\n"
     "        '（每题标了 基础 / 重点 / 必考）；章节精读仍是课件第 1–7 章的结构化梳理；「考试大题」53 道单独成块，未改动。';",
     "note.innerHTML = '题库共 <b>' + BANK.length + '</b> 道：单选 ' + c.single +\n"
     "        ' · 填空 ' + c.blank + ' · 简答/多选 ' + c.essay +\n"
     "        '（覆盖马工程教材第 9–16 章）；章节精读是各章结构化梳理 + 公式速查 + 易混对比表；「考试大题」按章整理简答与多选。';"),
    ("'编程 / 问答写完点「对照参考答案」，自己点「会做 / 不会」——点「不会」自动进错题本。';",
     "'多选 / 简答写完点「对照参考答案」，自己点「会做 / 不会」——点「不会」自动进错题本。';"),
    ("'<span class=\"big-tag\">' + (g.kind === 'qa' ? '问答题' : '编程题') + '</span>' +",
     "'<span class=\"big-tag\">' + (g.kind === 'qa' ? '简答/多选' : '编程题') + '</span>' +"),
    ("var html = '<div class=\"syl-head\"><h3>考纲自查 · 复习 PPT 点名的 12 个点</h3>' +\n"
     "      '<p class=\"tiny-note\">老师在第 3 页列出的考点，逐个核对有没有题目兜住；点任意一行直接跳到对应的问答题。</p></div>' +",
     "var html = '<div class=\"syl-head\"><h3>章节速览</h3>' +\n"
     "      '<p class=\"tiny-note\">按章梳理的复习主线，点任意一行直接跳到对应章节的简答题。</p></div>' +"),
])
