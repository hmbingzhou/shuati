# -*- coding: utf-8 -*-
"""自检：题目「黄色感叹号」标记 flag_exclaim（第四种可选标记）。

隔离 HOME 后测试：
- 模型 to_dict/from_dict 往返保留 flag_exclaim（缺省 false）
- /api/questions/flag 支持 exclaim，落盘；非法标记仍报错
- /api/questions?flags=exclaim 筛选，any 包含 exclaim

运行：python flag_exclaim_selftest.py
"""
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.join(ROOT, ".probe_flag_exclaim")
shutil.rmtree(HOME, ignore_errors=True)
os.environ["SHUATI_HOME"] = HOME
sys.path.insert(0, ROOT)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import question_manager as QM  # noqa: E402
import webui_server as S  # noqa: E402
from models.question import Question, SingleChoiceQuestion, TrueFalseQuestion  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


# ---------- 1) 模型往返 ----------
q = TrueFalseQuestion("1+1=2", "正确")
check("新题 flag_exclaim 默认 False", q.flag_exclaim is False)
q.flag_exclaim = True
d = q.to_dict()
check("to_dict 带 flag_exclaim=True", d.get("flag_exclaim") is True, d)
q2 = Question.from_dict(d)
check("from_dict 读回 flag_exclaim=True", q2.flag_exclaim is True)
d2 = q2.to_dict()
check("往返后其它 flag 不受影响", d2.get("flag_star") is False and d2.get("flag_cross") is False, d2)
d3 = dict(d); d3.pop("flag_exclaim", None)
check("旧数据没有 flag_exclaim 字段 → 默认 False",
      Question.from_dict(d3).flag_exclaim is False)

# ---------- 2) 题库里设置/清除 exclaim ----------
qs = [
    TrueFalseQuestion("题一", "正确"),
    TrueFalseQuestion("题二", "错误"),
    TrueFalseQuestion("题三", "正确"),
]
QM.save_questions("测试科", qs)

res = S.handle_question_flag({"subject": "测试科", "index": 0, "flag": "exclaim", "value": True})
check("POST /api/questions/flag flag=exclaim 成功",
      res.get("ok") is True and res["item"]["flag_exclaim"] is True, res)
loaded = QM.load_questions("测试科")
check("落盘后题一 flag_exclaim=True", loaded[0].flag_exclaim is True)
check("其它题 flag_exclaim 仍 False", loaded[1].flag_exclaim is False and loaded[2].flag_exclaim is False)

# star / cross 不受影响
S.handle_question_flag({"subject": "测试科", "index": 1, "flag": "star", "value": True})
S.handle_question_flag({"subject": "测试科", "index": 2, "flag": "cross", "value": True})
check("star 只改 flag_star", QM.load_questions("测试科")[1].flag_star is True
      and QM.load_questions("测试科")[1].flag_exclaim is False)
check("cross 只改 flag_cross", QM.load_questions("测试科")[2].flag_cross is True
      and QM.load_questions("测试科")[2].flag_exclaim is False)

# ---------- 3) 筛选 ----------
res = S.handle_questions({"subject": ["测试科"], "flags": ["exclaim"]})
check("flags=exclaim 只筛出题一", [it["text"] for it in res["items"]] == ["题一"],
      [it["text"] for it in res["items"]])
check("/api/questions 的 item 带 flag_exclaim", res["items"][0]["flag_exclaim"] is True, res["items"][0])

res_any = S.handle_questions({"subject": ["测试科"], "flags": ["any"]})
check("flags=any 包含 star/cross/exclaim 三种", sorted(it["text"] for it in res_any["items"]) == ["题一", "题三", "题二"],
      [it["text"] for it in res_any["items"]])
res_star = S.handle_questions({"subject": ["测试科"], "flags": ["star"]})
check("flags=star 仍只筛出题二", [it["text"] for it in res_star["items"]] == ["题二"],
      [it["text"] for it in res_star["items"]])

# 取消 exclaim
S.handle_question_flag({"subject": "测试科", "index": 0, "flag": "exclaim", "value": False})
res = S.handle_questions({"subject": ["测试科"], "flags": ["exclaim"]})
check("清除 exclaim 后筛选不到", res["total"] == 0, res.get("total"))
check("清除后题目仍在题库", len(QM.load_questions("测试科")) == 3)

# ---------- 4) 非法标记仍然报错 ----------
try:
    S.handle_question_flag({"subject": "测试科", "index": 0, "flag": "banana", "value": True})
    check("非法 flag 报错", False)
except ValueError as e:
    check("非法 flag 报错", "exclaim" in str(e) and "star" in str(e), str(e))

# ---------- 5) 单选题也能按 exclaim 标记（to_dict/from_dict 通用） ----------
sc = SingleChoiceQuestion("选择", [["A", "甲"], ["B", "乙"]], "A")
sc.flag_exclaim = True
check("单选题 to_dict 也有 flag_exclaim", sc.to_dict().get("flag_exclaim") is True)

shutil.rmtree(HOME, ignore_errors=True)
print("\n" + ("黄色感叹号标记自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
sys.exit(1 if fails else 0)
