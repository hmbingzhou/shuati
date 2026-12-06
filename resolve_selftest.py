# -*- coding: utf-8 -*-
"""自检：/api/resolve 的兼容匹配（旧进度在题干被整理后仍能找回）。

运行：python resolve_selftest.py
"""
import json
import os
import shutil
import sys
import threading
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.join(ROOT, ".probe_resolve")
shutil.rmtree(HOME, ignore_errors=True)
os.environ["SHUATI_HOME"] = HOME
sys.path.insert(0, os.path.join(ROOT, "webui", ".."))
sys.path.insert(0, ROOT)

import webui_server as S  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


PORT = 8911
BASE = f"http://127.0.0.1:{PORT}"


def post(path, body):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def main():
    srv = S.ThreadingHTTPServer(("127.0.0.1", PORT), S.ApiHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.4)
    try:
        # 题库里是编号后的新文本
        post("/api/questions", {"subject": "数据库原理", "question": {
            "type": "填空题", "text": "描述局部数据的逻辑结构的是【1】。",
            "answer": {"items": [{"accept": ["外模式"]}]}}})
        post("/api/questions", {"subject": "数据库原理", "question": {
            "type": "判断题", "text": "中断是随机事件。", "answer": "正确"}})

        # 旧进度里是 ____ 的写法
        res = post("/api/resolve", {"remaining": [
            {"subject": "数据库原理", "text": "描述局部数据的逻辑结构的是____。"},
            {"subject": "数据库原理", "text": "中断是随机事件。"},
            {"subject": "数据库原理", "text": "题库里根本没有这道题"},
        ]})
        items = res["items"]
        check("归一化后能找到被整理过的填空题", items[0]["found"] is True, items[0])
        check("找到时返回的是题库里的真实下标", items[0]["index"] == 0, items[0])
        check("精确匹配的题仍然能找到", items[1]["found"] is True, items[1])
        check("真的不存在的题仍然 found=false", items[2]["found"] is False, items[2])
        check("返回的题干文本仍是进度里原来的（前端用来回显）",
              items[0]["text"] == "描述局部数据的逻辑结构的是____。", items[0]["text"])
        check("question 里带的是题库里的新文本",
              "【1】" in items[0]["question"]["text"], items[0]["question"]["text"])
    finally:
        srv.shutdown()
        srv.server_close()
        shutil.rmtree(HOME, ignore_errors=True)

    print("\n" + ("resolve 兼容匹配自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
    return 1 if fails else 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    sys.exit(main())
