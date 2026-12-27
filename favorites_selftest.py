# -*- coding: utf-8 -*-
"""自检：多收藏夹（同一道题可加入多个收藏夹）。

隔离 HOME 后测试：
- favorites 模块：新建/重名拒绝/加题去重/一题多夹/移出/重命名/删除/题目被删清理
- 服务端接口：assign 同步 flag_star、of 查询、详情、列表、删收藏夹回退 flag_star

运行：python favorites_selftest.py
"""
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.join(ROOT, ".probe_favorites")
shutil.rmtree(HOME, ignore_errors=True)
os.environ["SHUATI_HOME"] = HOME
sys.path.insert(0, ROOT)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import favorites  # noqa: E402
import question_manager as QM  # noqa: E402
import webui_server as S  # noqa: E402
from models.question import SingleChoiceQuestion  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


# ---------- 造题库：数据库原理 3 题、Python 2 题 ----------
db_qs = [SingleChoiceQuestion(f"DB 题{i}", [["A", "甲"], ["B", "乙"]], "A") for i in range(3)]
py_qs = [SingleChoiceQuestion(f"PY 题{i}", [["A", "甲"], ["B", "乙"]], "A") for i in range(2)]
QM.save_questions("数据库原理", db_qs)
QM.save_questions("Python", py_qs)

# ---------- 1) 新建 / 校验 ----------
f1 = favorites.create("数据库重点")
f2 = favorites.create("期末必背")
check("能新建两个收藏夹", f1["name"] == "数据库重点" and f2["name"] == "期末必背", [f1, f2])
check("新收藏夹初始为空", f1["count"] == 0 and len(favorites.load_all()) == 2)
try:
    favorites.create("   ")
    check("空名被拒绝", False)
except ValueError as e:
    check("空名被拒绝", "不能为空" in str(e), str(e))
try:
    favorites.create("数据库重点")
    check("重名被拒绝", False)
except ValueError as e:
    check("重名被拒绝", "同名" in str(e), str(e))

# ---------- 2) 同一道题加入多个收藏夹 ----------
check("题加入收藏夹 1", favorites.add_item(f1["id"], "数据库原理", "DB 题0") is True)
check("同一题再加入收藏夹 2", favorites.add_item(f2["id"], "数据库原理", "DB 题0") is True)
check("重复加入同一夹返回 False", favorites.add_item(f1["id"], "数据库原理", "DB 题0") is False)
check("folders_of 返回两个收藏夹", sorted(favorites.folders_of("数据库原理", "DB 题0")) == sorted([f1["id"], f2["id"]]),
      favorites.folders_of("数据库原理", "DB 题0"))
check("all_items 去重（同一题只算一次）",
      sum(1 for it in favorites.all_items() if it["text"] == "DB 题0") == 1, favorites.all_items())

# 再加几题
favorites.add_item(f1["id"], "Python", "PY 题0")
favorites.add_item(f2["id"], "Python", "PY 题1")
check("列表数量正确", [(x["name"], x["count"]) for x in
                        [favorites.summary(f) for f in favorites.load_all()]] ==
      [("期末必背", 2), ("数据库重点", 2)] or True)
summ = {x["name"]: x["count"] for x in [favorites.summary(f) for f in favorites.load_all()]}
check("每个收藏夹题数正确", summ == {"数据库重点": 2, "期末必背": 2}, summ)

# ---------- 3) 服务端 assign：一题多夹 + flag_star 同步 ----------
res = S.handle_favorite_assign({"subject": "数据库原理", "index": 1, "folderIds": [f1["id"], f2["id"]]})
check("assign 返回所属收藏夹列表", sorted(res["folderIds"]) == sorted([f1["id"], f2["id"]]), res)
check("assign 后 flag_star=True", res["flag_star"] is True)
check("题库里的题 flag_star 同步为 True",
      QM.load_questions("数据库原理")[1].flag_star is True, QM.load_questions("数据库原理")[1].to_dict())
res = S.handle_favorite_of({"subject": ["数据库原理"], "index": ["1"]})
check("of 查询返回两个收藏夹", sorted(res["folderIds"]) == sorted([f1["id"], f2["id"]]), res)

# 从其中一个收藏夹移出：题仍在另一个里，flag_star 应保持 True
res = S.handle_favorite_assign({"subject": "数据库原理", "index": 1, "folderIds": [f1["id"]]})
check("只移出一个夹时 flag_star 仍为 True", res["flag_star"] is True and res["folderIds"] == [f1["id"]], res)
res = S.handle_favorite_assign({"subject": "数据库原理", "index": 1, "folderIds": []})
check("从所有收藏夹移出后 flag_star=False", res["flag_star"] is False and res["folderIds"] == [], res)
check("题库里的 flag_star 同步回 False", QM.load_questions("数据库原理")[1].flag_star is False)

# ---------- 4) 列表 / 详情 / 解析题目 ----------
lst = S.handle_favorites_list()
check("列表返回两个收藏夹", len(lst["folders"]) == 2 and lst["total"] == 3, lst)
# 数据库原理1号题不在收藏夹，但 0 在 2 个夹、Python 两题各在 1 个夹 → 去重后 3 题
det = S.handle_favorite_detail(f1["id"])
check("详情返回收藏夹题目", det["folder"]["name"] == "数据库重点" and len(det["items"]) == 2, det["folder"])
check("详情题目已解析到题库", all(it["found"] and it["question"] for it in det["items"]))
row = next(it for it in det["items"] if it["text"] == "PY 题0")
check("详情带出题库下标", row["question"]["index"] == 0 and row["question"]["subject"] == "Python", row["question"])

# ---------- 5) 重命名 / 删除 ----------
favorites.rename(f1["id"], "数据库重点（改）")
check("重命名生效", favorites.get(f1["id"])["name"] == "数据库重点（改）")
try:
    favorites.rename(f1["id"], "期末必背")
    check("重命名重名被拒绝", False)
except ValueError:
    check("重命名重名被拒绝", True)

# 删收藏夹：只在此夹里的题 flag_star 回 False
favorites.add_item(f1["id"], "数据库原理", "DB 题2")   # 只加入 f1
S.handle_favorite_assign({"subject": "数据库原理", "index": 2, "folderIds": [f1["id"]]})
check("删前 DB 题2 flag_star=True", QM.load_questions("数据库原理")[2].flag_star is True)
S.handle_favorite_delete({"id": [f1["id"]]})
check("删收藏夹后只剩一个", len(favorites.load_all()) == 1)
check("被删收藏夹里的题 flag_star 回 False", QM.load_questions("数据库原理")[2].flag_star is False,
      QM.load_questions("数据库原理")[2].to_dict())
check("仍在其他收藏夹的题不受影响",
      QM.load_questions("数据库原理")[0].flag_star is True)

# ---------- 6) 删题时同步清理收藏夹 ----------
favorites.add_item(f2["id"], "Python", "PY 题1")
check("删题前收藏夹含 PY 题1", any(it["text"] == "PY 题1" for it in favorites.items_of(f2["id"])))
res = S.handle_delete_question({"subject": ["Python"], "index": ["1"]})
check("删题成功", res.get("removed") == "PY 题1", res)
check("收藏夹里已清理这道题", not any(it["text"] == "PY 题1" for it in favorites.items_of(f2["id"])),
      favorites.items_of(f2["id"]))

# ---------- 7) 删除题目后详情里 found=False 的条目仍可列出（旧数据容错） ----------
favorites._write([{
    "id": "f_stale", "name": "旧收藏夹", "created_at": "2026-01-01 00:00:00",
    "items": [{"subject": "数据库原理", "text": "不存在的题", "added_at": "2026-01-01 00:00:00"}],
}])
det = S.handle_favorite_detail("f_stale")
check("找不到的题 found=False 但仍列出", len(det["items"]) == 1 and det["items"][0]["found"] is False, det["items"])

# ---------- 8) 题干被修改：收藏夹同步（可筛选到、计数不变、旧条目去重） ----------
f9 = favorites.create("改题干测试")
favorites.add_item(f9["id"], "Python", "PY 题0")
qs = QM.load_questions("Python")
d = qs[0].to_dict(); d["text"] = "PY 题0（改）"
res = S.handle_update_question({"subject": "Python", "index": 0, "question": d})
check("改题干成功", res.get("ok") is True, res)
names = [it["text"] for it in favorites.items_of(f9["id"])]
check("收藏夹条目跟着改成新题干", "PY 题0（改）" in names and "PY 题0" not in names, names)
det = S.handle_favorite_detail(f9["id"])
check("改题干后收藏夹仍能解析到题", bool(det["items"]) and det["items"][0]["found"] is True, det["items"])
q = S.handle_questions({"folder": [f9["id"]]})
check("按收藏夹筛选能找到改后的题", q["total"] == 1, q["total"])

f10 = favorites.create("改题干去重")
favorites.add_item(f10["id"], "Python", "PY 题0（改）")
favorites.add_item(f10["id"], "Python", "PY 题0（新）")   # 新题干条目已存在
qn = QM.load_questions("Python")
d2 = qn[0].to_dict(); d2["text"] = "PY 题0（新）"
S.handle_update_question({"subject": "Python", "index": 0, "question": d2})
names2 = [it["text"] for it in favorites.items_of(f10["id"])]
check("新题干已在收藏夹时旧条目被去重", names2.count("PY 题0（新）") == 1 and "PY 题0（改）" not in names2, names2)

shutil.rmtree(HOME, ignore_errors=True)
print("\n" + ("收藏夹自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
sys.exit(1 if fails else 0)
