#!/usr/bin/env python3
"""把 tools/source/macro.json 转成站点使用的四个数据文件。

映射原则（尽量不动 app.js 的格式）：
  PPT_QUESTIONS : 单选->single(自动判分) 多选->multiple(自动判分) 填空->blank 简答->essay
  REVIEW_DATA   : 章节 + outline/points + 公式 + 详解/例子 + 对比表 + 思维导图
  BANK_META     : 题量与考试提示
  EXAM_BIG      : 宏观没有实验作业，用每章的简答/论述题作为「考试大题」分组
"""
import itertools
import json
import os
import re
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
SRC = os.path.join(HERE, "source", "macro.json")
SUPP = os.path.join(HERE, "source", "supplement.json")
EXAM_BIG_SRC = os.path.join(HERE, "source", "exam_big.json")

LETTERS = "ABCDEFGH"
TYPE_MAP = {"单选": "single", "多选": "multiple", "填空": "blank", "简答": "essay"}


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


def blank_variants(parts):
    """填空题可接受答案组合（parts 为每个空原文）。

    「全角括号（…）」里外是等价写法（如 贴现期数（复利贴现的年数）），
    写括号外或括号里的文字都算对；「半角括号 (…)」属于表达式/语法本身
    （如 1/(1−b)），一律保留。按空生成所有等价写法组合。
    """
    per_part = []
    for p in parts:
        s = str(p or "").strip()
        choices = [s]
        for m in re.finditer(r"（([^）]*)）", s):
            inner = m.group(1).strip()
            if not inner:
                continue
            without = (s[:m.start()] + s[m.end():]).strip()
            for alt in (without, inner):
                if alt and alt not in choices:
                    choices.append(alt)
        per_part.append(choices)
    return list({"；".join(combo) for combo in itertools.product(*per_part)})


def apply_supplement(chapters):
    """按期末复习要点（supplement.json）调整题库分布。

    remove：剔除超纲/低关联题；uncore：撤销个别题的“重点”标记；
    add：补充考点题（追加到对应章末尾，保持原题号顺序稳定）。
    """
    if not os.path.exists(SUPP):
        return chapters
    with open(SUPP, "r", encoding="utf-8") as f:
        supp = json.load(f)
    remove = {str(x) for x in supp.get("remove", [])}
    uncore = {str(x) for x in supp.get("uncore", [])}
    adds = {}
    for q in supp.get("add", []):
        adds.setdefault(int(q["chapter"]), []).append(q)
    for c in chapters:
        ch = int(c["id"])
        kept = []
        for q in c["questions"]:
            qid = str(q["id"])
            if qid in remove:
                continue
            if qid in uncore:
                q.pop("core", None)
            kept.append(q)
        for q in adds.get(ch, []):
            kept.append({k: v for k, v in q.items() if k != "chapter"})
        c["questions"] = kept
    return chapters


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
            opts = [opt_body(o) for o in (q.get("options") or [])]
            notes = q.get("optNotes") or []
            # 逐选项解析按原始选项顺序编号、逐行输出（不跟随题目乱序）
            extra = "\n".join(
                LETTERS[i] + ". " + str(n).strip()
                for i, n in enumerate(notes)
                if str(n).strip() and i < len(LETTERS)
            )
            analysis = str(q.get("explain") or "").strip()
            ans = q.get("answer")

            if st in ("single", "multiple"):
                item["options"] = [LETTERS[i] + ". " + o for i, o in enumerate(opts)]
                if st == "single":
                    if isinstance(ans, int) and 0 <= ans < len(opts):
                        item["answer"] = LETTERS[ans]
                    else:
                        item["answer"] = str(ans)
                else:  # 多选：0 基下标数组 -> 字母数组，供自动判分
                    idxs = ans if isinstance(ans, list) else [ans]
                    letters = [LETTERS[i] for i in idxs if isinstance(i, int) and 0 <= i < len(opts)]
                    item["answer"] = letters
                    item["answerText"] = str(q.get("answerText") or "、".join(
                        opts[i] for i in idxs if isinstance(i, int) and 0 <= i < len(opts)))
                if extra:
                    analysis = (analysis + "\n" + extra).strip()
                item["analysis"] = analysis
            elif st == "blank":
                arr = [str(x) for x in (ans if isinstance(ans, list) else [ans]) if x is not None]
                item["answer"] = blank_variants(arr)
                item["answerText"] = " / ".join(arr)   # 展示仍用完整写法
                item["analysis"] = analysis
            else:  # essay：简答，参考答案 + 自评
                ref = str(ans if ans is not None else (q.get("answerText") or "")).strip()
                item["answerText"] = ref
                if not analysis:
                    analysis = ref
                if extra:
                    analysis = (analysis + "\n" + extra).strip()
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
    """考试大题：优先读取按期末题型（名词解释/计算/论述）人工维护的 exam_big.json。

    考纲只考名词解释、计算、论述三类大题（没有多选），因此不再从题库的
    简答/多选里自动拼装；仅当 exam_big.json 不存在时才回退旧的按章拼装逻辑。
    """
    if os.path.exists(EXAM_BIG_SRC):
        with open(EXAM_BIG_SRC, "r", encoding="utf-8") as f:
            big = json.load(f)
        big.setdefault("updated", "2026-12-17")
        big.setdefault("title", "考试大题")
        big.setdefault("intro", "")
        big.setdefault("groups", [])
        big.setdefault("syllabus", [])
        return big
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
        "updated": "2026-12-17",
        "title": "考试大题",
        "intro": "按章整理的简答、计算、论述与多选题：先自己写要点，再展开参考答案对照，写不出来的就是复习重点。",
        "groups": groups,
        "syllabus": [],
    }


def main():
    with open(SRC, "r", encoding="utf-8") as f:
        data = json.load(f)

    data["CHAPTERS"] = apply_supplement(data["CHAPTERS"])
    bank, stats = build_questions(data["CHAPTERS"])
    review = build_review(data, bank)
    big = build_big(data, bank)

    book = data.get("BOOK") or {}
    meta = {
        "title": "宏观经济学（马工程《西方经济学》下册）",
        "subtitle": "第九章—第十六章（共 8 章）· 期末复习专用",
        "examTips": [
            "教材范围：马工程重点教材《西方经济学（第二版）下册》下篇宏观经济学，第九章至第十六章，共 8 章。",
            "期末题型与分值：单选 10×2、判断 5×2、名词解释 5×3、计算 10+15、论述 3×10；80% 的名词解释出自第 9 章。",
            "高频考点：第 9 章 GDP/CPI/平减指数/失业与滞胀，第 10—12 章 收入—支出模型与乘数、IS—LM 曲线移动与计算、IS—LM→AD 推导，第 13 章 菲利普斯曲线与滞胀，第 14 章 汇率标价法与蒙代尔—弗莱明（r→e），第 15 章 自动稳定器与相机抉择，第 16 章 新古典增长模型读图。",
            "题型：单选 %d 题（含“正确/错误”式判断，即时判分）、多选 %d 题（即时判分）、填空 %d 题（即时判分）、简答/计算/论述 %d 题（对照参考答案自评）。" % (
                stats.get("single", 0), stats.get("multiple", 0), stats.get("blank", 0), stats.get("essay", 0)),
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
