# -*- coding: utf-8 -*-
"""把旧版 .doc（Word 97-2003 二进制）转成 .docx，纯标准库 + 系统已有组件。

转换后端按优先级尝试：
1. LibreOffice（soffice）—— 装了就用，最省事、无界面
2. Microsoft Word 的 COM 自动化 —— 装了 Office 就能用
3. WPS 的 COM 自动化 —— 装了 WPS 就能用
都不行时抛出 DocConvertError，提示用户手动另存为 .docx。

注意：COM 会真的启动 Word/WPS，必须设超时并清理进程，否则可能把服务卡死。
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time

IS_WINDOWS = os.name == "nt"

SOFFICE_CANDIDATES = (
    r"C:\Program Files\LibreOffice\program\soffice.exe",
    r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
    "/usr/bin/soffice",
    "/usr/local/bin/soffice",
    "/Applications/LibreOffice.app/Contents/MacOS/soffice",
)

# COM ProgID 顺序：Word 优先，其次 WPS
COM_IDS = ("Word.Application", "KWPS.Application", "WPS.Application")

_COM_SCRIPT = r"""
param([string]$Src, [string]$Dst, [string]$ProgId)
$ErrorActionPreference = "Stop"
$app = New-Object -ComObject $ProgId
try {
  try { $app.Visible = $false } catch {}
  try { $app.DisplayAlerts = 0 } catch {}
  try { $app.AutomationSecurity = 3 } catch {}
  $doc = $app.Documents.Open($Src, $false, $true)
  try { $doc.SaveAs2($Dst, 16) } finally { $doc.Close($false) }
} finally {
  try { $app.Quit() } catch {}
}
"""


class DocConvertError(RuntimeError):
    """.doc 转换失败"""


def find_soffice():
    """找一个可用的 LibreOffice 可执行文件"""
    env = os.environ.get("SHUATI_SOFFICE") or os.environ.get("SOFFICE_PATH")
    if env and os.path.isfile(env):
        return env
    for p in SOFFICE_CANDIDATES:
        if os.path.isfile(p):
            return p
    for name in ("soffice", "soffice.exe", "libreoffice"):
        found = shutil.which(name)
        if found:
            return found
    return None


def _kill_tree(proc):
    try:
        if IS_WINDOWS:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                           capture_output=True, timeout=15,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        else:
            proc.kill()
    except Exception:  # noqa: BLE001
        pass


def _run(cmd, timeout):
    """跑子进程，超时就杀进程树；返回 (returncode, stdout, stderr, timed_out)"""
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if IS_WINDOWS else 0
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            creationflags=flags)
    try:
        out, err = proc.communicate(timeout=timeout)
        return proc.returncode, out.decode("utf-8", "replace"), err.decode("utf-8", "replace"), False
    except subprocess.TimeoutExpired:
        _kill_tree(proc)
        try:
            proc.communicate(timeout=10)
        except Exception:  # noqa: BLE001
            pass
        return -1, "", "timeout", True


def convert_with_soffice(src: str, outdir: str, timeout: int = 120):
    """用 LibreOffice 转 docx，返回输出路径；失败返回 None"""
    soffice = find_soffice()
    if not soffice:
        return None
    profile = os.path.join(tempfile.gettempdir(), "shuati_lo_profile")
    cmd = [soffice, "--headless", "--norestore", "--nolockcheck",
           f"-env:UserInstallation=file:///{profile.replace(os.sep, '/')}",
           "--convert-to", "docx", "--outdir", outdir, src]
    rc, out, err, timed_out = _run(cmd, timeout)
    if timed_out or rc != 0:
        return None
    base = os.path.splitext(os.path.basename(src))[0] + ".docx"
    path = os.path.join(outdir, base)
    return path if os.path.isfile(path) else None


def convert_with_com(src: str, outdir: str, timeout: int = 90):
    """用 Word / WPS 的 COM 自动转 docx；成功返回路径"""
    if not IS_WINDOWS:
        return None
    dst = os.path.join(outdir, os.path.splitext(os.path.basename(src))[0] + ".docx")
    if os.path.isfile(dst):
        os.remove(dst)
    script = os.path.join(outdir, "_convert.ps1")
    with open(script, "w", encoding="utf-8-sig") as f:
        f.write(_COM_SCRIPT)
    last_err = ""
    try:
        for prog_id in COM_IDS:
            cmd = ["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                   "-File", script, "-Src", src, "-Dst", dst, "-ProgId", prog_id]
            rc, out, err, timed_out = _run(cmd, timeout)
            if timed_out:
                last_err = f"{prog_id} 超时"
                continue
            if os.path.isfile(dst) and os.path.getsize(dst) > 0:
                return dst
            last_err = err.strip()[:200] or f"{prog_id} 未生成文件"
    finally:
        try:
            os.remove(script)
        except OSError:
            pass
    if last_err:
        sys.stderr.write(f"[doc_convert] COM 转换失败：{last_err}\n")
    return None


def _workdir():
    """转换用的临时目录：优先用程序目录下的 .tmp_convert（权限最可靠），否则用系统临时目录"""
    try:
        from utils import paths
        base = paths.APP_DIR
    except Exception:  # noqa: BLE001
        base = os.path.dirname(os.path.abspath(__file__))
    d = os.path.join(base, ".tmp_convert")
    try:
        os.makedirs(d, exist_ok=True)
        probe = os.path.join(d, ".w")
        with open(probe, "w") as f:
            f.write("1")
        os.remove(probe)
        return d
    except OSError:
        d = os.path.join(tempfile.gettempdir(), "shuati_convert")
        os.makedirs(d, exist_ok=True)
        return d


def to_docx(src: str, timeout: int = 120):
    """把 .doc 转成 .docx，返回 (docx 路径, 使用的后端)；失败抛 DocConvertError。"""
    if not os.path.isfile(src):
        raise DocConvertError(f"文件不存在：{src}")
    outdir = _workdir()
    path = convert_with_soffice(src, outdir, timeout)
    if path:
        return path, "LibreOffice"
    path = convert_with_com(src, outdir, min(timeout, 90))
    if path:
        return path, "Word/WPS"
    raise DocConvertError(
        "这台电脑没有可用的 .doc 转换工具。请任选一种办法：\n"
        "  1) 安装 LibreOffice（免费），或\n"
        "  2) 用 Word/WPS 打开后「另存为 .docx」，再导入 .docx；\n"
        "  3) 批量转换：WPS 里可以选中多个文件右键「另存为」。")


def available_backend():
    """返回当前可用的转换后端名，没有则返回空字符串（供界面提示）"""
    if find_soffice():
        return "LibreOffice"
    if IS_WINDOWS:
        return "Word/WPS"
    return ""


def _valid_docx(data: bytes) -> bool:
    """转换结果是不是一个正常的 docx（必须有 word/document.xml）"""
    try:
        import io as _io
        import zipfile as _zip
        with _zip.ZipFile(_io.BytesIO(data)) as z:
            return "word/document.xml" in z.namelist()
    except Exception:  # noqa: BLE001
        return False


def doc_to_docx_bytes(raw: bytes, filename: str = "upload.doc", timeout: int = 120):
    """把 .doc 的字节转成 .docx 字节；返回 (bytes, 后端名)"""
    workdir = _workdir()
    safe = (filename or "upload.doc").replace("/", "_").replace("\\", "_")
    src = os.path.join(workdir, f"src_{os.getpid()}_{safe}")
    last_err = None
    try:
        with open(src, "wb") as f:
            f.write(raw)
        # Word 偶尔会写出一个不完整的包（文件被占用/受保护视图），校验后重试一次
        for attempt in range(2):
            path, backend = to_docx(src, timeout)
            with open(path, "rb") as f:
                data = f.read()
            if _valid_docx(data):
                return data, backend
            last_err = "转换结果不是有效的 docx（可能是 Word 正在占用该文件）"
            try:
                os.remove(path)
            except OSError:
                pass
            time.sleep(1.0)
        raise DocConvertError(f"{last_err}，请重试；若仍失败，请用 Word/WPS 手动另存为 .docx 再导入")
    finally:
        for p in (src, os.path.splitext(src)[0] + ".docx"):
            try:
                if os.path.isfile(p):
                    os.remove(p)
            except OSError:
                pass
