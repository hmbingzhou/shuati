# -*- coding: utf-8 -*-
"""自检：错题本按科目/题型筛选后，index 必须仍是文件里的原始下标。

原来筛选后重新编号，前端拿这个 index 去「删除」会删到别的条目，
「复习本题」也会对错记录。

运行：python wrong_list_selftest.py
"""
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.join(ROOT, ".probe_wrong_list")
shutil.rmtree(HOME, ignore_errors=True)
os.environ["SHUATI_HOME"] = HOME
sys.path.insert(0, ROOT)

import question_manager as QM  # noqa: E402
import webui_server as S  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


def rec(subject, text, qtype="单选题", ts="2026-01-01 10:00:00"):
    return QM.WrongRecord(subject=subject, question_text=text, question_type=qtype,
                          correct_answer="A", wrong_answer="B", timestamp=ts)


# 错题本原始顺序：0=Python, 1=数据库, 2=数据库, 3=毛概
records = [
    rec("Python", "py 1", ts="2026-01-01 09:00:00"),
    rec("数据库原理", "db 1", ts="2026-01-02 09:00:00"),
    rec("数据库原理", "db 2", ts="2026-01-03 09:00:00"),
    rec("毛概", "mao 1", qtype="判断题", ts="2026-01-04 09:00:00"),
]
QM.save_wrong_records(records)

# ---------- 1) 不带筛选：index 是原始下标 ----------
res = S.handle_wrong_list({})
idx = sorted(it["index"] for it in res["items"])
check("不带筛选时 index 是 0..3", idx == [0, 1, 2, 3], idx)
check("列表按时间倒序（最新在前）",
      res["items"][0]["question_text"] == "mao 1", [it["question_text"] for it in res["items"]])

# ---------- 2) 按科目筛选：index 仍是原始下标（关键） ----------
res = S.handle_wrong_list({"subject": ["数据库原理"]})
got = [it["index"] for it in res["items"]]
check("按科目筛选后只返回该科目", all(it["subject"] == "数据库原理" for it in res["items"]),
      [it["subject"] for it in res["items"]])
check("按科目筛选后 index 保持原始下标（2, 1 而不是 0, 1）", sorted(got) == [1, 2], got)
check("数据库第 1 条（原始 index=1）是 db 1",
      any(it["index"] == 1 and it["question_text"] == "db 1" for it in res["items"]),
      [(it["index"], it["question_text"]) for it in res["items"]])

# 用返回的 index 删除这一条，应该恰好删掉 db 1
target = next(it for it in res["items"] if it["question_text"] == "db 1")
S.handle_wrong_delete({"index": [str(target["index"])]})
left = [r.question_text for r in QM.load_wrong_records()]
check("按筛选结果里的 index 删除能删对条目", left == ["py 1", "db 2", "mao 1"], left)

# 恢复原始 4 条记录，后面的筛选断言基于同一份数据
QM.save_wrong_records(records)

# ---------- 3) 按题型筛选 ----------
res = S.handle_wrong_list({"type": ["判断题"]})
check("按题型筛选只返回该题型", [it["question_text"] for it in res["items"]] == ["mao 1"],
      [it["question_text"] for it in res["items"]])
check("按题型筛选后 index 仍是原始下标（3）", res["items"][0]["index"] == 3, res["items"][0]["index"])

# ---------- 4) 科目+题型同时筛选 ----------
res = S.handle_wrong_list({"subject": ["数据库原理"], "type": ["单选题"]})
check("科目+题型同时筛选", sorted(it["index"] for it in res["items"]) == [1, 2],
      [(it["index"], it["question_text"]) for it in res["items"]])

# ---------- 5) 多选删除：?indexes=... 按原始下标批量删 ----------
QM.save_wrong_records(records)
res = S.handle_wrong_delete({"indexes": ["0,2"]})
left = [r.question_text for r in QM.load_wrong_records()]
check("indexes 批量删除两条", res.get("removed") == 2, res)
check("批量删除删对条目（留下 db 1、mao 1）", left == ["db 1", "mao 1"], left)

QM.save_wrong_records(records)
res = S.handle_wrong_delete({"indexes": ["3,1,1"]})
left = [r.question_text for r in QM.load_wrong_records()]
check("indexes 乱序/重复也能删对（去重后剩 py 1、db 2）",
      res.get("removed") == 2 and left == ["py 1", "db 2"], (res, left))

QM.save_wrong_records(records)
try:
    S.handle_wrong_delete({"indexes": ["0,9"]})
    check("indexes 越界时报错", False)
except ValueError as e:
    check("indexes 越界时报错", "超出范围" in str(e), str(e))
check("越界报错时数据没被改", len(QM.load_wrong_records()) == 4, len(QM.load_wrong_records()))

try:
    S.handle_wrong_delete({"indexes": [""]})
    check("indexes 为空时报错", False)
except ValueError as e:
    check("indexes 为空时报错", "未选择" in str(e), str(e))

shutil.rmtree(HOME, ignore_errors=True)
print("\n" + ("错题本列表 index 自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
sys.exit(1 if fails else 0)
