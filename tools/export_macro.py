#!/usr/bin/env python3
"""用 Node 加载 data.js（含后处理 IIFE），导出规范化 JSON 供站点构建使用。"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "source", "data.js")
OUT = os.path.join(HERE, "source", "macro.json")

JS = r'''
const fs = require('fs');
const vm = require('vm');
const code = fs.readFileSync(process.argv[2], 'utf8');
const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: 'data.js' });
function pick(name) { return sandbox[name] === undefined ? null : sandbox[name]; }
const out = {
  BOOK: pick('BOOK'),
  CHAPTERS: pick('CHAPTERS'),
  CHAPTER_META: pick('CHAPTER_META'),
  POINT_DETAILS: pick('POINT_DETAILS'),
  COMPARE_TABLES: pick('COMPARE_TABLES'),
  MIND_MAPS: pick('MIND_MAPS'),
  GLOBAL_MAP: pick('GLOBAL_MAP'),
  CHAPTER_FLOW: pick('CHAPTER_FLOW'),
  NOTE_QUESTIONS: pick('NOTE_QUESTIONS'),
  NOTE_QUESTIONS_META: pick('NOTE_QUESTIONS_META'),
  NOTE_CHAPTER_TIPS: pick('NOTE_CHAPTER_TIPS'),
};
process.stdout.write(JSON.stringify(out));
'''

JSFILE = os.path.join(HERE, "_export.js")
with open(JSFILE, "w", encoding="utf-8") as f:
    f.write(JS)

try:
    node = "node"
    try:
        subprocess.run([node, "--version"], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception:
        node = r"C:\Program Files\nodejs\node.exe"
    r = subprocess.run([node, JSFILE, SRC], check=True, capture_output=True, text=True, encoding="utf-8")
    data = json.loads(r.stdout)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print("导出完成:", OUT)
    for c in data["CHAPTERS"]:
        print("  第%s章 %s -> %d 题" % (c["id"], c["title"][:24], len(c["questions"])))
finally:
    if os.path.exists(JSFILE):
        os.remove(JSFILE)
