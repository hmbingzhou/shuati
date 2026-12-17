# -*- coding: utf-8 -*-
"""自检：刷题报告的总耗时用「每次刷题累加」的时长，而不是最后一次的开始到结束。

运行：python report_selftest.py
"""
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.join(ROOT, ".probe_report")
shutil.rmtree(HOME, ignore_errors=True)
os.environ["SHUATI_HOME"] = HOME
sys.path.insert(0, ROOT)

import webui_server as S  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


def gen(body):
    res = S.handle_report_generate(body)
    path = os.path.join(S.REPORTS_DIR, res["path"])
    with open(path, encoding="utf-8") as f:
        return res["path"], f.read()


SUBJECTS = [{"name": "数据库原理", "total": 10, "correct": 7, "wrong": 3}]

# ---------- 1) 带 elapsed_seconds 时按累加时长算 ----------
name1, text1 = gen({
    "start_time": "2026-12-07 09:00:00", "end_time": "2026-12-07 15:00:00",
    "subjects": SUBJECTS, "elapsed_seconds": 25 * 60,
})
check("总耗时按 elapsed_seconds 计算（25 分钟 → 0小时25分钟）",
      "总耗时：0小时25分钟" in text1, text1.splitlines()[:5])
check("不会用 09:00~15:00 的 6 小时", "6小时" not in text1, text1.splitlines()[:5])

name2, text2 = gen({
    "start_time": "2026-12-07 09:00:00", "end_time": "2026-12-07 09:05:00",
    "subjects": SUBJECTS, "elapsed_seconds": 3 * 3600 + 20 * 60,
})
check("累加时长可以比墙钟时间长（3小时20分钟）",
      "总耗时：3小时20分钟" in text2, text2.splitlines()[:5])

name3, text3 = gen({
    "start_time": "", "end_time": "2026-12-07 09:05:00",
    "subjects": SUBJECTS, "elapsed_seconds": 0,
})
check("elapsed_seconds=0 也算有效（0小时0分钟）", "总耗时：0小时0分钟" in text3, text3.splitlines()[:5])

# ---------- 2) 没传 elapsed_seconds 时退回老算法（兼容旧调用） ----------
_, text4 = gen({
    "start_time": "2026-12-07 09:00:00", "end_time": "2026-12-07 09:10:00",
    "subjects": SUBJECTS,
})
check("没传 elapsed_seconds 时仍用结束-开始（0小时10分钟）",
      "总耗时：0小时10分钟" in text4, text4.splitlines()[:5])

_, text5 = gen({
    "start_time": "2026-12-07 09:00:00", "end_time": "2026-12-07 09:10:00",
    "subjects": SUBJECTS, "elapsed_seconds": "abc",
})
check("elapsed_seconds 非法时也退回老算法", "总耗时：0小时10分钟" in text5, text5.splitlines()[:5])

# ---------- 3) 报告其余内容不受影响 ----------
check("开始/结束时间照常写入", "开始时间：2026-12-07 09:00:00" in text1 and "结束时间：2026-12-07 15:00:00" in text1)
check("统计数字照常写入", "刷题总数：10" in text1 and "正确数：7" in text1 and "正确率：70.0%" in text1,
      text1.splitlines()[-6:])

shutil.rmtree(HOME, ignore_errors=True)
print("\n" + ("刷题报告耗时自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
sys.exit(1 if fails else 0)
