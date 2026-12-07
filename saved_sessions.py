# -*- coding: utf-8 -*-
"""「保存的刷题进度」：把某一刻的进度存成命名快照，之后随时找回。

与 data/brush_progress.json 的区别：
- brush_progress.json 只有一条，自动保存、开始新刷题会被覆盖
- 这里的快照可以存多份，互不影响，直到手动删除

存储：data/saved_sessions.json（列表，最新的在前）
"""
import copy
import json
import os
import time
import uuid

from utils import paths

MAX_SESSIONS = 30          # 最多保留多少份，超了删最旧的
FILE_NAME = "saved_sessions.json"


def _path():
    return os.path.join(paths.DATA_DIR, FILE_NAME)


def _ensure_dir():
    os.makedirs(paths.DATA_DIR, exist_ok=True)


def load_all():
    """读取全部快照（最新在前）；文件损坏时返回空列表，不影响使用"""
    p = _path()
    if not os.path.isfile(p):
        return []
    try:
        with open(p, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    return data if isinstance(data, list) else []


def _write(items):
    _ensure_dir()
    p = _path()
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, p)


def summary(item):
    """列表里展示用：不带完整题目快照"""
    return {
        "id": item.get("id"),
        "name": item.get("name"),
        "saved_at": item.get("saved_at"),
        "subject": item.get("subject"),
        "mode": item.get("mode"),
        "typeLabel": item.get("typeLabel"),
        "total": item.get("total"),
        "doneCount": item.get("doneCount"),
        "remainingCount": item.get("remainingCount"),
    }


def default_name(progress: dict) -> str:
    """自动命名的格式：科目|题目类型，如「数据库原理|全部题目」「数据结构|选择题」"""
    subject = str(progress.get("subject") or "未命名")
    label = progress.get("type_label") or "全部题目"
    label = {"简答证明": "简答/证明", "简答题": "简答题"}.get(label, label)
    mode = str(progress.get("mode") or "")
    suffix = "（错题复习）" if mode.endswith("wrong") else ""
    return f"{subject}|{label}{suffix}"[:60]


def add(progress: dict, name: str = "", sid: str = ""):
    """把进度快照存一份，返回摘要

    传了 sid 且这份进度存在时，就地覆盖它（同一个会话反复退出只保留一条），
    名字不给就沿用原来的。
    """
    if not isinstance(progress, dict) or not (progress.get("remaining") or []):
        raise ValueError("没有可保存的进度（题目已全部答完）")
    items = load_all()
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    stamp = time.strftime("%Y%m%d_%H%M%S")
    subject = str(progress.get("subject") or "未命名")
    done_count = len(progress.get("done") or [])
    remaining = len(progress.get("remaining") or [])
    total = int(progress.get("total") or (done_count + remaining))
    name = (name or "").strip()
    if len(name) > 60:
        name = name[:60]

    # 覆盖已有的一条
    if sid:
        for it in items:
            if it.get("id") != sid:
                continue
            it["saved_at"] = now
            it["subject"] = subject
            it["mode"] = progress.get("mode") or "all"
            it["typeLabel"] = progress.get("type_label")
            it["total"] = total
            it["doneCount"] = done_count
            it["remainingCount"] = remaining
            it["progress"] = copy.deepcopy(progress)
            if name:
                it["name"] = name
            items.remove(it)
            items.insert(0, it)          # 最近更新的排最前
            _write(items)
            return summary(it)

    if not name:
        name = default_name(progress)
    item = {
        "id": f"{stamp}_{uuid.uuid4().hex[:6]}",
        "name": name,
        "saved_at": now,
        "subject": subject,
        "mode": progress.get("mode") or "all",
        "typeLabel": progress.get("type_label"),
        "total": total,
        "doneCount": done_count,
        "remainingCount": remaining,
        "progress": copy.deepcopy(progress),
    }
    items.insert(0, item)
    if len(items) > MAX_SESSIONS:
        items = items[:MAX_SESSIONS]
    _write(items)
    return summary(item)


def get(sid: str):
    for it in load_all():
        if it.get("id") == sid:
            return it
    return None


def remove(sid: str) -> bool:
    items = load_all()
    left = [it for it in items if it.get("id") != sid]
    if len(left) == len(items):
        return False
    _write(left)
    return True


def rename(sid: str, name: str) -> bool:
    items = load_all()
    for it in items:
        if it.get("id") == sid:
            it["name"] = (name or "").strip()[:60] or it.get("name")
            _write(items)
            return True
    return False
