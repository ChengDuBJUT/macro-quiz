#!/usr/bin/env python3
"""把 tools/source/macro.json 转成站点使用的四个数据文件。

映射原则（尽量不动 app.js 的格式）：
  PPT_QUESTIONS : 单选->single(自动判分) 多选->essay(参考答案+自评) 填空->blank 简答->essay
  REVIEW_DATA   : 章节 + outline/points + 公式 + 详解/例子 + 对比表 + 思维导图
  BANK_META     : 题量与考试提示
  EXAM_BIG      : 宏观没有实验作业，用每章的简答/论述题作为「考试大题」分组
"""
import json
import os
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
SRC = os.path.join(HERE, "source", "macro.json")

LETTERS = "ABCDEFGH"
TYPE_MAP = {"单选": "single", "多选": "essay", "填空": "blank", "简答": "essay"}


def jdump(obj, indent=1):
    return json.dumps(obj, ensure_ascii=False, indent=indent)


def write_js(path, header, varname, obj):
    with open(path, "w", encoding="utf-8") as f:
        f.write("/* %s */\n" % header)
        f.write("window.%s = %s;\n" % (varname, jdump(obj)))
    print("  写出", os.path.basename(path), os.path.getsize(path), "bytes")


def clean_no(text):
    """去掉题号前缀 '第九章 ' 这类，标题栏会自己拼 '第 N 章'。"""
    import re
    return re.sub(r"^第[一二三四五六七八九十百]+章\s*", "", str(text or "")).strip()


def opt_body(o):
    import re
    return re.sub(r"^[A-Za-z][.、．)]\s*", "", str(o or "")).strip()


def build_questions(chapters):
    bank = []
    stats = Counter()
    for c in chapters:
        ch = c["id"]
        ch_title = clean_no(c["title"])
        for q in c["questions"]:
            qt = q.get("type", "单选")
            st = TYPE_MAP.get(qt, "essay")
            item = {
                "id": str(q["id"]),
                "chapter": ch,
                "chapterTitle": ch_title,
                "type": st,
                "level": q.get("level") or "基础",
                "stem": str(q.get("stem") or "").strip(),
            }
            if q.get("core"):
                item["level"] = "重点"      # 必考/核心题在题卡上高亮
            if st == "single":
                opts = [opt_body(o) for o in (q.get("options") or [])]
                item["options"] = [LETTERS[i] + ". " + o for i, o in enumerate(opts)]
                ans = q.get("answer")
                if isinstance(ans, int) and 0 <= ans < len(opts):
                    item["answer"] = LETTERS[ans]
                else:
                    item["answer"] = str(ans)
                # 逐选项解析合并进 analysis，选项乱序后仍然可读
                notes = q.get("optNotes") or []
                extra = " ".join(str(n) for n in notes if n)
                analysis = str(q.get("explain") or "").strip()
                if extra:
                    analysis = (analysis + "  " + extra).strip()
                item["analysis"] = analysis
            elif st == "blank":
                ans = q.get("answer")
                arr = ans if isinstance(ans, list) else [ans]
                item["answer"] = [str(x) for x in arr if x is not None]
                item["answerText"] = " / ".join(str(x) for x in arr if x is not None)
                item["analysis"] = str(q.get("explain") or "").strip()
            else:  # essay：多选 + 简答，参考答案 + 自评
                opts = [opt_body(o) for o in (q.get("options") or [])]
                ans = q.get("answer")
                if isinstance(ans, list) and opts:
                    picked = [LETTERS[i] + ". " + opts[i] for i in ans if isinstance(i, int) and 0 <= i < len(opts)]
                    ref = "正确选项：" + "、".join(picked)
                    if q.get("answerText"):
                        ref += "\n" + str(q["answerText"])
                elif opts and isinstance(ans, int) and 0 <= ans < len(opts):
                    ref = "正确选项：" + LETTERS[ans] + ". " + opts[ans]
                else:
                    ref = str(ans if ans is not None else (q.get("answerText") or ""))
                if opts:
                    item["options"] = [LETTERS[i] + ". " + o for i, o in enumerate(opts)]
                    item["stem"] = item["stem"] + "\n（多选题，请选出所有正确项）"
                item["answerText"] = ref
                notes = q.get("optNotes") or []
                extra = " ".join(str(n) for n in notes if n)
                analysis = str(q.get("explain") or "").strip()
                if not analysis:
                    # 有些简答题没有单独的 explain，参考答案本身就是解析
                    analysis = ref
                if extra:
                    analysis = (analysis + "  " + extra).strip()
                item["analysis"] = analysis
            bank.append(item)
            stats[st] += 1
    return bank, stats


def build_review(data, bank):
    chapters = data["CHAPTERS"]
    cmeta = data.get("CHAPTER_META") or {}
    tables = data.get("COMPARE_TABLES") or {}
    minds = data.get("MIND_MAPS") or {}
    details = data.get("POINT_DETAILS") or {}
    tips_extra = data.get("NOTE_CHAPTER_TIPS") or {}
    flow = {str(f.get("id")): f for f in (data.get("CHAPTER_FLOW") or [])}

    counts = Counter(q["chapter"] for q in bank)
    review = []
    for c in chapters:
        ch = c["id"]
        ch_s = str(ch)
        sections = []
        # 思维导图放在最前面，作为本章知识地图（用 tips 呈现）
        mind = minds.get(ch_s)
        if mind:
            lines = [mind.get("title", "本章知识地图")]
            center = str(mind.get("center", "")).replace("\\n", " ")
            if center:
                lines.append("中心：" + center)
            for b in mind.get("branches", []):
                kids = "、".join(str(x) for x in b.get("children", []))
                lines.append("• " + str(b.get("name", "")) + "：" + kids)
            sections.append({
                "id": ch_s + ".0", "title": "本章知识地图",
                "summary": "本章的主线脉络，先看这张图再往下读。",
                "points": [], "tips": lines,
            })

        for i, sec in enumerate(c.get("outline") or [], 1):
            pts = []
            tips = []
            for p in sec.get("points", []):
                term = str(p.get("t", "")).strip()
                if not term:
                    continue
                short = str(p.get("n", "")).strip()
                desc = short
                # 详解 + 例子：正文太长会挤，放到 tips 里按条列
                e = str(p.get("e", "")).strip()
                x = str(p.get("x", "")).strip()
                if e:
                    tips.append(term + " —— " + e)
                if x:
                    tips.append(x)
                pts.append({"term": term, "desc": desc})
            osec = {
                "id": ch_s + "." + str(i),
                "title": str(sec.get("title", "")).strip(),
                "points": pts,
            }
            if tips:
                osec["tips"] = tips
            sections.append(osec)

        # 公式：用 code 块呈现（app.js 会把 sec.code 渲染成 pre.code-box）
        formulas = c.get("formulas") or []
        if formulas:
            sections.append({
                "id": ch_s + ".F", "title": "本章公式速查",
                "summary": "考试常用公式，建议默写。",
                "points": [], "code": [str(f) for f in formulas],
            })

        # 对比表：转成可读文本放 tips
        for t in tables.get(ch_s, []) or []:
            tlines = [str(t.get("title", "")).strip()]
            if t.get("tip"):
                tlines.append(str(t["tip"]))
            cols = [str(x) for x in (t.get("cols") or [])]
            if cols:
                tlines.append("维度：" + " | ".join(cols))
            for row in t.get("rows", []) or []:
                tlines.append("• " + " | ".join(str(x) for x in row))
            sections.append({
                "id": ch_s + ".T" + str(len(sections)),
                "title": str(t.get("title", "对比表")).strip(),
                "points": [], "tips": tlines,
            })

        goals = []
        intro = str(c.get("intro") or "").strip()
        if intro:
            goals.append(intro)
        m = cmeta.get(ch_s) or cmeta.get(ch) or {}
        if m.get("s"):
            goals.append("重要度 ★" + str(m["s"]) + "：" + str(m.get("n", "")))
        note = str(c.get("note") or "").strip()
        if note and note not in goals:
            goals.append(note)
        if tips_extra.get(ch_s):
            goals.append(str(tips_extra[ch_s]))

        fl = flow.get(ch_s) or {}
        review.append({
            "chapter": ch,
            "title": clean_no(c["title"]),
            "short": c.get("short", ""),
            "goals": goals,
            "ideology": "",
            "sections": sections,
            "stars": c.get("stars"),
            "flow": fl.get("line", ""),
            "questionCount": counts.get(ch, 0),
        })
    return review


def build_big(data, bank):
    """宏观没有实验作业；把每章简答/论述题作为考试大题，保留原作答+自评交互。"""
    chapters = data["CHAPTERS"]
    groups = []
    idx = 0
    for c in chapters:
        ch_s = str(c["id"])
        essays = [q for q in c["questions"] if q.get("type") in ("简答", "多选")]
        if not essays:
            continue
        items = []
        for q in essays:
            idx += 1
            ans = q.get("answer")
            ref = str(ans if ans is not None else (q.get("answerText") or "")).strip()
            opts = [opt_body(o) for o in (q.get("options") or [])]
            if isinstance(ans, list) and opts:
                picked = [LETTERS[i] + ". " + opts[i] for i in ans if isinstance(i, int) and 0 <= i < len(opts)]
                ref = "正确选项：" + "、".join(picked) + ("\n" + str(q["answerText"]) if q.get("answerText") else "")
            stem = str(q.get("stem") or "").strip()
            title = clean_no(c["title"])
            # 取题干前 30 字做卡片标题
            short_title = stem if len(stem) <= 30 else stem[:30] + "…"
            items.append({
                "id": "big-" + str(q["id"]),
                "title": short_title,
                "ask": stem + ("（多选题）" if q.get("type") == "多选" else ""),
                "points": [],
                "answer": ref,
                "note": str(q.get("explain") or "").strip(),
            })
        groups.append({
            "id": "ch" + ch_s,
            "kind": "qa",
            "title": "第 " + ch_s + " 章 · " + clean_no(c["title"]),
            "short": "第" + ch_s + "章",
            "desc": str(c.get("intro") or "").strip(),
            "items": items,
        })
    return {
        "updated": "2026-12-14",
        "title": "考试大题",
        "intro": "按章整理的简答与多选题：先自己写要点，再展开参考答案对照，写不出来的就是复习重点。",
        "groups": groups,
        "syllabus": [],
    }


def main():
    with open(SRC, "r", encoding="utf-8") as f:
        data = json.load(f)

    bank, stats = build_questions(data["CHAPTERS"])
    review = build_review(data, bank)
    big = build_big(data, bank)

    book = data.get("BOOK") or {}
    meta = {
        "title": "宏观经济学（马工程《西方经济学》下册）",
        "subtitle": "第九章—第十六章（共 8 章）· 期末复习专用",
        "examTips": [
            "教材范围：马工程重点教材《西方经济学（第二版）下册》下篇宏观经济学，第九章至第十六章，共 8 章。",
            "主线：核算指标（GDP/CPI/失业）→ 收入决定（收入—支出 / IS-LM / AD-AS）→ 失业通胀周期 → 开放经济 → 宏观政策 → 经济增长。",
            "题型：单选 %d 题（即时判分）、填空 %d 题（即时判分）、多选与简答 %d 题（对照参考答案自评）。" % (
                stats.get("single", 0), stats.get("blank", 0), stats.get("essay", 0)),
            "每章开头有知识地图、公式速查与易混概念对比表，建议先读章节精读再刷题；错题会自动进错题本。",
        ],
        "source": "宏观经济学复习平台 data.js（原创题库，依据马工程《西方经济学》下册编写）",
        "counts": dict(stats),
        "total": len(bank),
    }

    write_js(os.path.join(DATA, "questions.js"),
             "自动生成，请勿手改。来源 tools/source/data.js → python tools/build_macro.py",
             "PPT_QUESTIONS", bank)
    write_js(os.path.join(DATA, "review.js"),
             "自动生成，请勿手改。来源 tools/source/data.js → python tools/build_macro.py",
             "REVIEW_DATA", review)
    write_js(os.path.join(DATA, "bank_meta.js"),
             "自动生成，请勿手改。来源 tools/source/data.js → python tools/build_macro.py",
             "BANK_META", meta)
    write_js(os.path.join(DATA, "labs.js"),
             "自动生成，请勿手改。来源 tools/source/data.js → python tools/build_macro.py",
             "EXAM_BIG", big)
    print("题库合计 %d 题：%s" % (len(bank), dict(stats)))
    print("考试大题 %d 组 / %d 题" % (len(big["groups"]), sum(len(g["items"]) for g in big["groups"])))


if __name__ == "__main__":
    main()
