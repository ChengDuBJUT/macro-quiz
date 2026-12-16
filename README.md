# 宏观经济学 · 复习站

> 建站缘由、改造历程与维护须知见 [项目始末.md](项目始末.md)。

基于马工程重点教材《西方经济学（第二版）下册》下篇「宏观经济学」第九章—第十六章的静态复习站点，格式与交互沿用 mysql-quiz 复习站（章节精读 / 刷题练习 / 学习统计 / 考试大题四模块），只换成宏观经济学的数据。

在线地址：<https://chengdubjut.github.io/macro-quiz/>

## 数据规模

- **章节精读**：8 章（第 9–16 章），144 个知识点，每章含知识地图、公式速查、易混概念对比表和逐条详解 / 例子。
- **刷题题库**：135 题，覆盖全部 8 章 — 单选 60、多选 17、填空 25（以上即时判分）、简答 33（对照参考答案自评）。
- **考试大题**：按章整理的 50 道简答与多选，草稿和「已掌握」只存本机。

## 功能

- 章节精读：学习目标、小节要点、公式、知识地图、对比表，一键「刷本章自测题」。
- 刷题练习：章节 / 题型 / 范围 / 题量筛选，选项乱序、随机顺序，收藏、错题本、笔记、导出导入。
- 多选题：复选框点选多个选项，按集合比对即时判分（少选、多选、错选均判错），支持选项乱序。
- 自评题：简答先写要点，再展开参考答案，自己点「会做 / 不会」，不会的自动进错题本。
- 问 AI：一键把题干、你的答案、参考答案打包发给 DeepSeek 或通义千问（自动填入输入框 + 复制到剪贴板）。
- 学习统计：按章掌握度、导出 / 导入学习数据、清空进度。
- 深色模式、键盘快捷键（1–8 选项、Enter 提交、0 看答案、←/→ 翻题）。
- 本站用 `macq-` 前缀的 localStorage 键，与 mysql-quiz 站点进度互不干扰。

所有进度、收藏、笔记、草稿只存浏览器 localStorage，不上传服务器。

## 本地运行

```bash
cd macro-quiz
python -m http.server 8899
# 浏览器打开 http://127.0.0.1:8899/
```

## 数据重建

原始数据来自 `tools/source/data.js`（宏观经济学复习平台 data.js）。

```bash
python tools/export_macro.py   # 用 Node 执行 data.js 的 IIFE，导出 tools/source/macro.json
python tools/build_macro.py    # 生成 data/ 下四个数据文件
python tools/localize.py       # 站点文案本地化（只需跑一次，模板已改好）
node tools/check_macro.js      # 浏览器验收，58 项
```

## 文件结构

```
index.html / styles.css / app.js   站点模板（沿用 mysql-quiz，仅文案本地化）
data/questions.js                 题库 window.PPT_QUESTIONS
data/review.js                    章节精读 window.REVIEW_DATA
data/bank_meta.js                 元信息 window.BANK_META
data/labs.js                      考试大题 window.EXAM_BIG
tools/source/data.js              原始数据
tools/source/macro.json           规范化中间数据
```
