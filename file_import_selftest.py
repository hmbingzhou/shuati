# -*- coding: utf-8 -*-
"""自检：文件导入解析（Word / Excel / CSV / TSV / Markdown / TXT）。

运行：python file_import_selftest.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from file_import import parse_file, parse_text, _number_blanks  # noqa: E402

fails = []


def check(name, cond, detail=None):
    print(("[ok] " if cond else "[FAIL] ") + name + ("" if cond else f"  {detail}"))
    if not cond:
        fails.append(name)


def ans_of(d):
    a = d.get("answer")
    if isinstance(a, dict):
        return " ".join(x["accept"][0] for x in a.get("items") or [])
    return str(a or "")


# ---------- 1) 纯文本规则 ----------
t1 = """(单选题,1.0分) 以太网采用的发送策略是（）。
A. 站点可随时发送
B. 先侦听，信道空闲时发送
C. 采用 CSMA/CD 协议发送
D. 以上都不对
我的答案:D 正确答案: C
(判断题,1.0分) 交换机可以隔离冲突域。
我的答案:对 正确答案: 对
"""
ds = parse_text(t1)
check("纯文本：识别单选+判断", len(ds) == 2 and ds[0]["type"] == "单选题" and ds[1]["type"] == "判断题", ds)
check("纯文本：取「正确答案」而不是「我的答案」", ds and ans_of(ds[0]) == "C", ds and ans_of(ds[0]))
check("纯文本：去掉「(单选题,1.0分)」标记", ds and "(单选题" not in ds[0]["text"], ds and ds[0]["text"])
check("纯文本：判断题答案为正确", ds and ds[1].get("answer") == "正确", ds and ds[1].get("answer"))

t2 = """毛泽东思想作为党的指导思想写进党章是在（） A. 党的七大 B. 党的六届七中全会 C. 党的七届二中全会 D. 党的五大 答案：A
排列34521是（  ）排列。
答案：奇
什么是中断方式？
答案：CPU 暂停现行程序，转去处理紧急事件。
"""
ds2 = parse_text(t2)
types = [d["type"] for d in ds2]
check("纯文本：题干与答案同段也能切", len(ds2) == 3 and types == ["单选题", "填空题", "简答题"], types)
check("纯文本：填空题把（ ）换成【1】", "【1】" in ds2[1]["text"] and ans_of(ds2[1]) == "奇", ds2[1])
check("纯文本：简答题保留长答案", len(ans_of(ds2[2])) > 10, ans_of(ds2[2]))

# ---------- 2) CSV ----------
csv_text = "题型,题干,选项,答案\n判断题,线性无关的向量组中不含零向量。,,正确\n单选题,矩阵可逆的充要条件是（）,A.|A|=0|B.|A|≠0|C.A 方阵|D.A 对称,B\n"
res = parse_file("a.csv", csv_text.encode("utf-8"), "测试")
check("CSV：表头映射出 2 道", res["stats"]["total"] == 2, res["stats"])
check("CSV：选项列用 | 分隔也能拆", res["drafts"][1]["type"] == "单选题"
      and len(res["drafts"][1]["options"]) == 4 and ans_of(res["drafts"][1]) == "B", res["drafts"][1])

# ---------- 3) TSV ----------
tsv = "题型\t题干\t答案\n判断题\t两个向量组等价则秩相等。\t正确\n"
res = parse_file("a.tsv", tsv.encode("utf-8"), "测试")
check("TSV：解析 1 道判断题", res["stats"]["total"] == 1 and res["drafts"][0]["type"] == "判断题", res["stats"])

# ---------- 4) Markdown 管道表格 ----------
md = """# 题库

| 题型 | 题干 | 选项 | 答案 |
| --- | --- | --- | --- |
| 判断题 | 两个向量组等价则秩相等。 | | 正确 |
| 单选题 | 线性相关的充要条件是（） | A.含零向量|B.存在不全为零的组合|C.秩小于n|D.以上都对 | B |
"""
res = parse_file("a.md", md.encode("utf-8"), "测试")
check("Markdown：表格识别 2 道", res["stats"]["total"] == 2, res["stats"])
check("Markdown：单元格内含 | 的选项也能拆", res["drafts"][1]["type"] == "单选题"
      and len(res["drafts"][1]["options"]) == 4, res["drafts"][1] if res["drafts"] else None)

# ---------- 5) TXT ----------
res = parse_file("a.txt", t1.encode("gb18030"), "测试")
check("TXT：GB18030 编码也能读", res["stats"]["total"] == 2, res["stats"])

# ---------- 6) Excel ----------
xlsx_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "testdata", "sample.xlsx")
if os.path.exists(xlsx_path):
    res = parse_file("sample.xlsx", open(xlsx_path, "rb").read(), "测试")
    check("XLSX：表头映射 2 道", res["stats"]["total"] == 2, res["stats"])
    check("XLSX：答案正确", any(ans_of(d) == "B" for d in res["drafts"]), res["drafts"])

# ---------- 7) Word（段落 + 表格 + 内嵌图片）----------
docx_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "testdata", "sample.docx")
if os.path.exists(docx_path):
    res = parse_file("sample.docx", open(docx_path, "rb").read(), "测试")
    check("DOCX：段落+表格共 5 道", res["stats"]["total"] == 5, res["stats"])
    check("DOCX：表格题也被识别", any(d["type"] == "判断题" and "中断" in d["text"] for d in res["drafts"]),
          [d["text"] for d in res["drafts"]])
    check("DOCX：内嵌图片被提取", len(res["images"]) == 1, [i["name"] for i in res["images"]])
    check("DOCX：图片位置替换成 [科目/文件名] token",
          any("[测试/" in d["text"] for d in res["drafts"]),
          [d["text"] for d in res["drafts"]])

# ---------- 8) 不支持的类型 ----------
try:
    parse_file("a.pdf", b"%PDF", "测试")
    check("PDF：应当报错", False)
except ValueError as e:
    check("PDF：应当报错", "不支持" in str(e), str(e))

# ---------- 9) extract()：给 AI 用的纯文本提取 ----------
from file_import import extract  # noqa: E402

ex = extract("a.txt", t1.encode("utf-8"), "测试")
check("extract(txt) 返回文本", "以太网采用的发送策略" in ex["text"] and ex["rows"] is None, ex["text"][:60])

csv_raw = csv_text.encode("utf-8")
ex = extract("a.csv", csv_raw, "测试")
check("extract(csv) 同时给出行", ex["rows"] and ex["rows"][0][0] == "题型" and "题型" in ex["text"], ex["rows"][:1])

if os.path.exists(docx_path):
    ex = extract("sample.docx", open(docx_path, "rb").read(), "测试")
    check("extract(docx) 含段落文本", "总线宽度" in ex["text"], ex["text"][:80])
    check("extract(docx) 含表格内容", "判断题" in ex["text"] and "中断方式" in ex["text"], ex["text"][:80])
    check("extract(docx) 图片占位换成 token", "[测试/image1.png]" in ex["text"], ex["text"][:200])
    check("extract(docx) 返回图片字节", len(ex["images"]) == 1 and ex["images"][0]["bytes"], ex["images"])

if os.path.exists(xlsx_path):
    ex = extract("sample.xlsx", open(xlsx_path, "rb").read(), "测试")
    check("extract(xlsx) 给出行数据", ex["rows"] and len(ex["rows"]) == 3, ex["rows"])

try:
    extract("a.pdf", b"%PDF", "测试")
    check("extract 对不支持类型报错", False)
except ValueError:
    check("extract 对不支持类型报错", True)

# ---------- 10) 答案不带冒号的写法（「答案A」）----------
t3 = """1.（ ）是推进全面依法治国的根本保证。
A.党的领导
B.人民当家作主
C.社会和谐稳定
D.经济社会发展
答案A
2.（ ）是总抓手。
A.法治体系
B.宪法
C.民法典
D.法治政府
答案 A
"""
ds3 = parse_text(t3)
check("无冒号答案：能切出 2 道", len(ds3) == 2 and [d["type"] for d in ds3] == ["单选题", "单选题"], ds3)
check("无冒号答案：取到 A", bool(ds3) and ds3[0]["answer"] == "A" and ds3[1]["answer"] == "A",
      [d.get("answer") for d in ds3])

# ---------- 11) 标题/章节名不混进第一题 ----------
t4 = """《习近平新时代中国特色社会主义思想概论》（七）
单项选择题
1.（ ）是根本保证。
A.党的领导
B.人民
C.稳定
D.发展
答案A
"""
ds4 = parse_text(t4)
check("标题行被剥掉", bool(ds4) and "概论" not in ds4[0]["text"] and "单项选择题" not in ds4[0]["text"],
      ds4[0]["text"] if ds4 else None)

t5 = """计算机组成原理-题库
第一章
1、个人计算机属于（ ）。
A.巨型机
B.中型机
C.小型机
D.微型机
答案: D
"""
ds5 = parse_text(t5)
check("书名+章节名被剥掉", bool(ds5) and "计算机组成原理-题库" not in ds5[0]["text"],
      ds5[0]["text"] if ds5 else None)
check("剥标题后答案仍正确", bool(ds5) and ds5[0]["answer"] == "D", [d.get("answer") for d in ds5])

# ---------- 12) .doc 后缀但其实是 docx ----------
if os.path.exists(docx_path):
    res = parse_file("fake.doc", open(docx_path, "rb").read(), "测试")
    check("「.doc 其实是 docx」能直接解析", res["stats"]["total"] == 5, res["stats"])

# ---------- 12.5) 答案写在括号里 + 选项字母后无分隔符 ----------
t6 = """一、单项选择题
1．大学生适应新的学习、生活环境，很重要的一点就是（    C    ）。
A勇于尝试，不怕失败
B 培养优良学风
C 培养和提高独立生活能力
D培养自信心
2．下列哪个是总线（ B ）。
A数据总线
B硬盘
C内存
DCPU
3．下面说法正确的有（ ABD ）。
A.甲
B.乙
C.丙
D.丁
"""
ds6 = parse_text(t6)
check("括号答案：按题号切成 3 道", len(ds6) == 3, len(ds6))
check("括号答案：单选取到 C/B", len(ds6) >= 2 and ds6[0]["answer"] == "C" and ds6[1]["answer"] == "B",
      [d.get("answer") for d in ds6])
check("括号答案：多选取到 ABD", len(ds6) >= 3 and ds6[2]["type"] == "多选题" and ds6[2]["answer"] == "ABD",
      ds6[2] if len(ds6) >= 3 else None)
check("括号答案：题干里的选项不混进来",
      len(ds6) >= 1 and "A勇于尝试" not in ds6[0]["text"], ds6[0]["text"] if ds6 else None)
check("选项字母无分隔符也能切（A勇于尝试）",
      len(ds6) >= 1 and len(ds6[0].get("options") or []) == 4, ds6[0].get("options") if ds6 else None)

# ---------- 12.6) 题目解析（解析：/【解析】/多行）----------
t7 = """1. 下列哪个是总线？
A. 数据总线
B. 硬盘
答案：A
解析：只有数据总线属于总线，硬盘是外设。
2. 中断是随机事件吗？
答案：正确
【解析】中断具有随机性。
3. 没有解析的题。
答案：错误
4. 多行解析
答案：A
解析：第一行
第二行
5. 下一题
答案：B
"""
ds7 = parse_text(t7)
check("解析：切出 5 道题", len(ds7) == 5, len(ds7))
check("解析：`解析：` 被提取", ds7[0].get("explain") == "只有数据总线属于总线，硬盘是外设。", ds7[0])
check("解析：`【解析】` 无冒号也能提取", ds7[1].get("explain") == "中断具有随机性。", ds7[1])
check("解析：没有解析的题不带 explain", not ds7[2].get("explain"), ds7[2])
check("解析：多行解析完整保留", ds7[3].get("explain") == "第一行\n第二行", ds7[3].get("explain"))
check("解析：下一题题干没被解析污染", "第一行" not in ds7[4]["text"] and "两行" not in ds7[4]["text"],
      ds7[4]["text"])

# ---------- 12.7) 填空题的空位要编号成【1】【2】 ----------
t8 = """1. 描述局部数据的逻辑结构的是____。
答案：外模式
2. 关系操作包括____和____两类。
答案：查询
3. 用（  ）实现参照完整性。
答案：外码
"""
ds8 = parse_text(t8)
check("填空：____ 编号成【1】", len(ds8) >= 1 and "【1】" in ds8[0]["text"] and "____" not in ds8[0]["text"],
      ds8[0]["text"] if ds8 else None)
check("填空：多个 ____ 依次编号", len(ds8) >= 2 and "【1】" in ds8[1]["text"] and "【2】" in ds8[1]["text"],
      ds8[1]["text"] if len(ds8) >= 2 else None)
check("填空：空括号也编号", len(ds8) >= 3 and "【1】" in ds8[2]["text"], ds8[2]["text"] if len(ds8) >= 3 else None)

# ---------- 12.8) 题干已有【N】编号空位时，不再把 () / ____ 当空位 ----------
check("已有【1】时不再把 ____ 编号成空位",
      _number_blanks("已知【1】与____") == "已知【1】与____", _number_blanks("已知【1】与____"))
check("已有【2】时不再把（ ）编号成空位",
      _number_blanks("已知【2】与（ ）") == "已知【2】与（ ）", _number_blanks("已知【2】与（ ）"))
check("已有【1】时不再把空括号 () 编号成空位",
      _number_blanks("f() 的结果是【1】") == "f() 的结果是【1】", _number_blanks("f() 的结果是【1】"))
check("没有编号时仍把括号/下划线编号（原有行为）",
      _number_blanks("前____与（ ）后") == "前【1】与【2】后", _number_blanks("前____与（ ）后"))
t9 = """1. 已知【1】表示总数，且题干里还有 ____ 与（ ）这些记号。
答案：甲
"""
ds9 = parse_text(t9)
check("解析：已有【1】的题干不再多出空位",
      len(ds9) >= 1 and "【1】" in ds9[0]["text"] and "【2】" not in ds9[0]["text"]
      and "____" in ds9[0]["text"] and "（ ）" in ds9[0]["text"],
      ds9[0]["text"] if ds9 else None)

# ---------- 12.9) 迁移工具同样：已有【N】编号空位时不再识别括号/下划线 ----------
import migrate_questions  # noqa: E402

check("迁移：已有【N】时不再把 ____ 当空位",
      migrate_questions.canonicalize_fill_text("已知【1】与____")[0] == "已知【1】与____",
      migrate_questions.canonicalize_fill_text("已知【1】与____"))
check("迁移：已有【N】时不再把（ ）当空位",
      migrate_questions.canonicalize_fill_text("已知【1】与（ ）")[0] == "已知【1】与（ ）",
      migrate_questions.canonicalize_fill_text("已知【1】与（ ）"))
check("迁移：没有编号时仍把 ____ 编号成【1】",
      migrate_questions.canonicalize_fill_text("已知____")[0] == "已知【1】",
      migrate_questions.canonicalize_fill_text("已知____"))

# ---------- 13) 真 .doc 且无转换工具 → 明确报错 ----------
import doc_convert  # noqa: E402

_orig_soffice, _orig_com = doc_convert.convert_with_soffice, doc_convert.convert_with_com
doc_convert.convert_with_soffice = lambda *a, **k: None
doc_convert.convert_with_com = lambda *a, **k: None
try:
    parse_file("真老格式.doc", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64, "测试")
    check("真 .doc 无转换工具时应报错", False)
except ValueError as e:
    check("真 .doc 无转换工具时应报错", "转换" in str(e), str(e)[:120])
finally:
    doc_convert.convert_with_soffice, doc_convert.convert_with_com = _orig_soffice, _orig_com

print("\n" + ("文件导入自检全部通过 ✔" if not fails else f"失败 {len(fails)} 项: {fails}"))
sys.exit(1 if fails else 0)
