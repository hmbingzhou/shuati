# -*- coding: utf-8 -*-
"""自检：保存的刷题进度（多份快照，互不覆盖）。

运行：python saved_sessions_selftest.py
"""
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.join(ROOT, ".probe_sessions_unit")
shutil.rmtree(HOME, ignore_errors=True)
os.environ["SHUATI_HOME"] = HOME
sys.path.insert(0, ROOT)

import saved_sessions  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


def snap(subject="数据结构", done=1, remain=3, total=4):
    return {
        "subject": subject, "mode": "all", "type_label": None, "total": total,
        "done": [{"subject": subject, "text": f"题{i}", "userAnswer": "A",
                  "correct": True, "correctAnswer": "A"} for i in range(done)],
        "remaining": [{"subject": subject, "text": f"题{i}"} for i in range(done, done + remain)],
    }


# ---------- 1) 存一份 ----------
item = saved_sessions.add(snap(), "第一份")
check("保存后返回摘要", item["name"] == "第一份" and item["remainingCount"] == 3, item)
check("摘要不含题目快照", "progress" not in item)
check("落盘到 data/saved_sessions.json", os.path.isfile(os.path.join(HOME, "data", "saved_sessions.json")))

# ---------- 2) 再存一份，互不覆盖 ----------
item2 = saved_sessions.add(snap(done=2, remain=2), "第二份")
items = saved_sessions.load_all()
check("能存多份", len(items) == 2, len(items))
check("最新的排在最前", items[0]["name"] == "第二份", [i["name"] for i in items])

# ---------- 3) 取回 / 删除 ----------
got = saved_sessions.get(item["id"])
check("按 id 取回完整快照", got and len(got["progress"]["remaining"]) == 3, got and got["progress"])
check("删除存在的进度返回 True", saved_sessions.remove(item["id"]) is True)
check("删除不存在的返回 False", saved_sessions.remove("nope") is False)
check("删除后只剩一份", len(saved_sessions.load_all()) == 1)

# ---------- 4) 改名 ----------
check("改名成功", saved_sessions.rename(item2["id"], "改过的名字") is True)
check("改名生效", saved_sessions.get(item2["id"])["name"] == "改过的名字")

# ---------- 5) 没有剩余题目时不许存 ----------
try:
    saved_sessions.add({"subject": "x", "remaining": []})
    check("空进度不允许保存", False)
except ValueError as e:
    check("空进度不允许保存", "没有可保存" in str(e), str(e))

# ---------- 5.5) 同一个会话反复退出：带 id 覆盖同一条，不新增 ----------
saved_sessions._write([])
first = saved_sessions.add(snap(done=1, remain=3), "我的进度")
check("带 id 保存不会新增一条",
      len(saved_sessions.load_all()) == 1
      and saved_sessions.add(snap(done=2, remain=2), "", first["id"])["id"] == first["id"],
      saved_sessions.load_all())
upd = saved_sessions.get(first["id"])
check("带 id 保存会更新内容", upd["doneCount"] == 2 and upd["remainingCount"] == 2, upd)
check("没给名字时沿用原名", upd["name"] == "我的进度", upd["name"])
renamed = saved_sessions.add(snap(done=3, remain=1), "改个名", first["id"])
check("给了名字就改名", renamed["name"] == "改个名", renamed["name"])
check("改完仍然只有一条", len(saved_sessions.load_all()) == 1, len(saved_sessions.load_all()))
mixed = saved_sessions.add(snap(), "另存一份")
check("不带 id 仍然新增", len(saved_sessions.load_all()) == 2, len(saved_sessions.load_all()))
check("新存的那份排最前", saved_sessions.load_all()[0]["id"] == mixed["id"])

# ---------- 6) 上限：超过 MAX_SESSIONS 删最旧的 ----------
saved_sessions._write([])
for i in range(saved_sessions.MAX_SESSIONS + 5):
    saved_sessions.add(snap(), f"第{i}份")
items = saved_sessions.load_all()
check(f"最多保留 {saved_sessions.MAX_SESSIONS} 份", len(items) == saved_sessions.MAX_SESSIONS, len(items))
check("保留的是最新的", items[0]["name"] == f"第{saved_sessions.MAX_SESSIONS + 4}份", items[0]["name"])

# ---------- 7) 文件损坏时不影响使用 ----------
with open(os.path.join(HOME, "data", "saved_sessions.json"), "w", encoding="utf-8") as f:
    f.write("{坏掉的 json")
check("文件损坏时返回空列表", saved_sessions.load_all() == [])
saved_sessions.add(snap(), "修复后")
check("损坏后还能继续保存", len(saved_sessions.load_all()) == 1)

# ---------- 8) 自动命名格式：科目|题目类型 ----------
check("全部题目", saved_sessions.default_name(
    {"subject": "数据库原理", "type_label": None, "mode": "all"}) == "数据库原理|全部题目")
check("按题型", saved_sessions.default_name(
    {"subject": "数据结构", "type_label": "选择题", "mode": "by_type_choice"}) == "数据结构|选择题")
check("判断题", saved_sessions.default_name(
    {"subject": "毛概", "type_label": "判断题", "mode": "by_type_tf"}) == "毛概|判断题")
check("简答证明的写法", saved_sessions.default_name(
    {"subject": "Java", "type_label": "简答证明", "mode": "by_type_essay"}) == "Java|简答/证明")
check("错题复习带后缀", saved_sessions.default_name(
    {"subject": "计网", "type_label": None, "mode": "all_wrong"}) == "计网|全部题目（错题复习）")
saved_sessions._write([])
auto = saved_sessions.add(snap(type_label="填空题") if False else {
    "subject": "操作系统", "type_label": "填空题", "mode": "by_type_fill",
    "total": 4, "done": [], "remaining": [{"subject": "操作系统", "text": "t"}]})
check("不带名字保存时用新格式命名", auto["name"] == "操作系统|填空题", auto["name"])

shutil.rmtree(HOME, ignore_errors=True)
print("\n" + ("保存进度自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
sys.exit(1 if fails else 0)
