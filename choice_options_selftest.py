# -*- coding: utf-8 -*-
"""自检：选择题选项文本支持多行（含代码/公式的选项）经新增、读取、修改后保留换行。

对应前端：题库编辑改用「每个选项一个可多行输入框」后，选项文本里的换行要原样保存。

运行：python choice_options_selftest.py
"""
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.join(ROOT, ".probe_choice_options")
shutil.rmtree(HOME, ignore_errors=True)
os.environ["SHUATI_HOME"] = HOME
sys.path.insert(0, ROOT)
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import webui_server as S  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


CODE_OPT_A = "y = x + 1\nif x >= 0:\n    if x == 0:\n        y = x\n    else:\n        y = x - 1"
CODE_OPT_B = "y = x - 1\nif x < 0:\n    y = -x"

qdata = {
    "type": "单选题",
    "text": "下面这段代码的输出是？",
    "options": [["A", CODE_OPT_A], ["B", CODE_OPT_B], ["C", "两个都不对"], ["D", "无法确定"]],
    "answer": "A",
}
res = S.handle_add_question({"subject": "Python", "question": qdata})
check("新增含多行选项的单选题成功", res.get("ok") is True, res)

qs = S.load_questions("Python")
check("题库里选项 A 保留换行", "\n" in qs[0].options[0][1] and qs[0].options[0][1] == CODE_OPT_A,
      repr(qs[0].options[0][1]))
check("题库里选项 B 保留换行", qs[0].options[1][1] == CODE_OPT_B, repr(qs[0].options[1][1]))

items = S.handle_questions({"subject": ["Python"]})["items"]
check("/api/questions 返回的选项保留换行", items[0]["options"][0][1] == CODE_OPT_A, items[0]["options"][0])

# 改题干/答案时，选项换行也不能被压平
q2 = dict(qdata)
q2["text"] = "下面这段代码的输出是？（改）"
q2["options"] = [["A", CODE_OPT_A], ["B", "其他\n第二行"], ["C", "两个都不对"], ["D", "无法确定"]]
res2 = S.handle_update_question({"subject": "Python", "index": 0, "question": q2})
check("修改题目成功", res2.get("ok") is True, res2)
qs = S.load_questions("Python")
check("修改后选项 A 仍保留换行", qs[0].options[0][1] == CODE_OPT_A, repr(qs[0].options[0][1]))
check("修改后新选项的换行也保留", qs[0].options[1][1] == "其他\n第二行", repr(qs[0].options[1][1]))

# 落盘 JSON 里是 \n 转义，不是被拆成多个选项
raw = open(os.path.join(HOME, "data", "Python.json"), encoding="utf-8").read()
check("落盘 JSON 里选项保留 \\n", "y = x + 1\\nif x >= 0" in raw, raw[:200])
loaded = json.loads(raw)
check("选项数量仍是 4 个（没有被拆行）", len(loaded[0]["options"]) == 4, len(loaded[0]["options"]))

# 多选同样保留
qmc = {
    "type": "多选题", "text": "多选",
    "options": [["A", "第一项\n第二行"], ["B", "B 项"], ["C", "C 项"], ["D", "D 项"]],
    "answer": "AB",
}
S.handle_add_question({"subject": "Python", "question": qmc})
qs = S.load_questions("Python")
check("多选题选项换行保留", qs[1].options[0][1] == "第一项\n第二行", repr(qs[1].options[0][1]))

# 判分不受换行影响
check("多选题仍可正确判分", qs[1].check_answer("AB") is True and qs[1].check_answer("AC") is False)

shutil.rmtree(HOME, ignore_errors=True)
print("\n" + ("选择题多行选项自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
sys.exit(1 if fails else 0)
