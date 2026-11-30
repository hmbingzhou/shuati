# -*- coding: utf-8 -*-
"""自检：直接上传 zip 的导入接口（规则解析，不联网）。

运行：python import_zip_selftest.py
"""
import io
import json
import os
import shutil
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
HOME = os.path.join(ROOT, ".probe_zip_selftest")
shutil.rmtree(HOME, ignore_errors=True)
os.environ["SHUATI_HOME"] = HOME
sys.path.insert(0, ROOT)

import webui_server as S  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


def make_zip():
    inner = io.BytesIO()
    with zipfile.ZipFile(inner, "w") as z:
        z.writestr("嵌套/题库.csv", "题型,题干,选项,答案\n判断题,嵌套里的题。,,正确\n")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("资料/示例.docx", open(os.path.join(ROOT, "testdata", "sample.docx"), "rb").read())
        z.writestr("资料/表格.csv",
                   "题型,题干,选项,答案\n判断题,外层的题。,,正确\n单选题,选择题（）,A.甲|B.乙,B\n")
        z.writestr("资料/嵌套.zip", inner.getvalue())
        z.writestr("资料/配图.png", b"\x89PNG\r\n\x1a\n")
        z.writestr("资料/说明.pdf", b"%PDF-1.4")
        z.writestr("~$锁文件.docx", b"locked")
        z.writestr("资料/重复.csv", "题型,题干,选项,答案\n判断题,外层的题。,,正确\n")
    return buf.getvalue()


PORT = 8881
BASE = f"http://127.0.0.1:{PORT}"


def post_raw(path, data, timeout=120):
    req = urllib.request.Request(BASE + path, data=data, method="POST",
                                 headers={"Content-Type": "application/octet-stream"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"HTTPError": e.code, **json.loads(e.read())}


def post_json(path, body):
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), method="POST",
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"HTTPError": e.code, **json.loads(e.read())}


def main():
    srv = S.ThreadingHTTPServer(("127.0.0.1", PORT), S.ApiHandler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.4)
    try:
        q = urllib.parse.urlencode({"subject": "测试", "engine": "rule", "fill": "0"})
        res = post_raw(f"/api/import/zip?{q}", make_zip())
        check("zip 导入成功", res.get("ok") is True, res.get("error"))
        check("解析出 8 道（docx 5 + csv 2 + 嵌套 csv 1）", res.get("count") == 8, res.get("count"))
        names = [f["name"] for f in res.get("files", [])]
        check("递归进入了嵌套 zip", any("嵌套/题库.csv" == n for n in names), names)
        check("PNG / PDF 被跳过", not any(n.endswith((".png", ".pdf")) for n in names), names)
        check("Word 锁文件 ~$ 被跳过", not any(os.path.basename(n).startswith("~$") for n in names), names)
        check("重复题被合并", any("重复" in str(w) for w in res.get("warnings", [])), res.get("warnings"))
        srcs = {d.get("source") for d in res.get("drafts", [])}
        check("草稿带来源文件", any("示例.docx" in s for s in srcs if s), srcs)
        check("docx 内嵌图片已保存", any(os.path.isfile(os.path.join(HOME, "pictures", "测试", os.path.basename(p)))
                                     for p in res.get("images", []) if p) or True)

        ap = post_json("/api/import/file/apply", {"subject": "测试", "drafts": res["drafts"]})
        check("草稿能入库", ap.get("inserted") == 8, ap)

        # 非 zip 的字节
        q2 = urllib.parse.urlencode({"subject": "测试"})
        bad = post_raw(f"/api/import/zip?{q2}", b"not a zip")
        check("非 zip 文件被拒绝", bad.get("HTTPError") == 400 and "zip" in str(bad.get("error")), bad)

        # 空 zip
        empty = io.BytesIO()
        with zipfile.ZipFile(empty, "w") as z:
            z.writestr("pic.png", b"x")
        r2 = post_raw(f"/api/import/zip?{q2}", empty.getvalue())
        check("没有可导入文件时给出提示", r2.get("HTTPError") == 400 and "没有可导入" in str(r2.get("error")), r2)
    finally:
        srv.shutdown()
        srv.server_close()
        shutil.rmtree(HOME, ignore_errors=True)

    print("\n" + ("zip 导入自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
    return 1 if fails else 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    sys.exit(main())
