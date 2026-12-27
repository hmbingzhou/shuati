# -*- coding: utf-8 -*-
"""文件导入：把 Word / Excel / CSV / Markdown / TXT 解析成题目草稿。

纯标准库实现（zipfile + xml.etree），不引第三方依赖。

对外主入口：
    parse_file(filename, raw_bytes, subject="") -> {
        "drafts": [{type, text, options, answer, source}],
        "warnings": [str],
        "images": [{"name": str, "bytes": bytes, "ref": ref}],
        "stats": {"total": n, "byType": {...}},
    }
图片不会自动落盘，由调用方（webui_server）保存到 pictures/<subject>/ 并用 token 替换 ref。
"""
import csv
import io
import os
import re
import zipfile
import xml.etree.ElementTree as ET

SUPPORTED_EXT = (".docx", ".doc", ".xlsx", ".csv", ".tsv", ".md", ".markdown", ".txt")

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
PKG_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"


# ---------------------------------------------------------------- 文本工具

def decode_bytes(raw: bytes) -> str:
    """尽量正确地解码文本（UTF-8 / GB18030 / UTF-16）"""
    for enc in ("utf-8-sig", "utf-8"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    for enc in ("gb18030", "utf-16", "big5"):
        try:
            return raw.decode(enc)
        except (UnicodeDecodeError, UnicodeError):
            continue
    return raw.decode("utf-8", errors="replace")


ANS_LINE = re.compile(r"^\s*(?:我的答案|正确答案|参考答案|标准答案|答案)\s*[:：]\s*(.*)$")
ITEM_HEAD = re.compile(r"^\s*(?:\d{1,3}|[（(]\s*\d{1,3}\s*[)）])\s*[、.．)）]?\s*")
OPT_MARK = re.compile(r"(?<![A-Za-z0-9])([A-H])\s*[、.．)）]\s*")
TF_WORDS = {"正确", "错误", "对", "错", "√", "×", "t", "f", "true", "false", "yes", "no", "是", "否"}


def _norm_ans(raw: str) -> str:
    s = (raw or "").strip()
    s = re.sub(r"^[（(]\s*", "", s)
    s = re.sub(r"\s*[)）]$", "", s)
    return s.strip("。.;；,，")


def _options_by_lines(text: str):
    """按行切选项，兼容「A勇于尝试」「B 培养学风」这种字母后没有分隔符的写法。

    要求字母按 A、B、C… 顺延出现至少 2 行，避免把普通英文句子误当选项。
    返回 (题干, 选项列表)
    """
    lines = text.split("\n")
    best = None
    cur, expect, start = [], "A", None
    for idx, line in enumerate(lines):
        m = re.match(r"^\s*([A-H])\s*[、.．)）]?\s*(\S.*)$", line)
        if m and m.group(1).upper() == expect:
            if not cur:
                start = idx
            cur.append([m.group(1).upper(), m.group(2).strip()])
            expect = chr(ord(expect) + 1)
        else:
            if len(cur) >= 2:
                best = (cur, start)
            cur, expect = [], "A"
    if len(cur) >= 2:
        best = (cur, start)
    if not best:
        return text, []
    opts, start = best
    stem = "\n".join(lines[:start]).strip()
    return stem, opts


def split_options(text: str):
    """从一段文字里切出 (题干, 选项列表)；切不出返回 (text, [])"""
    for pat in (r"(?<![A-Za-z0-9])([A-H])\s*[、.．)）]\s*", r"([A-H])\s*[、.．)）]\s*"):
        marks = list(re.finditer(pat, text))
        if len(marks) < 2:
            continue
        letters = [m.group(1).upper() for m in marks]
        if letters != sorted(letters) or len(set(letters)) != len(letters):
            continue
        stem = text[:marks[0].start()].strip()
        opts = []
        for k, m in enumerate(marks):
            end = marks[k + 1].start() if k + 1 < len(marks) else len(text)
            val = text[m.end():end].strip(" \t,，;；。")
            opts.append([m.group(1).upper(), val])
        return stem, opts
    return _options_by_lines(text)


def _number_blanks(stem: str) -> str:
    """把题干里的空位（（ ）、( )、____）按出现顺序编号成 【1】【2】…

    题干里已经有【N】编号空位时不再识别括号/下划线为空位——
    否则已有空位的题里再出现 () 或 ____（代码、公式等）会被多编成额外空位。"""
    if re.search(r"【\s*\d+\s*】", stem or ""):
        return stem
    idx = [0]

    def rep(_m):
        idx[0] += 1
        return f"【{idx[0]}】"

    return re.sub(r"[（(]\s*[)）]|_{2,}", rep, stem)


def _classify(stem: str, opts, answer: str, body: str, hint: str = None):
    """根据有没有选项 / 答案长什么样，判断题型并产出草稿"""
    stem = re.sub(r"\s+", " ", stem or "").strip()
    answer = (answer or "").strip()
    if not stem:
        return None
    if opts and len(opts) >= 2:
        letters = [o[0] for o in opts]
        ans = re.sub(r"[^A-Za-z]", "", answer).upper()
        if ans and all(c in letters for c in ans) and len(ans) >= 1:
            tp = hint if hint in ("单选题", "多选题") else ("多选题" if len(ans) > 1 else "单选题")
            return {"type": tp, "text": stem, "options": opts, "answer": ans}
        return None
    if answer and answer.strip().lower() in TF_WORDS:
        v = answer.strip()
        v = "正确" if v in ("正确", "对", "√", "t", "T", "true", "是", "yes") else "错误"
        return {"type": "判断题", "text": stem, "answer": v}
    if hint == "简答题":
        return {"type": "简答题", "text": stem, "answer": answer} if answer else None
    if answer:
        # 题干里有空位 → 填空；否则简答（答案较长时）
        has_blank = bool(re.search(r"[（(]\s*[)）]|_{2,}|【\d+】", stem))
        if (hint == "填空题" or has_blank) and len(answer) <= 60:
            return {"type": "填空题", "text": _number_blanks(stem),
                    "answer": {"items": [{"accept": [answer]}]}}
        return {"type": "简答题", "text": stem, "answer": answer}
    return None


ANS_MARK = re.compile(
    r"(?:我的答案|正确答案|参考答案|标准答案|答案)\s*"
    r"(?:(?P<colon>[:：])\s*"
    r"|(?=(?:[A-Ha-h]{1,4}(?![A-Za-z0-9])|正确|错误|对|错|√|×)))"
)
_ANS_SHORT = re.compile(r"(?:[A-Ha-h]{1,4}(?![A-Za-z0-9])|正确|错误|对|错|√|×)")

# 解析标记：「解析：」「答案解析：」「【解析】」（带括号时不要求冒号）
EXPLAIN_MARK = re.compile(
    r"(?:【\s*解析\s*】\s*[:：]?\s*"
    r"|(?:答案解析|试题解析|题目解析|解析)\s*[:：]\s*)"
)
_ITEM_START = re.compile(r"^\s*(?:\d{1,3}|[（(]\s*\d{1,3}\s*[)）])\s*[、.．)）]?\s*\S")


def _explain_end(text: str, start: int, marks) -> int:
    """解析文字到哪儿结束：遇到下一题题号或下一个标记就停"""
    mark_positions = sorted(m.start() for m in marks if m.start() > start)
    limit = mark_positions[0] if mark_positions else len(text)
    pos = start
    while pos < limit:
        nl = text.find("\n", pos)
        if nl == -1 or nl >= limit:
            return limit
        line = text[pos:nl]
        if _ITEM_START.match(line) or ANS_MARK.match(line.strip()) or EXPLAIN_MARK.match(line.strip()):
            return pos
        pos = nl + 1
    return limit


def _split_by_answer(text: str):
    """按「答案X」「解析：」切段，返回 [(题干, 答案, 解析)]。

    两种答案写法都认：
    - 带冒号：答案：A / 正确答案: C（答案取到行尾）
    - 不带冒号：答案A / 答案 正确（只取紧跟的字母或正误词）
    多重答案标记时（我的答案:D 正确答案: C）后一个覆盖前一个。
    「解析：」后的文字挂到上一题，避免混进下一题题干。
    """
    ans_marks = [(m.start(), "ans", m) for m in ANS_MARK.finditer(text)]
    exp_marks = [(m.start(), "exp", m) for m in EXPLAIN_MARK.finditer(text)]
    marks = sorted(ans_marks + exp_marks, key=lambda x: x[0])
    if not marks:
        return [(text, "", "")]

    all_matches = [m for _p, _k, m in marks]
    segs = []
    prev_end = 0
    for _pos, kind, m in marks:
        stem = text[prev_end:m.start()]
        if kind == "exp":                 # 解析标记
            end = _explain_end(text, m.end(), all_matches)
            body = text[m.end():end].strip()
            if segs and body:
                segs[-1][2] = (segs[-1][2] + "\n" + body).strip() if segs[-1][2] else body
            elif body:
                segs.append([stem, "", body])
            else:
                segs.append([stem, "", ""])
            prev_end = end
            continue
        if m.group("colon"):
            line_end = text.find("\n", m.end())
            if line_end == -1:
                line_end = len(text)
            ans = text[m.end():line_end].strip()
            prev_end = line_end
        else:
            mm = _ANS_SHORT.match(text, m.end())
            ans = mm.group(0) if mm else ""
            prev_end = mm.end() if mm else m.end()
        segs.append([stem, ans, ""])
    tail = text[prev_end:]
    if tail.strip():
        segs.append([tail, "", ""])
    # 空段（只有空白）说明是同一个题目的第二个答案，覆盖上一个
    merged = []
    for stem, ans, exp in segs:
        if not stem.strip() and merged and ans:
            merged[-1][1] = ans
            continue
        merged.append([stem, ans, exp])
    return [(s, a, e) for s, a, e in merged]


TYPE_TAG = re.compile(r"[（(]\s*(单选题|多选题|判断题|填空题|简答题|计算题|证明题)\s*(?:[,，]\s*[\d.]+\s*分)?\s*[)）]")

# 文档标题 / 章节标题：出现在题目之前，不应混进第一题的题干
HEADER_RE = re.compile(
    r"^\s*(?:"
    r"[一二三四五六七八九十]+[、.．]"
    r"|[（(][一二三四五六七八九十\d]+[)）]"
    r"|第[一二三四五六七八九十百\d]+[章节课讲部分]"
    r"|单项选择题|多项选择题|不定项选择题|选择题|单选题|多选题|判断题|填空题|简答题|计算题|证明题|论述题|名词解释"
    r"|练习题|复习题|考试题|自测题|习题|试卷|期末|答案|参考答案"
    r")"
)
BOOK_TITLE_RE = re.compile(r"^\s*[《<][^》>]{1,60}[》>]")


def _strip_leading_headers(lines):
    """去掉段首的文档标题 / 章节名（如「《习思想概论》（七）」「单项选择题」）"""
    while len(lines) > 1:
        first = lines[0].strip()
        if not first or len(first) > 40:
            break
        keep = False
        if HEADER_RE.match(first) or BOOK_TITLE_RE.match(first):
            keep = True
        elif len(first) <= 14 and not re.search(r"[。？！?！：:]", first) and "（" not in first:
            keep = True          # 很短的裸标题行
        if not keep:
            break
        lines = lines[1:]
    return lines


def parse_text(text: str):
    """规则解析：支持「题号 + 题干 + 选项 + 答案」常见排版"""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    segs = _split_by_answer(text)
    # 整篇都没有「答案：」时（答案写在括号里那种），改按题号切块
    if len(segs) == 1 and not segs[0][1]:
        segs = [(blk, "", "") for blk in _split_by_item(text)]
    drafts = []
    for stem_raw, ans, exp in segs:
        stem_raw = stem_raw.strip()
        if not stem_raw:
            continue
        lines = [l for l in stem_raw.split("\n") if l.strip()]
        lines = _strip_leading_headers(lines)
        stem_raw = "\n".join(lines)
        # 去掉「(单选题,1.0分)」这类题型标记，顺便当作类型提示
        hint = None
        m = TYPE_TAG.search(stem_raw)
        if m:
            hint = m.group(1)
            stem_raw = (stem_raw[:m.start()] + stem_raw[m.end():]).strip()
        # 去掉题号前缀
        stem_raw = ITEM_HEAD.sub("", stem_raw, count=1).strip()
        joined = re.sub(r"[ \t]{2,}", " ", stem_raw)
        stem, opts = split_options(joined)
        if not opts:
            stem = joined
        # 答案写在题干括号里：如「域名服务DNS的主要功能为（   C   ）。」
        if not ans and opts:
            ans2, stem = _answer_in_brackets(stem, opts)
            if ans2:
                ans = ans2
        draft = _classify(stem, opts, ans, joined, hint)
        if draft:
            draft["source"] = joined[:80]
            if exp and exp.strip():
                draft["explain"] = exp.strip()
            drafts.append(draft)
    return drafts


_BRACKET_ANS = re.compile(r"[（(]\s*([A-Ha-h]{1,4})\s*[)）]")
_ITEM_LINE = re.compile(r"^\s*(?:\d{1,3}|[（(]\s*\d{1,3}\s*[)）])\s*[、.．)）]?\s*\S")


def _split_by_item(text: str):
    """按题号切块（用于没有「答案：」标记、答案写在括号里的文档）"""
    lines = text.split("\n")
    idxs = [i for i, l in enumerate(lines) if _ITEM_LINE.match(l)]
    if len(idxs) < 2:
        return [text]
    blocks = []
    for k, i in enumerate(idxs):
        end = idxs[k + 1] if k + 1 < len(idxs) else len(lines)
        blocks.append("\n".join(lines[i:end]))
    return blocks


def _answer_in_brackets(stem: str, opts):
    """从题干括号里取答案字母，并把括号留成空位；返回 (答案, 新题干)"""
    letters = {o[0] for o in opts}
    for m in _BRACKET_ANS.finditer(stem):
        cand = m.group(1).upper()
        if all(c in letters for c in cand):
            new_stem = stem[:m.start()] + "（　）" + stem[m.end():]
            return cand, new_stem
    return None, stem


# ---------------------------------------------------------------- docx

def _docx_rels(z: zipfile.ZipFile):
    """rId -> media 文件名"""
    try:
        data = z.read("word/_rels/document.xml.rels")
    except KeyError:
        return {}
    root = ET.fromstring(data)
    out = {}
    for rel in root.iter(PKG_REL + "Relationship"):
        target = rel.get("Target") or ""
        if "media/" in target:
            out[rel.get("Id")] = os.path.basename(target)
    return out


def _para_text(p, rels, media_used, images):
    """按顺序取出段落里的文字与图片，图片用占位符 [[IMG:name]] 表示"""
    parts = []
    for node in p.iter():
        tag = node.tag
        if tag == W + "t":
            parts.append(node.text or "")
        elif tag == W + "tab":
            parts.append("\t")
        elif tag == W + "br":
            parts.append("\n")
        elif tag == A + "blip":
            rid = node.get(R + "embed")
            name = rels.get(rid)
            if name:
                media_used.add(name)
                parts.append(f"[[IMG:{name}]]")
    return "".join(parts)


def _docx_doc_and_tables(raw: bytes):
    """返回 (按文档顺序的段落文本列表, 表格列表)；表格每行是单元格文本列表"""
    z = zipfile.ZipFile(io.BytesIO(raw))
    rels = _docx_rels(z)
    media_used = set()
    images = []
    for name in z.namelist():
        if name.startswith("word/media/"):
            images.append({"name": os.path.basename(name), "bytes": z.read(name)})

    root = ET.fromstring(z.read("word/document.xml"))
    body = root.find(W + "body")
    paras, tables = [], []
    if body is None:
        return paras, tables
    for child in body:
        if child.tag == W + "p":
            txt = _para_text(child, rels, media_used, images)
            if txt.strip():
                paras.append(txt)
        elif child.tag == W + "tbl":
            rows = []
            for tr in child.findall(W + "tr"):
                cells = []
                for tc in tr.findall(W + "tc"):
                    cell_txt = " ".join(_para_text(p, rels, media_used, images)
                                        for p in tc.findall(W + "p")).strip()
                    cells.append(cell_txt)
                if any(c for c in cells):
                    rows.append(cells)
            if rows:
                tables.append(rows)
    return paras, tables


def _table_drafts(rows):
    """把「表头 + 数据行」的表格映射成题目；表头不认识就返回 []"""
    if len(rows) < 2:
        return []
    head = [re.sub(r"\s+", "", c) for c in rows[0]]

    def col(*names):
        for n in names:
            for i, h in enumerate(head):
                if n in h:
                    return i
        return None

    i_type = col("题型", "类型")
    i_text = col("题干", "题目", "问题")
    i_opts = col("选项", "备选")
    i_ans = col("答案", "正确答案", "参考答案")
    if i_text is None or i_ans is None:
        return []

    out = []
    for row in rows[1:]:
        # 行比表头长（单元格里带了分隔符，如选项用 | 分隔）：把多出来的并进选项列
        extra = len(row) - len(head)
        if extra > 0 and i_opts is not None and i_ans is not None and i_ans > i_opts:
            tail = len(row) - (len(head) - i_ans)
            row = row[:i_opts] + ["|".join(row[i_opts:tail])] + row[tail:]

        def get(i, _row=row):
            return _row[i].strip() if i is not None and i < len(_row) else ""

        text = get(i_text)
        answer = get(i_ans)
        if not text or not answer:
            continue
        opts_raw = get(i_opts)
        opts = []
        if opts_raw:
            _, opts = split_options(opts_raw if opts_raw.upper().startswith("A") else "A" + opts_raw)
        tp = get(i_type)
        draft = None
        if opts:
            ans = re.sub(r"[^A-Za-z]", "", answer).upper()
            draft = {"type": tp or ("多选题" if len(ans) > 1 else "单选题"),
                     "text": text, "options": opts, "answer": ans}
        elif tp in ("判断题", "填空题", "简答题", "计算题", "证明题"):
            if tp == "判断题":
                v = answer.strip().lower()
                draft = {"type": "判断题", "text": text,
                         "answer": "正确" if v in ("正确", "对", "√", "t", "true", "yes", "是") else "错误"}
            elif tp == "填空题":
                draft = {"type": "填空题", "text": text,
                         "answer": {"items": [{"accept": [x.strip()]} for x in re.split(r"[；;|]", answer) if x.strip()]}}
            else:
                draft = {"type": tp, "text": text, "answer": answer}
        else:
            draft = _classify(text, [], answer, text)
        if draft:
            draft["source"] = "表格"
            out.append(draft)
    return out


def parse_docx(raw: bytes):
    paras, tables = _docx_doc_and_tables(raw)
    drafts = []
    # 表格优先（结构最可靠），段落里可能还有单独的题目，两边都解析后去重
    for rows in tables:
        drafts.extend(_table_drafts(rows))
    para_text = "\n".join(paras)
    if para_text.strip():
        drafts.extend(parse_text(para_text))
    # 去重（同题干同答案只留一条）
    seen, uniq = set(), []
    for d in drafts:
        key = (re.sub(r"\s+", "", d["text"])[:60], str(d.get("answer"))[:40])
        if key in seen:
            continue
        seen.add(key)
        uniq.append(d)
    images = []
    z = zipfile.ZipFile(io.BytesIO(raw))
    for name in z.namelist():
        if name.startswith("word/media/"):
            images.append({"name": os.path.basename(name), "bytes": z.read(name)})
    warnings = []
    if images:
        warnings.append(f"文档内含 {len(images)} 张图片，已提取；题目里的图片位置会自动替换成图片引用")
    return uniq, images, warnings


# ---------------------------------------------------------------- xlsx

S = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def parse_xlsx(raw: bytes):
    z = zipfile.ZipFile(io.BytesIO(raw))
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        root = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in root.findall(S + "si"):
            shared.append("".join(t.text or "" for t in si.iter(S + "t")))
    sheets = [n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n)]
    sheets.sort()
    if not sheets:
        return [], [], ["Excel 里没找到工作表"]
    root = ET.fromstring(z.read(sheets[0]))
    rows = []
    for row in root.iter(S + "row"):
        vals = []
        for c in row.findall(S + "c"):
            t = c.get("t")
            v = c.find(S + "v")
            if t == "s" and v is not None:
                idx = int(v.text or "0")
                vals.append(shared[idx] if 0 <= idx < len(shared) else "")
            elif t == "inlineStr":
                is_el = c.find(S + "is")
                vals.append("".join(x.text or "" for x in is_el.iter(S + "t")) if is_el is not None else "")
            else:
                vals.append((v.text or "") if v is not None else "")
        if any(x.strip() for x in vals):
            rows.append(vals)
    if not rows:
        return [], [], ["工作表是空的"]
    drafts = _table_drafts(rows)
    if drafts:
        return drafts, [], []
    # 没有表头：整表当文本
    text = "\n".join("  ".join(c for c in r if c) for r in rows)
    return parse_text(text), [], []


# ---------------------------------------------------------------- 文本类

def parse_delimited(raw: bytes, delimiter=','):
    text = decode_bytes(raw)
    rows = list(csv.reader(io.StringIO(text), delimiter=delimiter))
    rows = [r for r in rows if any((c or "").strip() for c in r)]
    if not rows:
        return [], ["文件是空的"]
    drafts = _table_drafts(rows)
    if drafts:
        return drafts, []
    flat = "\n".join("  ".join(c for c in r if c) for r in rows)
    return parse_text(flat), []


def parse_markdown(raw: bytes):
    text = decode_bytes(raw)
    # 管道表格 → 行
    rows = []
    for line in text.split("\n"):
        s = line.strip()
        if s.startswith("|") and s.endswith("|"):
            cells = [c.strip() for c in s.strip("|").split("|")]
            if not all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):
                rows.append(cells)
        elif rows and not s:
            pass
    drafts = _table_drafts(rows) if rows else []
    if drafts:
        return drafts, []
    # 去 markdown 标记后按纯文本解析
    plain = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
    plain = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", plain)
    plain = re.sub(r"^\s{0,3}#{1,6}\s*", "", plain, flags=re.M)
    plain = re.sub(r"[*_`]{1,3}", "", plain)
    return parse_text(plain), []


# ---------------------------------------------------------------- .doc → .docx

def _maybe_convert_doc(filename: str, raw: bytes):
    """旧版 .doc 先用 LibreOffice / Word / WPS 转成 docx；返回 (文件名, 字节, 警告)"""
    ext = os.path.splitext(filename or "")[1].lower()
    if ext != ".doc":
        return filename, raw, None
    # 有些 .doc 其实是 docx（只改了后缀）：确认包里有 word/document.xml 才当成 docx，
    # 否则 OLE 老格式里内嵌的 zip 片段会被 zipfile.is_zipfile 误判
    try:
        if zipfile.is_zipfile(io.BytesIO(raw)):
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                if "word/document.xml" in z.namelist():
                    return os.path.splitext(filename)[0] + ".docx", raw, None
    except Exception:  # noqa: BLE001
        pass
    try:
        import doc_convert
        docx_bytes, backend = doc_convert.doc_to_docx_bytes(
            raw, os.path.basename(filename or "upload.doc"))
        return (os.path.splitext(filename)[0] + ".docx", docx_bytes,
                f"已用 {backend} 把 .doc 转成 .docx 再解析")
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"这个 .doc 文件转换失败：{e}")


# ---------------------------------------------------------------- 提取纯文本（给 AI 用）

def extract(filename: str, raw: bytes, subject: str = ""):
    """把文件提取成纯文本 + 表格行 + 内嵌图片。

    返回 {text, rows, images, warnings}
    - text：适合交给 AI 的连续文本（图片占位符已换成 [科目/文件名]）
    - rows：Excel/CSV/Markdown 表格的行，规则解析可直接按表头映射
    """
    ext = os.path.splitext(filename or "")[1].lower()
    if ext not in SUPPORTED_EXT:
        raise ValueError(f"不支持的文件类型：{ext or '（无扩展名）'}；支持 {', '.join(SUPPORTED_EXT)}")
    images, warnings, rows = [], [], None

    # 旧版 .doc：先转 docx（可能要几秒到几十秒）
    filename, raw, conv_note = _maybe_convert_doc(filename, raw)
    if conv_note:
        warnings.append(conv_note)
    ext = os.path.splitext(filename or "")[1].lower()

    if ext == ".docx":
        paras, tables = _docx_doc_and_tables(raw)
        z = zipfile.ZipFile(io.BytesIO(raw))
        for name in z.namelist():
            if name.startswith("word/media/"):
                images.append({"name": os.path.basename(name), "bytes": z.read(name)})
        lines = list(paras)
        for tb in tables:
            lines.append("")
            for r in tb:
                lines.append("  ".join(c for c in r if c))
        text = "\n".join(lines)
        if images:
            warnings.append(f"文档内含 {len(images)} 张图片，已提取并嵌入题目")
    elif ext == ".xlsx":
        tmp_drafts, tmp_images, w = parse_xlsx(raw)   # 只为拿行数据，下面重新读
        text, rows = _xlsx_text_and_rows(raw)
        warnings.extend(w)
    elif ext in (".csv", ".tsv"):
        text = decode_bytes(raw)
        rows = list(csv.reader(io.StringIO(text), delimiter="," if ext == ".csv" else "\t"))
        rows = [r for r in rows if any((c or "").strip() for c in r)]
        text = "\n".join("  ".join(c for c in r if c) for r in rows)
    elif ext in (".md", ".markdown"):
        text = decode_bytes(raw)
        rows = _md_table_rows(text)
    else:  # .txt
        text = decode_bytes(raw)

    text = re.sub(r"\[\[IMG:([^\]]+)\]\]",
                  lambda m: f"[{subject}/{m.group(1)}]" if subject else f"[{m.group(1)}]", text)
    return {"text": text, "rows": rows, "images": images, "warnings": warnings}


def _xlsx_text_and_rows(raw: bytes):
    """读第一个工作表：返回 (扁平文本, 行列表)"""
    z = zipfile.ZipFile(io.BytesIO(raw))
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        root = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in root.findall(S + "si"):
            shared.append("".join(t.text or "" for t in si.iter(S + "t")))
    sheets = sorted(n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml$", n))
    if not sheets:
        return "", []
    root = ET.fromstring(z.read(sheets[0]))
    rows = []
    for row in root.iter(S + "row"):
        vals = []
        for c in row.findall(S + "c"):
            t = c.get("t")
            v = c.find(S + "v")
            if t == "s" and v is not None:
                idx = int(v.text or "0")
                vals.append(shared[idx] if 0 <= idx < len(shared) else "")
            elif t == "inlineStr":
                is_el = c.find(S + "is")
                vals.append("".join(x.text or "" for x in is_el.iter(S + "t")) if is_el is not None else "")
            else:
                vals.append((v.text or "") if v is not None else "")
        if any(x.strip() for x in vals):
            rows.append(vals)
    return "\n".join("  ".join(c for c in r if c) for r in rows), rows


def _md_table_rows(text: str):
    rows = []
    for line in text.split("\n"):
        s = line.strip()
        if s.startswith("|") and s.endswith("|"):
            cells = [c.strip() for c in s.strip("|").split("|")]
            if not all(re.fullmatch(r":?-{2,}:?", c) for c in cells if c):
                rows.append(cells)
    return rows


# ---------------------------------------------------------------- 主入口

def parse_file(filename: str, raw: bytes, subject: str = ""):
    ext = os.path.splitext(filename or "")[1].lower()
    warnings, images = [], []
    # 旧版 .doc：先转 docx
    filename, raw, conv_note = _maybe_convert_doc(filename, raw)
    if conv_note:
        warnings.append(conv_note)
    ext = os.path.splitext(filename or "")[1].lower()
    if ext == ".docx":
        drafts, images, extra = parse_docx(raw)
        warnings.extend(extra)
    elif ext == ".xlsx":
        drafts, images, warnings = parse_xlsx(raw)
    elif ext in (".csv",):
        drafts, warnings = parse_delimited(raw, ",")
    elif ext in (".tsv",):
        drafts, warnings = parse_delimited(raw, "\t")
    elif ext in (".md", ".markdown"):
        drafts, warnings = parse_markdown(raw)
    elif ext in (".txt",):
        drafts, warnings = parse_text(decode_bytes(raw)), []
    else:
        raise ValueError(f"不支持的文件类型：{ext or '（无扩展名）'}；支持 {', '.join(SUPPORTED_EXT)}")

    # 图片占位符 [[IMG:x]] → 图片 token（由调用方决定最终路径）
    if images:
        for d in drafts:
            d["text"] = re.sub(r"\[\[IMG:([^\]]+)\]\]",
                               lambda m: f"[{subject}/{m.group(1)}]" if subject else f"[{m.group(1)}]",
                               d["text"])
    by_type = {}
    for d in drafts:
        by_type[d["type"]] = by_type.get(d["type"], 0) + 1
    return {"drafts": drafts, "images": images, "warnings": warnings,
            "stats": {"total": len(drafts), "byType": by_type}}
