# -*- coding: utf-8 -*-
"""自检：.doc 转换模块的纯逻辑部分（不做真实转换，避免依赖 Office）。

运行：python doc_convert_selftest.py
"""
import io
import os
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import doc_convert  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


# ---------- 1) 可执行文件探测不抛异常 ----------
soffice = doc_convert.find_soffice()
check("find_soffice 不抛异常", soffice is None or os.path.isfile(soffice), soffice)
check("available_backend 返回字符串", isinstance(doc_convert.available_backend(), str),
      doc_convert.available_backend())

# ---------- 2) 工作目录一定可写 ----------
wd = doc_convert._workdir()
check("工作目录存在", os.path.isdir(wd), wd)
probe = os.path.join(wd, "_probe.txt")
try:
    with open(probe, "w") as f:
        f.write("x")
    ok = os.path.isfile(probe)
    os.remove(probe)
except OSError:
    ok = False
check("工作目录可写", ok, wd)

# ---------- 3) docx 有效性判断 ----------
here = os.path.dirname(os.path.abspath(__file__))
sample = os.path.join(here, "testdata", "sample.docx")
if os.path.isfile(sample):
    check("真 docx 判定为有效", doc_convert._valid_docx(open(sample, "rb").read()) is True)
check("乱码判定为无效", doc_convert._valid_docx(b"not a zip") is False)
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w") as z:
    z.writestr("hello.txt", "x")
check("缺少 document.xml 判定为无效", doc_convert._valid_docx(buf.getvalue()) is False)

# ---------- 4) 找不到文件 / 没有工具时的报错 ----------
try:
    doc_convert.to_docx(os.path.join(here, "不存在的文件.doc"))
    check("文件不存在时报错", False)
except doc_convert.DocConvertError as e:
    check("文件不存在时报错", "不存在" in str(e), str(e))

_orig_com, _orig_so = doc_convert.convert_with_com, doc_convert.convert_with_soffice
doc_convert.convert_with_com = lambda *a, **k: None
doc_convert.convert_with_soffice = lambda *a, **k: None
tmp = os.path.join(doc_convert._workdir(), "_fake.doc")
with open(tmp, "wb") as f:
    f.write(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 32)
try:
    doc_convert.to_docx(tmp)
    check("无可用工具时给出可操作提示", False)
except doc_convert.DocConvertError as e:
    msg = str(e)
    check("无可用工具时给出可操作提示",
          "LibreOffice" in msg and "另存为" in msg, msg[:120])
finally:
    doc_convert.convert_with_com, doc_convert.convert_with_soffice = _orig_com, _orig_so
    try:
        os.remove(tmp)
    except OSError:
        pass

print("\n" + ("doc 转换自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
sys.exit(1 if fails else 0)
