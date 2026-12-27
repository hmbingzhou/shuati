# -*- coding: utf-8 -*-
"""收藏夹（可以新建多个，同一道题可同时属于多个收藏夹）。

存储：data/favorites.json
[
  {"id": "f_20261218_101500_ab12cd", "name": "数据库重点", "created_at": "2026-12-18 10:15:00",
   "items": [{"subject": "数据库原理", "text": "题干…", "added_at": "2026-12-18 10:15:00"}]}
]

题目用 subject + text 引用（与错题本、刷题进度一致），题目被删/改题干后对应条目
就成了「找不到」的状态，不影响其他数据。
"""
import json
import os
import time
import uuid

from utils import paths

FILE_NAME = "favorites.json"
MAX_FOLDERS = 50
MAX_ITEMS_PER_FOLDER = 5000
MAX_NAME_LEN = 30


def _path():
    return os.path.join(paths.DATA_DIR, FILE_NAME)


def _ensure_dir():
    os.makedirs(paths.DATA_DIR, exist_ok=True)


def load_all():
    """读取全部收藏夹（新→旧）。文件损坏返回空列表"""
    p = _path()
    if not os.path.isfile(p):
        return []
    try:
        with open(p, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    if isinstance(data, dict):
        data = data.get("folders") or []
    return data if isinstance(data, list) else []


def _write(folders):
    _ensure_dir()
    p = _path()
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(folders, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, p)


def summary(folder):
    return {
        "id": folder.get("id"),
        "name": folder.get("name"),
        "created_at": folder.get("created_at"),
        "count": len(folder.get("items") or []),
    }


def _clean_name(name):
    n = str(name or "").strip()
    if not n:
        raise ValueError("收藏夹名称不能为空")
    if len(n) > MAX_NAME_LEN:
        raise ValueError(f"收藏夹名称最多 {MAX_NAME_LEN} 个字")
    return n


def get(fid):
    for f in load_all():
        if f.get("id") == fid:
            return f
    return None


def create(name):
    """新建收藏夹，返回摘要"""
    n = _clean_name(name)
    folders = load_all()
    if any(str(f.get("name")) == n for f in folders):
        raise ValueError(f"已经有同名收藏夹「{n}」了")
    if len(folders) >= MAX_FOLDERS:
        raise ValueError(f"最多只能建 {MAX_FOLDERS} 个收藏夹")
    folder = {
        "id": f"f_{time.strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}",
        "name": n,
        "created_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "items": [],
    }
    folders.insert(0, folder)
    _write(folders)
    return summary(folder)


def rename(fid, name):
    n = _clean_name(name)
    folders = load_all()
    for f in folders:
        if f.get("id") == fid:
            if any(x.get("id") != fid and str(x.get("name")) == n for x in folders):
                raise ValueError(f"已经有同名收藏夹「{n}」了")
            f["name"] = n
            _write(folders)
            return summary(f)
    raise ValueError("收藏夹不存在")


def remove(fid):
    folders = load_all()
    left = [f for f in folders if f.get("id") != fid]
    if len(left) == len(folders):
        return False
    _write(left)
    return True


def add_item(fid, subject, text):
    """把一道题加入收藏夹；已存在返回 False"""
    folders = load_all()
    for f in folders:
        if f.get("id") != fid:
            continue
        items = f.setdefault("items", [])
        if any(it.get("subject") == subject and it.get("text") == text for it in items):
            return False
        if len(items) >= MAX_ITEMS_PER_FOLDER:
            raise ValueError("这个收藏夹已经满了")
        items.append({
            "subject": subject,
            "text": text,
            "added_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        })
        _write(folders)
        return True
    raise ValueError("收藏夹不存在")


def remove_item(fid, subject, text):
    folders = load_all()
    for f in folders:
        if f.get("id") != fid:
            continue
        items = f.get("items") or []
        left = [it for it in items if not (it.get("subject") == subject and it.get("text") == text)]
        if len(left) == len(items):
            return False
        f["items"] = left
        _write(folders)
        return True
    raise ValueError("收藏夹不存在")


def folders_of(subject, text):
    """这道题在哪些收藏夹里（返回 id 列表）"""
    out = []
    for f in load_all():
        for it in (f.get("items") or []):
            if it.get("subject") == subject and it.get("text") == text:
                out.append(f.get("id"))
                break
    return out


def items_of(fid):
    f = get(fid)
    return list((f or {}).get("items") or [])


def all_items():
    """所有收藏夹里的题目（去重，按 subject+text）"""
    seen = set()
    out = []
    for f in load_all():
        for it in (f.get("items") or []):
            key = (it.get("subject"), it.get("text"))
            if key in seen:
                continue
            seen.add(key)
            out.append(it)
    return out


def remove_question(subject, text):
    """题目被删除时，把它从所有收藏夹里清掉（返回清理了几条）"""
    folders = load_all()
    removed = 0
    for f in folders:
        items = f.get("items") or []
        left = [it for it in items if not (it.get("subject") == subject and it.get("text") == text)]
        if len(left) != len(items):
            removed += len(items) - len(left)
            f["items"] = left
    if removed:
        _write(folders)
    return removed


def rename_question(subject, old_text, new_text):
    """题目题干被修改后，把收藏夹里引用旧题干的条目同步成新题干（返回改动条数）。

    同一收藏夹里若已存在新题干的条目，则把旧条目丢掉（避免重复）。"""
    if not old_text or old_text == new_text:
        return 0
    folders = load_all()
    changed = 0
    for f in folders:
        items = f.get("items") or []
        has_new = any(it.get("subject") == subject and it.get("text") == new_text for it in items)
        out = []
        for it in items:
            if it.get("subject") == subject and it.get("text") == old_text:
                changed += 1
                if has_new:
                    continue          # 已有新题干条目：直接删掉旧条目
                it["text"] = new_text
                has_new = True
                out.append(it)
            else:
                out.append(it)
        f["items"] = out
    if changed:
        _write(folders)
    return changed
