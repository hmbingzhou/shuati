# -*- coding: utf-8 -*-
"""
刷题软件 - 网页版后端服务
=========================
纯 Python 标准库实现（http.server），无第三方依赖。

- 复用项目已有的 models / question_manager / utils，保证与终端版数据格式完全一致。
- 提供 JSON REST API，供 webui/ 目录下的前端页面调用。
- 同时托管静态页面（webui/index.html 等）与题目图片（pictures/ 目录）。

启动方式（在项目根目录）:
    python webui_server.py            # 默认 http://127.0.0.1:8000
    python webui_server.py --port 9000
    python webui_server.py --no-browser

也可通过 launcher.py 选择「网页版」启动。
"""

import datetime
import io
import json
import mimetypes
import os
import re
import sys
import threading
import time
import urllib.parse
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# ---------------------------------------------------------------- 路径 ----------------------------------------------------------------

# 统一路径层：代码/只读资源用 APP_DIR；可写数据（data/pictures/reports）用 HOME
# 桌面默认 HOME=项目根（与历史一致）；Android 通过 SHUATI_HOME 指向应用私有目录。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from utils import paths  # noqa: E402

BASE_DIR = paths.APP_DIR
WEBUI_DIR = paths.WEBUI_DIR
PICTURES_DIR = paths.PICTURES_DIR
DATA_DIR = paths.DATA_DIR
REPORTS_DIR = paths.REPORTS_DIR

# 允许在页面展示的图片扩展名
_IMG_EXT = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".svg"}

# ---------------------------------------------------------------- 复用核心模块 ----------------------------------------------------------------

sys.path.insert(0, BASE_DIR)

# judge 转换插件目录（convert_tools/），供批量导入接口使用
CONVERT_TOOLS_DIR = paths.CONVERT_TOOLS_DIR
if CONVERT_TOOLS_DIR not in sys.path:
    sys.path.insert(0, CONVERT_TOOLS_DIR)

from models.question import (  # noqa: E402
    Question,
    ChoiceQuestion,
    QuestionFactory,
)
from question_manager import (  # noqa: E402
    load_questions,
    save_questions,
    load_wrong_records,
    save_wrong_records,
    add_wrong_record,
    remove_wrong_record,
    update_wrong_record_timestamp,
    save_brush_progress,
    load_brush_progress,
    clear_brush_progress,
    has_brush_progress,
    keyword_matches,
)
from utils.helpers import get_subject_list, GRADE_SUBJECTS, GRADE_ORDER, get_subjects_by_grade, add_subject  # noqa: E402
from duplicate_finder import find_duplicates as _find_duplicates  # noqa: E402
import recycle_bin  # noqa: E402
import records  # noqa: E402
import exams  # noqa: E402
import exporter  # noqa: E402
exporter.set_pictures_dir(PICTURES_DIR)
import exam_config  # noqa: E402
import random as _random  # noqa: E402
import archive_manager  # noqa: E402
import sync_bank  # noqa: E402
import favorites  # noqa: E402


# ---------------------------------------------------------------- 工具函数 ----------------------------------------------------------------

def _question_label(q: Question) -> str:
    """题型的显示标签：单选/多选分开，与 models 中 get_type_label 一致"""
    if isinstance(q, ChoiceQuestion):
        return "多选题" if q.choice_type == "multiple" else "单选题"
    return q.get_type_label()


def _q_to_item(q: Question, subject: str, index: int) -> dict:
    """把 Question 对象转成前端友好的 JSON（含 index、显示标签、可读答案与题型信息）"""
    d = q.to_dict()
    d["subject"] = subject
    d["index"] = index
    d["label"] = _question_label(q)
    d["options"] = d.get("options")
    d["flag_star"] = bool(q.flag_star)
    d["flag_cross"] = bool(q.flag_cross)
    d["flag_exclaim"] = bool(getattr(q, "flag_exclaim", False))
    # v2 附加信息
    d["answerText"] = q.answer_text()
    d["explain"] = q.explain or ""        # 题目解析：答完题后显示，空则不显示
    d["autoGraded"] = bool(q.is_auto_graded())
    d["blankCount"] = getattr(q, "blank_count", lambda: None)() if hasattr(q, "whole_string") else None
    d["wholeString"] = bool(getattr(q, "whole_string", False))
    d["choiceType"] = getattr(q, "choice_type", None)  # 兼容旧前端
    return d


def _load_subject_items(subject: str):
    """返回 (questions列表, items列表)"""
    questions = load_questions(subject)
    items = [_q_to_item(q, subject, i) for i, q in enumerate(questions)]
    return questions, items


def _match_label(q: Question, label: str) -> bool:
    """按展示标签过滤：单选题/多选题是选择题的两个子类"""
    if label == "选择题":
        return isinstance(q, ChoiceQuestion)
    return _question_label(q) == label


# ---------------------------------------------------------------- REST 处理 ----------------------------------------------------------------

def handle_overview(query=None):
    """仪表盘数据：年级分组科目、题数、错题数、进度、答题正确率记录"""
    owner = (query.get("owner", [records.DEFAULT_OWNER])[0] if query else records.DEFAULT_OWNER)
    rec_map = records.get_overview_records(owner)
    subjects = get_subject_list()
    questions_map = {s: _load_subject_items(s)[0] for s in subjects}
    wrong_records = load_wrong_records()
    wrong_count_map = {}
    for r in wrong_records:
        wrong_count_map[r.subject] = wrong_count_map.get(r.subject, 0) + 1

    def _empty_subj_records():
        return {"total": 0, "correct": 0, "wrong": 0, "accuracy": None, "types": []}

    total_q = 0
    total_star = 0
    grades = []
    for grade in GRADE_ORDER:
        gsubs = []
        for subj in get_subjects_by_grade(grade):
            qs = questions_map.get(subj, [])
            total_q += len(qs)
            total_star += sum(1 for q in qs if getattr(q, "flag_star", False))
            rec = rec_map.get(subj, _empty_subj_records())
            gsubs.append({
                "name": subj,
                "questionCount": len(qs),
                "wrongCount": wrong_count_map.get(subj, 0),
                "records": rec,
                "exam": _exam_block(owner, subj, rec),
            })
        if gsubs:
            grades.append({"name": grade, "subjects": gsubs})

    total_wrong = len(wrong_records)
    return {
        "grades": grades,
        "totalQuestions": total_q,
        "totalWrong": total_wrong,
        "totalStar": total_star,      # 收藏（⭐ 黄星）题数
        "hasProgress": has_brush_progress(),
        "progress": _load_progress_summary(),
    }


def _load_progress_summary():
    """进度概要（不含完整剩余列表，供首页展示）"""
    p = load_brush_progress()
    if not p:
        return None
    remaining = p.get("remaining", [])
    return {
        "subject": p.get("subject", ""),
        "mode": p.get("mode", ""),
        "type_label": p.get("type_label"),
        "total": p.get("total", 0),
        "remainingCount": len(remaining),
    }


def handle_questions(query):
    """
    题目列表/搜索
    参数: subject(空=全部科目)  keyword  type/label  flags(star|cross|any)  folder(收藏夹id)  page  pageSize
    """
    subject = query.get("subject", [""])[0]
    keyword = query.get("keyword", [""])[0].strip()
    type_filter = query.get("type", [""])[0].strip()
    flags_filter = query.get("flags", [""])[0].strip()
    folder_filter = query.get("folder", [""])[0].strip()
    folder_keys = None
    if folder_filter:
        folder = favorites.get(folder_filter)
        if folder is None:
            folder_keys = set()      # 收藏夹不存在：筛不出任何题
        else:
            folder_keys = {(it.get("subject"), it.get("text")) for it in (folder.get("items") or [])}
    try:
        page = max(1, int(query.get("page", ["1"])[0]))
        page_size = min(2000, max(1, int(query.get("pageSize", ["50"])[0])))
    except ValueError:
        page, page_size = 1, 50

    if subject and subject not in ("全部", "全部科目", "所有科目"):
        scopes = [subject]
    else:
        scopes = get_subject_list()

    items = []
    for s in scopes:
        questions = load_questions(s)
        for i, q in enumerate(questions):
            if not keyword_matches(q.text, keyword):
                continue
            if folder_keys is not None and (s, q.text) not in folder_keys:
                continue
            if type_filter and not _match_label(q, type_filter):
                continue
            if flags_filter in ("star", "cross", "exclaim", "any"):
                has_star = bool(q.flag_star)
                has_cross = bool(q.flag_cross)
                has_exclaim = bool(getattr(q, "flag_exclaim", False))
                if flags_filter == "star" and not has_star:
                    continue
                if flags_filter == "cross" and not has_cross:
                    continue
                if flags_filter == "exclaim" and not has_exclaim:
                    continue
                if flags_filter == "any" and not (has_star or has_cross or has_exclaim):
                    continue
            items.append(_q_to_item(q, s, i))

    total = len(items)
    start = (page - 1) * page_size
    return {
        "subject": subject or "全部科目",
        "total": total,
        "page": page,
        "pageSize": page_size,
        "items": items[start:start + page_size],
    }


def handle_add_subject(body):
    """新建科目 body: {grade, name}"""
    grade = str(body.get("grade") or "").strip()
    name = str(body.get("name") or "").strip()
    if not grade or not name:
        raise ValueError("年级和科目名都不能为空")
    if grade not in GRADE_ORDER:
        raise ValueError(f"未知年级：{grade}")
    if len(name) > 40:
        raise ValueError("科目名最多 40 个字符")
    if name in get_subject_list():
        raise ValueError(f"科目「{name}」已存在")
    if not add_subject(grade, name):
        raise ValueError("新建科目失败（可能已存在）")
    save_questions(name, [])          # 建空题库文件，列表里立刻能看到
    return {"ok": True, "subject": name, "grade": grade}


def handle_add_question(body):
    """新增题目 body: {subject, question:{type,text,answer,options,...}}"""
    subject = (body.get("subject") or "").strip()
    qdata = body.get("question") or {}
    if not subject:
        raise ValueError("缺少科目")
    if not qdata.get("text", "").strip():
        raise ValueError("题干不能为空")
    try:
        q = Question.from_dict(qdata)
    except Exception as e:
        raise ValueError(f"题目数据不合法: {e}")
    q.subject = subject
    questions = load_questions(subject)
    questions.append(q)
    save_questions(subject, questions)
    return {"ok": True, "index": len(questions) - 1, "item": _q_to_item(q, subject, len(questions) - 1)}


def _rename_progress_refs(progress, subject, old_text, new_text):
    """把进度快照里引用旧题干的条目改成新题干（done / remaining）。返回改动条数"""
    n = 0
    for key in ("done", "remaining"):
        for it in (progress.get(key) or []):
            if isinstance(it, dict) and it.get("subject") == subject and it.get("text") == old_text:
                it["text"] = new_text
                n += 1
    return n


def _sync_question_text_refs(subject, old_text, new_text):
    """题目题干被修改后，同步收藏夹 / 错题本 / 刷题进度 / 存档会话里对旧题干的引用。

    这些数据都按「科目 + 题干」认题，题干变了不同步就会变成找不到的孤儿条目。
    """
    if not old_text or old_text == new_text:
        return {}
    res = {}
    res["favorites"] = favorites.rename_question(subject, old_text, new_text)

    records = load_wrong_records()
    n = 0
    for r in records:
        if r.subject == subject and r.question_text == old_text:
            r.question_text = new_text
            n += 1
    if n:
        save_wrong_records(records)
    res["wrong"] = n

    prog = load_brush_progress()
    if isinstance(prog, dict):
        n = _rename_progress_refs(prog, subject, old_text, new_text)
        if n:
            save_brush_progress(prog)
        res["progress"] = n

    try:
        import saved_sessions
        sessions = saved_sessions.load_all()
        n = 0
        for it in sessions:
            p = it.get("progress")
            if isinstance(p, dict):
                n += _rename_progress_refs(p, subject, old_text, new_text)
        if n:
            saved_sessions._write(sessions)
        res["sessions"] = n
    except Exception:
        res["sessions"] = 0
    return res


def handle_update_question(body):
    """修改题目 body: {subject, index, question:{...}}"""
    subject = (body.get("subject") or "").strip()
    try:
        index = int(body.get("index", -1))
    except (TypeError, ValueError):
        raise ValueError("无效的题目序号")
    qdata = body.get("question") or {}
    questions = load_questions(subject)
    if index < 0 or index >= len(questions):
        raise ValueError("题目序号超出范围")
    try:
        q = Question.from_dict(qdata)
    except Exception as e:
        raise ValueError(f"题目数据不合法: {e}")
    q.subject = subject
    old_text = questions[index].text
    questions[index] = q
    save_questions(subject, questions)
    if old_text != q.text:
        _sync_question_text_refs(subject, old_text, q.text)   # 题干变了：同步收藏夹/错题本/进度里的引用
    return {"ok": True, "item": _q_to_item(q, subject, index)}


def _delete_questions(items):
    """
    统一删除题目（单选/批量共用）：按科目分组、组内按 index 降序删除，
    每删一题同步清理错题本记录并移入回收站。
    items: [{subject, index, text?}]（text 用于防错位校验，可为空）
    返回 {deleted, recycled, skipped:[{subject,index,reason}]}
    """
    if not items:
        raise ValueError("未选择任何题目")

    groups = {}
    for it in items:
        subject = (it.get("subject") or "").strip()
        if not subject:
            raise ValueError("缺少科目")
        try:
            index = int(it.get("index", -1))
        except (TypeError, ValueError):
            raise ValueError("无效的题目序号")
        if index < 0:
            raise ValueError("无效的题目序号")
        text = it.get("text")
        groups.setdefault(subject, []).append((index, text))

    deleted = 0
    recycled = 0
    skipped = []

    for subject, lst in groups.items():
        # 去重 + 降序，避免删后序号错位
        order = sorted({k for k, _ in lst}, reverse=True)
        bank = load_questions(subject)
        recycle_items = []
        for index in order:
            if index >= len(bank):
                skipped.append({"subject": subject, "index": index, "reason": "序号超出范围"})
                continue
            q = bank[index]
            # text 校验：防止删除时序号已漂移删错题
            for want_text in [t for k, t in lst if k == index]:
                if want_text is not None and q.text != want_text:
                    skipped.append({"subject": subject, "index": index, "reason": "题目已变化，请刷新后再删"})
                    break
            else:
                del bank[index]
                deleted += 1
                recycle_items.append({
                    "subject": subject,
                    "original_index": index,
                    "item": q.to_dict(),
                })
        save_questions(subject, bank)
        for it in recycle_items:
            remove_wrong_record(subject, it["item"]["text"])  # 同步清理错题本记录
            favorites.remove_question(subject, it["item"]["text"])  # 同步清理收藏夹
        if recycle_items:
            recycled += len(recycle_items)
            recycle_bin.add(recycle_items)

    return {"deleted": deleted, "recycled": recycled, "skipped": skipped}


def handle_delete_question(query):
    """删除题目 ?subject=&index= （清理错题本记录 + 移入回收站）"""
    subject = query.get("subject", [""])[0]
    try:
        index = int(query.get("index", ["-1"])[0])
    except ValueError:
        raise ValueError("无效的题目序号")
    questions = load_questions(subject)
    if index < 0 or index >= len(questions):
        raise ValueError("题目序号超出范围")
    removed_text = questions[index].text
    result = _delete_questions([{"subject": subject, "index": index, "text": removed_text}])
    if result["deleted"] == 0:
        raise ValueError("题目序号超出范围")
    return {"ok": True, "removed": removed_text, "recycled": True}


def handle_question_flag(body):
    """设置题目标记 body: {subject, index, flag:"star"|"cross"|"exclaim", value:bool}"""
    subject = (body.get("subject") or "").strip()
    flag = (body.get("flag") or "").strip()
    if flag not in ("star", "cross", "exclaim"):
        raise ValueError("flag 必须是 star、cross 或 exclaim")
    value = bool(body.get("value", False))
    try:
        index = int(body.get("index", -1))
    except (TypeError, ValueError):
        raise ValueError("无效的题目序号")
    questions = load_questions(subject)
    if index < 0 or index >= len(questions):
        raise ValueError("题目序号超出范围")
    q = questions[index]
    attr = {"star": "flag_star", "cross": "flag_cross", "exclaim": "flag_exclaim"}[flag]
    setattr(q, attr, value)
    save_questions(subject, questions)
    return {"ok": True, "item": _q_to_item(q, subject, index)}


def handle_questions_batch_delete(body):
    """批量删除 body: {items:[{subject,index,text}]}（移入回收站）"""
    items = body.get("items")
    if not isinstance(items, list):
        raise ValueError("items 必须是列表")
    result = _delete_questions(items)
    return {"ok": True, "deleted": result["deleted"], "recycled": result["recycled"], "skipped": result["skipped"]}


def handle_wrong_list(query):
    """错题本列表 ?subject=&type=，返回最新在前"""
    subject = query.get("subject", [""])[0]
    type_filter = query.get("type", [""])[0].strip()
    records = load_wrong_records()
    # 先带上原始下标再过滤：index 必须始终指向错题本文件中的原始位置，
    # 否则筛选后前端按 index 删除/定位会删到别的条目
    pairs = list(enumerate(records))
    if subject and subject not in ("全部", "全部科目", "所有科目"):
        pairs = [(i, r) for i, r in pairs if r.subject == subject]
    if type_filter and type_filter not in ("全部", ""):
        pairs = [(i, r) for i, r in pairs if r.question_type == type_filter]

    # 按时间倒序展示（最新在前）
    order = sorted(range(len(pairs)), key=lambda k: pairs[k][1].timestamp or "", reverse=True)

    # 为每条记录尝试在题库中解析题目（found=False 表示题目已不存在）
    bank_cache = {}
    items = []
    for k in order:
        raw_idx, r = pairs[k]
        if r.subject not in bank_cache:
            bank_cache[r.subject] = load_questions(r.subject)
        qs = bank_cache[r.subject]
        found_q = next((q for q in qs if q.text == r.question_text), None)
        items.append({
            "index": raw_idx,
            "subject": r.subject,
            "question_type": r.question_type,
            "question_text": r.question_text,
            "correct_answer": r.correct_answer,
            "wrong_answer": r.wrong_answer,
            "timestamp": r.timestamp,
            "found": found_q is not None,
            "question": _q_to_item(found_q, r.subject, qs.index(found_q)) if found_q else None,
        })
    return {"total": len(items), "items": items}


def handle_wrong_delete(query):
    """
    删除错题记录：
      ?all=1                          -> 清空错题本
      ?index=N                        -> 删除第 N 条（文件中的顺序）
      ?indexes=N,M,...                -> 批量删除多条（原文件下标，内部按倒序删避免下标漂移）
      ?subject=&question_text=        -> 删除该题的所有错题记录
    """
    if query.get("all", [""])[0] == "1":
        save_wrong_records([])
        return {"ok": True, "message": "错题本已清空"}

    if "indexes" in query:
        raw = query.get("indexes", [""])[0]
        try:
            idxs = sorted({int(x) for x in raw.split(",") if x.strip() != ""})
        except ValueError:
            raise ValueError("无效序号")
        if not idxs:
            raise ValueError("未选择要删除的错题记录")
        if idxs[0] < 0:
            raise ValueError("无效序号")
        records = load_wrong_records()
        if idxs[-1] >= len(records):
            raise ValueError("错题记录序号超出范围")
        for i in sorted(idxs, reverse=True):
            records.pop(i)
        save_wrong_records(records)
        return {"ok": True, "removed": len(idxs), "message": f"已删除 {len(idxs)} 条错题记录"}

    if "index" in query:
        try:
            index = int(query.get("index", ["-1"])[0])
        except ValueError:
            raise ValueError("无效序号")
        records = load_wrong_records()
        if index < 0 or index >= len(records):
            raise ValueError("错题记录序号超出范围")
        records.pop(index)
        save_wrong_records(records)
        return {"ok": True, "message": "已删除该错题记录"}

    subject = query.get("subject", [""])[0]
    question_text = query.get("question_text", [""])[0]
    if not subject or not question_text:
        raise ValueError("缺少参数 subject 或 question_text")
    records = load_wrong_records()
    records = [r for r in records if not (r.subject == subject and r.question_text == question_text)]
    save_wrong_records(records)
    return {"ok": True, "message": "已删除该题的错题记录"}


def _fmt_user_answer(user_answer) -> str:
    if isinstance(user_answer, (list, tuple)):
        return " | ".join(str(x) if str(x) else "（空）" for x in user_answer)
    return str(user_answer or "")


# ---------------------------------------------------------------- 收藏夹（可多个） --------

def _favorite_detail_rows(folder):
    """把收藏夹里的条目解析成题目（found=False 表示题目已不在题库）"""
    bank_cache = {}
    rows = []
    for it in (folder.get("items") or []):
        subject = it.get("subject") or ""
        text = it.get("text") or ""
        if subject not in bank_cache:
            bank_cache[subject] = load_questions(subject)
        qs = bank_cache[subject]
        found_q = next((q for q in qs if q.text == text), None)
        idx = qs.index(found_q) if found_q is not None else -1
        rows.append({
            "subject": subject,
            "text": text,
            "found": found_q is not None,
            "index": idx,
            "question": _q_to_item(found_q, subject, idx) if found_q is not None else None,
            "added_at": it.get("added_at"),
        })
    return rows


def _sync_favorite_star(subject, index):
    """收藏夹增删后，把题目上的 flag_star 同步为「是否在任意收藏夹中」"""
    questions = load_questions(subject)
    if index < 0 or index >= len(questions):
        return False
    q = questions[index]
    want = bool(favorites.folders_of(subject, q.text))
    if bool(q.flag_star) != want:
        q.flag_star = want
        save_questions(subject, questions)
    return want


def handle_favorites_list():
    _migrate_star_to_favorites()
    folders = favorites.load_all()
    return {"folders": [favorites.summary(f) for f in folders],
            "total": len(favorites.all_items())}


def _migrate_star_to_favorites():
    """老版本只有题目上的 ⭐（flag_star），首次打开收藏夹时把它们收进「我的收藏」。

    只做一次：favorites.json 落盘后（含空列表）就不再扫描。"""
    if os.path.isfile(os.path.join(DATA_DIR, favorites.FILE_NAME)):
        return
    star_items = []
    for subject in get_subject_list():
        for q in load_questions(subject):
            if getattr(q, "flag_star", False):
                star_items.append((subject, q.text))
    if star_items:
        folder = favorites.create("我的收藏")
        for subject, text in star_items:
            favorites.add_item(folder["id"], subject, text)
    else:
        favorites._write([])


def handle_favorite_detail(fid):
    folder = favorites.get(fid)
    if not folder:
        raise ValueError("收藏夹不存在")
    rows = _favorite_detail_rows(folder)
    return {"folder": favorites.summary(folder), "total": len(rows), "items": rows}


def handle_favorite_create(body):
    return {"ok": True, "folder": favorites.create(body.get("name") or "")}


def handle_favorite_rename(body):
    return {"ok": True, "folder": favorites.rename(body.get("id") or "", body.get("name") or "")}


def handle_favorite_delete(query):
    fid = query.get("id", [""])[0]
    folder = favorites.get(fid)
    if not folder:
        raise ValueError("收藏夹不存在")
    items = list(folder.get("items") or [])
    favorites.remove(fid)
    for it in items:
        subject = it.get("subject") or ""
        questions = load_questions(subject)
        idx = next((i for i, q in enumerate(questions) if q.text == it.get("text")), None)
        if idx is not None:
            _sync_favorite_star(subject, idx)
    return {"ok": True}


def handle_favorite_assign(body):
    """把一道题设为属于哪些收藏夹：{subject, index, folderIds:[...]}"""
    subject = (body.get("subject") or "").strip()
    try:
        index = int(body.get("index", -1))
    except (TypeError, ValueError):
        raise ValueError("无效的题目序号")
    questions = load_questions(subject)
    if index < 0 or index >= len(questions):
        raise ValueError("题目序号超出范围")
    q = questions[index]
    folder_ids = body.get("folderIds")
    if not isinstance(folder_ids, list):
        raise ValueError("folderIds 必须是列表")
    want = {str(x) for x in folder_ids}
    for f in favorites.load_all():
        fid = f.get("id")
        in_folder = any(it.get("subject") == subject and it.get("text") == q.text
                        for it in (f.get("items") or []))
        if fid in want and not in_folder:
            favorites.add_item(fid, subject, q.text)
        elif fid not in want and in_folder:
            favorites.remove_item(fid, subject, q.text)
    flag = _sync_favorite_star(subject, index)
    return {"ok": True, "flag_star": flag, "folderIds": favorites.folders_of(subject, q.text)}


def handle_favorite_of(query):
    """这道题在哪些收藏夹里"""
    subject = query.get("subject", [""])[0]
    try:
        index = int(query.get("index", ["-1"])[0])
    except ValueError:
        raise ValueError("无效的题目序号")
    questions = load_questions(subject)
    if index < 0 or index >= len(questions):
        raise ValueError("题目序号超出范围")
    q = questions[index]
    return {"folderIds": favorites.folders_of(subject, q.text)}


def _bookkeeping(subject: str, q, correct: bool, user_answer, mode: str, exam: bool, owner: str):
    """判分后统一记账：错题本维护 + 平时正确率记录（与终端版一致）"""
    is_wrong_mode = str(mode).endswith("wrong")
    if correct:
        if is_wrong_mode:
            remove_wrong_record(subject, q.text)
    else:
        if is_wrong_mode:
            update_wrong_record_timestamp(subject, q.text)
        else:
            add_wrong_record(subject, q, _fmt_user_answer(user_answer))
    if not is_wrong_mode and not exam:
        records.add_result(owner=owner, subject=subject,
                           type_label=_question_label(q), correct=correct)


def handle_answer(body):
    """
    判定一道题的作答结果（自动判分题型）。
    body: {subject, index, answer(str|list), mode, exam, owner}
    简答题（非自动判分）不在这里判：返回 {correct:null, auto:false, answer:参考答案}，
    由前端展示后调 /api/answer/self 完成记账。
    """
    subject = (body.get("subject") or "").strip()
    user_answer = body.get("answer")
    if user_answer is None:
        user_answer = ""
    mode = body.get("mode") or "all"
    try:
        index = int(body.get("index", -1))
    except (TypeError, ValueError):
        raise ValueError("无效的题目序号")

    questions = load_questions(subject)
    if index < 0 or index >= len(questions):
        raise ValueError("题目序号超出范围")
    q = questions[index]

    if not q.is_auto_graded():
        return {"correct": None, "auto": False, "answer": q.answer_text(),
                "label": _question_label(q), "type": q.get_type_name()}

    score = q.score_answer(user_answer)
    correct = score >= 1.0 - 1e-9
    owner = body.get("owner") or records.DEFAULT_OWNER
    _bookkeeping(subject, q, correct, user_answer, mode, bool(body.get("exam")), owner)
    return {"correct": correct, "score": round(float(score), 4),
            "partial": (not correct) and score > 0,
            "answer": q.answer_text(),
            "label": _question_label(q), "type": q.get_type_name()}


def handle_answer_self(body):
    """
    简答题自评记账：body: {subject, index, selfCorrect:bool, answer, mode, exam, owner}
    与自动判分走同一套错题本/正确率记录逻辑。
    """
    subject = (body.get("subject") or "").strip()
    correct = bool(body.get("selfCorrect"))
    try:
        index = int(body.get("index", -1))
    except (TypeError, ValueError):
        raise ValueError("无效的题目序号")
    questions = load_questions(subject)
    if index < 0 or index >= len(questions):
        raise ValueError("题目序号超出范围")
    q = questions[index]
    owner = body.get("owner") or records.DEFAULT_OWNER
    _bookkeeping(subject, q, correct, body.get("answer") or "",
                 body.get("mode") or "all", bool(body.get("exam")), owner)
    return {"ok": True, "correct": correct, "label": _question_label(q)}


def handle_pictures_list(query=None):
    """
    GET /api/pictures[?dir=科目] —— 图片库。
    dir 为空列出 pictures/ 全部（含子目录，name 为相对路径如 数据结构/3.png）；
    指定 dir 时只列该子目录。
    """
    want = ((query or {}).get("dir") or [""])[0].strip()
    if not os.path.isdir(PICTURES_DIR):
        return {"ok": True, "total": 0, "items": []}
    items = []
    base_len = len(PICTURES_DIR)
    for dirpath, _dirnames, filenames in os.walk(PICTURES_DIR):
        rel_dir = dirpath[base_len:].lstrip(os.sep).replace(os.sep, "/")
        if want and rel_dir != want:
            continue
        for name in sorted(filenames):
            if name.startswith("."):
                continue
            if os.path.splitext(name)[1].lower() not in _IMG_EXT:
                continue
            rel = f"{rel_dir}/{name}" if rel_dir else name
            items.append({"name": rel, "size": os.path.getsize(os.path.join(dirpath, name))})
    return {"ok": True, "total": len(items), "items": items}


_MAX_IMAGE_BYTES = 8 * 1024 * 1024
_MAX_IMPORT_BYTES = 20 * 1024 * 1024
_MAX_IMPORT_DRAFTS = 2000
_MAX_ZIP_BYTES = 300 * 1024 * 1024      # zip 上传上限（本地服务，宽一些）
_MAX_ZIP_FILES = 200                     # 一个 zip 里最多处理多少个文件
_MAX_ZIP_ENTRY_BYTES = 40 * 1024 * 1024  # 单个条目上限
_ZIP_TIME_BUDGET = 240                   # 单次 zip 导入的总时间预算（秒）
_IMG_NAME_RE = re.compile(
    r"^[\w\u4e00-\u9fff][\w\u4e00-\u9fff .\-]*\.(?:png|jpe?g|gif|bmp|webp|svg)$", re.IGNORECASE)
_DIR_NAME_RE = re.compile(r"^[\w\u4e00-\u9fff .\-]{0,40}$")


def handle_pictures_upload_raw(name, raw: bytes, dir_name: str = ""):
    """POST /api/pictures/upload?name=xxx[&dir=科目] —— 保存上传的图片字节。
    dir 为空存到 pictures/ 根目录；指定（如科目或 _shared）存到 pictures/<dir>/。
    返回的 name 为带目录前缀的相对路径，直接可用作题干文本中的 token。
    """
    name = (name or "").strip()
    dir_name = (dir_name or "").strip()
    if not name or "/" in name or "\\" in name or name.startswith("."):
        raise ValueError("非法文件名")
    if dir_name and (not _DIR_NAME_RE.match(dir_name) or ".." in dir_name
                     or "/" in dir_name or "\\" in dir_name or dir_name.startswith(".")):
        raise ValueError("非法目录名")
    if not _IMG_NAME_RE.match(name):
        raise ValueError("仅支持 png/jpg/gif/bmp/webp/svg，且文件名不能含路径分隔符")
    if not raw:
        raise ValueError("上传内容为空")
    if len(raw) > _MAX_IMAGE_BYTES:
        raise ValueError("图片超过 8MB 大小限制")
    target_dir = os.path.join(PICTURES_DIR, dir_name) if dir_name else PICTURES_DIR
    os.makedirs(target_dir, exist_ok=True)
    path = os.path.join(target_dir, name)
    overwritten = os.path.exists(path)
    tmp = path + ".upload_tmp"
    with open(tmp, "wb") as f:
        f.write(raw)
    os.replace(tmp, path)
    rel = f"{dir_name}/{name}" if dir_name else name
    return {"ok": True, "name": rel, "size": len(raw), "overwritten": overwritten}



def handle_sessions_list():
    """GET /api/sessions —— 已保存的进度列表（不带题目快照）"""
    import saved_sessions
    return {"ok": True, "items": [saved_sessions.summary(it) for it in saved_sessions.load_all()]}


def handle_session_save(body):
    """POST /api/sessions —— {name?, progress?, id?}

    不传 progress 就存当前进度；传了 id 且这条进度存在时就地覆盖（同一个会话
    反复退出只保留一条记录），名字不给就沿用原来的。
    """
    import saved_sessions
    progress = body.get("progress")
    if not isinstance(progress, dict):
        progress = load_brush_progress()
    if not progress:
        raise ValueError("当前没有进行中的刷题，无法保存")
    item = saved_sessions.add(progress, body.get("name") or "", body.get("id") or "")
    return {"ok": True, "item": item}


def handle_session_get(sid):
    """GET /api/sessions/<id> —— 完整快照"""
    import saved_sessions
    it = saved_sessions.get(sid)
    if not it:
        raise ValueError("找不到这份已保存的进度")
    return {"ok": True, "item": it}


def handle_session_delete(sid):
    """DELETE /api/sessions/<id>"""
    import saved_sessions
    if not saved_sessions.remove(sid):
        raise ValueError("找不到这份已保存的进度")
    return {"ok": True}


def handle_session_restore(sid):
    """POST /api/sessions/<id>/restore —— 把它变成当前进度（之后走正常续做流程）"""
    import saved_sessions
    it = saved_sessions.get(sid)
    if not it:
        raise ValueError("找不到这份已保存的进度")
    prog = it.get("progress") or {}
    if not (prog.get("remaining") or []):
        raise ValueError("这份进度没有剩余题目了")
    save_brush_progress(prog)
    return {"ok": True, "progress": prog, "name": it.get("name")}


def handle_progress_get():
    """读取刷题进度（含 remaining 列表，用于「继续答题」）"""
    p = load_brush_progress()
    if not p:
        return {"exists": False, "progress": None}
    return {"exists": True, "progress": p}


def handle_progress_save(body):
    """保存刷题进度 body: {subject,mode,type_label,done,remaining,total}"""
    subject = (body.get("subject") or "").strip()
    mode = body.get("mode") or "all"
    remaining = body.get("remaining") or []
    if not isinstance(remaining, list):
        raise ValueError("remaining 必须是列表")
    # done：已作答题目 + 作答记录，用于刷新/续做后回看
    done = body.get("done") or []
    if not isinstance(done, list):
        raise ValueError("done 必须是列表")
    total = body.get("total", 0)
    progress = {
        "subject": subject,
        "mode": mode,
        "type_label": body.get("type_label"),
        "done": done,
        "remaining": remaining,
        "total": total,
    }
    save_brush_progress(progress)
    return {"ok": True}


def handle_progress_clear():
    clear_brush_progress()
    return {"ok": True}


def _norm_question_text(s: str) -> str:
    """比对用的归一化：空位标记统一、去空白。用于旧进度/旧快照在题干被整理后仍能找回"""
    t = str(s or "")
    t = re.sub(r"[（(]\s*[)）]|【\s*\d+\s*】|_{2,}", " ", t)
    return re.sub(r"\s+", "", t)


def handle_resolve(body):
    """把 [{subject,text},...] 解析为题库中的序号，供「继续答题」使用

    先按题干精确匹配；匹配不到再按归一化文本匹配——这样题库里把 ____ 改成【1】
    这类整理不会让之前的进度失效。
    """
    bank_cache = {}
    norm_cache = {}
    results = []
    for item in body.get("remaining") or []:
        subject = item.get("subject", "")
        text = item.get("text", "")
        if subject not in bank_cache:
            bank_cache[subject] = load_questions(subject)
            idx = {}
            for i, q in enumerate(bank_cache[subject]):
                idx.setdefault(_norm_question_text(q.text), i)
            norm_cache[subject] = idx
        qs = bank_cache[subject]
        found_q = next((q for q in qs if q.text == text), None)
        if found_q is None:
            hit = norm_cache[subject].get(_norm_question_text(text))
            if hit is not None:
                found_q = qs[hit]
        if found_q is not None:
            real_index = qs.index(found_q)
            results.append({
                "subject": subject,
                "text": text,
                "index": real_index,
                "found": True,
                "question": _q_to_item(found_q, subject, real_index),
            })
        else:
            results.append({"subject": subject, "text": text, "index": -1, "found": False, "question": None})
    return {"items": results}


def handle_report_generate(body):
    """根据前端提供的本次会话统计数据生成刷题报告 txt（格式与终端版一致）

    总耗时优先用前端传来的 elapsed_seconds（每次刷题累加的净时长）；
    没有传才退回「结束时间 - 开始时间」的老算法。
    """
    start_time = (body.get("start_time") or "").strip()
    end_time = (body.get("end_time") or "").strip() or datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    subjects = body.get("subjects") or []

    os.makedirs(REPORTS_DIR, exist_ok=True)
    now = datetime.datetime.now()
    filename = f"刷题报告_{now.strftime('%Y%m%d_%H%M%S')}.txt"
    path = os.path.join(REPORTS_DIR, filename)

    lines = ["=== 刷题统计报告 ==="]
    lines.append(f"开始时间：{start_time}")
    lines.append(f"结束时间：{end_time}")

    elapsed = body.get("elapsed_seconds")
    if isinstance(elapsed, (int, float)) and elapsed >= 0:
        total_sec = int(elapsed)
        lines.append(f"总耗时：{total_sec // 3600}小时{(total_sec % 3600) // 60}分钟")
    elif start_time:
        try:
            start_dt = datetime.datetime.strptime(start_time, "%Y-%m-%d %H:%M:%S")
            end_dt = datetime.datetime.strptime(end_time, "%Y-%m-%d %H:%M:%S")
            delta = end_dt - start_dt
            hours = delta.seconds // 3600 + delta.days * 24
            minutes = (delta.seconds % 3600) // 60
            lines.append(f"总耗时：{hours}小时{minutes}分钟")
        except ValueError:
            lines.append("总耗时：未知")

    lines.append("")
    grand_total = sum(s.get("total", 0) for s in subjects)
    grand_correct = sum(s.get("correct", 0) for s in subjects)
    grand_wrong = sum(s.get("wrong", 0) for s in subjects)

    for s in sorted(subjects, key=lambda x: x.get("name", "")):
        lines.append(f"【{s.get('name','')}】")
        lines.append(f"刷题总数：{s.get('total', 0)}")
        lines.append(f"正确数：{s.get('correct', 0)}")
        lines.append(f"错误数：{s.get('wrong', 0)}")
        lines.append("")

    lines.append("【总计】")
    lines.append(f"刷题总数：{grand_total}")
    lines.append(f"正确数：{grand_correct}")
    lines.append(f"错误数：{grand_wrong}")
    if grand_total > 0:
        lines.append(f"正确率：{grand_correct / grand_total * 100:.1f}%")
    else:
        lines.append("正确率：0.0%")

    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    return {"ok": True, "path": filename}


def handle_report_delete(query):
    """删除报告：DELETE /api/reports?name=<文件名>（永久删除）"""
    name = query.get("name", [""])[0]
    if not name:
        raise ValueError("缺少报告文件名")
    if "/" in name or "\\" in name or ".." in name or not name.lower().endswith(".txt"):
        raise ValueError("非法文件名")
    p = os.path.join(REPORTS_DIR, name)
    if not os.path.isfile(p):
        raise ValueError(f"报告不存在: {name}")
    os.remove(p)
    return {"ok": True, "removed": name}


# ---------------------------------------------------------------- 批量导入（judge）接口 ----------------------------------------------------------------

def _judges():
    """惰性加载 convert_tools 的 judge 注册表"""
    import judges as _ct_judges
    return _ct_judges


def handle_import_judges_list():
    """动态扫描 convert_tools/ 下的 judge，返回数量与清单（文件名即名字）"""
    js = _judges().list_judges()
    return {
        "ok": True,
        "total": len(js),
        "judges": [{"id": j["id"], "name": j["name"], "desc": j["desc"]} for j in js],
    }


def _as_binary(result):
    """exporter 返回 (bytes, 文件名, content_type)；_send_binary 要 (bytes, ctype, 文件名)"""
    data, filename, ctype = result
    return data, ctype, filename


def _export_fmt(query, default="html"):
    fmt = (query.get("format", [default])[0] or default).lower()
    if fmt not in ("html", "md"):
        raise ValueError("导出格式只支持 html / md")
    return fmt


def _export_answers(query, default=True):
    v = (query.get("answers", ["1"] if default else ["0"])[0] or "").lower()
    return v not in ("0", "false", "no", "")


def handle_export_bank(query):
    """GET /api/export/bank?subject=&format=html|md&answers=1 → 文件下载"""
    subject = (query.get("subject", [""])[0] or "").strip()
    if not subject:
        raise ValueError("缺少科目")
    questions = load_questions(subject)
    if not questions:
        raise ValueError(f"「{subject}」还没有题目")
    return exporter.export_bank(subject, questions, _export_fmt(query), _export_answers(query))


def handle_export_wrong(query):
    """GET /api/export/wrong?subject=&format=&answers= → 错题本下载。

    错题本里可能残留已删除的题，解析不到就跳过，并在文件名/内容里如实反映条数。
    """
    subject = (query.get("subject", [""])[0] or "").strip()
    records = load_wrong_records()
    if subject and subject not in ("全部", "全部科目", "所有科目"):
        records = [r for r in records if r.subject == subject]
    cache, qs = {}, []
    for r in sorted(records, key=lambda x: x.timestamp or "", reverse=True):
        if r.subject not in cache:
            cache[r.subject] = load_questions(r.subject)
        q = next((x for x in cache[r.subject] if x.text == r.question_text), None)
        if q is not None:
            qs.append(q)
    if not qs:
        raise ValueError("错题本是空的（或题目都已删除）")
    title = "错题本" if not subject else f"{subject} · 错题本"
    return exporter.export_wrong(qs, _export_fmt(query), _export_answers(query), title)


def handle_export_paper(query):
    """GET /api/export/paper?subject=&indexes=1,2,3&format=&answers= → 试卷下载"""
    subject = (query.get("subject", [""])[0] or "").strip()
    if not subject:
        raise ValueError("缺少科目")
    raw = (query.get("indexes", [""])[0] or "").strip()
    if not raw:
        raise ValueError("缺少题目序号")
    bank = load_questions(subject)
    idxs = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        try:
            i = int(part)
        except ValueError:
            continue
        if 0 <= i < len(bank):
            idxs.append(i)
    if not idxs:
        raise ValueError("题目序号都无效")
    qs = [bank[i] for i in idxs]
    note = (query.get("note", [""])[0] or "").strip()
    return exporter.export_paper(subject, qs, _export_fmt(query),
                                 _export_answers(query, default=False), note=note)


def handle_ai_config_get():
    """GET /api/ai/config —— 返回是否已配置（密钥只回显掩码）"""
    import ai_parse
    cfg = ai_parse.load_config()
    return {"ok": True, "configured": bool(cfg["apiKey"]), "model": cfg["model"],
            "baseUrl": cfg["baseUrl"], "key": ai_parse.masked_key(cfg["apiKey"]),
            "source": cfg["source"]}


def handle_ai_config_save(body):
    """POST /api/ai/config —— 保存密钥到 data/ai.json（不进版本库）

    apiKey 传空字符串表示清除已保存的密钥。
    """
    import ai_parse
    key = (body.get("apiKey") or "").strip()
    if not key:
        ai_parse.clear_config()
        return handle_ai_config_get()
    ai_parse.save_config(key, body.get("baseUrl") or "", body.get("model") or "")
    return handle_ai_config_get()


def handle_ai_test():
    """GET /api/ai/test —— 发一句最小请求，验证密钥/余额/网络"""
    import ai_parse
    try:
        return ai_parse.test_key()
    except ai_parse.AIError as e:
        raise ValueError(str(e))


def handle_ai_parse(body):
    """POST /api/ai/parse —— {subject, text, fillMissing, engine} → 题目草稿（不入库）

    engine: "ai"（默认，失败自动回退规则）/ "rule"（只用规则解析）
    """
    import ai_parse
    from file_import import parse_text as rule_parse

    subject = (body.get("subject") or "").strip()
    text = body.get("text") or ""
    fill_missing = bool(body.get("fillMissing"))
    engine_req = (body.get("engine") or "ai").lower()
    if not text.strip():
        raise ValueError("请粘贴要解析的原始文本")

    warnings, engine, usage, model = [], "ai", {}, ""
    if engine_req == "rule":
        drafts = rule_parse(text)
        engine = "rule"
    else:
        if not ai_parse.load_config().get("apiKey"):
            raise ValueError("还没有配置 API Key —— 请先在「导入题目」里填入你自己的 DeepSeek 密钥，"
                             "或把解析方式改成「规则解析」")
        try:
            res = ai_parse.parse_text_ai(text, subject, fill_missing=fill_missing)
            drafts = res["drafts"]
            warnings = res["warnings"]
            usage = res.get("usage") or {}
            model = res.get("model") or ""
        except ai_parse.AIError as e:
            drafts = rule_parse(text)
            warnings = [f"AI 调用失败（{e}），已回退到规则解析"]
            engine = "rule"

    if not drafts:
        msg = "没有解析出题目"
        if warnings:
            msg += "：" + "；".join(warnings[:2])
        raise ValueError(msg)

    by_type = {}
    for d in drafts:
        by_type[d["type"]] = by_type.get(d["type"], 0) + 1
    return {"ok": True, "engine": engine, "count": len(drafts), "drafts": drafts,
            "warnings": warnings, "stats": {"total": len(drafts), "byType": by_type},
            "usage": usage, "model": model, "subject": subject}


def handle_import_file_raw(name: str, raw: bytes, subject: str, engine: str = "ai",
                           fill_missing: bool = False):
    """POST /api/import/file?name=文件.docx&subject=科目&engine=ai|rule&fill=1

    解析成题目草稿（不入库）；前端勾选后再调 /api/import/file/apply。
    文档内嵌图片会立刻存到 pictures/<科目>/ 并把草稿里的引用改成实际文件名。
    engine=ai 时把提取出的文本交给 DeepSeek，失败自动回退规则解析；
    fill=1 时允许 AI 补出原文缺失的答案（草稿会带 aiFilled 标记）。
    """
    import ai_parse
    import file_import

    subject = (subject or "").strip()
    if not subject:
        raise ValueError("请先选择要导入的科目")
    if not raw:
        raise ValueError("文件内容为空")
    if len(raw) > _MAX_IMPORT_BYTES:
        raise ValueError(f"文件超过 {_MAX_IMPORT_BYTES // 1024 // 1024}MB 限制")

    engine = (engine or "ai").lower()
    warnings, usage, model, used = [], {}, "", "rule"
    extracted = file_import.extract(name or "", raw, subject)
    warnings.extend(extracted.get("warnings") or [])
    images = extracted.get("images") or []

    if engine == "rule":
        drafts = file_import.parse_file(name or "", raw, subject)["drafts"]
    else:
        if not ai_parse.load_config().get("apiKey"):
            raise ValueError("还没有配置 API Key —— 请先填入你自己的 DeepSeek 密钥，"
                             "或把解析方式改成「规则解析」")
        try:
            res = ai_parse.parse_text_ai(extracted["text"], subject, fill_missing=fill_missing)
            drafts = res["drafts"]
            warnings.extend(res["warnings"])
            usage = res.get("usage") or {}
            model = res.get("model") or ""
            used = "ai"
        except ai_parse.AIError as e:
            drafts = file_import.parse_file(name or "", raw, subject)["drafts"]
            warnings.append(f"AI 调用失败（{e}），已回退到规则解析")

    saved_images = []
    if images:
        saved_images = _save_import_images(subject, images, drafts)

    drafts = drafts[:_MAX_IMPORT_DRAFTS]
    by_type = {}
    for d in drafts:
        by_type[d["type"]] = by_type.get(d["type"], 0) + 1
    return {"ok": True, "count": len(drafts), "drafts": drafts,
            "stats": {"total": len(drafts), "byType": by_type},
            "warnings": warnings, "images": saved_images, "subject": subject,
            "engine": used, "usage": usage, "model": model}


def _save_import_images(subject, images, drafts):
    """把文档内嵌图片存到 pictures/<科目>/，并改写草稿里的图片引用；返回已存路径列表"""
    target_dir = os.path.join(PICTURES_DIR, subject)
    os.makedirs(target_dir, exist_ok=True)
    mapping, saved = {}, []
    stamp = time.strftime("%Y%m%d%H%M%S")
    for k, img in enumerate(images, 1):
        ext = os.path.splitext(img["name"])[1].lower()
        if ext not in (".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp"):
            ext = ".png"
        new_name = f"imp_{stamp}_{k}_{os.getpid() % 1000}{ext}"
        with open(os.path.join(target_dir, new_name), "wb") as fh:
            fh.write(img["bytes"])
        mapping[img["name"]] = new_name
        saved.append(f"{subject}/{new_name}")
    for d in drafts:
        t = d.get("text") or ""
        for old, new in mapping.items():
            t = t.replace(f"[{subject}/{old}]", f"[{subject}/{new}]")
        d["text"] = t
    return saved


def handle_import_zip_raw(name: str, raw: bytes, subject: str, engine: str = "ai",
                          fill_missing: bool = False):
    """POST /api/import/zip —— 直接上传 zip，服务端解包后逐个解析。

    只处理支持的类型（.docx/.doc/.xlsx/.csv/.tsv/.md/.txt），嵌套 zip 会递归（最多 2 层）；
    图片、PDF 等直接跳过。有总时限，超时会把剩下的文件列出来而不是卡死。
    """
    import ai_parse
    import file_import

    subject = (subject or "").strip()
    if not subject:
        raise ValueError("请先选择要导入的科目")
    if not raw:
        raise ValueError("文件内容为空")
    if len(raw) > _MAX_ZIP_BYTES:
        raise ValueError(f"压缩包超过 {_MAX_ZIP_BYTES // 1024 // 1024}MB 限制")
    if not zipfile.is_zipfile(io.BytesIO(raw)):
        raise ValueError("这个文件不是 zip 压缩包")

    entries = list(_iter_zip_entries(raw, max_files=_MAX_ZIP_FILES))
    if not entries:
        raise ValueError(f"压缩包里没有可导入的文件（支持 {', '.join(file_import.SUPPORTED_EXT)}）")

    use_ai = (engine or "ai").lower() != "rule"
    if use_ai and not ai_parse.load_config().get("apiKey"):
        raise ValueError("还没有配置 API Key —— 请先填入你自己的 DeepSeek 密钥，"
                         "或把解析方式改成「规则解析」")

    deadline = time.time() + _ZIP_TIME_BUDGET
    drafts, files, warnings, usage = [], [], [], {"prompt_tokens": 0, "completion_tokens": 0}
    images_all = []
    skipped = []
    for entry_name, data in entries:
        if time.time() > deadline:
            skipped.append(entry_name)
            continue
        item = {"name": entry_name, "count": 0, "engine": "rule", "error": ""}
        try:
            if use_ai:
                ex = file_import.extract(entry_name, data, subject)
                res = ai_parse.parse_text_ai(ex["text"], subject, fill_missing=fill_missing)
                got = res["drafts"]
                for k in usage:
                    usage[k] += int((res.get("usage") or {}).get(k) or 0)
                item["engine"] = "ai"
                item["warnings"] = res["warnings"]
                images_all.extend(ex.get("images") or [])
            else:
                res = file_import.parse_file(entry_name, data, subject)
                got = res["drafts"]
                item["warnings"] = res["warnings"]
                images_all.extend(res.get("images") or [])
        except Exception as e:  # noqa: BLE001
            item["error"] = str(e)[:200]
            files.append(item)
            continue
        for d in got:
            d["source"] = f"{entry_name}"
        drafts.extend(got)
        item["count"] = len(got)
        files.append(item)

    if images_all:
        _save_import_images(subject, images_all, drafts)

    # 同一个包里有重复文件（内容一模一样、只改了名字）时，先按题干去重，避免预览刷屏；
    # 真正入库时 /api/import/file/apply 还会与题库再比对一次。
    seen, uniq, dup = set(), [], 0
    for d in drafts:
        key = re.sub(r"\s+", "", d.get("text") or "")[:120]
        if key in seen:
            dup += 1
            continue
        seen.add(key)
        uniq.append(d)
    if dup:
        warnings.append(f"压缩包内有 {dup} 道重复题（题干相同），预览里已合并")
    drafts = uniq
    if len(drafts) > _MAX_IMPORT_DRAFTS:
        warnings.append(f"题目太多，只保留前 {_MAX_IMPORT_DRAFTS} 道（共 {len(drafts)} 道），"
                        "可以分批导入")
    drafts = drafts[:_MAX_IMPORT_DRAFTS]
    by_type = {}
    for d in drafts:
        by_type[d["type"]] = by_type.get(d["type"], 0) + 1
    ok_files = [f for f in files if f["count"] > 0]
    if skipped:
        warnings.append(f"时间不够，跳过了 {len(skipped)} 个文件（可再传一次，或分开导入）："
                        + "、".join(skipped[:5]))
    if not drafts:
        errs = [f"{f['name']}：{f['error']}" for f in files if f["error"]]
        raise ValueError("压缩包里没解析出题目" + ("；" + "；".join(errs[:3]) if errs else ""))
    return {"ok": True, "count": len(drafts), "drafts": drafts, "files": files,
            "stats": {"total": len(drafts), "byType": by_type},
            "fileCount": len(ok_files), "skipped": skipped,
            "warnings": warnings, "subject": subject,
            "engine": "ai" if use_ai else "rule", "usage": usage}


def _iter_zip_entries(raw: bytes, max_files: int = 200, depth: int = 0):
    """遍历 zip 里的可导入文件（递归嵌套 zip，最多 2 层）"""
    import file_import

    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile:
        return
    count = 0
    for info in z.infolist():
        if count >= max_files:
            break
        if info.is_dir():
            continue
        base = os.path.basename(info.filename)
        if not base or base.startswith(".") or base.startswith("~$") or "__MACOSX" in info.filename:
            continue
        ext = os.path.splitext(base)[1].lower()
        if ext == ".zip" and depth < 2:
            try:
                inner = z.read(info)
            except Exception:  # noqa: BLE001
                continue
            for sub in _iter_zip_entries(inner, max_files - count, depth + 1):
                yield sub
                count += 1
            continue
        if ext not in file_import.SUPPORTED_EXT:
            continue
        if info.file_size > _MAX_ZIP_ENTRY_BYTES:
            continue
        try:
            data = z.read(info)
        except Exception:  # noqa: BLE001
            continue
        yield info.filename, data
        count += 1


def handle_import_file_apply(body):
    """body: {subject, drafts:[{type,text,options,answer}]} —— 把勾选的草稿写入题库"""
    subject = (body.get("subject") or "").strip()
    drafts = body.get("drafts") or []
    if not subject:
        raise ValueError("缺少科目")
    if not isinstance(drafts, list) or not drafts:
        raise ValueError("没有要导入的题目")

    bank = load_questions(subject)
    seen = {re.sub(r"\s+", "", q.text)[:120] for q in bank}
    inserted, skipped, errors = 0, 0, []
    for idx, d in enumerate(drafts):
        try:
            data = {"type": d.get("type") or "简答题", "text": d.get("text") or "",
                    "answer": d.get("answer"), "subject": subject}
            if d.get("options"):
                data["options"] = d["options"]
            if d.get("explain"):
                data["explain"] = d["explain"]
            q = Question.from_dict(data)
        except Exception as e:  # noqa: BLE001
            errors.append(f"第{idx + 1}条：{e}")
            continue
        key = re.sub(r"\s+", "", q.text)[:120]
        if key in seen:
            skipped += 1
            continue
        seen.add(key)
        bank.append(q)
        inserted += 1
    if inserted:
        save_questions(subject, bank)
    return {"ok": True, "inserted": inserted, "skipped": skipped,
            "errors": errors[:10], "total": len(drafts)}


def handle_import_preview(body):
    """转换并预览：{subject, judge, text} -> {ok, count, preview}"""
    subject = (body.get("subject") or "").strip()
    judge_id = (body.get("judge") or "").strip()
    text = body.get("text") or ""
    if not subject:
        raise ValueError("缺少科目")
    if not judge_id:
        raise ValueError("缺少转换规则（judge）")
    if not text.strip():
        raise ValueError("请粘贴待转换的原始文本")
    j = _judges().get_judge(judge_id)
    if j is None:
        raise ValueError(f"未知的转换规则: {judge_id}")
    questions = j["parse"](text)
    # 直通 judge（ECHO_RAW）：预览输出 = 原始输入文本；否则用 render 生成排版
    preview = text if j.get("echo_raw") else j["render"](questions)
    return {"ok": True, "count": len(questions), "preview": preview}


def handle_import_apply(body):
    """转换并直接入库：{subject, judge, text} -> {ok, inserted}"""
    subject = (body.get("subject") or "").strip()
    judge_id = (body.get("judge") or "").strip()
    text = body.get("text") or ""
    if not subject:
        raise ValueError("缺少科目")
    if not judge_id:
        raise ValueError("缺少转换规则（judge）")
    if not text.strip():
        raise ValueError("请粘贴待转换的原始文本")
    j = _judges().get_judge(judge_id)
    if j is None:
        raise ValueError(f"未知的转换规则: {judge_id}")
    questions = j["parse"](text)
    if not questions:
        raise ValueError("未识别到任何可导入的题目（请检查文本格式或更换转换规则）")
    bank = load_questions(subject)
    for q in questions:
        q.subject = subject
        bank.append(q)
    save_questions(subject, bank)
    return {"ok": True, "inserted": len(questions)}


def handle_duplicates(query):
    """科目内查重：?subject=&threshold=(50-100) -> {pairs:[{a,b,similarity}]}"""
    subject = query.get("subject", [""])[0]
    if not subject:
        raise ValueError("缺少科目")
    try:
        threshold = int(query.get("threshold", ["60"])[0])
    except ValueError:
        threshold = 60
    threshold = max(50, min(100, threshold))
    return _find_duplicates(subject, threshold=threshold)


# ---------------- 查重后台任务（带进度） ----------------

_dup_jobs = {}
_dup_lock = threading.Lock()
_dup_job_seq = [0]


def _dup_run(job_id, subject, threshold):
    try:
        def _cb(pct):
            with _dup_lock:
                job = _dup_jobs.get(job_id)
                if job:
                    job["percent"] = pct

        result = _find_duplicates(subject, threshold=threshold, progress_cb=_cb)
        with _dup_lock:
            job = _dup_jobs.get(job_id)
            if job:
                job["state"] = "done"
                job["percent"] = 100
                job["result"] = result
    except Exception as e:  # noqa: BLE001
        with _dup_lock:
            job = _dup_jobs.get(job_id)
            if job:
                job["state"] = "error"
                job["error"] = str(e)


def handle_duplicates_start(body):
    """启动后台查重：{subject, threshold} -> {jobId}"""
    subject = (body.get("subject") or "").strip()
    if not subject:
        raise ValueError("缺少科目")
    try:
        threshold = int(body.get("threshold", 60))
    except (TypeError, ValueError):
        threshold = 60
    threshold = max(50, min(100, threshold))

    _dup_job_seq[0] += 1
    job_id = _dup_job_seq[0]
    with _dup_lock:
        _dup_jobs[job_id] = {"state": "running", "percent": 0, "result": None, "error": None}
    threading.Thread(target=_dup_run, args=(job_id, subject, threshold), daemon=True).start()
    return {"ok": True, "jobId": job_id}


def handle_duplicates_progress(query):
    """查询进度：?job=<id> -> {state, percent, error}"""
    try:
        job_id = int(query.get("job", ["0"])[0])
    except ValueError:
        raise ValueError("无效的任务 id")
    with _dup_lock:
        job = _dup_jobs.get(job_id)
        if job is None:
            raise ValueError("查重任务不存在或已完成（结果已取走）")
        return {
            "ok": True,
            "state": job["state"],
            "percent": job.get("percent", 0),
            "error": job.get("error"),
        }


def handle_duplicates_result(query):
    """取回结果：?job=<id> -> {result}（成功后清理任务）"""
    try:
        job_id = int(query.get("job", ["0"])[0])
    except ValueError:
        raise ValueError("无效的任务 id")
    with _dup_lock:
        job = _dup_jobs.get(job_id)
        if job is None:
            raise ValueError("查重任务不存在")
        if job["state"] != "done":
            return {"ok": True, "state": job["state"], "percent": job.get("percent", 0), "error": job.get("error")}
        result = job["result"]
        del _dup_jobs[job_id]
    return {"ok": True, "state": "done", "result": result}



# ---------------------------------------------------------------- 回收站接口 ----------------------------------------------------------------

def _recycle_label(item):
    """由回收的题目 JSON 计算展示标签"""
    if item.get("type") == "选择题":
        return "多选题" if item.get("choice_type") == "multiple" else "单选题"
    return item.get("type") or "未知"


def _recycle_preview(text, max_len=60):
    import re
    t = re.sub(r"\s+", " ", text or "").strip()
    return t[:max_len] + ("..." if len(t) > max_len else "")


def handle_recycle_list(query):
    """回收站列表 ?subject=，最新在前"""
    subject = query.get("subject", [""])[0]
    records = recycle_bin.list_records(subject or None)
    items = []
    for r in records:
        item = r.get("item", {})
        items.append({
            "id": r.get("id"),
            "subject": r.get("subject", ""),
            "original_index": r.get("original_index", 0),
            "deleted_at": r.get("deleted_at", ""),
            "type": item.get("type", ""),
            "label": _recycle_label(item),
            "preview": _recycle_preview(item.get("text", "")),
            "text": item.get("text", ""),
            "answer": item.get("answer", ""),
            "options": item.get("options"),
            "choice_type": item.get("choice_type"),
        })
    return {"ok": True, "total": len(items), "items": items}


def handle_recycle_restore(body):
    """恢复：body {ids:[...]}"""
    ids = body.get("ids")
    if not isinstance(ids, list) or not ids:
        raise ValueError("请选择要恢复的题目")
    restored, missing = recycle_bin.restore(ids)
    return {"ok": True, "restored": restored, "missing": missing}


def handle_recycle_delete(query):
    """彻底删除：all=1 清空 / ids=1,2,3 / id=N"""
    if query.get("all", [""])[0] == "1":
        n = recycle_bin.purge_all()
        return {"ok": True, "purged": n}
    ids_param = query.get("ids", [""])[0] or query.get("id", [""])[0]
    if not ids_param:
        raise ValueError("缺少要删除的记录")
    try:
        ids = [int(x) for x in ids_param.replace("，", ",").split(",") if x.strip()]
    except ValueError:
        raise ValueError("无效的 id")
    n = recycle_bin.purge(ids)
    return {"ok": True, "purged": n}


def handle_records_owners():
    """已有属主列表（账号功能预留接口）"""
    return {"ok": True, "owners": records.list_owners()}


def handle_records_reset(body):
    """重置记录：body {owner?} 或 {all:true}"""
    if body.get("all"):
        n = records.clear_all()
        return {"ok": True, "cleared": n, "message": "全部记录已清空"}
    owner = (body.get("owner") or records.DEFAULT_OWNER)
    n = records.clear_owner(owner)
    return {"ok": True, "cleared": n, "message": f"已清空记录"}


# ---------------------------------------------------------------- HTTP Handler ----------------------------------------------------------------

def _exam_block(owner, subject, rec):
    """考试通过率 = 最近10次模拟考试平均×0.6 + 平时正确率×0.4（不足数据以0补）"""
    mock_avg = exams.avg_last10(owner, subject)
    exam_count = exams.recent_exam_count(owner, subject)
    acc = (rec or {}).get("accuracy")
    acc_val = acc if acc is not None else 0.0
    pass_rate = round(mock_avg * 0.6 + acc_val * 0.4, 1)
    return {"passRate": pass_rate, "mockAvg": round(mock_avg, 1), "examCount": exam_count}


def handle_exam_build(body):
    """加权组卷：按 exam_config 组成，未考过题 +5、错题本中 +4、基础 +1（未考过>错题略大）"""
    subject = (body.get("subject") or "").strip()
    owner = body.get("owner") or exams.DEFAULT_OWNER
    if not subject:
        raise ValueError("缺少科目")
    questions = load_questions(subject)
    if not questions:
        raise ValueError("该科目暂无题目，无法组卷")
    cfg = exam_config.composition_for(subject)
    wrong_texts = {r.question_text for r in load_wrong_records() if r.subject == subject}
    examined = exams.get_examined(owner, subject)

    from collections import defaultdict
    buckets = defaultdict(list)
    for q in questions:
        buckets[_question_label(q)].append(q)
    idx_of = {id(q): i for i, q in enumerate(questions)}

    chosen = []
    chosen_keys = []
    actual = {}
    for label, want in cfg.items():
        pool = list(buckets.get(label, []))
        if want <= 0 or not pool:
            actual[label] = 0
            continue
        weights = []
        for q in pool:
            key = exams.question_key(q)
            w = exam_config.WEIGHT_BASE
            if key not in examined:
                w += exam_config.WEIGHT_NEVER_EXAM
            if q.text in wrong_texts:
                w += exam_config.WEIGHT_IN_WRONG
            weights.append(w)
        picked = []
        take = min(want, len(pool))
        for _ in range(take):
            total = sum(weights)
            r = _random.uniform(0, total)
            acc = 0.0
            pos = len(pool) - 1
            for k in range(len(pool)):
                acc += weights[k]
                if r <= acc:
                    pos = k
                    break
            picked.append(pool.pop(pos))
            weights.pop(pos)
        actual[label] = len(picked)
        for q in picked:
            chosen.append(q)
            chosen_keys.append(exams.question_key(q))

    if not chosen:
        raise ValueError("没有可抽的题目")
    _random.shuffle(chosen)
    exams.mark_examined(owner, subject, chosen_keys)
    items = [_q_to_item(q, subject, idx_of[id(q)]) for q in chosen]
    return {"ok": True, "subject": subject, "composition": actual, "items": items}


def handle_exam_save(body):
    """保存一次模拟考试成绩 {subject, score(0-100)}"""
    subject = (body.get("subject") or "").strip()
    owner = body.get("owner") or exams.DEFAULT_OWNER
    if not subject:
        raise ValueError("缺少科目")
    try:
        score = float(body.get("score", 0))
    except (TypeError, ValueError):
        raise ValueError("无效的成绩")
    score = max(0.0, min(100.0, score))
    scores = exams.save_score(owner, subject, score)
    return {"ok": True, "saved": True, "count": len(scores)}




# ---------------------------------------------------------------- 题库远程更新 ----------------------------------------------------------------

def handle_bank_info():
    """GET /api/bank/info —— 查看题库远程仓库配置（不联网）"""
    try:
        owner, repo, branch, sources, src = sync_bank._resolve_remote()
        return {"ok": True, "configured": True, "error": None,
                "remote": {"owner": owner, "repo": repo, "branch": branch,
                           "url": f"https://github.com/{owner}/{repo}", "source": src},
                "sources": sources}
    except sync_bank.SyncError as e:
        return {"ok": False, "configured": False, "error": str(e), "remote": None}


def handle_bank_check():
    """GET /api/bank/check —— 联网检查题库是否有更新"""
    return sync_bank.check_update()


def handle_bank_update():
    """POST /api/bank/update —— 下载并应用题库更新（自动备份）"""
    return sync_bank.apply_update()


def handle_app_info():
    """
    GET /api/app/info —— 运行环境信息（设置页展示）
    含：运行形态（桌面/Android 私有目录）、应用版本、可写数据目录、种子版本、远程题库配置。
    """
    info = paths.describe()
    seed = {}
    seed_file = os.path.join(paths.APP_DIR, "seed", "seed_version.json")
    try:
        with open(seed_file, "r", encoding="utf-8") as f:
            seed = json.load(f)
    except (OSError, ValueError):
        seed = {}

    remote = None
    try:
        owner, repo, branch, sources, src = sync_bank._resolve_remote()
        remote = {"owner": owner, "repo": repo, "branch": branch,
                  "url": f"https://github.com/{owner}/{repo}", "source": src, "sources": sources}
    except sync_bank.SyncError:
        remote = None

    return {
        "ok": True,
        "app_version": os.environ.get("SHUATI_APP_VERSION", ""),
        "platform": "android" if os.environ.get("SHUATI_HOME") else "desktop",
        "isolated_home": bool(os.environ.get("SHUATI_HOME")),
        "python": sys.version.split()[0],
        "paths": info,
        "seed": seed,
        "remote": remote,
    }




class ApiHandler(BaseHTTPRequestHandler):
    """静态文件 + JSON API 的统一入口"""

    server_version = "ShuatiWeb/1.0"

    # ---- 基础工具 ----

    def log_message(self, fmt, *args):  # 关掉默认冗长日志，改走自己的简洁日志
        pass

    def _log(self, method, path, code):
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        try:
            sys.stderr.write(f"[{ts}] {method} {path} -> {code}\n")
            sys.stderr.flush()
        except Exception:
            pass

    def _send_json(self, obj, code=200):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _send_error_json(self, code, message):
        self._send_json({"ok": False, "error": message}, code)

    def _send_binary(self, data, ctype, filename=None):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            import urllib.parse as _up
            self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{_up.quote(filename)}")
        self.end_headers()
        self.wfile.write(data)

    def _read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8")) or {}
        except (ValueError, UnicodeDecodeError):
            raise ValueError("请求体不是合法的 JSON")

    def _route_path(self):
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        query = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
        return path, query

    # ---- 业务路由 ----

    def _handle_api(self, method, path, query):
        try:
            if method == "GET":
                if path == "/api/archive/save":
                    r = archive_manager.create_archive()
                    self._send_json({"ok": True, **r})
                elif path == "/api/archive/download":
                    name = query.get("name", [""])[0]
                    if not archive_manager.safe_archive_name(name):
                        self._send_error_json(400, "非法存档文件名")
                        return
                    self._send_binary(archive_manager.read_archive_bytes(name),
                                      "application/zip", filename=name)
                elif path == "/api/overview":
                    self._send_json(handle_overview(query))
                elif path == "/api/records/owners":
                    self._send_json(handle_records_owners())
                elif path == "/api/bank/info":
                    self._send_json(handle_bank_info())
                elif path == "/api/bank/check":
                    self._send_json(handle_bank_check())
                elif path == "/api/app/info":
                    self._send_json(handle_app_info())
                elif path == "/api/ai/config":
                    self._send_json(handle_ai_config_get())
                elif path == "/api/ai/test":
                    self._send_json(handle_ai_test())
                elif path == "/api/export/bank":
                    self._send_binary(*_as_binary(handle_export_bank(query)))
                elif path == "/api/export/wrong":
                    self._send_binary(*_as_binary(handle_export_wrong(query)))
                elif path == "/api/export/paper":
                    self._send_binary(*_as_binary(handle_export_paper(query)))
                elif path == "/api/pictures":
                    self._send_json(handle_pictures_list(query))
                elif path == "/api/questions":
                    self._send_json(handle_questions(query))
                elif path == "/api/wrong":
                    self._send_json(handle_wrong_list(query))
                elif path == "/api/favorites":
                    self._send_json(handle_favorites_list())
                elif path == "/api/favorites/of":
                    self._send_json(handle_favorite_of(query))
                elif path.startswith("/api/favorites/"):
                    self._send_json(handle_favorite_detail(path[len("/api/favorites/"):]))
                elif path == "/api/duplicates":
                    self._send_json(handle_duplicates(query))
                elif path == "/api/duplicates/progress":
                    self._send_json(handle_duplicates_progress(query))
                elif path == "/api/duplicates/result":
                    self._send_json(handle_duplicates_result(query))
                elif path == "/api/recycle":
                    self._send_json(handle_recycle_list(query))
                elif path == "/api/progress":
                    self._send_json(handle_progress_get())
                elif path == "/api/sessions":
                    self._send_json(handle_sessions_list())
                elif path.startswith("/api/sessions/"):
                    self._send_json(handle_session_get(path[len("/api/sessions/"):]))
                elif path == "/api/reports":
                    self._send_json(self._list_reports())
                elif path.startswith("/api/reports/"):
                    name = path[len("/api/reports/"):]
                    self._send_json(self._read_report(name))
                elif path == "/api/import/judges":
                    self._send_json(handle_import_judges_list())
                else:
                    self._send_error_json(404, f"未找到接口: {path}")

            elif method == "POST":
                if path == "/api/archive/restore":
                    # 原始 zip 上传恢复（非 JSON）
                    length = int(self.headers.get("Content-Length") or 0)
                    if length <= 0 or length > archive_manager.MAX_ARCHIVE_BYTES:
                        raise ValueError("存档为空或超过大小限制")
                    raw = self.rfile.read(length)
                    backup_name = archive_manager.backup_now("restore_before")
                    res = archive_manager.restore_archive(raw)
                    self._send_json({"ok": True, "backup": backup_name, **res})
                    return
                if path == "/api/pictures/upload":
                    name = (query.get("name") or [""])[0]
                    dir_name = (query.get("dir") or [""])[0]
                    length = int(self.headers.get("Content-Length") or 0)
                    if length <= 0 or length > _MAX_IMAGE_BYTES:
                        raise ValueError("图片为空或超过 8MB 大小限制")
                    raw = self.rfile.read(length)
                    self._send_json(handle_pictures_upload_raw(name, raw, dir_name))
                    return
                if path == "/api/import/file":
                    name = (query.get("name") or [""])[0]
                    subject = (query.get("subject") or [""])[0]
                    engine = (query.get("engine") or ["ai"])[0]
                    fill = (query.get("fill") or ["0"])[0] in ("1", "true", "yes")
                    length = int(self.headers.get("Content-Length") or 0)
                    if length <= 0 or length > _MAX_IMPORT_BYTES:
                        raise ValueError(f"文件为空或超过 {_MAX_IMPORT_BYTES // 1024 // 1024}MB")
                    raw = self.rfile.read(length)
                    self._send_json(handle_import_file_raw(name, raw, subject, engine, fill))
                    return
                if path == "/api/import/zip":
                    subject = (query.get("subject") or [""])[0]
                    engine = (query.get("engine") or ["ai"])[0]
                    fill = (query.get("fill") or ["0"])[0] in ("1", "true", "yes")
                    length = int(self.headers.get("Content-Length") or 0)
                    if length <= 0 or length > _MAX_ZIP_BYTES:
                        raise ValueError(f"压缩包为空或超过 {_MAX_ZIP_BYTES // 1024 // 1024}MB")
                    raw = self.rfile.read(length)
                    self._send_json(handle_import_zip_raw(name="upload.zip", raw=raw,
                                                          subject=subject, engine=engine,
                                                          fill_missing=fill))
                    return
                body = self._read_body()
                if path == "/api/questions":
                    self._send_json(handle_add_question(body))
                elif path == "/api/favorites":
                    self._send_json(handle_favorite_create(body))
                elif path == "/api/favorites/rename":
                    self._send_json(handle_favorite_rename(body))
                elif path == "/api/favorites/assign":
                    self._send_json(handle_favorite_assign(body))
                elif path == "/api/subjects":
                    self._send_json(handle_add_subject(body))
                elif path == "/api/questions/flag":
                    self._send_json(handle_question_flag(body))
                elif path == "/api/questions/batch-delete":
                    self._send_json(handle_questions_batch_delete(body))
                elif path == "/api/answer":
                    self._send_json(handle_answer(body))
                elif path == "/api/answer/self":
                    self._send_json(handle_answer_self(body))
                elif path == "/api/progress":
                    self._send_json(handle_progress_save(body))
                elif path == "/api/sessions":
                    self._send_json(handle_session_save(body))
                elif path.startswith("/api/sessions/") and path.endswith("/restore"):
                    self._send_json(handle_session_restore(
                        path[len("/api/sessions/"):-len("/restore")]))
                elif path == "/api/resolve":
                    self._send_json(handle_resolve(body))
                elif path == "/api/reports":
                    self._send_json(handle_report_generate(body))
                elif path == "/api/import/preview":
                    self._send_json(handle_import_preview(body))
                elif path == "/api/import/apply":
                    self._send_json(handle_import_apply(body))
                elif path == "/api/import/file/apply":
                    self._send_json(handle_import_file_apply(body))
                elif path == "/api/ai/config":
                    self._send_json(handle_ai_config_save(body))
                elif path == "/api/ai/parse":
                    self._send_json(handle_ai_parse(body))
                elif path == "/api/recycle/restore":
                    self._send_json(handle_recycle_restore(body))
                elif path == "/api/records/reset":
                    self._send_json(handle_records_reset(body))
                elif path == "/api/bank/update":
                    self._send_json(handle_bank_update())
                elif path == "/api/exams/build":
                    self._send_json(handle_exam_build(body))
                elif path == "/api/exams/save":
                    self._send_json(handle_exam_save(body))
                elif path == "/api/duplicates/start":
                    self._send_json(handle_duplicates_start(body))
                else:
                    self._send_error_json(404, f"未找到接口: {path}")

            elif method == "PUT":
                body = self._read_body()
                if path == "/api/questions":
                    self._send_json(handle_update_question(body))
                else:
                    self._send_error_json(404, f"未找到接口: {path}")

            elif method == "DELETE":
                if path == "/api/questions":
                    self._send_json(handle_delete_question(query))
                elif path == "/api/recycle":
                    self._send_json(handle_recycle_delete(query))
                elif path == "/api/reports":
                    self._send_json(handle_report_delete(query))
                elif path == "/api/wrong":
                    self._send_json(handle_wrong_delete(query))
                elif path == "/api/favorites":
                    self._send_json(handle_favorite_delete(query))
                elif path == "/api/progress":
                    self._send_json(handle_progress_clear())
                elif path.startswith("/api/sessions/"):
                    self._send_json(handle_session_delete(path[len("/api/sessions/"):]))
                else:
                    self._send_error_json(404, f"未找到接口: {path}")
            else:
                self._send_error_json(405, f"不支持的方法: {method}")

        except ValueError as e:
            self._send_error_json(400, str(e))
        except Exception as e:  # 兜底，避免服务崩溃
            import traceback
            traceback.print_exc()
            self._send_error_json(500, f"服务器内部错误: {e}")

    # ---- 报告读取 ----

    def _list_reports(self):
        if not os.path.isdir(REPORTS_DIR):
            return {"total": 0, "items": []}
        names = []
        for n in os.listdir(REPORTS_DIR):
            p = os.path.join(REPORTS_DIR, n)
            if n.lower().endswith(".txt") and os.path.isfile(p):
                names.append({
                    "name": n,
                    "size": os.path.getsize(p),
                    "mtime": datetime.datetime.fromtimestamp(os.path.getmtime(p)).strftime("%Y-%m-%d %H:%M:%S"),
                })
        names.sort(key=lambda x: x["mtime"], reverse=True)
        return {"total": len(names), "items": names}

    def _read_report(self, name):
        if not name or "/" in name or "\\" in name or ".." in name:
            raise ValueError("非法文件名")
        p = os.path.join(REPORTS_DIR, name)
        if not os.path.isfile(p):
            raise ValueError(f"报告不存在: {name}")
        with open(p, "r", encoding="utf-8", errors="replace") as f:
            return {"name": name, "content": f.read()}

    # ---- 静态文件 ----

    def _serve_static(self, path):
        # /pictures/xxx 映射到项目 pictures 目录
        if path.startswith("/pictures/"):
            rel = path[len("/pictures/"):]
            base, name = PICTURES_DIR, rel
        else:
            # 其余全部映射到 webui 静态目录
            base, name = WEBUI_DIR, path.lstrip("/") or "index.html"

        full = os.path.normpath(os.path.join(base, name))
        if not full.startswith(os.path.normpath(base)):
            self._send_error_json(403, "非法路径")
            return

        if not os.path.isfile(full):
            self._send_error_json(404, "文件不存在")
            return

        ext = os.path.splitext(full)[1].lower()
        ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
        if ext == ".js":
            ctype = "application/javascript; charset=utf-8"
        elif ext in (".html", ".css"):
            ctype = f"text/{ext[1:]}; charset=utf-8"
        elif ext == ".webmanifest":
            ctype = "application/manifest+json; charset=utf-8"

        try:
            with open(full, "rb") as f:
                data = f.read()
        except OSError:
            self._send_error_json(500, "读取文件失败")
            return
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    # ---- 入口 ----

    def _dispatch(self, method):
        path, query = self._route_path()
        try:
            if path.startswith("/api/"):
                self._handle_api(method, path, query)
                self._log(method, path, "api")
            else:
                self._serve_static(path)
                self._log(method, path, "static")
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            import traceback
            traceback.print_exc()
            try:
                self._send_error_json(500, "服务器内部错误")
            except Exception:
                pass

    def do_GET(self):
        self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")

    def do_PUT(self):
        self._dispatch("PUT")

    def do_DELETE(self):
        self._dispatch("DELETE")


# ---------------------------------------------------------------- 启动 ----------------------------------------------------------------

def parse_port(argv):
    port = 8000
    no_browser = False
    host = "127.0.0.1"
    i = 0
    while i < len(argv):
        if argv[i] == "--port" and i + 1 < len(argv):
            try:
                port = int(argv[i + 1])
            except ValueError:
                port = 8000
            i += 2
        elif argv[i] == "--host" and i + 1 < len(argv):
            host = argv[i + 1]
            i += 2
        elif argv[i] == "--no-browser":
            no_browser = True
            i += 1
        else:
            i += 1
    return host, port, no_browser


def start_server(host="127.0.0.1", port=8000, open_browser=True):
    """启动网页版服务（阻塞运行）；返回 server 对象前先做路径检查"""
    if not os.path.isdir(WEBUI_DIR):
        raise FileNotFoundError(f"未找到前端静态目录: {WEBUI_DIR}")
    os.makedirs(DATA_DIR, exist_ok=True)
    os.makedirs(REPORTS_DIR, exist_ok=True)

    httpd = ThreadingHTTPServer((host, port), ApiHandler)
    url = f"http://{host}:{port}"

    print("=" * 58)
    print("  刷题软件 - 网页版已启动")
    print(f"  请在浏览器中打开: {url}")
    print("  按 Ctrl+C 停止服务")
    print("=" * 58)

    if open_browser:
        import webbrowser

        def _open():
            try:
                webbrowser.open(url)
            except Exception:
                pass

        threading.Timer(0.8, _open).start()

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  服务已停止。")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    host, port, no_browser = parse_port(sys.argv[1:])
    start_server(host=host, port=port, open_browser=not no_browser)
