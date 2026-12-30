/* ============================================================
   刷题软件 · 网页版 前端逻辑（无第三方依赖）
   ============================================================ */

"use strict";

/* ---------------- 小工具 ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function fmtDateTime(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function fmtNow() { return fmtDateTime(new Date()); }

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* 富文本渲染：转义 HTML、识别图片标记（[路径] 或裸路径）、整行下划线转填空提示框 */
function renderRichText(text) {
  const lines = String(text == null ? "" : text).split("\n");
  const out = [];
  /* 方括号 [数据结构/3.png] 优先，其次旧式裸路径 token */
  const re = /(?:\[([A-Za-z0-9_\u4e00-\u9fa5./-]+\.(?:png|jpe?g|gif|bmp|webp))\])|([A-Za-z0-9_\u4e00-\u9fa5./-]+\.(?:png|jpe?g|gif|bmp|webp))/gi;
  for (const line of lines) {
    if (/^_{2,}\s*$/.test(line)) {
      out.push('<div class="blank-line">＿＿＿＿＿＿＿＿</div>');
      continue;
    }
    let html = "";
    let last = 0;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      html += esc(line.slice(last, m.index));
      const token = m[1] || m[2];
      html += `<img class="inline-img" src="pictures/${encodeURI(token)}" alt="${esc(token)}" loading="lazy" onerror="this.remove()">`;
      last = m.index + m[0].length;
    }
    html += esc(line.slice(last));
    out.push(html || "&nbsp;");
  }
  return out.join("\n");
}

function badgeHtml(label) {
  const safe = label || "未知题型";
  return `<span class="badge badge-${esc(safe)}">${esc(safe)}</span>`;
}

function ansShow(q, answer) {
  /* 答案的人类可读形式：优先使用服务端 answerText（填空 items/简答/计算/整串） */
  const t = q && q.type;
  if (q && q.answerText != null && q.answerText !== "") return q.answerText;
  const isObj = answer != null && typeof answer === "object";
  if (isObj) return "";
  const ans = String(answer == null ? "" : answer);
  if (t === "判断题") return ans === "正确" ? "正确" : "错误";
  if (t === "单选题" || t === "多选题") {
    const letters = ans.toUpperCase().replace(/\s/g, "").split("").filter(Boolean);
    return letters.join("、");
  }
  return ans;
}

/* ---------------- Toast ---------------- */

function toast(msg, kind = "info", ms = 2600) {
  const root = $("#toast-root");
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .3s"; }, ms);
  setTimeout(() => el.remove(), ms + 350);
}

/* ---------------- 弹窗 ---------------- */

function openModal(html, cls = "", opts = {}) {
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-mask"><div class="modal ${cls}">${html}</div></div>`;
  const mask = $(".modal-mask", root);
  const close = () => { root.innerHTML = ""; };
  // opts.maskClose === false 时，点遮罩不关闭（只能点 ✕ / 取消 / 保存关闭）
  if (opts.maskClose !== false) {
    mask.addEventListener("click", (e) => { if (e.target === mask) close(); });
  }
  return { root, mask, close };
}

/* 独立叠加层弹窗：不占用 #modal-root，可在已有弹窗之上打开而不销毁它。
   （图片选择器必须用它，否则会把正在编辑的题目弹窗顶掉） */
function overlayDialog(html, cls = "") {
  const mask = document.createElement("div");
  mask.className = "modal-mask";
  mask.innerHTML = `<div class="modal ${cls}">${html}</div>`;
  document.body.appendChild(mask);
  const close = () => { if (mask.parentNode) mask.remove(); };
  mask.addEventListener("click", (e) => { if (e.target === mask) close(); });
  return { mask, close };
}

function confirmModal({ title = "确认操作", message = "", okText = "确认", danger = false }) {
  return new Promise((resolve) => {
    const m = openModal(`
      <div class="modal-head"><h3>${esc(title)}</h3><button class="modal-close">✕</button></div>
      <div class="modal-body">${message}</div>
      <div class="modal-foot">
        <button class="btn btn-ghost" data-act="cancel">取消</button>
        <button class="btn ${danger ? "btn-red" : "btn-primary"}" data-act="ok">${esc(okText)}</button>
      </div>`);
    $(".modal-close", m.mask).addEventListener("click", () => m.close());
    m.mask.addEventListener("click", (e) => {
      const act = e.target && e.target.dataset && e.target.dataset.act;
      if (act === "ok") { m.close(); resolve(true); }
      else if (act === "cancel") { m.close(); resolve(false); }
    });
  });
}

/* 输入框弹窗：确定返回字符串，取消返回 null */
function promptModal({ title = "请输入", label = "", value = "", placeholder = "", okText = "确定" }) {
  return new Promise((resolve) => {
    const m = openModal(`
      <div class="modal-head"><h3>${esc(title)}</h3><button class="modal-close">✕</button></div>
      <div class="modal-body">
        ${label ? `<div class="form-group"><label>${esc(label)}</label></div>` : ""}
        <input class="answer-input" id="prompt-input" style="width:100%"
               value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">
      </div>
      <div class="modal-foot">
        <button class="btn btn-ghost" data-act="cancel">取消</button>
        <button class="btn btn-primary" data-act="ok">${esc(okText)}</button>
      </div>`, "modal-sm");
    const input = $("#prompt-input", m.mask);
    if (input) { input.focus(); input.select && input.select(); }
    const submit = () => { m.close(); resolve(String((input && input.value) || "").trim()); };
    $(".modal-close", m.mask).addEventListener("click", () => { m.close(); resolve(null); });
    m.mask.addEventListener("click", (e) => {
      const act = e.target && e.target.dataset && e.target.dataset.act;
      if (act === "ok") submit();
      else if (act === "cancel") { m.close(); resolve(null); }
    });
    if (input) {
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); submit(); }
      });
    }
  });
}

/* ---------------- 请求封装 ---------------- */

async function api(method, path, body) {
  const opts = { method, headers: {} };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch (e) {
    toast("网络错误：无法连接本地服务", "err");
    throw e;
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* 非 JSON */ }
  if (!res.ok || (data && data.ok === false)) {
    const msg = (data && data.error) ? data.error : `请求失败 (${res.status})`;
    toast(msg, "err");
    throw new Error(msg);
  }
  return data;
}

/* ---------------- 题目标记（⭐ 收藏夹 / ❌ 红叉） ---------------- */

function flagHtml(it) {
  return `<span class="flag-group">
    <button class="flag-btn flag-star ${it.flag_star ? "on" : ""}" data-fav-pick="1" data-subj="${esc(it.subject)}" data-idx="${it.index}" title="加入收藏夹（可多选）">⭐</button>
    <button class="flag-btn flag-cross ${it.flag_cross ? "on" : ""}" data-flag="cross" data-subj="${esc(it.subject)}" data-idx="${it.index}" title="标记/取消 红叉">❌</button>
  </span>`;
}

/* 点 ⭐ 打开「选择收藏夹」弹窗：可勾选多个收藏夹，也可当场新建 */
async function openFavoritePicker(subject, index, btn) {
  let data, mine;
  try {
    data = await api("GET", "/api/favorites");
    mine = await api("GET", `/api/favorites/of?subject=${encodeURIComponent(subject)}&index=${index}`);
  } catch (e) { return; }
  const folders = (data && data.folders) || [];
  const inFolders = new Set((mine && mine.folderIds) || []);

  const listHtml = folders.length
    ? folders.map((f) => `
        <label class="opt" style="cursor:pointer">
          <input type="checkbox" class="fav-check" value="${esc(f.id)}" ${inFolders.has(f.id) ? "checked" : ""}>
          <span class="opt-text"><b>${esc(f.name)}</b>（${f.count} 题）</span>
        </label>`).join("")
    : `<p class="small muted">还没有收藏夹，先新建一个吧。</p>`;

  const m = openModal(`
    <div class="modal-head"><h3>加入收藏夹</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <p class="small muted" style="margin-bottom:8px">可同时勾选多个收藏夹</p>
      <div class="form-group" id="fav-pick-list">${listHtml}</div>
      <div class="form-group">
        <label>新建收藏夹</label>
        <div style="display:flex;gap:8px">
          <input class="answer-input" id="fav-new-name" placeholder="收藏夹名称（如：数据库重点）" maxlength="30" style="flex:1" autocomplete="off">
          <button type="button" class="btn btn-ghost" data-act="new-folder">＋ 新建</button>
        </div>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-act="cancel">取消</button>
      <button class="btn btn-primary" data-act="save">保存</button>
    </div>`);

  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  m.mask.addEventListener("click", async (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "cancel") { m.close(); return; }
    if (act === "new-folder") {
      const nameEl = $("#fav-new-name", m.mask);
      const name = String(nameEl.value || "").trim();
      if (!name) { toast("请输入收藏夹名称", "info"); return; }
      let created;
      try { created = await api("POST", "/api/favorites", { name }); } catch (err) { return; }
      const nf = created.folder;
      nameEl.value = "";
      const box = $("#fav-pick-list", m.mask);
      box.insertAdjacentHTML("beforeend", `
        <label class="opt" style="cursor:pointer">
          <input type="checkbox" class="fav-check" value="${esc(nf.id)}" checked>
          <span class="opt-text"><b>${esc(nf.name)}</b>（0 题）</span>
        </label>`);
      toast(`已新建收藏夹「${nf.name}」`, "ok");
      return;
    }
    if (act === "save") {
      const ids = $$(".fav-check:checked", m.mask).map((x) => x.value);
      let res;
      try {
        res = await api("POST", "/api/favorites/assign", { subject, index, folderIds: ids });
      } catch (err) { return; }
      const on = !!res.flag_star;
      if (btn) btn.classList.toggle("on", on);
      if (state.practice) {
        const q = state.practice.pool.find((x) => x.subject === subject && x.index === index);
        if (q) q.flag_star = on;
      }
      toast(ids.length ? `已保存到 ${ids.length} 个收藏夹` : "已从所有收藏夹移出", "ok");
      m.close();
      invalidateOverview();
      // 练习中不重渲染（避免打断答题）；其他页面刷新以更新 ⭐ 状态
      if (!state.practice) render();
    }
  });
}

async function toggleQuestionFlag(btn) {
  const flag = btn.dataset.flag;
  const subject = btn.dataset.subj;
  const index = Number(btn.dataset.idx);
  if (flag === "star") {
    openFavoritePicker(subject, index, btn);
    return;
  }
  const next = !btn.classList.contains("on");
  try {
    await api("POST", "/api/questions/flag", { subject, index, flag, value: next });
  } catch (e) { return; }
  btn.classList.toggle("on", next);
  // 若刷题会话里有同一题，同步状态（不重渲染，避免打断答题）
  if (state.practice) {
    const q = state.practice.pool.find((x) => x.subject === subject && x.index === index);
    if (q) {
      if (flag === "star") q.flag_star = next;
      else q.flag_cross = next;
    }
  }
}

/* ---------------- 全局状态 ---------------- */

const state = {
  route: "home",
  overview: null,
  overviewTs: 0,
  practice: null,
  libFilter: { subject: "全部科目", keyword: "", type: "全部", flags: "", page: 1, folder: "" },
  wrongFilter: { subject: "全部科目", type: "全部" },
  favFilter: { subject: "全部科目", type: "全部", folder: "all", keyword: "", cross: false },
  importFlow: null,
  settings: { choiceAutoSubmit: false, progressStyle: "bar" },
};

/* ---------------- 设置（localStorage） ---------------- */

function defaultSettings() {
  return { choiceAutoSubmit: false, progressStyle: "bar" };   // bar=短进度条+百分比 / grid=100格正确率
}

function loadSettings() {
  let s = defaultSettings();
  try {
    const raw = localStorage.getItem("shuati_settings");
    if (raw) s = Object.assign(defaultSettings(), JSON.parse(raw));
  } catch (e) { /* 用默认值 */ }
  state.settings = s;
}

function saveSettings() {
  try { localStorage.setItem("shuati_settings", JSON.stringify(state.settings)); } catch (e) { /* ignore */ }
}

const OVERVIEW_MAX_AGE = 4000;

async function getOverview(force = false) {
  if (!force && state.overview && Date.now() - state.overviewTs < OVERVIEW_MAX_AGE) return state.overview;
  const data = await api("GET", "/api/overview");
  state.overview = data;
  state.overviewTs = Date.now();
  return data;
}

function invalidateOverview() { state.overview = null; state.overviewTs = 0; }

/* ---------------- 路由 / 导航表（顶部与底部导航同源，新增页面只改这里） ---------------- */

const KNOWN_ROUTES = ["home", "practice", "wrong", "fav", "recycle", "library", "import", "exam", "reports", "settings", "help"];

const NAV_ITEMS = [
  { route: "home", label: "仪表盘", icon: "🏠", primary: true },
  { route: "practice", label: "开始刷题", icon: "📝", primary: true },
  { route: "wrong", label: "错题本", icon: "📕", primary: true },
  { route: "fav", label: "收藏夹", icon: "⭐", primary: true },
  { route: "recycle", label: "回收站", icon: "♻️" },
  { route: "library", label: "题库管理", icon: "🗂", primary: true },
  { route: "import", label: "批量导入", icon: "📥" },
  { route: "reports", label: "刷题报告", icon: "📄" },
  { route: "settings", label: "设置", icon: "⚙️" },
  { route: "help", label: "使用说明", icon: "❓" },
];

function renderNav() {
  const top = $("#nav");
  if (top) {
    top.innerHTML = NAV_ITEMS.map((it) =>
      `<a href="#/${it.route}" data-nav="${it.route}">${esc(it.label)}</a>`).join("");
  }
  const bottom = $("#bottom-nav");
  if (bottom) {
    const primary = NAV_ITEMS.filter((it) => it.primary);
    const more = NAV_ITEMS.filter((it) => !it.primary);
    bottom.innerHTML = primary.map((it) =>
      `<a href="#/${it.route}" data-nav="${it.route}"><span class="bn-icon">${it.icon}</span><span>${esc(it.label)}</span></a>`).join("")
      + `<button type="button" id="bn-more"><span class="bn-icon">⋯</span><span>更多</span></button>`;
    bottom.addEventListener("click", (e) => {
      const btn = e.target.closest("#bn-more");
      if (!btn) return;
      openMoreMenu(more);
    });
  }
}

function openMoreMenu(items) {
  const m = openModal(`
    <div class="modal-head"><h3>更多功能</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="bn-more-sheet">
        ${items.map((it) => `<a href="#/${it.route}" data-nav="${it.route}">${it.icon} ${esc(it.label)}</a>`).join("")}
      </div>
    </div>
    <div class="modal-foot"><button class="btn btn-ghost" data-act="close">关闭</button></div>`);
  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  m.mask.addEventListener("click", (e) => {
    if (e.target.closest('[data-act="close"]')) m.close();
    const a = e.target.closest("a[data-nav]");
    if (a) m.close();  // 交给 hashchange 触发路由
  });
}

function currentRoute() {
  const h = location.hash.replace(/^#\/?/, "");
  return KNOWN_ROUTES.includes(h) ? h : "home";
}

function navTo(route) {
  if (currentRoute() === route) { render(); return; } // hash 未变（已在目标页）→ 手动重绘
  location.hash = `#/${route}`;
}

async function render() {
  const route = currentRoute();
  state.route = route;
  state.routeChanged = route !== state._prevRoute;
  $$("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === route));
  const view = $("#view");
  view.onclick = null;      // 清掉上一页挂在 view 上的点击监听（改用 onclick 赋值，避免 addEventListener 越绑越多）
  view.innerHTML = '<div class="loading">加载中…</div>';
  try {
    if (route === "home") await renderHome(view);
    else if (route === "practice") await renderPractice(view);
    else if (route === "exam") await renderExamRoute(view);
    else if (route === "wrong") await renderWrong(view);
    else if (route === "fav") await renderFavorites(view);
    else if (route === "recycle") await renderRecycle(view);
    else if (route === "library") await renderLibrary(view);
    else if (route === "import") await renderImport(view);
    else if (route === "reports") await renderReports(view);
    else if (route === "settings") await renderSettings(view);
    else if (route === "help") renderHelp(view);
  } catch (e) {
    view.innerHTML = `<div class="empty"><div class="big">⚠️</div>页面加载失败：${esc(e.message)}</div>`;
  }
  if (state.routeChanged && typeof window.scrollTo === "function") {
    window.scrollTo({ top: 0, behavior: "auto" });
  }
  state._prevRoute = route;
}

/* Android WebView 返回键桥接：优先关弹窗/图库叠加层 → 回首页 → 返回 false 交给系统退出 */
window.__shuatiAndroidBack = function () {
  const overlays = document.querySelectorAll("body > .modal-mask");
  if (overlays.length) {
    overlays[overlays.length - 1].remove();
    return true;
  }
  const root = $("#modal-root");
  if (root && root.innerHTML.trim()) {
    const closeBtn = $(".modal-close", root);
    if (closeBtn) closeBtn.click();
    else root.innerHTML = "";
    return true;
  }
  if (currentRoute() !== "home") {
    navTo("home");
    return true;
  }
  return false;
};

/* ============================================================
   仪表盘
   ============================================================ */

function accuracyPillHtml(r) {
  if (!r || !r.total) return `<span class="acc-pill none">暂无记录</span>`;
  const a = r.accuracy == null ? 0 : Number(r.accuracy);
  const cls = a >= 80 ? "high" : a >= 60 ? "mid" : "low";
  return `<span class="acc-pill ${cls}" title="共答 ${r.total} 题">正确率 ${a}%（答${r.total}）</span>`;
}

function openSubjectRecords(subject, s) {
  const rec = s.records || { total: 0, correct: 0, wrong: 0, accuracy: null, types: [] };
  const exam = s.exam || { passRate: 0, mockAvg: 0, examCount: 0 };
  const wrongCount = s.wrongCount || 0;
  const rows = (rec.types && rec.types.length ? rec.types : []).map((t) => `
    <tr>
      <td>${esc(t.label)}</td>
      <td>${t.total}</td>
      <td style="color:var(--green)">${t.correct}</td>
      <td style="color:var(--red)">${t.wrong}</td>
      <td>${t.total ? `${t.accuracy}%` : "—"}</td>
    </tr>`).join("");
  const m = openModal(`
    <div class="modal-head"><h3>刷题记录 · ${esc(subject)}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:14px">
        <button class="btn btn-primary btn-lg" data-act="brush">开始刷题</button>
        <button class="btn btn-ghost btn-lg" data-act="wrong" ${wrongCount ? "" : "disabled"}>复习错题</button>
        <button class="btn btn-ghost btn-lg" data-act="exam">📝 模拟考试</button>
      </div>
      <div class="small muted" style="margin-bottom:6px">
        平时：共答 ${rec.total} 题 · 答对 <span style="color:var(--green);font-weight:700">${rec.correct}</span> · 答错 <span style="color:var(--red);font-weight:700">${rec.wrong}</span> · 正确率 <b>${rec.total ? rec.accuracy + "%" : "—"}</b>
      </div>
      <div class="small muted" style="margin-bottom:10px">
        模拟考试：最近 ${exam.examCount} 次 · 均分 <b>${exam.mockAvg}</b> · 考试通过率 <b>${exam.passRate}%</b>
      </div>
      ${rec.total ? `
      <table class="rec-table">
        <thead><tr><th>题型</th><th>数量</th><th>答对</th><th>答错</th><th>正确率</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>` : `<div class="empty"><div class="big">📊</div>该科暂无平时刷题记录，去刷几道或来场模拟考试吧。</div>`}
    </div>
    <div class="modal-foot"><button class="btn btn-ghost" data-act="close">关闭</button></div>`, "modal-lg");
  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  m.mask.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el) return;
    const act = el.dataset.act;
    if (act === "close") { m.close(); return; }
    m.close();
    if (act === "brush") openPracticeConfig({ scope: { type: "subject", name: subject } });
    else if (act === "wrong") {
      if (!wrongCount) { toast("该科暂无错题", "info"); return; }
      openPracticeConfig({ scope: { type: "subject", name: subject }, wrong: true });
    } else if (act === "exam") openExam(subject);
  });
}

async function renderHome(view) {
  const ov = await getOverview(true);
  const allSubjects = ov.grades.flatMap((g) => g.subjects);
  const subjectsWithQ = allSubjects.filter((s) => s.questionCount > 0);
  const totalWrong = allSubjects.reduce((n, s) => n + s.wrongCount, 0);

  const progressCard = ov.hasProgress && ov.progress
    ? `
    <div class="card" style="padding:14px 18px;margin-bottom:20px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
      <span style="font-size:24px">⏸️</span>
      <div style="flex:1;min-width:200px">
        <div style="font-weight:700">上次刷题未完成</div>
        <div class="small muted">【${esc(ov.progress.subject)}】已完成 ${ov.progress.total - ov.progress.remainingCount} / ${ov.progress.total} 题，剩余 ${ov.progress.remainingCount} 题</div>
      </div>
      <button class="btn btn-primary" id="btn-resume">继续答题</button>
      <button class="btn btn-red-ghost btn-sm" id="btn-drop-progress">放弃进度</button>
    </div>`
    : "";

  const mixHero = `
    <div class="card" style="padding:16px 20px;margin-bottom:22px;display:flex;align-items:center;gap:16px;flex-wrap:wrap;
        background:linear-gradient(105deg,#4f6ef7,#6d8bff);border:none;color:#fff">
      <span style="font-size:30px">🚀</span>
      <div style="flex:1;min-width:200px">
        <div style="font-weight:800;font-size:17px">混合刷题</div>
        <div class="small" style="opacity:.9">跨全部科目随机出题，检验综合掌握情况</div>
      </div>
      <button class="btn btn-ghost" id="btn-mix-all">全部题目</button>
      <button class="btn btn-ghost" id="btn-mix-wrong" ${totalWrong === 0 ? "disabled" : ""}>仅错题</button>
      <button class="btn btn-ghost" id="btn-mix-fav" ${(ov.totalStar || 0) === 0 ? "disabled" : ""}>仅收藏</button>
    </div>`;

  let gradesHtml = "";
  for (const g of ov.grades) {
    const cards = g.subjects.map((s) => {
      const ex = s.exam || { passRate: 0, mockAvg: 0, examCount: 0 };
      return `
      <div class="subject-card clickable" data-subject="${esc(s.name)}" title="点击查看详细记录">
        <div class="subject-top">
          <span class="subject-name">${esc(s.name)}</span>
        </div>
        <div class="subject-pills">
          ${accuracyPillHtml(s.records)}
          <span class="exam-pill" title="最近${ex.examCount}次模拟考试均分 ${ex.mockAvg} ×0.6 + 平时正确率×0.4">考试通过率 ${ex.passRate}%</span>
        </div>
        <div class="subject-meta">
          <span>题库 ${s.questionCount} 题</span>
          ${s.wrongCount > 0 ? `<span class="warn">错题 ${s.wrongCount}</span>` : ""}
        </div>
      </div>`;
    }).join("");
    gradesHtml += `<div class="grade-block"><h3 class="grade-title">${esc(g.name)}</h3>
      <div class="subject-grid">${cards}</div></div>`;
  }

  view.innerHTML = `
    <div class="page-head"><h2>仪表盘</h2><div class="sub">欢迎回来，选择科目开始今天的刷题吧！</div></div>
    <div class="stat-grid">
      <div class="stat-card"><div class="stat-icon blue">📖</div><div class="stat-body">
        <div class="num">${ov.totalQuestions}</div><div class="lbl">题库总题数</div></div></div>
      <div class="stat-card"><div class="stat-icon green">✅</div><div class="stat-body">
        <div class="num">${subjectsWithQ.length}</div><div class="lbl">有题目的科目</div></div></div>
      <div class="stat-card"><div class="stat-icon red">❌</div><div class="stat-body">
        <div class="num">${totalWrong}</div><div class="lbl">错题总数</div></div></div>
      <div class="stat-card"><div class="stat-icon orange">🎯</div><div class="stat-body">
        <div class="num">${allSubjects.length}</div><div class="lbl">课程科目数</div></div></div>
    </div>
    ${progressCard}${mixHero}${gradesHtml}
    ${ov.totalQuestions === 0 ? '<div class="empty"><div class="big">📭</div>题库还是空的，请先到「题库管理」录入或导入题目。</div>' : ""}`;

  const resumeBtn = $("#btn-resume", view);
  if (resumeBtn) resumeBtn.addEventListener("click", () => startResumeSession());
  const dropBtn = $("#btn-drop-progress", view);
  if (dropBtn) dropBtn.addEventListener("click", async () => {
    if (await confirmModal({ title: "放弃进度", message: "确定放弃上次的刷题进度吗？进度文件将被删除。", okText: "放弃", danger: true })) {
      await api("DELETE", "/api/progress");
      toast("已放弃进度", "ok");
      render();
    }
  });
  const mixAll = $("#btn-mix-all", view);
  if (mixAll) mixAll.addEventListener("click", () => openPracticeConfig({ scope: { type: "all" } }));
  const mixWrong = $("#btn-mix-wrong", view);
  if (mixWrong) mixWrong.addEventListener("click", () => openPracticeConfig({ scope: { type: "all" }, wrong: true }));
  const mixFav = $("#btn-mix-fav", view);
  if (mixFav) mixFav.addEventListener("click", () => openPracticeConfig({ scope: { type: "all" }, fav: true }));

  /* 整卡可点击：查看该科详细记录 */
  $$(".subject-card.clickable", view).forEach((card) => card.addEventListener("click", () => {
    const subject = card.dataset.subject;
    const s = allSubjects.find((x) => x.name === subject) || {};
    openSubjectRecords(subject, s);
  }));
}

/* ============================================================
   练习
   ============================================================ */

async function openPracticeConfig({ scope = null, wrong = false, mode = "all", fav = false } = {}) {
  const ov = await getOverview();
  const allSubjects = ov.grades.flatMap((g) => g.subjects);

  let scopeHtml = "";
  if (scope) {
    const scopeName = scope.type === "all" ? "全部科目混合" : scope.name;
    scopeHtml = `<p class="muted small">范围：<b>${esc(scopeName)}</b></p>`;
  } else {
    const rows = allSubjects.map((s) => `
      <label class="opt" style="cursor:pointer">
        <input type="radio" name="p-scope" value="${esc(s.name)}">
        <span class="opt-text"><b>${esc(s.name)}</b>（${s.questionCount} 题 · 错题 ${s.wrongCount}）</span>
      </label>`).join("");
    scopeHtml = `
      <div class="form-group">
        <label>选择范围</label>
        <label class="opt" style="cursor:pointer"><input type="radio" name="p-scope" value="__all__" checked>
          <span class="opt-text"><b>全部科目混合</b></span></label>
        ${rows}
      </div>`;
  }

  // 收藏夹列表（供「仅刷收藏夹」选具体收藏夹；fav 已指定时只用于提示名）
  let folders = [];
  try { folders = ((await api("GET", "/api/favorites")).folders) || []; } catch (e) { folders = []; }
  const favFolderName = (typeof fav === "string" && fav)
    ? ((folders.find((x) => x.id === fav) || {}).name || "收藏夹") : "";
  const favSelId = (typeof fav === "string" && fav) ? fav : "__all__";
  const favOptions = `<select class="answer-input" id="p-fav-folder" style="display:${fav ? "" : "none"};width:auto;margin-top:6px">`
    + `<option value="__all__">全部收藏夹（${ov.totalStar || 0} 题）</option>`
    + folders.map((x) => `<option value="${esc(x.id)}"${x.id === favSelId ? " selected" : ""}>${esc(x.name)}（${x.count} 题）</option>`).join("")
    + `</select>`;

  const wrongLine = `<div class="form-group">
      ${wrong ? `<p class="small muted">本次为<b>错题复习</b>：答对会自动移出错题本，仍答错的会更新时间戳继续保留。</p>` : ""}
      ${fav ? `<p class="small muted">本次为<b>收藏夹刷题</b>：${favFolderName ? `只刷收藏夹「<b>${esc(favFolderName)}</b>」里的题目。` : "只刷你加入收藏夹（⭐）的题目。"}</p>` : ""}
      <label style="display:flex;align-items:center;gap:8px;font-weight:400">
        <input type="checkbox" id="p-wrong"${wrong ? " checked" : ""}> 仅刷错题（从错题本抽取）
      </label>
      <label style="display:flex;align-items:center;gap:8px;font-weight:400">
        <input type="checkbox" id="p-fav"${fav ? " checked" : ""}> 仅刷收藏夹（从收藏夹抽取）
      </label>
      ${favOptions}
      <p class="small muted">两个都勾 = 只刷收藏夹里的错题。</p>
    </div>`;

  const m = openModal(`
    <div class="modal-head"><h3>开始刷题</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      ${scopeHtml}
      <div class="form-group">
        <label>刷题模式（按题型以选项卡切换）</label>
        <div class="mode-tabs">
          <button type="button" class="mode-tab${mode === "all" ? " active" : ""}" data-mode="all">全部题目</button>
          <button type="button" class="mode-tab${mode === "by_type_tf" ? " active" : ""}" data-mode="by_type_tf">判断题</button>
          <button type="button" class="mode-tab${mode === "by_type_choice" ? " active" : ""}" data-mode="by_type_choice">选择题</button>
          <button type="button" class="mode-tab${mode === "by_type_fill" ? " active" : ""}" data-mode="by_type_fill">填空题</button>
          <button type="button" class="mode-tab${mode === "by_type_essay" ? " active" : ""}" data-mode="by_type_essay">简答/证明</button>
        </div>
      </div>
      ${wrongLine}
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-act="cancel">取消</button>
      <button class="btn btn-primary" data-act="start">开始</button>
    </div>`, "modal-lg");

  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  $$(".mode-tab", m.mask).forEach((t) => t.addEventListener("click", () => {
    $$(".mode-tab", m.mask).forEach((x) => x.classList.toggle("active", x === t));
  }));
  // 「仅刷错题」和「仅刷收藏夹」可同时勾选（= 收藏夹错题）；勾上收藏夹时显示选收藏夹的下拉
  const cbW = m.mask.querySelector("#p-wrong");
  const cbF = m.mask.querySelector("#p-fav");
  const favSel = m.mask.querySelector("#p-fav-folder");
  if (cbF) {
    cbF.addEventListener("change", () => {
      if (favSel) favSel.style.display = cbF.checked ? "" : "none";
    });
  }
  m.mask.addEventListener("click", async (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "cancel") { m.close(); return; }
    if (act !== "start") return;
    let selScope = scope;
    if (!scope) {
      const radio = $('input[name="p-scope"]:checked', m.mask);
      const val = radio ? radio.value : "__all__";
      selScope = { type: val === "__all__" ? "all" : "subject", name: val };
    }
    if (!selScope) { toast("请先选择科目", "err"); return; }
    const modeTab = $(".mode-tab.active", m.mask);
    const modeVal = modeTab ? modeTab.dataset.mode : "all";
    const wrongChecked = wrong ? true : !!(m.mask.querySelector("#p-wrong") && m.mask.querySelector("#p-wrong").checked);
    let favChecked;
    if (typeof fav === "string" && fav) {
      favChecked = fav;   // 指定了某个收藏夹
    } else if (m.mask.querySelector("#p-fav") && m.mask.querySelector("#p-fav").checked) {
      const sel = m.mask.querySelector("#p-fav-folder");
      const v = sel ? sel.value : "__all__";
      favChecked = (!v || v === "__all__") ? true : v;
    } else {
      favChecked = false;
    }
    m.close();
    await startPracticeSession({ scope: selScope, mode: modeVal, wrong: wrongChecked, fav: favChecked });
  });
}

const TYPE_OF_MODE = {
  all: null, by_type_tf: "判断题", by_type_choice: "选择题", by_type_fill: "填空题",
  by_type_essay: "简答证明",   // 简答题 + 证明题（只看答案，不作答）
};

async function buildPool(cfg) {
  const typeLabel = TYPE_OF_MODE[cfg.mode] || null;

  if (cfg.wrong) {
    /* 从错题本取题（只取题库中仍存在的题目） */
    const wrongData = await api("GET", "/api/wrong");
    let records = wrongData.items.filter((r) => r.found);
    if (cfg.scope.type === "subject") records = records.filter((r) => r.subject === cfg.scope.name);
    if (typeLabel) {
      // TYPE_OF_MODE 里「选择题」= 单选+多选、「简答证明」= 简答+证明，错题记录存的是具体题型
      if (typeLabel === "选择题") {
        records = records.filter((r) => r.question_type === "单选题" || r.question_type === "多选题");
      } else if (typeLabel === "简答证明") {
        records = records.filter((r) => r.question_type === "简答题" || r.question_type === "证明题");
      } else {
        records = records.filter((r) => r.question_type === typeLabel);
      }
    }
    if (cfg.fav) {
      /* 收藏夹 + 错题：只保留收藏夹里的错题 */
      const favId = (typeof cfg.fav === "string" && cfg.fav && cfg.fav !== "all") ? cfg.fav : "";
      if (favId) {
        const fd = await api("GET", `/api/favorites/${encodeURIComponent(favId)}`);
        const keys = new Set(((fd && fd.items) || []).filter((r) => r.found && r.question)
          .map((r) => r.subject + "\u0001" + r.question.text));
        records = records.filter((r) => keys.has(r.subject + "\u0001" + r.question.text));
      } else {
        records = records.filter((r) => r.question && r.question.flag_star);
      }
    }
    return records.map((r) => ({
      subject: r.subject,
      index: r.question.index,
      text: r.question.text,
      label: r.question.label,
      type: r.question.type,
      options: r.question.options,
      choice_type: r.question.choice_type,
      flag_star: !!r.question.flag_star,
      flag_cross: !!r.question.flag_cross,
      images: Array.isArray(r.question.images) ? r.question.images.slice() : [],  // 题后配图：不带上刷题时图片就不显示
      blankCount: r.question.blankCount,      // 错题复习同样要带，否则填空只出 1 个空
      wholeString: !!r.question.wholeString,
      answerText: r.question.answerText,      // 简答/证明的「查看答案」要用
      explain: r.question.explain,
    }));
  }

  /* 从题库取题 */
  const subjectNames = cfg.scope.type === "all"
    ? (state.overview ? state.overview.grades.flatMap((g) => g.subjects).map((s) => s.name) : null)
    : [cfg.scope.name];
  // 收藏夹刷题：只取 ⭐ 收藏的题（服务端 flags=star 过滤），其余逻辑与题库一致
  // 收藏夹刷题：
  //   cfg.fav === true / "all" → 全部收藏夹（服务端 flags=star 过滤）
  //   cfg.fav === 收藏夹 id → 只取这个收藏夹里的题
  const favId = (typeof cfg.fav === "string" && cfg.fav && cfg.fav !== "all") ? cfg.fav : "";
  const favQuery = (cfg.fav && !favId) ? "&flags=star" : "";
  let items = [];
  if (favId) {
    const d = await api("GET", `/api/favorites/${encodeURIComponent(favId)}`);
    items = ((d && d.items) || []).filter((r) => r.found && r.question).map((r) => r.question);
    if (cfg.scope.type === "subject") items = items.filter((it) => it.subject === cfg.scope.name);
    if (cfg.scope.type === "all") {
      const names = state.overview
        ? state.overview.grades.flatMap((g) => g.subjects).map((s) => s.name) : null;
      if (names) items = items.filter((it) => names.includes(it.subject));
    }
  } else if (subjectNames) {
    for (const s of subjectNames) {
      const data = await api("GET", `/api/questions?subject=${encodeURIComponent(s)}&pageSize=2000${favQuery}`);
      items = items.concat(data.items);
    }
  } else {
    const data = await api("GET", `/api/questions?pageSize=2000${favQuery}`);
    items = data.items;
  }
  if (typeLabel) {
    if (typeLabel === "选择题") items = items.filter((it) => it.label === "单选题" || it.label === "多选题");
    else if (typeLabel === "简答证明") items = items.filter((it) => it.label === "简答题" || it.label === "证明题");
    else items = items.filter((it) => it.label === typeLabel);
  }
  return items.map((it) => ({
    subject: it.subject,
    index: it.index,
    text: it.text,
    label: it.label,
    type: it.type,
    options: it.options,
    choice_type: it.choice_type,
    flag_star: !!it.flag_star,
    flag_cross: !!it.flag_cross,
    images: Array.isArray(it.images) ? it.images.slice() : [],  // 题后配图：不带上刷题时图片就不显示
    blankCount: it.blankCount,        // 填空题空位数：不带上就只渲染 1 个输入框
    wholeString: !!it.wholeString,    // 整串比对模式：单输入 + 整串提交
    answerText: it.answerText,        // 参考答案：简答/证明的「查看答案」要用
    explain: it.explain,              // 题目解析：答完题后显示，空则不显示
  }));
}

/* ============================================================
   进度自动保存 / 刷新自动恢复
   ------------------------------------------------------------
   - 每答完一题、每切一题都异步保存一次进度（不必等「退出并保存进度」）
   - 关标签页/刷新时用 sendBeacon 再兜底发一次
   - 页面首次加载若停在 #/practice，直接用已保存进度原地恢复
   ============================================================ */

/* 首次加载时的路由：只有「在刷题页面刷新」才自动恢复进度 */
const BOOT_HASH = (typeof location !== "undefined" && location.hash) || "";

function practiceSnapshot(p) {
  if (!p || p.finished) return null;
  const answeredCurrent = p.answered ? 1 : 0;
  const doneCount = p.pos + answeredCurrent;
  const remaining = p.pool.slice(doneCount);
  if (!remaining.length) return null;          // 没有剩余题就不用存（答完会自动清）
  const baseMode = p.modeKey || "all";
  const mode = baseMode
    + (p.wrong && !String(baseMode).endsWith("wrong") ? "_wrong" : "")
    + (p.fav && !String(baseMode).endsWith("fav") ? "_fav" : "");
  /* 已答题目连作答记录一起存：刷新/续做后还能「上一题」回看做过什么 */
  const done = [];
  for (let i = 0; i < doneCount; i++) {
    const q = p.pool[i];
    if (!q) continue;
    const h = p.history[i] || {};
    done.push({
      subject: q.subject,
      text: q.text,
      userAnswer: h.userAnswer == null ? "" : h.userAnswer,
      correct: !!h.correct,
      correctAnswer: h.correctAnswer == null ? "" : h.correctAnswer,
    });
  }
  return {
    subject: p.cfg.scope.type === "all" ? "所有科目" : (p.cfg.scope.name || ""),
    mode,
    type_label: p.cfg.typeLabel || null,
    done,
    remaining: remaining.map((r) => ({ subject: r.subject, text: r.text })),
    total: p.totalBase,
    // 关联「已保存的进度」的那条；刷新/续做后仍然知道该覆盖谁
    sessionId: p.sessionId || "",
    // 统计报告用：第一次开始的时间 + 累计已用时长（毫秒，含这一次）
    start_time: p.startTime || "",
    elapsed_ms: elapsedMsNow(p),
  };
}

/* 本次练习累计用时（毫秒）：之前每次刷的 + 这一次的 */
function elapsedMsNow(p) {
  if (!p) return 0;
  const base = Number(p.elapsedMs) || 0;
  const from = Number(p.stretchStart) || Date.now();
  return base + Math.max(0, Date.now() - from);
}

/* 串行化，避免并发 POST 互相覆盖 */
let _progressSaveChain = Promise.resolve();
function autosaveProgress(p) {
  const snap = practiceSnapshot(p);
  if (!snap) return _progressSaveChain;
  _progressSaveChain = _progressSaveChain
    .then(() => api("POST", "/api/progress", snap))
    .catch(() => { /* 自动保存失败不打断做题 */ });
  return _progressSaveChain;
}

/* 页面即将卸载时同步兜底（beacon 不受页面销毁影响） */
function flushProgressOnUnload() {
  const snap = practiceSnapshot(state.practice);
  if (!snap) return;
  try {
    const body = JSON.stringify(snap);
    if (typeof navigator !== "undefined" && navigator.sendBeacon) {
      navigator.sendBeacon("/api/progress", new Blob([body], { type: "application/json" }));
    } else if (typeof fetch === "function") {
      fetch("/api/progress", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body, keepalive: true,
      });
    }
  } catch (e) { /* ignore */ }
}

async function startPracticeSession(cfg, resumeInfo = null) {
  let pool;
  let totalBase;
  let doneBefore = 0;
  let pcfg;
  let modeKey;
  let wrong;
  let fav;
  let startPos = 0;
  let restoredHistory = [];
  let restoredStats = { total: 0, correct: 0, wrong: 0 };
  let restoredSubjects = {};

  const toCard = (r) => (r && r.found ? {
    subject: r.subject, index: r.index, text: r.text,
    label: r.question ? r.question.label : "", type: r.question ? r.question.type : "",
    options: r.question ? r.question.options : null,
    choice_type: r.question ? r.question.choice_type : null,
    flag_star: r.question ? !!r.question.flag_star : false,
    flag_cross: r.question ? !!r.question.flag_cross : false,
    images: r.question && Array.isArray(r.question.images) ? r.question.images.slice() : [],  // 题后配图
    blankCount: r.question ? r.question.blankCount : 0,
    wholeString: r.question ? !!r.question.wholeString : false,
    // 参考答案：简答/证明的「查看答案」靠它；不带上，续做后就会显示「无参考答案」
    answerText: r.question ? (r.question.answerText == null ? "" : r.question.answerText) : "",
    explain: r.question ? (r.question.explain == null ? "" : r.question.explain) : "",
  } : null);

  if (resumeInfo) {
    const pr = resumeInfo.progress;
    const doneRaw = Array.isArray(pr.done) ? pr.done : [];
    const restRaw = Array.isArray(pr.remaining) ? pr.remaining : [];
    /* 已答的和剩余的题目一起解析：已答的也进 pool，续做后仍能「上一题」回看 */
    const ask = doneRaw.map((d) => ({ subject: d.subject, text: d.text }))
      .concat(restRaw.map((r) => ({ subject: r.subject, text: r.text })));
    const resolved = await api("POST", "/api/resolve", { remaining: ask });
    const cards = (resolved.items || []).map(toCard);

    pool = [];
    for (let i = 0; i < doneRaw.length; i++) {
      const card = cards[i];
      if (!card) continue;
      const d = doneRaw[i] || {};
      const correct = !!d.correct;
      pool.push(card);
      restoredHistory.push({
        userAnswer: d.userAnswer == null ? "" : d.userAnswer,
        correct,
        correctAnswer: d.correctAnswer == null ? "" : d.correctAnswer,
      });
      restoredStats.total += 1;
      if (correct) restoredStats.correct += 1; else restoredStats.wrong += 1;
      const s = restoredSubjects[card.subject] ||
        (restoredSubjects[card.subject] = { total: 0, correct: 0, wrong: 0 });
      s.total += 1;
      if (correct) s.correct += 1; else s.wrong += 1;
    }
    for (let i = doneRaw.length; i < cards.length; i++) {
      if (cards[i]) pool.push(cards[i]);
    }

    totalBase = pr.total || pool.length;
    startPos = restoredHistory.length;
    // 老格式（只有 remaining、没有 done）仍按「从第 N 题续做」显示
    doneBefore = doneRaw.length ? 0 : Math.max(0, totalBase - pool.length);
    wrong = String(pr.mode || "").includes("wrong");
    fav = String(pr.mode || "").includes("fav");
    // 只有进度里真的记成「所有科目」才算混合；mode 为 "all" 只是「全部题目」模式，
    // 拿 mode.startsWith("all") 判断会把单科进度误标成混合科目
    const mixed = !pr.subject || pr.subject === "所有科目";
    pcfg = {
      scope: { type: mixed ? "all" : "subject", name: pr.subject },
      typeLabel: pr.type_label || null,
    };
    modeKey = pr.mode || "all";
    if (pool.length === 0) {
      // 进度里的题目都已不存在：清掉进度并提示
      await api("DELETE", "/api/progress");
      toast("进度中的题目已不存在，进度已清除", "info");
      render();
      return;
    }
  } else {
    const ov = await getOverview(true);
    if (cfg.wrong && ov.totalWrong === 0) { toast("错题本是空的，无需复习", "info"); return; }
    if (cfg.fav && ov.totalStar === 0) { toast("收藏夹是空的，先在题上点 ⭐ 收藏几道吧", "info"); return; }
    pool = shuffle(await buildPool(cfg));
    totalBase = pool.length;
    pcfg = { scope: cfg.scope, typeLabel: TYPE_OF_MODE[cfg.mode] || null };
    modeKey = cfg.mode;
    wrong = !!cfg.wrong;
    fav = cfg.fav || false;   // 可能是 true（全部收藏夹）或某个收藏夹 id
    if (pool.length === 0) {
      toast(cfg.wrong && cfg.fav ? "所选范围内没有收藏夹里的错题"
        : cfg.wrong ? "所选范围内没有可复习的错题"
        : cfg.fav ? "所选范围内没有已收藏的题目"
        : "所选范围内没有符合条件的题目", "info");
      return;
    }
  }

  const prevProg = (resumeInfo && resumeInfo.progress) || null;
  state.practice = {
    cfg: pcfg, wrong, fav, modeKey,
    pool, pos: startPos, doneBefore, totalBase,
    // 开始时间沿用第一次开始；已用时长 = 之前累计的 + 这一次的（不管中途退出/续做几次）
    startTime: (prevProg && prevProg.start_time) || fmtNow(),
    endTime: null,
    elapsedMs: (prevProg && Number(prevProg.elapsed_ms)) || 0,
    stretchStart: Date.now(),
    subjects: restoredSubjects,
    stats: restoredStats,
    finished: false,
    answered: false,   // 是否已提交当前题的答案
    cursor: startPos,  // 当前展示位置（可回看 < pos 的已答题）
    history: restoredHistory,   // history[题序号] = {userAnswer, correct, correctAnswer}
    // 「已保存的进度」关联：从快照恢复时就沿用它的 id，之后退出会覆盖同一条
    sessionId: (resumeInfo && (resumeInfo.sessionId
      || (resumeInfo.progress && resumeInfo.progress.sessionId))) || "",
    sessionName: (resumeInfo && resumeInfo.sessionName) || "",
    reportSaved: false,
    reportSaveFailed: false,
    reportSaving: false,
    reportName: "",
    reportShown: false,
  };
  state.practiceRestoreTried = true;      // 本次已处理过「是否恢复进度」
  autosaveProgress(state.practice);       // 开局就存一份：开局后立刻退出/刷新也能回来
  navTo("practice");
}

/* —— 练习界面 —— */

async function renderPractice(view) {
  const ov = await getOverview();

  if (!state.practice) {
    // 已保存的进度快照（手动存的，开始新刷题也不会覆盖）
    let sessions = [];
    try { sessions = (await api("GET", "/api/sessions")).items || []; } catch (e) { sessions = []; }
    // 刷题中途刷新页面：用已保存的进度原地恢复，不退回「开始刷题」首页
    if (!state.practiceRestoreTried && /^#?\/?practice$/.test(BOOT_HASH)) {
      state.practiceRestoreTried = true;
      let pr = null;
      try { pr = await api("GET", "/api/progress"); } catch (e) { pr = null; }
      if (pr && pr.exists && pr.progress && (pr.progress.remaining || []).length) {
        await startPracticeSession(null, { progress: pr.progress });
        return;
      }
    }
    view.innerHTML = `
      <div class="page-head"><h2>开始刷题</h2><div class="sub">选择范围与模式开始练习，随时可暂停并保存进度。</div></div>
      ${ov.hasProgress ? `
        <div class="card" style="padding:14px 18px;margin-bottom:18px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;">
          <span style="font-size:24px">⏸️</span>
          <div style="flex:1;min-width:200px">
            <div style="font-weight:700">有未完成的刷题进度</div>
            <div class="small muted">【${esc(ov.progress.subject)}】已完成 ${ov.progress.total - ov.progress.remainingCount} / ${ov.progress.total} 题</div>
          </div>
          <button class="btn btn-primary" id="resume-session">继续上次答题</button>
        </div>` : ""}
      ${sessions.length ? `
        <div class="card" style="padding:14px 18px;margin-bottom:18px">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
            <span style="font-size:20px">💾</span>
            <div style="font-weight:700">已保存的进度（${sessions.length}）</div>
            <div class="small muted">开始新的刷题也不会被覆盖</div>
            <div style="margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <label class="small" style="display:flex;align-items:center;gap:4px;cursor:pointer">
                <input type="checkbox" id="saved-check-all"> 全选
              </label>
              <button class="btn btn-sm btn-red-ghost" id="saved-del-checked" disabled>删除所选</button>
            </div>
          </div>
          <div class="saved-list">
            ${sessions.map((s) => `
              <div class="saved-item" data-id="${esc(s.id)}">
                <input type="checkbox" class="saved-check" data-id="${esc(s.id)}" title="选中后可批量删除"
                  style="flex:0 0 auto;width:16px;height:16px;cursor:pointer">
                <div style="flex:1;min-width:180px">
                  <div style="font-weight:600">${esc(s.name)}</div>
                  <div class="small muted">
                    【${esc(s.subject)}】已完成 ${s.doneCount} / ${s.total} 题
                    · 剩余 ${s.remainingCount} 题
                    · ${esc(s.saved_at || "")}
                  </div>
                </div>
                <button class="btn btn-sm btn-primary" data-act="resume">▶ 继续</button>
                <button class="btn btn-sm btn-ghost" data-act="del">删除</button>
              </div>`).join("")}
          </div>
        </div>` : ""}
      <div class="card" style="padding:22px 24px;text-align:center">
        <div style="font-size:40px;margin-bottom:8px">📝</div>
        <div style="font-weight:700;font-size:16px;margin-bottom:4px">选择科目与模式，开始刷题</div>
        <div class="small muted" style="margin-bottom:16px">支持全部题目 / 按题型 / 错题复习 / 收藏夹刷题 / 全部科目混合</div>
        <button class="btn btn-primary" id="open-cfg">＋ 选择科目与模式开始</button>
      </div>`;
    const resume = $("#resume-session", view);
    if (resume) resume.addEventListener("click", () => startResumeSession());
    const openCfg = $("#open-cfg", view);
    if (openCfg) openCfg.addEventListener("click", () => openPracticeConfig());

    /* 已保存的进度：多选删除 */
    const savedChecks = () => $$(".saved-check", view);
    const syncSavedSel = () => {
      const checks = savedChecks();
      const n = checks.filter((c) => c.checked).length;
      const delBtn = $("#saved-del-checked", view);
      if (delBtn) {
        delBtn.disabled = n === 0;
        delBtn.textContent = n ? `删除所选（${n}）` : "删除所选";
      }
      const chkAll = $("#saved-check-all", view);
      if (chkAll) chkAll.checked = checks.length > 0 && n === checks.length;
    };
    const chkAllEl = $("#saved-check-all", view);
    if (chkAllEl) chkAllEl.addEventListener("change", () => {
      savedChecks().forEach((c) => { c.checked = chkAllEl.checked; });
      syncSavedSel();
    });
    const delCheckedEl = $("#saved-del-checked", view);
    if (delCheckedEl) delCheckedEl.addEventListener("click", async () => {
      const ids = savedChecks().filter((c) => c.checked).map((c) => c.dataset.id);
      if (!ids.length) return;
      const ok = await confirmModal({
        title: "删除选中的进度",
        message: `确定删除选中的 <b>${ids.length}</b> 份进度吗？删除后无法找回。`,
        okText: "删除", danger: true,
      });
      if (!ok) return;
      let removed = 0;
      for (const id of ids) {
        try { await api("DELETE", `/api/sessions/${encodeURIComponent(id)}`); removed++; } catch (e) { /* api 已提示 */ }
      }
      if (removed) toast(`已删除 ${removed} 份进度`, "ok");
      render();
    });
    view.onclick = (e) => {
      const chk = e.target && e.target.closest ? e.target.closest(".saved-check") : null;
      if (chk) { syncSavedSel(); return; }
      const btn = e.target && e.target.closest ? e.target.closest(".saved-item button") : null;
      if (!btn) return;
      const item = btn.closest(".saved-item");
      const s = sessions.find((x) => x.id === item.dataset.id);
      if (!s) return;
      if (btn.dataset.act === "resume") resumeSavedSession(s.id, s.name);
      else if (btn.dataset.act === "del") deleteSavedSession(s.id, s.name);
    };
    return;
  }

  const p = state.practice;
  if (p.finished) { renderPracticeResult(view, p); return; }
  if (p.pos >= p.pool.length) { await finishPractice(p); renderPracticeResult(view, p); return; }
  renderPracticeQuestion(view, p);
}

/* 题目解析：有就显示，没有就什么都不显示 */
function explainHtml(q) {
  const t = q && q.explain ? String(q.explain) : "";
  if (!t.trim()) return "";
  return `<div class="q-explain">
      <div class="q-explain-title">💡 解析</div>
      <div class="q-explain-body">${renderRichText(t)}</div>
    </div>`;
}

function reviewHtmlFor(q, h, cur) {
  // 简答/证明题是「看答案」模式，没有对错，只回显参考答案
  if (h && h.correct === null) {
    return `
      <div class="feedback neutral">
        <div class="fb-title">📖 已查看答案</div>
        <div class="fb-line" style="white-space:pre-wrap;line-height:1.7">${renderRichText(h.correctAnswer || "（无参考答案）")}</div>
      </div>${explainHtml(q)}`;
  }
  const title = h.correct ? "✅ 回答正确！" : "❌ 回答错误！";
  return `
    <div class="feedback ${h.correct ? "correct" : "wrong"}">
      <div class="fb-title">${title}</div>
      <div class="fb-line">正确答案：<b>${renderRichText(ansShow(q, h.correctAnswer))}</b></div>
      <div class="fb-line">你的答案：${esc(h.userAnswer || "（未作答）")}</div>
    </div>${explainHtml(q)}`;
}

function renderPracticeQuestion(view, p) {
  const cur = Math.max(0, Math.min(p.cursor == null ? p.pos : p.cursor, Math.max(p.pos, 0)));
  const isReview = cur < p.pos;   // 回看已作答的题（只读）
  const q = p.pool[cur];
  const idx = p.doneBefore + cur + 1;
  const scopeName = p.cfg.scope.type === "all" ? "全部科目混合" : (p.cfg.scope.name || "");

  let modeTxt = (p.wrong && p.fav) ? "收藏夹错题" : (p.wrong ? "错题复习" : (p.fav ? "收藏夹刷题" : "刷题"));
  if (p.cfg.typeLabel) modeTxt += ` · ${p.cfg.typeLabel}`;

  const canPrev = cur > 0 && !!p.history[cur - 1];
  const canNext = cur + 1 < p.pos;   // 回看模式下还能继续往前往后

  view.innerHTML = `
    <div class="practice-bar">
      <span class="badge badge-plain">${esc(modeTxt)}</span>
      <span class="small muted">${esc(scopeName)}</span>
      <div class="progress-wrap">
        <div class="progress-row">
          <div class="progress-view">${progressViewHtml(p)}</div>
          <button class="progress-toggle" id="progress-toggle" title="切换进度条显示方式">⇄</button>
        </div>
        <div class="progress-lbl">第 ${idx} / ${p.totalBase} 题</div>
      </div>
      <div class="session-stats">
        <span>答对 <span class="ok">${p.stats.correct}</span></span>
        <span>答错 <span class="no">${p.stats.wrong}</span></span>
      </div>
      ${accuracyPieHtml(p)}
    </div>
    <div class="card q-card">
      <div class="q-head">
        ${badgeHtml(q.label || q.type)}
        <span class="q-subject">${esc(q.subject)}</span>
        <span class="q-count">题库第 ${q.index + 1} 题</span>
        ${isReview ? '<span class="badge badge-plain">已作答 · 只读</span>' : ""}
        <span style="margin-left:auto"></span>
        ${flagHtml(q)}
      </div>
      <div class="q-text">${questionBodyHtml(q)}</div>
      ${isReview ? '<div id="review-body"></div>' : '<div id="answer-area"></div><div id="feedback-area"></div><div id="action-area"></div>'}
    </div>
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      ${isReview || canPrev
        ? `<button class="btn btn-ghost" id="prev-btn" ${isReview && !canPrev ? "disabled" : ""}>◀ 上一题</button>` : ""}
      ${isReview
        ? `<button class="btn btn-primary" id="resume-btn">▶ ${canNext ? "下一题" : "返回当前题"}</button>` : ""}
      <button class="btn btn-ghost" id="save-progress-btn">💾 保存进度（存一份，之后可找回）</button>
      <button class="btn btn-ghost" id="quit-btn">⏸ 退出练习（进度已实时保存）</button>
    </div>`;

  const quit = $("#quit-btn", view);
  quit.addEventListener("click", () => quitPractice(p));

  const saveBtn = $("#save-progress-btn", view);
  if (saveBtn) saveBtn.addEventListener("click", () => saveSessionPrompt(p));

  const progressToggle = $("#progress-toggle", view);
  if (progressToggle) progressToggle.addEventListener("click", () => {
    state.settings.progressStyle = (state.settings.progressStyle === "grid") ? "bar" : "grid";
    saveSettings();
    renderPracticeQuestion(view, p);
  });

  if (isReview) {
    // 只读回看已答题目
    const h = p.history[cur];
    if (h) $("#review-body", view).innerHTML = reviewHtmlFor(q, h, cur);
    const prev = $("#prev-btn", view);
    if (prev) prev.addEventListener("click", () => { p.cursor = cur - 1; render(); });
    const resume = $("#resume-btn", view);
    if (resume) resume.addEventListener("click", () => {
      p.cursor = canNext ? cur + 1 : p.pos;
      render();
    });
    return;
  }

  // 当前未答题（正常作答模式）
  const prevBtn = $("#prev-btn", view);
  if (prevBtn) prevBtn.addEventListener("click", () => { p.cursor = cur - 1; render(); });
  buildAnswerArea(view, p, q);
}

/* 用户答案的可读拼接（填空多空 / 数组） */
function fmtUserAnswer(val) {
  if (Array.isArray(val)) return val.map((v) => (v === "" ? "（空）" : v)).join(" ｜ ");
  return String(val == null ? "" : val);
}

function blankTagHtml(text) {
  /* 题干静态展示：把空位标记 【N】 渲染成占位标签；
     题干里没有【N】编号时，才把未编号的 ____ / （ ） 按出现顺序自动补编号 */
  const raw = String(text == null ? "" : text);
  let s = raw.replace(/(【\s*\d+\s*】)/g, (m) => `<span class="blank-tag">${esc(m)}</span>`);
  // 题干已有【N】编号空位时，不再把 () / （ ） / ____ 这些符号当成额外空位
  if (/【\s*\d+\s*】/.test(raw)) return s;
  const used = new Set();
  let next = 1;
  s = s.replace(/（\s*）|\(\s*\)|_{2,}/g, () => {
    while (used.has(next)) next++;
    const tag = `【${next}】`;
    used.add(next);
    return `<span class="blank-tag">${tag}</span>`;
  });
  return s;
}

function stemImagesHtml(images) {
  /* 题后配图：题干文字之后逐张显示 */
  if (!Array.isArray(images) || !images.length) return "";
  return `<div class="stem-imgs">${images.map((n) =>
    `<img class="stem-img" src="pictures/${encodeURI(n)}" alt="" loading="lazy" onerror="this.remove()">`).join("")}</div>`;
}

/* 正确率扇形图（SVG 环形）：放在「答对/答错」右边 */
function accuracyPieHtml(p) {
  const ok = Math.max(0, (p && p.stats && p.stats.correct) || 0);
  const no = Math.max(0, (p && p.stats && p.stats.wrong) || 0);
  const total = ok + no;
  if (!total) {
    return `<div class="acc-pie" title="还没有作答记录">
      <svg viewBox="0 0 36 36" class="acc-ring" aria-hidden="true">
        <circle class="acc-track" cx="18" cy="18" r="15.5" pathLength="100"></circle>
      </svg>
      <span class="acc-txt muted">—</span>
    </div>`;
  }
  const rate = Math.round((ok / total) * 1000) / 10;      // 保留一位小数
  const okLen = Math.max(0, Math.min(100, (ok / total) * 100));
  const noLen = Math.max(0, Math.min(100, 100 - okLen));
  return `<div class="acc-pie" title="正确率 ${rate}%（答对 ${ok} / 已答 ${total}）">
    <svg viewBox="0 0 36 36" class="acc-ring" aria-hidden="true">
      <circle class="acc-track" cx="18" cy="18" r="15.5" pathLength="100"></circle>
      <circle class="acc-ok" cx="18" cy="18" r="15.5" pathLength="100"
              stroke-dasharray="${okLen} ${100 - okLen}"></circle>
      <circle class="acc-no" cx="18" cy="18" r="15.5" pathLength="100"
              stroke-dasharray="${noLen} ${100 - noLen}"
              stroke-dashoffset="${-okLen}"></circle>
    </svg>
    <span class="acc-txt">${Math.round(rate)}%</span>
  </div>`;
}

/* 进度显示（两种样式，用 ⇄ 按钮切换）
   bar  ：缩短的进度条 + 百分比
   grid ：100 格，每格代表 1% 的题量，按该段的正确率着色
          绿 ≥80% / 黄 ≥60% / 橙 ≥40% / 红 <40%；未答的格子是灰的 */
function progressStats(p) {
  const total = Math.max(1, (p && p.totalBase) || 1);
  const ok = Math.max(0, (p && p.stats && p.stats.correct) || 0);
  const no = Math.max(0, (p && p.stats && p.stats.wrong) || 0);
  const answered = Math.min(total,
    Math.max(ok + no, (p.doneBefore || 0) + (p.pos || 0) + (p.answered ? 1 : 0)));
  return { total, ok, no, answered, pct: Math.round((answered / total) * 1000) / 10 };
}

function progressGridHtml(p) {
  const N = Math.max(1, (p.pool && p.pool.length) || (p.totalBase || 1));
  const hist = p.history || [];
  const cells = [];
  for (let c = 0; c < 100; c++) cells.push({ answered: 0, graded: 0, correct: 0 });
  const from = (p.doneBefore || 0);
  for (let i = 0; i < N; i++) {
    const h = hist[i];
    if (!h) continue;
    const cell = cells[Math.min(99, Math.floor((i * 100) / N))];
    cell.answered += 1;
    if (h.correct === true) { cell.graded += 1; cell.correct += 1; }
    else if (h.correct === false) { cell.graded += 1; }
  }
  const html = cells.map((c, idx) => {
    let cls = "pg-none";
    let tip = `${idx}% ～ ${idx + 1}%：还没做`;
    if (c.answered > 0) {
      if (!c.graded) {
        cls = "pg-other";
        tip = `${idx}% ～ ${idx + 1}%：已答 ${c.answered}（无对错）`;
      } else {
        const rate = c.correct / c.graded;
        cls = rate >= 0.8 ? "pg-g80" : rate >= 0.6 ? "pg-g60" : rate >= 0.4 ? "pg-g40" : "pg-g0";
        tip = `${idx}% ～ ${idx + 1}%：答对 ${c.correct} / ${c.graded}（${Math.round(rate * 100)}%）`;
      }
    }
    return `<i class="pg-cell ${cls}" title="${tip}"></i>`;
  }).join("");
  return `<div class="progress-grid">${html}</div>`;
}

function progressViewHtml(p) {
  const st = progressStats(p);
  const style = (state.settings && state.settings.progressStyle) || "bar";
  const pctText = `<span class="progress-pct">${Math.round(st.pct)}%</span>`;
  if (style === "grid") {
    return `${progressGridHtml(p)}${pctText}`;
  }
  return `<div class="progress-track" title="已答 ${st.answered} / ${st.total}（${st.pct}%）">
      <div class="progress-fill" style="width:${st.pct}%"></div>
    </div>${pctText}`;
}

function questionBodyHtml(q) {
  /* 题干渲染：行内/方括号图 + 题后 images 配图；填空题空位显示为占位标签 */
  const html = renderRichText(q.text);
  const body = q.type === "填空题" ? blankTagHtml(html) : html;
  return body + stemImagesHtml(q.images);
}

function buildAnswerArea(view, p, q) {
  const area = $("#answer-area", view);
  const submitAuto = (userAnswer) => submitAnswer(view, p, q, userAnswer);

  if (q.type === "判断题") {
    area.innerHTML = `
      <div class="tf-buttons">
        <button class="tf-btn t" data-v="正确">✓ 正确</button>
        <button class="tf-btn f" data-v="错误">✗ 错误</button>
      </div>`;
    $$(".tf-btn", area).forEach((b) => b.addEventListener("click", () => submitAuto(b.dataset.v)));
    return;
  }

  if (q.type === "单选题" || q.type === "多选题") {
    const single = q.type === "单选题";
    const autoSubmitSingle = single && !!state.settings.choiceAutoSubmit;  // 设置：单选点击即提交
    const opts = (q.options || []).map(([letter, text]) => `
      <label class="opt" data-letter="${letter}">
        <span class="opt-key">${letter}</span>
        <span class="opt-text">${renderRichText(text)}</span>
      </label>`).join("");
    const submitBtn = autoSubmitSingle
      ? ""
      : '<button class="btn btn-primary" id="choice-submit" disabled>提交答案</button>';
    area.innerHTML = `
      <div class="opt-list" id="opt-list">
        ${single && autoSubmitSingle ? '<div class="small muted" style="margin-bottom:4px">单选题：点击选项即直接提交</div>'
          : single ? "" : '<div class="small muted" style="margin-bottom:4px">多选题：点击选择所有正确答案后手动提交</div>'}
        ${opts}
      </div>
      ${submitBtn}`;
    const list = $("#opt-list", area);
    const submit = $("#choice-submit", area);
    let sel = new Set();
    const refreshSubmit = () => { if (submit) submit.disabled = single ? sel.size !== 1 : sel.size < 1; };
    $$(".opt", list).forEach((o) => {
      o.addEventListener("click", () => {
        const letter = o.dataset.letter;
        if (single) {
          sel = new Set([letter]);
          $$(".opt", list).forEach((x) => x.classList.toggle("selected", x.dataset.letter === letter));
          if (autoSubmitSingle) submitAuto(letter);
        } else {
          if (sel.has(letter)) { sel.delete(letter); o.classList.remove("selected"); }
          else { sel.add(letter); o.classList.add("selected"); }
        }
        refreshSubmit();
      });
    });
    if (submit) submit.addEventListener("click", () => {
      const ans = LETTERS.filter((l) => sel.has(l)).join("");
      if (!ans) { toast("请选择答案", "info"); return; }
      submitAuto(ans);
    });
    return;
  }

  if (q.type === "填空题") {
    if (q.wholeString) {
      // 整串模式：一次输入完整答案（旧数据/代码输出题），支持多行
      area.innerHTML = `<textarea class="answer-input" id="fill-input" rows="2"
          placeholder="请输入完整答案（可换行，Ctrl+Enter 提交）" autocomplete="off"
          style="width:100%;resize:vertical;min-height:60px"></textarea>
        <button class="btn btn-primary" id="text-submit" style="margin-top:8px">提交答案</button>`;
      const input = $("#fill-input", area);
      const submit = $("#text-submit", area);
      const doSubmit = () => {
        const v = input.value.trim();
        if (!v) { toast("请输入答案", "info"); return; }
        submitAuto(v);
      };
      submit.addEventListener("click", doSubmit);
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSubmit(); }
      });
    } else {
      // blankCount 由接口给出；万一缺失（旧进度/旧数据）就按题干【N】标记数兜底，避免只出一个空
      const n = q.blankCount || countBlanks(q.text) || 1;
      let boxes = "";
      for (let i = 1; i <= n; i++) boxes += `
        <div class="fill-row"><span class="fill-idx">第${i}空</span>
        <input class="answer-input" id="blank-${i}" data-blank="${i}" placeholder="填写答案" autocomplete="off" style="flex:1"></div>`;
      area.innerHTML = `<div class="fill-list">${boxes}</div>
        <button class="btn btn-primary" id="fill-submit" style="margin-top:8px">提交答案</button>`;
      const submit = $("#fill-submit", area);
      const doSubmit = () => {
        const vals = [];
        for (let i = 1; i <= n; i++) vals.push($(`#blank-${i}`, area).value.trim());
        if (vals.every((v) => v === "")) { toast("请至少填写一个空", "info"); return; }
        submitAuto(vals);
      };
      submit.addEventListener("click", doSubmit);
      $$("input[data-blank]", area).forEach((el) =>
        el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doSubmit(); } }));
    }
    return;
  }

  if (q.type === "计算题") {
    // 计算结果 / 代码输出都可能不止一行
    area.innerHTML = `<textarea class="answer-input" id="fill-input" rows="2"
        placeholder="请输入计算结果（可换行，Ctrl+Enter 提交）" autocomplete="off"
        style="width:100%;resize:vertical;min-height:60px"></textarea>
      <button class="btn btn-primary" id="text-submit" style="margin-top:8px">提交答案</button>`;
    const input = $("#fill-input", area);
    const submit = $("#text-submit", area);
    const doSubmit = () => {
      const v = input.value.trim();
      if (!v) { toast("请输入答案", "info"); return; }
      submitAuto(v);
    };
    submit.addEventListener("click", doSubmit);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSubmit(); }
    });
    return;
  }

  if (q.type === "简答题" || q.type === "证明题") {
    // 背诵模式：只显示题目，点「查看答案」看参考答案；不作答、不计对错
    const ansTxt = String(q.answerText != null && q.answerText !== "" ? q.answerText
      : (q.answer == null ? "" : q.answer));
    area.innerHTML = `
      <div class="study-bar" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary" id="reveal-answer">👀 查看答案</button>
        <span class="small muted">看完直接下一题，不计入对错</span>
      </div>
      <div id="reveal-area"></div>`;
    $("#reveal-answer", area).addEventListener("click", () => {
      const btn = $("#reveal-answer", area);
      if (btn) btn.remove();
      const box = $("#reveal-area", area);
      if (box) {
        box.innerHTML = `
          <div class="feedback neutral" style="margin-top:10px">
            <div class="fb-title">📖 参考答案</div>
            <div class="fb-line" style="white-space:pre-wrap;line-height:1.8">${renderRichText(ansTxt || "（无参考答案）")}</div>
          </div>${explainHtml(q)}`;
      }
      p.answered = true;
      p.history[p.pos] = { userAnswer: "", correct: null, correctAnswer: ansTxt };
      autosaveProgress(p);
      showNextButton(p, view);
    });
    return;
  }

  // 兜底：文本输入（不应出现）
  area.innerHTML = `<input class="answer-input" id="fill-input" placeholder="请输入答案" autocomplete="off">
    <button class="btn btn-primary" id="text-submit">提交答案</button>`;
  const input = $("#fill-input", area);
  const submit = $("#text-submit", area);
  const doSubmit = () => { const v = input.value.trim(); if (v) submitAuto(v); };
  submit.addEventListener("click", doSubmit);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") doSubmit(); });
}

/* 判分结果收尾：更新统计/历史/锁定输入/显示反馈/出现“下一题” */
function finishAnsweredResult(view, p, q, userAnswer, correct, correctText, fbEl, score) {
  const got = (score == null) ? (correct ? 1 : 0) : score;
  const partial = !correct && got > 0;
  p.stats.total += 1;
  if (correct) p.stats.correct += 1; else p.stats.wrong += 1;
  const s = p.subjects[q.subject] || (p.subjects[q.subject] = { total: 0, correct: 0, wrong: 0 });
  s.total += 1;
  if (correct) s.correct += 1; else s.wrong += 1;
  p.history[p.pos] = { userAnswer, correct, correctAnswer: correctText, score: got };

  const area = $("#answer-area", view);
  $$("button,input,textarea", area).forEach((el) => { el.disabled = true; });
  if (q.type === "判断题") {
    const correctVal = correctText === "正确" ? "正确" : "错误";
    $$(".tf-btn", area).forEach((b) => {
      const v = b.dataset.v;
      if (v === correctVal) b.classList.add("correct");
      else if (v === fmtUserAnswer(userAnswer)) b.classList.add("wrong");
    });
  } else if (q.type === "单选题" || q.type === "多选题") {
    const ansSet = new Set(String(correctText || "").toUpperCase().replace(/\s/g, "").split("").filter(Boolean));
    const userSet = new Set(String(userAnswer || "").toUpperCase().split("").filter(Boolean));
    $$(".opt", area).forEach((o) => {
      const letter = o.dataset.letter;
      if (ansSet.has(letter)) o.classList.add("correct");
      if (userSet.has(letter) && !ansSet.has(letter)) o.classList.add("wrong");
    });
  }
  if (fbEl) {
    fbEl.innerHTML = `
      <div class="feedback ${correct ? "correct" : (partial ? "neutral" : "wrong")}">
        <div class="fb-title">${correct ? "✅ 回答正确！" : (partial ? `🟡 部分正确（本题得 ${Math.round(got * 100)}%）` : "❌ 回答错误！")}</div>
        ${correct ? "" : `<div class="fb-line">正确答案：<b>${renderRichText(correctText)}</b></div>
        <div class="fb-line">你的答案：${esc(fmtUserAnswer(userAnswer))}</div>`}
        ${partial ? `<div class="hint">漏选按比例给分，错选零容忍；本题仍计入错题本。</div>` : ""}
      </div>${explainHtml(q)}`;
  }
  showNextButton(p, view);
  autosaveProgress(p);          // 每答完一题就存一次进度
}

function showNextButton(p, view) {
  const act = $("#action-area", view);
  const last = p.pos >= p.pool.length - 1;
  const canPrev = p.pos > 0 && !!p.history[p.pos - 1];
  act.innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap">
      ${canPrev ? '<button class="btn btn-ghost" id="prev-btn2">◀ 上一题</button>' : ""}
      <button class="btn btn-primary" id="next-btn" style="min-width:150px">${last ? "查看结果 🏁" : "下一题 →"}</button>
    </div>`;
  const prev = $("#prev-btn2", view);
  if (prev) prev.addEventListener("click", () => { p.cursor = p.pos - 1; render(); });
  $("#next-btn", view).addEventListener("click", () => {
    p.pos += 1; p.answered = false; p.cursor = p.pos;
    autosaveProgress(p);        // 切到下一题时也存一次（含本题已答、位置已推进）
    render();
  });
}

async function submitAnswer(view, p, q, userAnswer) {
  if (p.answered) return;
  p.answered = true;
  const data = await api("POST", "/api/answer", {
    subject: q.subject, index: q.index, answer: userAnswer,
    mode: p.wrong ? "wrong" : (p.fav ? "fav" : "all"),
  });
  if (data.auto === false) {
    // 简答不应走到这里（走 essay 流程）；兜底当跳过处理
    showNextButton(p, view);
    return;
  }
  finishAnsweredResult(view, p, q, userAnswer, data.correct, data.answer, $("#feedback-area", view), data.score);
}

async function finishPractice(p) {
  p.finished = true;
  p.endTime = fmtNow();
  // 累计用时定格：之后再刷新结果页/重试保存报告都不会继续涨
  p.elapsedMs = elapsedMsNow(p);
  p.stretchStart = Date.now();
  // 答完最后一题：清除实时进度文件（与终端版一致）
  try { await api("DELETE", "/api/progress"); } catch (e) { /* ignore */ }
  // 这组题做完了，对应的「已保存的进度」也一并删掉（报告已经留下了）
  if (p.sessionId) {
    try { await api("DELETE", `/api/sessions/${encodeURIComponent(p.sessionId)}`); } catch (e) { /* ignore */ }
    p.sessionId = "";
    p.sessionName = "";
  }
  // 每组完成自动保存报告
  if (p.stats.total > 0) await savePracticeReport(p);
}

async function savePracticeReport(p) {
  if (p.reportSaved || p.reportSaving) return !!p.reportSaved;
  p.reportSaving = true;
  try {
    const subjects = Object.entries(p.subjects).map(([name, s]) => ({ name, total: s.total, correct: s.correct, wrong: s.wrong }));
    const res = await api("POST", "/api/reports", {
      start_time: p.startTime, end_time: p.endTime, subjects,
      elapsed_seconds: Math.round(elapsedMsNow(p) / 1000),   // 每次刷题累加的时长
    });
    p.reportSaved = true;
    p.reportName = res.path || "";
    p.reportSaveFailed = false;
    toast("本次刷题报告已自动保存", "ok");
  } catch (e) { /* api 已提示 */ p.reportSaveFailed = true; }
  p.reportSaving = false;
  return !!p.reportSaved;
}

async function showReportModal(name) {
  let res;
  try {
    res = await api("GET", `/api/reports/${encodeURIComponent(name)}`);
  } catch (e) { return; }
  const m = openModal(`
    <div class="modal-head"><h3>刷题报告</h3><button class="modal-close">✕</button></div>
    <div class="modal-body"><pre class="report-content">${esc(res.content)}</pre></div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-act="close">关闭</button>
      <button class="btn btn-primary" data-act="goto">去「刷题报告」页</button>
    </div>`, "modal-lg");
  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  m.mask.addEventListener("click", (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "close") m.close();
    else if (act === "goto") { m.close(); navTo("reports"); }
  });
}

function renderPracticeResult(view, p) {
  const rate = p.stats.total > 0 ? Math.round((p.stats.correct / p.stats.total) * 100) : 0;
  const scopeName = p.cfg.scope.type === "all" ? "全部科目混合" : (p.cfg.scope.name || "");
  const subjCards = Object.entries(p.subjects).map(([name, s]) => `
    <div class="summary-subject">
      <div class="ss-name">${esc(name)}</div>
      <div class="small">共 ${s.total} 题 · 对 <span style="color:var(--green);font-weight:700">${s.correct}</span> · 错 <span style="color:var(--red);font-weight:700">${s.wrong}</span></div>
    </div>`).join("");

  const reportStatus = p.reportSaved
    ? `<div class="feedback correct">📄 报告已自动保存：${esc(p.reportName)}</div>`
    : p.reportSaveFailed
      ? `<div class="feedback wrong">自动保存报告失败，可点下方「重试保存报告」。</div>`
      : `<div class="small muted">正在自动保存本次报告…</div>`;

  const totalMin = Math.round(elapsedMsNow(p) / 60000);
  const spentTxt = totalMin >= 60
    ? `${Math.floor(totalMin / 60)} 小时 ${totalMin % 60} 分钟`
    : `${Math.max(1, totalMin)} 分钟`;

  view.innerHTML = `
    <div class="page-head"><h2>本次练习完成 🎉</h2><div class="sub">${esc(p.startTime)} ～ ${esc(p.endTime)} · 累计用时 ${spentTxt}</div></div>
    <div class="card" style="padding:22px 26px">
      <div style="display:flex;gap:26px;align-items:center;flex-wrap:wrap">
        <div style="text-align:center">
          <div style="font-size:46px;font-weight:800;color:${rate >= 60 ? "var(--green)" : "var(--orange)"}">${rate}%</div>
          <div class="small muted">正确率</div>
        </div>
        <div style="flex:1;min-width:200px">
          <div style="font-weight:700;font-size:17px">${esc(scopeName)} · ${(p.wrong && p.fav) ? "收藏夹错题" : (p.wrong ? "错题复习" : (p.fav ? "收藏夹刷题" : "刷题"))}</div>
          <div class="small muted">共 ${p.stats.total} 题，答对 ${p.stats.correct} 题，答错 ${p.stats.wrong} 题</div>
        </div>
      </div>
      ${Object.keys(p.subjects).length > 1 ? `<div class="summary-cards">${subjCards}</div>` : ""}
      <div style="margin-top:14px">${reportStatus}</div>
      <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap">
        <button class="btn btn-primary" id="report-view" style="${p.reportSaved ? "" : "display:none"}">📄 查看报告</button>
        <button class="btn btn-primary" id="report-retry" style="${p.reportSaveFailed ? "" : "display:none"}">↻ 重试保存报告</button>
        <button class="btn btn-ghost" id="again">再刷一组</button>
        <button class="btn btn-ghost" id="back-home">返回仪表盘</button>
      </div>
    </div>`;

  $("#again", view).addEventListener("click", () => { state.practice = null; navTo("practice"); });
  $("#back-home", view).addEventListener("click", () => { state.practice = null; invalidateOverview(); navTo("home"); });
  const viewBtn = $("#report-view", view);
  if (viewBtn) viewBtn.addEventListener("click", () => showReportModal(p.reportName));
  const retryBtn = $("#report-retry", view);
  if (retryBtn) retryBtn.addEventListener("click", async () => {
    await savePracticeReport(p);
    render();
  });

  // 自动保存成功：结果页首次出现时自动弹出报告一次
  if (p.reportSaved && !p.reportShown) {
    p.reportShown = true;
    showReportModal(p.reportName);
  }
}

/* —— 中途退出：保存进度 —— */

/* 退出时把当前进度写进「已保存的进度」：同一个会话反复退出只覆盖同一条 */
async function autoSaveSession(p) {
  const snap = practiceSnapshot(p);
  if (!snap) return null;
  snap.sessionId = p.sessionId || "";
  try {
    const res = await api("POST", "/api/sessions", {
      id: p.sessionId || "",
      name: p.sessionName || "",
      progress: snap,
    });
    p.sessionId = res.item.id;
    p.sessionName = res.item.name;
    return res.item;
  } catch (e) {
    return null;          // 自动保存失败不打断退出
  }
}

async function quitPractice(p) {
  if (!p || p.finished) { state.practice = null; navTo("home"); return; }
  const answeredCurrent = p.answered ? 1 : 0;
  const done = p.doneBefore + p.pos + answeredCurrent;
  const remainingCount = Math.max(0, p.pool.length - p.pos - answeredCurrent);

  const ok = await confirmModal({
    title: "退出练习",
    message: `已完成 ${done} / ${p.totalBase} 题。<br>`
      + `退出后会自动把进度存进「已保存的进度」，剩余 ${remainingCount} 题随时可以从那里继续。`,
    okText: "保存并退出",
  });
  if (!ok) return;

  await autosaveProgress(p);   // 退出前再存一次，确保停在最新一题
  const saved = await autoSaveSession(p);   // 同时存进「已保存的进度」
  state.practice = null;
  invalidateOverview();
  toast(saved ? `进度已保存「${saved.name}」` : "已退出（进度已实时保存）", saved ? "ok" : "info");
  navTo("home");
}

/* —— 手动保存进度快照（可以另存多份）—— */

/* 自动命名：科目|题目类型，如「数据库原理|全部题目」「数据结构|选择题」 */
function defaultSessionName(p, snap) {
  const typeName = {
    all: "全部题目", by_type_tf: "判断题", by_type_choice: "选择题",
    by_type_fill: "填空题", by_type_essay: "简答/证明",
  };
  const subject = (snap && snap.subject) || "刷题";
  const label = typeName[p.modeKey] || (p.cfg && p.cfg.typeLabel) || "全部题目";
  const suffix = (p.wrong && p.fav) ? "（收藏夹错题）" : (p.wrong ? "（错题复习）" : (p.fav ? "（收藏夹）" : ""));
  return `${subject}|${label}${suffix}`;
}

async function saveSessionPrompt(p) {
  const snap = practiceSnapshot(p);
  if (!snap) { toast("题目都已答完，没有可保存的进度", "info"); return; }
  const doneCount = (snap.done || []).length;
  const defaultName = p.sessionName || defaultSessionName(p, snap);
  const name = await promptModal({
    title: p.sessionId ? "更新这份进度" : "保存这次进度",
    label: "给这份进度起个名字（方便以后找回）",
    value: defaultName,
    okText: "保存",
  });
  if (name === null) return;
  try {
    const res = await api("POST", "/api/sessions", {
      id: p.sessionId || "", name, progress: snap,
    });
    p.sessionId = res.item.id;
    p.sessionName = res.item.name;
    toast(`已保存「${res.item.name}」，可在「开始刷题」页找回`, "ok");
    invalidateOverview();
  } catch (e) { /* api 已提示 */ }
}

/* 从已保存的进度恢复 */
async function resumeSavedSession(id, name) {
  // 先确认、再覆盖：确认前绝不能动当前进度
  // （之前是先 restore 再确认，用户点「取消」时当前进度已经被替换掉了）
  const ok = await confirmModal({
    title: "继续这份进度",
    message: `确定用「${esc(name || "已保存的进度")}」替换当前进度吗？<br>`
      + `当前未完成的刷题进度会被这份快照替换，替换后找不回来——建议先点「保存进度」存一份再切。`,
    okText: "替换并继续",
  });
  if (!ok) return;
  try {
    const res = await api("POST", `/api/sessions/${encodeURIComponent(id)}/restore`);
    // 带上这份快照的 id：之后退出会覆盖它自己，而不是又存一份新的
    await startPracticeSession(null, { progress: res.progress, sessionId: id, sessionName: name || "" });
  } catch (e) { /* api 已提示 */ }
}

async function deleteSavedSession(id, name) {
  const ok = await confirmModal({
    title: "删除这份进度",
    message: `确定删除「${esc(name || "")}」吗？删除后无法找回。`,
    okText: "删除", danger: true,
  });
  if (!ok) return;
  try {
    await api("DELETE", `/api/sessions/${encodeURIComponent(id)}`);
    toast("已删除", "ok");
    render();
  } catch (e) { /* api 已提示 */ }
}

/* —— 继续答题 —— */

async function startResumeSession() {
  const pr = await api("GET", "/api/progress");
  if (!pr.exists) { toast("没有可继续的进度", "info"); return; }
  if (!pr.progress || !(pr.progress.remaining || []).length) {
    await api("DELETE", "/api/progress");
    toast("进度为空，已清除", "info");
    render();
    return;
  }
  await startPracticeSession(null, { progress: pr.progress });
}

/* ============================================================
   错题本
   ============================================================ */

async function renderWrong(view) {
  const f = state.wrongFilter;
  const params = new URLSearchParams();
  if (f.subject && f.subject !== "全部科目") params.set("subject", f.subject);
  const data = await api("GET", `/api/wrong?${params.toString()}`);
  const all = data.items;

  const subjectCounts = {};
  all.forEach((r) => { subjectCounts[r.subject] = (subjectCounts[r.subject] || 0) + 1; });
  const subjects = Object.keys(subjectCounts).sort();
  const typeCounts = {};
  all.forEach((r) => { typeCounts[r.question_type] = (typeCounts[r.question_type] || 0) + 1; });
  const types = Object.keys(typeCounts).sort();

  let shown = all;
  if (f.subject !== "全部科目") shown = shown.filter((r) => r.subject === f.subject);
  if (f.type !== "全部") shown = shown.filter((r) => r.question_type === f.type);

  const chipSubject = `<button class="chip ${f.subject === "全部科目" ? "active" : ""}" data-k="subject" data-v="全部科目">全部科目 (${all.length})</button>` +
    subjects.map((s) => `<button class="chip ${f.subject === s ? "active" : ""}" data-k="subject" data-v="${esc(s)}">${esc(s)} (${subjectCounts[s]})</button>`).join("");
  const chipType = `<button class="chip ${f.type === "全部" ? "active" : ""}" data-k="type" data-v="全部">全部题型</button>` +
    types.map((t) => `<button class="chip ${f.type === t ? "active" : ""}" data-k="type" data-v="${esc(t)}">${esc(t)} (${typeCounts[t]})</button>`).join("");

  const rows = shown.length === 0
    ? `<div class="empty"><div class="big">${all.length === 0 ? "🎉" : "🔍"}</div>${all.length === 0 ? "错题本是空的，继续保持！" : "没有符合条件的错题记录。"}</div>`
    : shown.map((r) => `
      <div class="wrong-item" data-idx="${r.index}">
        <div class="wrong-head">
          <input type="checkbox" class="wrong-check" data-idx="${r.index}" title="选中后可批量删除"
            style="flex:0 0 auto;width:16px;height:16px;cursor:pointer">
          ${badgeHtml(r.question_type)}
          <span class="q-subject">${esc(r.subject)}</span>
          ${r.found ? "" : '<span class="stale-tip">题目已不在题库中</span>'}
          <div class="wrong-actions">
            ${r.found ? `<button class="btn btn-sm btn-ghost" data-a="review">复习本题</button>` : ""}
            <button class="btn btn-sm btn-red-ghost" data-a="del">删除</button>
          </div>
        </div>
        <div class="wrong-text clamped" data-a="expand">${renderRichText(r.question_text)}</div>
        <div class="wrong-answer-line">
          <span>我的答案 <span class="wa-wrong">${esc(r.wrong_answer || "（空）")}</span></span>
          <span>正确答案 <span class="wa-correct">${renderRichText(r.correct_answer || "（空）")}</span></span>
          <span class="wa-time">🕐 ${esc(r.timestamp || "")}</span>
        </div>
      </div>`).join("");

  view.innerHTML = `
    <div class="page-head">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h2>错题本</h2><div class="sub">共 ${all.length} 条错题记录（复习中答对会自动移除）</div></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <label class="small" style="display:flex;align-items:center;gap:4px;cursor:pointer">
            <input type="checkbox" id="wrong-check-all"> 全选
          </label>
          <button class="btn btn-red-ghost" id="btn-del-checked" ${shown.length === 0 ? "disabled" : ""}>删除所选</button>
          <button class="btn btn-ghost" id="btn-export-wrong" ${all.length === 0 ? "disabled" : ""}>⬇ 导出</button>
          <button class="btn btn-primary" id="btn-review-all" ${all.length === 0 ? "disabled" : ""}>▶ 复习全部错题</button>
          <button class="btn btn-red-ghost" id="btn-clear-all" ${all.length === 0 ? "disabled" : ""}>清空错题本</button>
        </div>
      </div>
    </div>
    <div class="filter-chips">${chipSubject}</div>
    <div class="filter-chips">${chipType}</div>
    ${rows}`;

  $$(".chip", view).forEach((c) => c.addEventListener("click", () => {
    const k = c.dataset.k, v = c.dataset.v;
    if (k === "subject") f.subject = v;
    if (k === "type") f.type = v;
    render();
  }));

  /* 错题本：多选删除 */
  const wrongChecks = () => $$(".wrong-check", view);
  const syncWrongSel = () => {
    const checks = wrongChecks();
    const n = checks.filter((c) => c.checked).length;
    const delBtn = $("#btn-del-checked", view);
    if (delBtn) {
      delBtn.disabled = n === 0;
      delBtn.textContent = n ? `删除所选（${n}）` : "删除所选";
    }
    const chkAll = $("#wrong-check-all", view);
    if (chkAll) chkAll.checked = checks.length > 0 && n === checks.length;
  };
  const wrongChkAll = $("#wrong-check-all", view);
  if (wrongChkAll) wrongChkAll.addEventListener("change", () => {
    wrongChecks().forEach((c) => { c.checked = wrongChkAll.checked; });
    syncWrongSel();
  });
  const wrongDelChecked = $("#btn-del-checked", view);
  if (wrongDelChecked) wrongDelChecked.addEventListener("click", async () => {
    const idxs = wrongChecks().filter((c) => c.checked).map((c) => Number(c.dataset.idx));
    if (!idxs.length) return;
    const ok = await confirmModal({
      title: "删除选中的错题记录",
      message: `确定删除选中的 <b>${idxs.length}</b> 条错题记录吗？删除后无法找回。`,
      okText: "删除", danger: true,
    });
    if (!ok) return;
    try {
      await api("DELETE", `/api/wrong?indexes=${idxs.join(",")}`);
    } catch (err) { return; }
    toast(`已删除 ${idxs.length} 条错题记录`, "ok");
    invalidateOverview();
    render();
  });

  view.onclick = async (e) => {
    const chk = e.target && e.target.closest ? e.target.closest(".wrong-check") : null;
    if (chk) { syncWrongSel(); return; }
    const expandEl = e.target.closest("[data-a='expand']");
    if (expandEl) { expandEl.classList.toggle("clamped"); return; }

    const btn = e.target.closest("[data-a]");
    if (!btn) return;
    const a = btn.dataset.a;
    const itemEl = btn.closest(".wrong-item");
    if (!itemEl) return;
    const idx = Number(itemEl.dataset.idx);
    const rec = all.find((x) => x.index === idx);
    if (!rec) return;

    if (a === "del") {
      if (await confirmModal({ title: "删除错题记录", message: `确定删除【${esc(rec.subject)}】的这条错题记录吗？`, okText: "删除", danger: true })) {
        await api("DELETE", `/api/wrong?index=${idx}`);
        toast("已删除", "ok");
        invalidateOverview();
        render();
      }
    } else if (a === "review") {
      await openPracticeConfig({ scope: { type: "subject", name: rec.subject }, wrong: true });
    }
  };

  $("#btn-review-all", view).addEventListener("click", () => {
    // 按当前筛选的科目/题型复习，而不是一律「全部错题」
    const scope = f.subject && f.subject !== "全部科目"
      ? { type: "subject", name: f.subject }
      : { type: "all" };
    const modeMap = {
      "判断题": "by_type_tf", "单选题": "by_type_choice", "多选题": "by_type_choice",
      "填空题": "by_type_fill", "简答题": "by_type_essay", "证明题": "by_type_essay",
    };
    openPracticeConfig({ scope, wrong: true, mode: modeMap[f.type] || "all" });
  });

  const exportWrongBtn = $("#btn-export-wrong", view);
  if (exportWrongBtn) exportWrongBtn.addEventListener("click", () => {
    openExportModal({
      kind: "wrong",
      subject: f.subject && f.subject !== "全部科目" ? f.subject : "",
      title: "错题本",
    });
  });
  $("#btn-clear-all", view).addEventListener("click", async () => {
    const ok = await confirmModal({
      title: "清空整个错题本",
      message: "此操作将删除<b>全部</b>错题记录，不可恢复！<br>确认要清空吗？",
      okText: "确认清空",
      danger: true,
    });
    if (ok) {
      await api("DELETE", "/api/wrong?all=1");
      toast("错题本已清空", "ok");
      invalidateOverview();
      render();
    }
  });
}

/* ============================================================
   收藏夹（可以建多个；同一道题可同时属于多个收藏夹）
   ============================================================ */

/* 搜索归一化：去掉所有空白并转小写（与后端 keyword_matches 一致，多行题干也能跨行搜） */
function normSearchText(s) {
  return String(s == null ? "" : s).replace(/[\s\u3000\u00a0\u200b]+/g, "").toLowerCase();
}

async function renderFavorites(view) {
  const f = state.favFilter;
  if (!f.folder) f.folder = "all";
  const favList = await api("GET", "/api/favorites");
  const folders = (favList && favList.folders) || [];
  if (f.folder !== "all" && !folders.some((x) => x.id === f.folder)) f.folder = "all";
  const curFolder = f.folder === "all" ? null : folders.find((x) => x.id === f.folder);

  // 取当前收藏夹（或全部收藏）的题目
  let all = [];
  if (f.folder === "all") {
    // 全部收藏 = 所有收藏夹里题目的并集（flag_star 与收藏夹同步）
    for (let page = 1; page <= 50; page++) {
      const data = await api("GET", `/api/questions?flags=star&pageSize=2000&page=${page}`);
      const got = (data && data.items) || [];
      all.push(...got);
      if (!got.length || all.length >= (data.total || 0)) break;
    }
  } else {
    const d = await api("GET", `/api/favorites/${encodeURIComponent(f.folder)}`);
    all = ((d && d.items) || []).filter((r) => r.found && r.question).map((r) => r.question);
  }

  const subjectCounts = {};
  all.forEach((it) => { subjectCounts[it.subject] = (subjectCounts[it.subject] || 0) + 1; });
  const subjects = Object.keys(subjectCounts).sort();
  const typeCounts = {};
  all.forEach((it) => { typeCounts[it.label] = (typeCounts[it.label] || 0) + 1; });
  const types = Object.keys(typeCounts).sort();

  let shown = all;
  if (f.subject !== "全部科目") shown = shown.filter((it) => it.subject === f.subject);
  if (f.type !== "全部") shown = shown.filter((it) => it.label === f.type);
  if (f.keyword) {
    const kw = normSearchText(f.keyword);
    if (kw) shown = shown.filter((it) => normSearchText(it.text).includes(kw));
  }
  if (f.cross) shown = shown.filter((it) => it.flag_cross);

  const folderChips = `
    <button class="chip ${f.folder === "all" ? "active" : ""}" data-k="folder" data-v="all">全部收藏 (${favList.total || 0})</button>` +
    folders.map((x) => `<button class="chip ${f.folder === x.id ? "active" : ""}" data-k="folder" data-v="${esc(x.id)}">${esc(x.name)} (${x.count})</button>`).join("") +
    `<button class="chip" data-k="new-folder" data-v="1">＋ 新建收藏夹</button>`;
  const chipSubject = `<button class="chip ${f.subject === "全部科目" ? "active" : ""}" data-k="subject" data-v="全部科目">全部科目 (${all.length})</button>` +
    subjects.map((s) => `<button class="chip ${f.subject === s ? "active" : ""}" data-k="subject" data-v="${esc(s)}">${esc(s)} (${subjectCounts[s]})</button>`).join("");
  const chipType = `<button class="chip ${f.type === "全部" ? "active" : ""}" data-k="type" data-v="全部">全部题型</button>` +
    types.map((t) => `<button class="chip ${f.type === t ? "active" : ""}" data-k="type" data-v="${esc(t)}">${esc(t)} (${typeCounts[t]})</button>`).join("");

  const crossCount = all.filter((it) => it.flag_cross).length;
  const chipFlag = `<button class="chip ${!f.cross ? "active" : ""}" data-k="cross" data-v="">全部标记</button>` +
    `<button class="chip ${f.cross ? "active" : ""}" data-k="cross" data-v="1">❌ 带红叉 (${crossCount})</button>`;
  const rows = shown.length === 0
    ? `<div class="empty"><div class="big">${all.length === 0 ? "⭐" : "🔍"}</div>${all.length === 0
        ? (f.folder === "all" ? "还没有收藏的题目：在题目上点 ⭐ 即可选收藏夹加入。" : "这个收藏夹还是空的：在题目上点 ⭐ 选它即可加入。")
        : (f.keyword ? `没搜到含「${esc(f.keyword)}」的收藏题目。` : "没有符合条件的收藏题目。")}</div>`
    : shown.map((it) => `
      <div class="wrong-item" data-subj="${esc(it.subject)}" data-idx="${it.index}">
        <div class="wrong-head">
          ${badgeHtml(it.label)}
          <span class="q-subject">${esc(it.subject)}</span>
          <span class="q-count">题库第 ${it.index + 1} 题</span>
          ${flagHtml(it)}
          <div class="wrong-actions">
            <button class="btn btn-sm btn-ghost" data-a="review">复习本题</button>
            <button class="btn btn-sm btn-ghost" data-a="pick">收藏夹…</button>
            <button class="btn btn-sm btn-red-ghost" data-a="unstar">${curFolder ? "移出本收藏夹" : "取消收藏"}</button>
          </div>
        </div>
        <div class="wrong-text">${questionBodyHtml(it)}</div>
        <div class="wrong-answer-line">
          <span>正确答案 <span class="wa-correct">${renderRichText(ansShow(it, it.answer))}</span></span>
        </div>
      </div>`).join("");

  view.innerHTML = `
    <div class="page-head">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div>
          <h2>收藏夹</h2>
          <div class="sub">共 ${folders.length} 个收藏夹 · 已收藏 ${favList.total || 0} 题${shown.length !== all.length ? ` · 当前显示 ${shown.length} 题` : ""}（同一题可加入多个收藏夹）</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${curFolder ? `<button class="btn btn-ghost" id="btn-fav-rename">✎ 重命名</button>` : ""}
          ${curFolder ? `<button class="btn btn-red-ghost" id="btn-fav-delete">删除收藏夹</button>` : ""}
          <button class="btn btn-primary" id="btn-fav-review-all" ${all.length === 0 ? "disabled" : ""}>▶ 复习${curFolder ? "本收藏夹" : "全部收藏"}</button>
        </div>
      </div>
    </div>
    <div class="search-bar">
      <input class="search-input" id="fav-kw" placeholder="搜索收藏题目…（忽略空格与换行，多行题干可跨行搜）" value="${esc(f.keyword)}">
      <button class="btn btn-primary" id="btn-fav-search">搜索</button>
      ${f.keyword ? `<button class="btn btn-ghost" id="btn-fav-search-clear">清除搜索</button>` : ""}
    </div>
    <div class="filter-chips">${folderChips}</div>
    <div class="filter-chips">${chipSubject}</div>
    <div class="filter-chips">${chipType}</div>
    <div class="filter-chips">${chipFlag}</div>
    ${rows}`;

  $$(".chip", view).forEach((c) => c.addEventListener("click", async () => {
    const k = c.dataset.k, v = c.dataset.v;
    if (k === "new-folder") {
      const name = await promptModal({
        title: "新建收藏夹", label: "收藏夹名称", value: "",
        okText: "新建",
      });
      if (name === null) return;
      let res;
      try { res = await api("POST", "/api/favorites", { name }); } catch (e) { return; }
      f.folder = res.folder.id;
      toast(`已新建收藏夹「${res.folder.name}」`, "ok");
      render();
      return;
    }
    if (k === "folder") { f.folder = v; f.subject = "全部科目"; f.type = "全部"; f.keyword = ""; f.cross = false; }
    if (k === "subject") f.subject = v;
    if (k === "type") f.type = v;
    if (k === "cross") f.cross = v === "1";
    render();
  }));

  const favKw = $("#fav-kw", view);
  if (favKw) {
    const doFavSearch = () => { f.keyword = favKw.value.trim(); render(); };
    const btnFavSearch = $("#btn-fav-search", view);
    if (btnFavSearch) btnFavSearch.addEventListener("click", doFavSearch);
    favKw.addEventListener("keydown", (e) => { if (e.key === "Enter") doFavSearch(); });
    const btnFavClear = $("#btn-fav-search-clear", view);
    if (btnFavClear) btnFavClear.addEventListener("click", () => { f.keyword = ""; render(); });
  }

  view.onclick = async (e) => {
    const btn = e.target.closest("[data-a]");
    if (!btn) return;
    const itemEl = btn.closest(".wrong-item");
    if (!itemEl) return;
    const subj = itemEl.dataset.subj;
    const idx = Number(itemEl.dataset.idx);
    if (btn.dataset.a === "pick") {
      openFavoritePicker(subj, idx, null);
      return;
    }
    if (btn.dataset.a === "unstar") {
      if (curFolder) {
        // 只从当前收藏夹移出
        let of;
        try { of = await api("GET", `/api/favorites/of?subject=${encodeURIComponent(subj)}&index=${idx}`); }
        catch (err) { return; }
        const ids = ((of && of.folderIds) || []).filter((x) => x !== curFolder.id);
        try {
          await api("POST", "/api/favorites/assign", { subject: subj, index: idx, folderIds: ids });
        } catch (err) { return; }
        toast(`已移出「${curFolder.name}」`, "ok");
      } else {
        try {
          await api("POST", "/api/favorites/assign", { subject: subj, index: idx, folderIds: [] });
        } catch (err) { return; }
        toast("已从所有收藏夹移出", "ok");
      }
      invalidateOverview();
      render();
      return;
    }
    if (btn.dataset.a === "review") {
      if (curFolder) {
        await openPracticeConfig({ scope: { type: "subject", name: subj }, fav: curFolder.id });
      } else {
        await openPracticeConfig({ scope: { type: "subject", name: subj }, fav: true });
      }
    }
  };

  const renameBtn = $("#btn-fav-rename", view);
  if (renameBtn && curFolder) renameBtn.addEventListener("click", async () => {
    const name = await promptModal({
      title: "重命名收藏夹", label: "新的名称", value: curFolder.name,
      okText: "保存",
    });
    if (name === null) return;
    try { await api("POST", "/api/favorites/rename", { id: curFolder.id, name }); } catch (e) { return; }
    toast("已重命名", "ok");
    render();
  });

  const delBtn = $("#btn-fav-delete", view);
  if (delBtn && curFolder) delBtn.addEventListener("click", async () => {
    const ok = await confirmModal({
      title: "删除收藏夹",
      message: `确定删除收藏夹「${esc(curFolder.name)}」吗？<br>只删这个收藏夹，题目本身和其他收藏夹都不受影响。`,
      okText: "删除", danger: true,
    });
    if (!ok) return;
    try { await api("DELETE", `/api/favorites?id=${encodeURIComponent(curFolder.id)}`); } catch (e) { return; }
    toast("收藏夹已删除", "ok");
    f.folder = "all";
    invalidateOverview();
    render();
  });

  $("#btn-fav-review-all", view).addEventListener("click", () => {
    const scope = f.subject && f.subject !== "全部科目"
      ? { type: "subject", name: f.subject }
      : { type: "all" };
    const modeMap = {
      "判断题": "by_type_tf", "单选题": "by_type_choice", "多选题": "by_type_choice",
      "填空题": "by_type_fill", "简答题": "by_type_essay", "证明题": "by_type_essay",
    };
    openPracticeConfig({ scope, fav: curFolder ? curFolder.id : true, mode: modeMap[f.type] || "all" });
  });
}

/* ============================================================
   题库管理
   ============================================================ */

async function renderLibrary(view) {
  const f = state.libFilter;
  const ov = await getOverview();
  const allSubjects = ov.grades.flatMap((g) => g.subjects);
  const favList = await api("GET", "/api/favorites");
  const folders = (favList && favList.folders) || [];
  if (f.folder && !folders.some((x) => x.id === f.folder)) f.folder = "";

  const params = new URLSearchParams();
  if (f.subject !== "全部科目") params.set("subject", f.subject);
  if (f.keyword) params.set("keyword", f.keyword);
  if (f.type && f.type !== "全部") params.set("type", f.type);
  if (f.flags) params.set("flags", f.flags);
  if (f.folder) params.set("folder", f.folder);
  params.set("page", String(f.page));
  params.set("pageSize", "20");
  const data = await api("GET", `/api/questions?${params.toString()}`);
  const pageSize = 20;
  const pages = Math.max(1, Math.ceil(data.total / pageSize));

  const selSubj = f.subject !== "全部科目" ? f.subject : "";
  const selInfo = allSubjects.find((x) => x.name === selSubj);
  const selCnt = selInfo ? selInfo.questionCount : 0;

  /* 批量勾选状态：以 subject|index 为键，每次重新渲染重置（换页/筛选后清空） */
  const selSet = new Set();
  state.libSel = selSet;
  const selKey = (subj, idx) => `${subj}|${idx}`;

  const sideList = `<button class="subj-item ${f.subject === "全部科目" ? "active" : ""}" data-subj="全部科目">
      <span>全部科目</span><span class="cnt">${ov.totalQuestions} 题</span></button>` +
    allSubjects.map((s) => `
      <button class="subj-item ${f.subject === s.name ? "active" : ""}" data-subj="${esc(s.name)}">
        <span>${esc(s.name)}</span><span class="cnt">${s.questionCount} 题</span>
      </button>`).join("");

  const rows = data.items.length === 0
    ? `<div class="empty"><div class="big">🔍</div>${(data.total === 0 && !f.keyword) ? "该范围还没有题目，点右上角「录入题目」添加。" : "没有符合条件的题目。"}</div>`
    : data.items.map((it) => `
      <div class="q-row" data-subj="${esc(it.subject)}" data-idx="${it.index}">
        <div class="q-row-head">
          <input type="checkbox" class="row-check" data-sel="${esc(selKey(it.subject, it.index))}" title="选择删除">
          <span class="idx">#${it.index + 1}</span>
          ${badgeHtml(it.label)}
          <span class="q-subject">${esc(it.subject)}</span>
          <span class="q-preview" data-a="expand">${esc(it.text.replace(/\n/g, " "))}</span>
          ${flagHtml(it)}
          <div class="q-row-actions">
            <button class="btn btn-sm btn-ghost" data-a="edit">编辑</button>
            <button class="btn btn-sm btn-red-ghost" data-a="del">删除</button>
          </div>
        </div>
      </div>`).join("");

/* 新建科目：选择年级 + 输入科目名，创建后立刻出现在左侧列表 */
function openNewSubjectModal(ov, current) {
  const grades = ov.grades.map((g) => g.name);
  const curGrade = (ov.grades.find((g) => (g.subjects || []).some((s) => s.name === current)) || {}).name || grades[0] || "大二上";
  const m = openModal(`
    <div class="modal-head"><h3>新建科目</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-group">
        <label>所属年级</label>
        <select class="answer-input" id="ns-grade">
          ${grades.map((g) => `<option value="${esc(g)}" ${g === curGrade ? "selected" : ""}>${esc(g)}</option>`).join("")}
        </select>
      </div>
      <div class="form-group">
        <label>科目名称</label>
        <input class="answer-input" id="ns-name" placeholder="例如：概率论与数理统计" maxlength="40" autocomplete="off">
      </div>
      <p class="small muted">创建后会在左侧科目列表里出现（0 题），可直接点「＋ 录入题目」往里加题。</p>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-act="cancel">取消</button>
      <button class="btn btn-primary" data-act="ok">创建</button>
    </div>`);
  const nameEl = $("#ns-name", m.mask);
  setTimeout(() => { if (nameEl) nameEl.focus(); }, 50);

  const doCreate = async () => {
    const name = (nameEl.value || "").trim();
    const grade = $("#ns-grade", m.mask).value;
    if (!name) { toast("请输入科目名称", "info"); return; }
    try {
      await api("POST", "/api/subjects", { grade, name });
    } catch (e) { return; }
    m.close();
    toast(`已创建科目「${name}」`, "ok");
    state.libFilter.subject = name;
    state.libFilter.page = 1;
    render();
  };

  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  m.mask.addEventListener("click", (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "cancel") m.close();
    if (act === "ok") doCreate();
  });
  nameEl.addEventListener("keydown", (e) => { if (e.key === "Enter") doCreate(); });
}

/* 原始字节上传（文件导入用；api() 只支持 JSON） */
async function apiRaw(path, buf, contentType = "application/octet-stream") {
  let res;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": contentType }, body: buf });
  } catch (e) {
    toast("网络错误：无法连接本地服务", "err");
    throw e;
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* 非 JSON */ }
  if (!res.ok || (data && data.ok === false)) {
    const msg = (data && data.error) ? data.error : `请求失败 (${res.status})`;
    toast(msg, "err");
    throw new Error(msg);
  }
  return data;
}

/* 导出弹窗（题库 / 错题本 / 试卷共用） */
function openExportModal({ kind, subject, indexes, title }) {
  const isPaper = kind === "paper";
  const label = title || (kind === "wrong" ? "错题本" : kind === "paper" ? "本次试卷" : subject || "题库");
  const buildUrl = (fmt, answers) => {
    const p = new URLSearchParams();
    p.set("format", fmt);
    p.set("answers", answers ? "1" : "0");
    if (subject) p.set("subject", subject);
    if (kind === "bank") return `/api/export/bank?${p}`;
    if (kind === "wrong") return `/api/export/wrong?${p}`;
    p.set("indexes", (indexes || []).join(","));
    return `/api/export/paper?${p}`;
  };

  const m = openModal(`
    <div class="modal-head"><h3>⬇ 导出 · ${esc(label)}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-group">
        <label>文件格式</label>
        <label class="small" style="display:flex;gap:8px;align-items:center;margin-bottom:6px">
          <input type="radio" name="ex-fmt" value="html" checked>
          <b>打印版 HTML</b> —— 排版好、图片内嵌，浏览器打开后 Ctrl+P 可直接另存 PDF
        </label>
        <label class="small" style="display:flex;gap:8px;align-items:center">
          <input type="radio" name="ex-fmt" value="md">
          <b>Markdown</b> —— 纯文本，方便贴进笔记软件或发给别人
        </label>
      </div>
      <div class="form-group">
        <label style="display:flex;gap:8px;align-items:center;font-weight:400">
          <input type="checkbox" id="ex-answers" ${isPaper ? "" : "checked"}>
          ${isPaper ? "含答案（教师版；不勾选是学生版）" : "包含答案"}
        </label>
      </div>
      <div class="small muted">导出的文件会直接下载到浏览器的下载目录。</div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-act="cancel">取消</button>
      <button class="btn btn-primary" id="ex-download">下载</button>
    </div>`, "modal-sm");

  $("#ex-download", m.mask).addEventListener("click", () => {
    const fmtEl = $$('input[name="ex-fmt"]', m.mask).find((x) => x.checked);
    const fmt = fmtEl ? fmtEl.value : "html";
    const answers = $("#ex-answers", m.mask).checked;
    const a = document.createElement("a");
    a.href = buildUrl(fmt, answers);
    a.download = "";
    document.body.appendChild(a);
    a.click();
    a.remove();
    m.close();
    toast("正在生成文件，稍等片刻…", "ok");
  });

  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  m.mask.addEventListener("click", (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "cancel") m.close();
  });
}

/* 草稿预览表格（文件导入 / AI 解析共用） */
function draftPreviewHtml(drafts) {
  const rows = drafts.map((d, i) => {
    const ans = typeof d.answer === "string"
      ? d.answer
      : (d.answer && d.answer.items ? d.answer.items.map((x) => (x.accept || []).join("/")).join(" / ") : "");
    const warn = d.aiFilled ? ' <span title="答案由 AI 补出，请核对" style="color:var(--orange)">⚠</span>' : "";
    return `<tr>
      <td><input type="checkbox" class="fi-check" data-i="${i}" checked></td>
      <td>${esc(d.type)}</td>
      <td>${esc(String(d.text || "").replace(/\[[^\]]+\]/g, "［图］").slice(0, 60))}</td>
      <td>${esc(String(ans).slice(0, 40))}${warn}</td>
    </tr>`;
  }).join("");
  return `<table class="rec-table" style="width:100%">
      <thead><tr><th style="width:34px"></th><th style="width:76px">题型</th><th>题干</th><th style="width:220px">答案</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function pickedDrafts(mask, drafts) {
  const out = [];
  $$(".fi-check", mask).forEach((cb) => { if (cb.checked) out.push(drafts[Number(cb.dataset.i)]); });
  return out;
}

/* 导入题目：粘贴文本或上传文件 → AI / 规则解析 → 勾选入库 */
async function openImportModal(ov, currentSubject) {
  const subjects = ov.grades.flatMap((g) => g.subjects).map((s) => s.name);
  let cfg = null;
  try { cfg = await api("GET", "/api/ai/config"); } catch (e) { cfg = null; }
  let hasKey = !!(cfg && cfg.configured);
  const keyHint = () => (hasKey
    ? `已保存 ${esc((cfg && cfg.key) || "")}（留空则沿用它）`
    : "未配置 —— 用你自己的 DeepSeek 密钥，只存在本机");

  const m = openModal(`
    <div class="modal-head"><h3>📥 导入题目</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-group">
        <label>导入到科目</label>
        <select class="answer-input" id="im-subject">
          ${subjects.map((s) => `<option value="${esc(s)}" ${s === currentSubject ? "selected" : ""}>${esc(s)}</option>`).join("")}
        </select>
      </div>

      <div class="form-group">
        <label>题目来源</label>
        <div class="tabs" style="display:flex;gap:8px;margin-bottom:8px">
          <button class="btn btn-sm tab-btn active" data-src="text" id="im-src-text">粘贴文本</button>
          <button class="btn btn-sm tab-btn" data-src="file" id="im-src-file">上传文件</button>
        </div>
        <div id="im-pane-text">
          <textarea class="answer-input" id="im-text" rows="9" style="width:100%;resize:vertical"
            placeholder="把整段题目粘进来，例如：&#10;3 、域名服务DNS的主要功能为 (A)。A 、完成域名空间和IP地址的相互转换 B 、查询主机的MAC地址 …&#10;4、双绞线线对的绞合有利于减少电磁干扰。(T)"></textarea>
        </div>
        <div id="im-pane-file" style="display:none">
          <input class="answer-input" type="file" id="im-file"
                 accept=".docx,.doc,.xlsx,.csv,.tsv,.md,.markdown,.txt,.zip">
          <div class="small muted" style="margin-top:6px">
            支持 Word(.docx/.doc) / Excel(.xlsx) / CSV / TSV / Markdown / TXT / **ZIP 压缩包**（最大 300MB）。
            Word 里的表格按「题型/题干/选项/答案」列识别，内嵌图片会自动提取。
          </div>
        </div>
      </div>

      <div class="form-group">
        <label>解析方式</label>
        <label class="small" style="display:flex;gap:8px;align-items:center;margin-bottom:6px">
          <input type="radio" name="im-engine" value="ai" ${hasKey ? "checked" : ""}>
          <b>AI 解析</b> —— 排版乱也能认（答案在括号里、选项挤成一行都行）；按 token 计费，一次几分钱
          <span class="muted" id="im-ai-hint">${hasKey ? "" : "（需要先在下面填密钥）"}</span>
        </label>
        <label class="small" style="display:flex;gap:8px;align-items:center">
          <input type="radio" name="im-engine" value="rule" ${hasKey ? "" : "checked"}>
          <b>规则解析</b> —— 本地免费、不联网；要求答案以「答案：X」形式出现，或表格里有答案列
        </label>
        <label class="small muted" style="display:flex;gap:6px;align-items:center;margin-top:8px">
          <input type="checkbox" id="im-fill"> 允许 AI 补全原文缺失的答案（会标 ⚠，请自行核对）
        </label>
      </div>

      <details id="im-key-box" ${hasKey ? "" : "open"} style="margin-bottom:6px">
        <summary class="small muted" style="cursor:pointer">DeepSeek 密钥设置</summary>
        <div class="form-group" style="margin-top:8px">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input class="answer-input" type="password" id="im-key" style="flex:1;min-width:200px"
                   placeholder="sk-...（你自己的密钥）" autocomplete="off">
            <button class="btn btn-sm btn-ghost" id="im-key-test">测试连接</button>
            <button class="btn btn-sm btn-ghost" id="im-key-clear">清除</button>
          </div>
          <div class="small muted" style="margin-top:6px" id="im-key-state">${keyHint()}</div>
          <div class="small muted" style="margin-top:4px">
            没有密钥？到 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener">platform.deepseek.com</a> 申请。
            密钥只保存在<strong>本机</strong>的 <code>data/ai.json</code>，不会上传、不会进版本库。
          </div>
        </div>
      </details>

      <div class="small muted" id="im-status" style="margin-top:8px">选好来源和解析方式后点「解析」。</div>
      <div id="im-preview" style="margin-top:10px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-act="cancel">取消</button>
      <button class="btn btn-ghost" id="im-parse">解析</button>
      <button class="btn btn-primary" id="im-import" disabled>导入选中</button>
    </div>`, "modal-lg");

  let drafts = [];
  let source = "text";
  const statusEl = $("#im-status", m.mask);
  const previewEl = $("#im-preview", m.mask);
  const importBtn = $("#im-import", m.mask);
  const parseBtn = $("#im-parse", m.mask);
  const keyStateEl = $("#im-key-state", m.mask);

  const setSource = (s) => {
    source = s;
    $("#im-pane-text", m.mask).style.display = s === "text" ? "" : "none";
    $("#im-pane-file", m.mask).style.display = s === "file" ? "" : "none";
    $$(".tab-btn", m.mask).forEach((b) => b.classList.toggle("active", b.dataset.src === s));
  };
  $$(".tab-btn", m.mask).forEach((b) => b.addEventListener("click", () => setSource(b.dataset.src)));

  const engine = () => {
    const el = $$('input[name="im-engine"]', m.mask).find((x) => x.checked);
    return el ? el.value : "rule";
  };

  const saveKeyIfAny = async () => {
    const key = $("#im-key", m.mask).value.trim();
    if (!key) return;
    const saved = await api("POST", "/api/ai/config", { apiKey: key });
    cfg = saved;
    hasKey = !!(saved && saved.configured);
    $("#im-key", m.mask).value = "";
    keyStateEl.textContent = `已保存 ${(saved && saved.key) || ""}（留空则沿用它）`;
    const hint = $("#im-ai-hint", m.mask);
    if (hint) hint.textContent = "";
    const aiRadio = $$('input[name="im-engine"]', m.mask).find((x) => x.value === "ai");
    if (aiRadio && !engineIsAi()) aiRadio.checked = true;
  };

  const engineIsAi = () => {
    const el = $$('input[name="im-engine"]', m.mask).find((x) => x.checked);
    return !!el && el.value === "ai";
  };

  /* 用户在密钥框里打字：立刻放开 AI 选项（原来是 disabled，填了也选不了） */
  $("#im-key", m.mask).addEventListener("input", (e) => {
    const has = !!(e.target.value || "").trim();
    const hint = $("#im-ai-hint", m.mask);
    if (hint) hint.textContent = has ? "（点「解析」时会自动保存密钥）" : (hasKey ? "" : "（需要先在下面填密钥）");
    if (has) {
      const aiRadio = $$('input[name="im-engine"]', m.mask).find((x) => x.value === "ai");
      if (aiRadio) aiRadio.checked = true;
    }
  });

  $("#im-key-test", m.mask).addEventListener("click", async () => {
    try {
      keyStateEl.textContent = "正在测试…";
      await saveKeyIfAny();
      const r = await api("GET", "/api/ai/test");
      keyStateEl.textContent = `连接正常：${r.model}，耗时 ${r.elapsed}s（${r.key}）`;
      toast("AI 连接正常", "ok");
    } catch (e) {
      keyStateEl.textContent = "测试失败：" + (e && e.message ? e.message : "未知错误");
    }
  });

  $("#im-key-clear", m.mask).addEventListener("click", async () => {
    try {
      await api("POST", "/api/ai/config", { apiKey: "" });
      cfg = { configured: false };
      hasKey = false;
      keyStateEl.textContent = keyHint();
      const hint = $("#im-ai-hint", m.mask);
      if (hint) hint.textContent = "（需要先在下面填密钥）";
      const aiRadio = $$('input[name="im-engine"]', m.mask).find((x) => x.value === "ai");
      const ruleRadio = $$('input[name="im-engine"]', m.mask).find((x) => x.value === "rule");
      if (aiRadio) aiRadio.checked = false;
      if (ruleRadio) ruleRadio.checked = true;
      toast("已清除本机保存的密钥", "ok");
    } catch (e) { /* api 已提示 */ }
  });

  const showPreview = (res) => {
    drafts = res.drafts || [];
    const byType = Object.entries((res.stats && res.stats.byType) || {}).map(([k, v]) => `${k} ${v}`).join(" · ");
    const used = res.usage && res.usage.prompt_tokens
      ? `　用量 ${res.usage.prompt_tokens}+${res.usage.completion_tokens} tokens` : "";
    const engineTxt = res.engine === "ai" ? "AI 解析" : "规则解析";
    statusEl.textContent = `${engineTxt}：${res.count} 道（${byType}）${used}`;
    if (res.fileCount) {
      const failed = (res.files || []).filter((f) => f.error).length;
      statusEl.textContent += `　来自 ${res.fileCount} 个文件`;
      if (failed) statusEl.textContent += `，其中 ${failed} 个失败`;
    }
    if (res.images && res.images.length) statusEl.textContent += `　提取图片 ${res.images.length} 张`;
    if ((res.warnings || []).length) statusEl.textContent += "　" + res.warnings.join("；");

    // 压缩包：列出每个文件解析到多少题，失败的标出来
    const detail = (res.files || []).filter((f) => f.count > 0 || f.error);
    if (detail.length > 1) {
      detail.sort((a, b) => b.count - a.count);
      const rows = detail.slice(0, 12).map((f) => `
        <tr><td>${esc(f.name.split("/").pop().slice(0, 46))}</td>
        <td style="width:70px;text-align:right;color:${f.error ? "var(--red)" : "var(--green)"}">
          ${f.error ? "失败" : f.count + " 道"}</td></tr>`).join("");
      statusEl.innerHTML += `<details style="margin-top:6px"><summary style="cursor:pointer">按文件查看（${detail.length} 个）</summary>
        <table class="rec-table" style="width:100%;margin-top:6px"><tbody>${rows}</tbody></table></details>`;
    }

    previewEl.innerHTML = drafts.length ? draftPreviewHtml(drafts) : "";
    importBtn.disabled = !drafts.length;
    importBtn.textContent = `导入选中（${drafts.length}）`;
  };

  parseBtn.addEventListener("click", async () => {
    const subject = $("#im-subject", m.mask).value;
    const eng = engine();
    if (!subject) { toast("请先选择科目", "info"); return; }
    if (eng === "ai") {
      try { await saveKeyIfAny(); } catch (e) { return; }
      if (!hasKey) {
        const box = $("#im-key-box", m.mask);
        if (box) box.open = true;
        $("#im-key", m.mask).focus();
        statusEl.textContent = "AI 解析需要 DeepSeek 密钥：在下面填入后点「解析」即可（或改用「规则解析」）。";
        toast("请先填写 DeepSeek 密钥", "err");
        return;
      }
    }
    parseBtn.disabled = true;
    importBtn.disabled = true;
    previewEl.innerHTML = "";
    try {
      let res;
      if (source === "text") {
        const text = $("#im-text", m.mask).value.trim();
        if (!text) { toast("请先粘贴要解析的文本", "info"); return; }
        statusEl.textContent = eng === "ai" ? "AI 正在解析，请稍候…" : "正在解析…";
        res = await api("POST", "/api/ai/parse", {
          subject, text, engine: eng, fillMissing: $("#im-fill", m.mask).checked,
        });
      } else {
        const file = ($("#im-file", m.mask).files || [])[0];
        if (!file) { toast("请先选择文件", "info"); return; }
        const isZip = /\.zip$/i.test(file.name);
        statusEl.textContent = eng === "ai"
          ? `AI 正在解析 ${file.name}，请稍候…` + (isZip ? "（压缩包要逐个文件处理，可能要几分钟）" : "")
          : `正在解析 ${file.name}…` + (isZip ? "（压缩包要逐个文件处理，可能要几分钟）" : "");
        const buf = await file.arrayBuffer();
        const fill = $("#im-fill", m.mask).checked ? 1 : 0;
        const url = isZip
          ? `/api/import/zip?subject=${encodeURIComponent(subject)}&engine=${eng}&fill=${fill}`
          : `/api/import/file?name=${encodeURIComponent(file.name)}&subject=${encodeURIComponent(subject)}&engine=${eng}&fill=${fill}`;
        res = await apiRaw(url, buf);
      }
      showPreview(res);
    } catch (err) {
      statusEl.textContent = "解析失败：" + (err && err.message ? err.message : "未知错误");
    } finally {
      parseBtn.disabled = false;
    }
  });

  importBtn.addEventListener("click", async () => {
    const subject = $("#im-subject", m.mask).value;
    const picked = pickedDrafts(m.mask, drafts);
    if (!picked.length) { toast("请至少勾选一道题", "info"); return; }
    try {
      const res = await api("POST", "/api/import/file/apply", { subject, drafts: picked });
      m.close();
      toast(`已导入 ${res.inserted} 道${res.skipped ? `，跳过重复 ${res.skipped} 道` : ""}`, "ok");
      invalidateOverview();
      state.libFilter.subject = subject;
      state.libFilter.page = 1;
      render();
    } catch (e) { /* api 已提示 */ }
  });

  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  m.mask.addEventListener("click", (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "cancel") m.close();
  });
}

/* 科目列表 / 搜索 / 分页 的渲染 */
  view.innerHTML = `
    <div class="page-head">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h2>题库管理</h2><div class="sub">浏览 / 搜索 / 录入 / 修改 / 删除题目（与终端版数据互通）</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost" id="btn-export-bank">⬇ 导出</button>
          <button class="btn btn-ghost" id="btn-import-modal">📥 导入题目</button>
          <button class="btn btn-ghost" id="btn-import-batch">📥 批量导入（judge）</button>
          <button class="btn btn-primary" id="btn-add">＋ 录入题目</button>
        </div>
      </div>
    </div>
    <div class="library-layout">
      <aside class="library-side">
        <div class="card side-card">
          <div class="side-title">科目</div>
          <div class="subj-list">${sideList}</div>
          <div class="side-actions">
            <button class="btn btn-sm btn-primary" id="lib-dup" ${selSubj && selCnt >= 2 ? "" : "disabled"}>🔎 题目查重${selSubj ? `：${esc(selSubj)}` : ""}</button>
            <button class="btn btn-sm btn-ghost" id="lib-new-subject">＋ 新建科目</button>
          </div>
        </div>
      </aside>
      <section class="library-main">
        <div class="search-bar">
          <input class="search-input" id="kw" placeholder="搜索题干关键词…（忽略空格与换行，多行题干可跨行搜）" value="${esc(f.keyword)}">
          <select class="answer-input" id="type-sel" style="width:auto">
            <option value="全部">全部题型</option>
            <option value="判断题">判断题</option>
            <option value="单选题">单选题</option>
            <option value="多选题">多选题</option>
            <option value="填空题">填空题</option>
            <option value="简答题">简答题</option>
            <option value="证明题">证明题</option>
            <option value="计算题">计算题</option>
          </select>
          <select class="answer-input" id="flag-sel" style="width:auto" title="按标记筛选">
            <option value="">全部标记</option>
            <option value="star">⭐ 已收藏</option>
            <option value="cross">❌ 红叉标记</option>
            <option value="any">星或叉标记</option>
          </select>
          <select class="answer-input" id="fav-sel" style="width:auto" title="按收藏夹筛选">
            <option value="">全部收藏夹</option>
            ${folders.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}（${x.count}）</option>`).join("")}
          </select>
          <button class="btn btn-primary" id="btn-search">搜索</button>
        </div>
        <div class="muted small" style="margin-bottom:10px">共 <b>${data.total}</b> 条结果</div>
        ${data.items.length ? `
        <div class="batch-bar">
          <label class="small" style="display:flex;align-items:center;gap:6px;cursor:pointer">
            <input type="checkbox" id="sel-page"> 全选本页
          </label>
          <span class="small muted" id="sel-count">已选 0 题</span>
          <button class="btn btn-sm btn-red-ghost" id="btn-sel-del" disabled>🗑 批量删除（移入回收站）</button>
        </div>` : ""}
        ${rows}
        <div class="pager">
          <button class="btn btn-sm btn-ghost" id="pg-first" title="首页" ${f.page <= 1 ? "disabled" : ""}>«</button>
          <button class="btn btn-sm btn-ghost" id="pg-minus2" title="前两页" ${f.page <= 2 ? "disabled" : ""}>−2 页</button>
          <button class="btn btn-sm btn-ghost" id="pg-prev" ${f.page <= 1 ? "disabled" : ""}>上一页</button>
          <span class="small muted">第 <b>${f.page}</b> / ${pages} 页</span>
          <button class="btn btn-sm btn-ghost" id="pg-next" ${f.page >= pages ? "disabled" : ""}>下一页</button>
          <button class="btn btn-sm btn-ghost" id="pg-plus2" title="后两页" ${f.page + 2 > pages ? "disabled" : ""}>+2 页</button>
          <button class="btn btn-sm btn-ghost" id="pg-last" title="末页" ${f.page >= pages ? "disabled" : ""}>»</button>
          <span class="pg-jump">
            <input class="search-input" id="pg-input" type="number" min="1" max="${pages}" placeholder="页" style="width:58px;padding:5px 8px">
            <button class="btn btn-sm btn-ghost" id="pg-go">跳转</button>
          </span>
        </div>
      </section>
    </div>`;

  $("#type-sel", view).value = f.type;
  $("#flag-sel", view).value = f.flags || "";
  const favSelEl = $("#fav-sel", view);
  if (favSelEl) favSelEl.value = f.folder || "";

  $$(".subj-item", view).forEach((b) => b.addEventListener("click", () => {
    f.subject = b.dataset.subj; f.keyword = ""; f.flags = ""; f.folder = ""; f.page = 1; render();
  }));

  /* 侧栏下方：查重（当前科目） */
  const libDup = $("#lib-dup", view);
  if (libDup) libDup.addEventListener("click", () => {
    if (!selSubj) { toast("请先在左侧选择一个科目", "info"); return; }
    if (selCnt < 2) { toast("该科目题目不足 2 题，无法查重", "info"); return; }
    openDuplicates(selSubj);
  });

  /* 批量勾选：本页选择 + 批量删除 */
  const setSelUI = () => {
    const n = selSet.size;
    const countEl = $("#sel-count", view);
    const delBtn = $("#btn-sel-del", view);
    if (countEl) countEl.textContent = `已选 ${n} 题`;
    if (delBtn) delBtn.disabled = n === 0;
  };
  const pageKeys = data.items.map((it) => selKey(it.subject, it.index));
  $$(".row-check", view).forEach((c) => {
    c.checked = selSet.has(c.dataset.sel);
    c.addEventListener("change", () => {
      if (c.checked) selSet.add(c.dataset.sel); else selSet.delete(c.dataset.sel);
      const pageSelEl = $("#sel-page", view);
      if (pageSelEl) pageSelEl.checked = pageKeys.length > 0 && pageKeys.every((k) => selSet.has(k));
      setSelUI();
    });
  });
  const pageSelEl = $("#sel-page", view);
  if (pageSelEl) pageSelEl.addEventListener("change", () => {
    if (pageSelEl.checked) pageKeys.forEach((k) => selSet.add(k));
    else pageKeys.forEach((k) => selSet.delete(k));
    $$(".row-check", view).forEach((c) => { c.checked = pageSelEl.checked; });
    setSelUI();
  });
  const btnSelDel = $("#btn-sel-del", view);
  if (btnSelDel) btnSelDel.addEventListener("click", async () => {
    if (selSet.size === 0) return;
    const items = [...selSet].map((key) => {
      const [subj, idxStr] = key.split("|");
      const idx = Number(idxStr);
      const it = data.items.find((x) => x.subject === subj && x.index === idx);
      return { subject: subj, index: idx, text: it ? it.text : undefined };
    });
    const ok = await confirmModal({
      title: "批量删除题目",
      message: `确定删除选中的 <b>${selSet.size}</b> 题吗？<br>删除后将移入回收站（最多保存 500 条），并同步清理对应错题本记录。`,
      okText: "删除", danger: true,
    });
    if (!ok) return;
    const res = await api("POST", "/api/questions/batch-delete", { items });
    toast(`已删除 ${res.deleted} 题（已移入回收站）${(res.skipped || []).length ? `，${res.skipped.length} 题跳过` : ""}`, "ok");
    invalidateOverview();
    render();
  });

  const kw = $("#kw", view);
  const doSearch = () => { f.keyword = kw.value.trim(); f.page = 1; render(); };
  $("#btn-search", view).addEventListener("click", doSearch);
  kw.addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });
  $("#type-sel", view).addEventListener("change", (e) => { f.type = e.target.value; f.page = 1; render(); });
  $("#flag-sel", view).addEventListener("change", (e) => { f.flags = e.target.value; f.page = 1; render(); });
  $("#fav-sel", view).addEventListener("change", (e) => { f.folder = e.target.value; f.page = 1; render(); });
  const goPage = (p) => { const np = Math.max(1, Math.min(pages, Math.floor(p) || 1)); if (np !== f.page) { f.page = np; render(); } };
  $("#pg-first", view).addEventListener("click", () => goPage(1));
  $("#pg-last", view).addEventListener("click", () => goPage(pages));
  $("#pg-prev", view).addEventListener("click", () => goPage(f.page - 1));
  $("#pg-next", view).addEventListener("click", () => goPage(f.page + 1));
  $("#pg-minus2", view).addEventListener("click", () => goPage(f.page - 2));
  $("#pg-plus2", view).addEventListener("click", () => goPage(f.page + 2));
  const pgInput = $("#pg-input", view);
  const jumpGo = () => { const v = parseInt(pgInput.value, 10); if (!Number.isNaN(v)) goPage(v); };
  $("#pg-go", view).addEventListener("click", jumpGo);
  pgInput.addEventListener("keydown", (e) => { if (e.key === "Enter") jumpGo(); });
  setSelUI();

  view.onclick = async (e) => {
    const t = e.target.closest("[data-a]");
    if (!t) return;
    const a = t.dataset.a;
    const row = t.closest(".q-row");
    if (!row) return;
    const subj = row.dataset.subj;
    const idx = Number(row.dataset.idx);
    const item = data.items.find((x) => x.subject === subj && x.index === idx);
    if (!item) return;

    if (a === "expand") openQuestionDetail(item);
    else if (a === "edit") openQuestionEditor(item, async () => { toast("题目已更新", "ok"); invalidateOverview(); render(); });
    else if (a === "del") {
      const ok = await confirmModal({
        title: "删除题目",
        message: `确定删除【${esc(subj)}】的第 ${idx + 1} 题吗？<br>删除后将移入回收站，并同步清理对应错题本记录。`,
        okText: "删除", danger: true,
      });
      if (ok) {
        await api("DELETE", `/api/questions?subject=${encodeURIComponent(subj)}&index=${idx}`);
        toast("题目已删除", "ok");
        invalidateOverview();
        render();
      }
    }
  };

  $("#btn-add", view).addEventListener("click", () => openQuestionEditor(null, async () => { toast("题目已录入", "ok"); invalidateOverview(); render(); }));

  const newSubjBtn = $("#lib-new-subject", view);
  if (newSubjBtn) newSubjBtn.addEventListener("click", () => openNewSubjectModal(ov, selSubj));

  const importModalBtn = $("#btn-import-modal", view);
  if (importModalBtn) importModalBtn.addEventListener("click", () => openImportModal(ov, selSubj || allSubjects[0] && allSubjects[0].name));

  const exportBankBtn = $("#btn-export-bank", view);
  if (exportBankBtn) exportBankBtn.addEventListener("click", () => {
    const subj = selSubj || (allSubjects[0] && allSubjects[0].name);
    if (!subj) { toast("请先选择科目", "info"); return; }
    openExportModal({ kind: "bank", subject: subj, title: subj });
  });

  const batchBtn = $("#btn-import-batch", view);
  if (batchBtn) batchBtn.addEventListener("click", () => {
    if (f.subject !== "全部科目") {
      resetImportFlow(f.subject);                  // 每次进入都重新开始（带默认字段）
    } else {
      state.importFlow = null;
    }
    navTo("import");
  });
}

/* ============================================================
   题目查重（科目内相似题 + 相似度百分比）
   ============================================================ */

function simClass(sim) {
  if (sim >= 90) return "dup-90";
  if (sim >= 80) return "dup-80";
  if (sim >= 70) return "dup-70";
  return "dup-60";
}

function dupDetailHtml(it, tag) {
  const optsHtml = Array.isArray(it.options) && it.options.length
    ? `<div style="margin-top:6px">${it.options.map(([l, txt]) => `<div class="small"><b>${esc(l)}.</b> ${renderRichText(txt)}</div>`).join("")}</div>`
    : "";
  return `
    <div style="margin-bottom:6px"><span class="badge badge-${esc(it.label)}">${esc(it.label)}</span> ${tag}#${it.index + 1}</div>
    <div class="q-text" style="font-size:14.5px">${questionBodyHtml(it)}</div>
    ${optsHtml}
    <div class="small" style="margin-top:4px;white-space:pre-wrap">答案：<b>${renderRichText(ansShow(it, it.answer))}</b></div>`;
}

async function openDuplicates(subject, threshold = 60) {
  const m = openModal(`
    <div class="modal-head"><h3>题目查重 · ${esc(subject)}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body" id="dup-body"><div class="loading">正在比对相似度…</div></div>`, "modal-lg");
  $(".modal-close", m.mask).addEventListener("click", () => m.close());

  let pairs = [];
  let total = 0;
  let truncated = false;
  const expanded = new Set();
  const picked = new Set();      // 要删除的题目（题库 index）
  const textByIndex = new Map(); // index -> 题干（删除时防错位）

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function progressHtml(pct, msg) {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    return `
      <div class="small muted" style="margin-bottom:6px">${esc(msg)}</div>
      <div class="progress-track"><div class="progress-fill" style="width:${p}%"></div></div>
      <div class="small muted" style="margin-top:6px">正在比对相似度… <b>${p}%</b></div>`;
  }

  async function load(subj, th) {
    const body = $("#dup-body", m.mask);
    if (!body) return;
    body.innerHTML = `<div id="dup-progress">${progressHtml(0, "正在启动查重任务…")}</div>`;

    let jobId;
    try {
      const st = await api("POST", "/api/duplicates/start", { subject: subj, threshold: th });
      jobId = st.jobId;
    } catch (e) {
      body.innerHTML = '<div class="empty"><div class="big">⚠️</div>查重任务启动失败</div>';
      return;
    }

    // 轮询进度直到完成/出错
    for (let guard = 0; guard < 6000; guard += 1) {
      await sleep(300);
      let pr;
      try {
        pr = await api("GET", `/api/duplicates/progress?job=${jobId}`);
      } catch (e) { return; }
      if (pr.state === "error") {
        body.innerHTML = `<div class="empty"><div class="big">⚠️</div>查重出错：${esc(pr.error || "未知错误")}</div>`;
        return;
      }
      if (pr.state === "done") {
        const res = await api("GET", `/api/duplicates/result?job=${jobId}`);
        const data = res.result || { total: 0, pairs: [] };
        pairs = data.pairs || [];
        total = data.total || 0;
        truncated = !!data.truncated;
        textByIndex.clear();
        pairs.forEach((p) => {
          textByIndex.set(p.a.index, p.a.text);
          textByIndex.set(p.b.index, p.b.text);
        });
        picked.clear();
        expanded.clear();
        renderBody(subj, th);
        return;
      }
      // 仍在运行：更新进度条
      const el = $("#dup-progress", body);
      if (el) el.innerHTML = progressHtml(pr.percent || 0, "查重任务运行中…");
    }
    body.innerHTML = '<div class="empty">查重超时，请重试。</div>';
  }

  function pickLine(it, tag) {
    const isPicked = picked.has(it.index);
    return `
      <div class="dup-line">
        <button class="dup-pick ${isPicked ? "picked" : ""}" data-pick="${it.index}" title="${isPicked ? "取消选择删除" : "选择删除此题"}">${isPicked ? "☑" : "☐"}</button>
        <span class="dup-mini"><b>${tag}#${it.index + 1}</b> [${esc(it.label)}]　${esc(it.preview)}</span>
      </div>`;
  }

  function renderBody(subj, th) {
    const body = $("#dup-body", m.mask);
    if (!body) return;
    const maxSim = pairs.length ? pairs[0].similarity : 0;

    const selBar = `
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
        <span class="small muted" id="dup-sel-count">已选 <b>${picked.size}</b> 题</span>
        <button class="btn btn-sm btn-red-ghost" id="dup-del-selected" ${picked.size ? "" : "disabled"}>🗑 删除所选（移入回收站）</button>
        <span class="small muted">在每对题左侧勾选可删除该题；相同题在多个结果对中自动去重。</span>
      </div>`;

    let listHtml;
    if (pairs.length === 0) {
      listHtml = `<div class="empty"><div class="big">🎉</div>未发现相似度 ≥ ${th}% 的题目（该科目共 ${total} 题）。<br>可把阈值调低再试。</div>`;
    } else {
      listHtml = pairs.map((p, i) => {
        const isOpen = expanded.has(i);
        return `
          <div class="dup-row" data-i="${i}" style="cursor:pointer">
            <span class="dup-sim ${simClass(p.similarity)}">${p.similarity}%${p.similarity >= 100 ? " 完全相同" : ""}</span>
            <div class="dup-desc">
              ${pickLine(p.a, "A")}
              ${pickLine(p.b, "B")}
            </div>
            <span class="dup-arrow">${isOpen ? "▴" : "▾"}</span>
          </div>
          ${isOpen ? `
          <div class="dup-detail">
            <div class="dup-side"><b style="color:var(--primary)">A　#${p.a.index + 1}</b>${dupDetailHtml(p.a, "A")}</div>
            <div class="dup-side"><b style="color:var(--orange)">B　#${p.b.index + 1}</b>${dupDetailHtml(p.b, "B")}</div>
          </div>` : ""}`;
      }).join("");
      if (truncated) listHtml += `<div class="small muted" style="margin-top:8px">相似题对较多，仅展示前 ${pairs.length} 对。</div>`;
    }

    body.innerHTML = `
      <div class="small muted" style="margin-bottom:8px">查重范围：同题型内比对（单选/多选/判断/填空各自比）；选择题含选项比对，选项换顺序不影响。</div>
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px">
        <div class="small muted">科目共 <b>${total}</b> 题 · 找到 <b>${pairs.length}</b> 对相似题（相似度 ≥ ${th}%）
          ${pairs.length ? `· 最高 <b>${maxSim}%</b>` : ""}</div>
        <label class="small muted">阈值
          <select class="answer-input" id="dup-th" style="width:auto;padding:3px 8px">
            ${[50, 60, 70, 80, 90].map((v) => `<option value="${v}" ${v === th ? "selected" : ""}>${v}%</option>`).join("")}
          </select>
        </label>
      </div>
      ${pairs.length ? selBar : ""}
      ${listHtml}`;

    $("#dup-th", body).addEventListener("change", (e) => load(subj, Number(e.target.value)));
    $$(".dup-pick", body).forEach((btn) => btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.pick);
      if (picked.has(idx)) picked.delete(idx); else picked.add(idx);
      renderBody(subj, th);
    }));
    $$(".dup-row", body).forEach((row) => row.addEventListener("click", (e) => {
      if (e.target.closest(".dup-pick")) return;
      const i = Number(row.dataset.i);
      if (expanded.has(i)) expanded.delete(i); else expanded.add(i);
      renderBody(subj, th);
    }));
    const delBtn = $("#dup-del-selected", body);
    if (delBtn) delBtn.addEventListener("click", async () => {
      const n = picked.size;
      if (!n) return;
      const ok = await confirmModal({
        title: "删除选中的相似题",
        message: `确定删除选中的 <b>${n}</b> 题吗？<br>删除后将移入回收站，并同步清理对应错题本记录。`,
        okText: "删除", danger: true,
      });
      if (!ok) return;
      const items = [...picked].map((idx) => ({ subject: subj, index: idx, text: textByIndex.get(idx) }));
      const res = await api("POST", "/api/questions/batch-delete", { items });
      toast(`已删除 ${res.deleted} 题（已移入回收站）${(res.skipped || []).length ? `，${res.skipped.length} 题跳过` : ""}`, "ok");
      invalidateOverview();
      await load(subj, th);   // 删后重跑查重
    });
  }

  await load(subject, threshold);
}

function openQuestionDetail(item) {
  const optsHtml = Array.isArray(item.options) && item.options.length
    ? `<div style="margin-top:10px;border-top:1px dashed var(--line);padding-top:10px"><div class="detail-grid">${item.options.map(([l, txt]) => `<span class="k">${esc(l)}.</span><span class="v">${renderRichText(txt)}</span>`).join("")}</div></div>`
    : "";
  const m = openModal(`
    <div class="modal-head"><h3>题目详情 #${item.index + 1}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div style="margin-bottom:12px;display:flex;gap:8px;align-items:center">
        ${badgeHtml(item.label)} <span class="muted small">${esc(item.subject)}</span>
      </div>
      <div class="q-text">${questionBodyHtml(item)}</div>
      ${optsHtml}
      <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
        <div class="small" style="white-space:pre-wrap"><b>正确答案：</b><span style="color:var(--green);font-weight:700">${renderRichText(ansShow(item, item.answer))}</span></div>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" data-act="close">关闭</button>
      <button class="btn btn-ghost" data-act="fav">${item.flag_star ? "⭐ 已收藏" : "⭐ 收藏"}</button>
      <button class="btn btn-primary" data-act="edit">编辑此题</button>
    </div>`);
  $(".modal-close", m.mask).addEventListener("click", () => m.close());
  m.mask.addEventListener("click", async (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "close") m.close();
    else if (act === "fav") {
      m.close();
      openFavoritePicker(item.subject, item.index);
    } else if (act === "edit") {
      m.close();
      openQuestionEditor(item, async () => { toast("题目已更新", "ok"); invalidateOverview(); render(); });
    }
  });
}

/* —— 录入 / 编辑弹窗（v2：六题型 + 空位 + 图片库） —— */

const Q_TYPE_NAMES = ["判断题", "单选题", "多选题", "填空题", "简答题", "证明题", "计算题"];
const BLANK_RE = /【\s*\d+\s*】/g;

function countBlanks(text) {
  const ms = String(text || "").match(BLANK_RE);
  return ms ? ms.length : 0;
}

function insertAtCursor(ta, token) {
  if (!ta) return;
  const s = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
  const e = ta.selectionEnd == null ? ta.value.length : ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
  ta.focus();
  const pos = s + token.length;
  ta.setSelectionRange(pos, pos);
}

/* 上传本地图片：dir 为科目（存到 pictures/<dir>/）或空（根目录）；返回 {name(带目录前缀), …} */
async function uploadPicture(file, dir) {
  const buf = await file.arrayBuffer();
  const qs = "name=" + encodeURIComponent(file.name)
    + (dir ? "&dir=" + encodeURIComponent(dir) : "");
  const resp = await fetch("/api/pictures/upload?" + qs, {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: new Blob([buf]),
  });
  let j = null;
  try { j = await resp.json(); } catch (e) { /* 非 JSON */ }
  if (!resp.ok || (j && j.ok === false)) {
    throw new Error((j && j.error) || `上传失败 (${resp.status})`);
  }
  return j;
}

function openImagePicker(onPick, dir) {
  (async () => {
    let data;
    const qs = dir ? "?dir=" + encodeURIComponent(dir) : "";
    try { data = await api("GET", "/api/pictures" + qs); } catch (e) { return; }
    const gridId = "pic-grid";
    const title = dir ? `🖼 图片库 · ${esc(dir)}` : "🖼 图片库（全部）";
    const imgs = (data.items || []).map((it) => `
      <button type="button" class="pic-item" data-name="${esc(it.name)}" title="${esc(it.name)}">
        <img src="pictures/${encodeURI(it.name)}" loading="lazy" alt="">
        <span>${esc(it.name)}</span>
      </button>`).join("");
    const m = overlayDialog(`
      <div class="modal-head"><h3>${title}</h3><button class="modal-close">✕</button></div>
      <div class="modal-body">
        ${imgs ? `<div class="pic-grid" id="${gridId}">${imgs}</div>`
          : `<div class="empty" id="${gridId}">${dir ? `pictures/${esc(dir)}/ 还没有图片` : "pictures/ 目录还没有图片"}</div>`}
        <input type="file" id="pic-upload-input" accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/svg+xml" style="display:none">
      </div>
      <div class="modal-foot">
        <button class="btn btn-primary" data-act="upload">⬆️ 上传新图片</button>
        <button class="btn btn-ghost" data-act="close">关闭</button>
      </div>`, "modal-lg");
    $(".modal-close", m.mask).addEventListener("click", () => m.close());
    const fileInput = $("#pic-upload-input", m.mask);
    $('[data-act="upload"]', m.mask).addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      try {
        const r = await uploadPicture(file, dir);
        m.close();
        toast(`图片已上传${r.overwritten ? "（覆盖同名）" : ""}并插入`, "ok");
        onPick(r.name);
      } catch (e) {
        toast(e.message, "err");
      }
    });
    m.mask.addEventListener("click", (e) => {
      const el = e.target.closest("[data-name]");
      if (el) { m.close(); onPick(el.dataset.name); }
      else if (e.target.closest('[data-act="close"]')) m.close();
    });
  })();
}

/* 空白答案编辑行渲染 */
function blanksEditorHtml(items, n) {
  const arr = items || [];
  let rows = "";
  for (let i = 0; i < n; i++) {
    const it = arr[i] || { accept: [], group: 0 };
    const accept = (it.accept || []).join(" | ");
    rows += `
      <div class="fill-editor-row">
        <span class="fill-idx">第${i + 1}空</span>
        <textarea class="answer-input fe-accept" data-i="${i}" rows="1"
          placeholder="可接受答案，多个用 | 分隔，如：4 | 四（可换行）"
          style="flex:1;resize:vertical;min-height:34px">${esc(accept)}</textarea>
        <input class="answer-input fe-group" data-i="${i}" type="number" min="0" value="${it.group ? it.group : 0}" title="可互换组号：给可互换的空填相同组号（0=按位）" style="width:110px">
        <span class="small muted">组号(可互换)</span>
      </div>`;
  }
  return rows;
}

async function openQuestionEditor(item, onSaved) {
  const ov = await getOverview();
  const allSubjects = ov.grades.flatMap((g) => g.subjects);
  const isEdit = !!item;
  const initType = isEdit ? item.type : "判断题";
  const itemAnswer = item && item.answer;

  const subjectOptions = allSubjects.map((s) => `<option value="${esc(s.name)}" ${isEdit && s.name === item.subject ? "selected" : ""}>${esc(s.name)}</option>`).join("");
  const typeOptions = Q_TYPE_NAMES.map((t) =>
    `<option value="${t}" ${t === initType ? "selected" : ""}>${t}</option>`).join("");

  const m = openModal(`
    <div class="modal-head"><h3>${isEdit ? "编辑题目" : "录入题目（逐题导入）"}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-row">
        <div class="form-group">
          <label>科目</label>
          <select class="answer-input" id="q-subject" ${isEdit ? "disabled" : ""}>${subjectOptions}</select>
        </div>
        <div class="form-group">
          <label>题型</label>
          <select class="answer-input" id="q-type" ${isEdit ? "disabled" : ""}>${typeOptions}</select>
        </div>
      </div>
      <div class="form-group">
        <label>题干</label>
        <div style="margin-bottom:6px;display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-ghost q-tool-btn" data-tool="blank">＋ 插入空位</button>
          <button type="button" class="btn btn-ghost q-tool-btn" data-tool="img">🖼 在光标处插入图片</button>
        </div>
        <textarea class="answer-input" id="q-text" rows="5" placeholder="支持多行；填空用【＋插入空位】；行内图以 [科目/图片名.png] 形式写在句中即可，也可放到下方题后配图">${isEdit ? esc(item.text) : ""}</textarea>
        <div class="hint" id="q-text-hint"></div>
        <div class="form-group" id="q-stem-imgs-group" style="margin-top:8px">
          <label>题后配图（显示在题干下方，不写入题干文字）</label>
          <div id="q-stem-imgs"></div>
        </div>
      </div>
      <div class="form-group" id="q-options-group" style="display:none">
        <label>选项（每个选项一个输入框，可多行；自动编号 A/B/C…；选项文本可含图片名）</label>
        <div style="margin-bottom:6px;display:flex;gap:6px;flex-wrap:wrap">
          <button type="button" class="btn btn-ghost q-tool-btn" data-tool="optimg">🖼 插入图片选项</button>
          <button type="button" class="btn btn-ghost q-tool-btn" id="q-opt-add">＋ 添加选项</button>
        </div>
        <div id="q-options-list"></div>
      </div>
      <div class="form-group" id="q-blanks-group" style="display:none">
        <label>填空答案（每空：可接受答案用 | 分隔；组号相同的空可互换顺序）</label>
        <div id="q-blanks"></div>
      </div>
      <div class="form-group" id="q-whole-group" style="display:none">
        <label>参考答案（整串模式：按整串判定，用于代码/运行结果类题目）</label>
        <textarea class="answer-input" id="q-whole" rows="3" placeholder="参考答案（原样输入）"></textarea>
      </div>
      <div class="form-group" id="q-answer-group">
        <label id="q-answer-label">答案</label>
        <div id="q-answer-input"></div>
        <div class="hint" id="q-tip"></div>
      </div>
      <div class="form-group">
        <label>题目解析（可选；答完题后显示在下方，留空则不显示任何东西）</label>
        <div style="margin-bottom:6px">
          <button type="button" class="btn btn-ghost btn-sm" data-tool="explainimg">🖼 在解析里插入图片</button>
        </div>
        <textarea class="answer-input" id="q-explain" rows="3"
                  placeholder="为什么选这个、考点是什么、易错点在哪…">${isEdit ? esc(item.explain || "") : ""}</textarea>
      </div>
    </div>
    <div class="modal-foot">
      ${isEdit ? "" : `<button class="btn btn-ghost" data-act="save-continue">保存并继续录入</button>`}
      <button class="btn btn-ghost" data-act="cancel">取消</button>
      <button class="btn btn-primary" data-act="save">${isEdit ? "保存修改" : "保存"}</button>
    </div>`, "modal-lg", { maskClose: false });

  const close = () => m.close();
  $(".modal-close", m.mask).addEventListener("click", close);

  const typeSel = $("#q-type", m.mask);
  const optGroup = $("#q-options-group", m.mask);
  const blanksGroup = $("#q-blanks-group", m.mask);
  const wholeGroup = $("#q-whole-group", m.mask);
  const ansWrap = $("#q-answer-input", m.mask);
  const ansLabel = $("#q-answer-label", m.mask);
  const tip = $("#q-tip", m.mask);
  const textTa = $("#q-text", m.mask);
  const optList = $("#q-options-list", m.mask);
  const textHint = $("#q-text-hint", m.mask);

  /* 选项编辑：每个选项一个可多行的输入框（选项文本里的换行原样保留） */
  function optRowHtml(text, i) {
    const key = LETTERS[i] || "";
    return `<div class="q-opt-row">
      <span class="fill-idx q-opt-key">${esc(key)}</span>
      <textarea class="answer-input q-opt-text" rows="1" placeholder="选项 ${esc(key)} 内容（可多行）"
        style="flex:1;min-width:120px;min-height:34px;resize:vertical">${esc(text || "")}</textarea>
      <button type="button" class="btn btn-ghost btn-sm q-opt-del" title="删除这个选项">✕</button>
    </div>`;
  }
  function fitOptTextareas() {
    $$(".q-opt-text", m.mask).forEach((ta) => {
      ta.style.height = "auto";
      ta.style.height = Math.max(34, Number(ta.scrollHeight) || 0) + "px";
    });
  }
  function renumberOptRows() {
    $$(".q-opt-row", m.mask).forEach((row, i) => {
      const key = LETTERS[i] || "";
      const k = $(".q-opt-key", row);
      if (k) k.textContent = key;
      const ta = $(".q-opt-text", row);
      if (ta) ta.placeholder = `选项 ${key} 内容（可多行）`;
    });
  }
  function renderOptionRows(values) {
    const vals = (Array.isArray(values) && values.length) ? values : ["", "", "", ""];
    optList.innerHTML = vals.map((v, i) => optRowHtml(v, i)).join("");
    renumberOptRows();
    fitOptTextareas();
  }
  function addOptionRow(text) {
    optList.insertAdjacentHTML("beforeend", optRowHtml(text || "", $$(".q-opt-row", m.mask).length));
    renumberOptRows();
    fitOptTextareas();
  }

  /* 初始填入选项（编辑时把每个选项原样放回各自的输入框，换行不丢） */
  renderOptionRows(isEdit && Array.isArray(item.options) && item.options.length
    ? item.options.map(([, txt]) => txt) : null);

  const currentOptionLines = () => $$(".q-opt-text", m.mask)
    .map((ta) => String(ta.value || "").trim())
    .filter(Boolean);

  /* 填空编辑器（随题干空位数刷新） */
  let blankItems = [];
  /* ---- 题后配图（images 列表）---- */
  let stemImgs = isEdit && Array.isArray(item.images) ? item.images.slice() : [];
  function refreshStemImgs() {
    const box = $("#q-stem-imgs", m.mask);
    const curSubject = String((isEdit ? item.subject : "") || (($("#q-subject", m.mask) || {}).value || "")).trim();
    if (!box) return;
    box.innerHTML = stemImgs.length
      ? stemImgs.map((p, idx) => `
        <div class="fill-editor-img">
          <span class="img-tag" title="${esc(p)}">🖼 ${esc(p)}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-rem-img="${idx}">✕ 移除</button>
        </div>`).join("")
        + `<div style="margin-top:6px"><button type="button" class="btn btn-ghost q-tool-btn" data-tool="stemimg">＋ 添加题后配图</button>
           <span class="small muted">${curSubject ? `当前科目 ${esc(curSubject)}` : "先选科目再添加"}</span></div>`
      : `<div class="small muted">还没有题后配图。</div>
         <div style="margin-top:6px"><button type="button" class="btn btn-ghost q-tool-btn" data-tool="stemimg">＋ 添加题后配图</button>
         <span class="small muted">${curSubject ? `当前科目 ${esc(curSubject)}` : "先选科目再添加"}</span></div>`;
  }
  let stemPickLock = 0;
  const openStemPick = () => {
    const now = Date.now();
    if (now - stemPickLock < 400) return;  // 防止同一按钮被重复绑定/冒泡触发两次图库
    stemPickLock = now;
    const cs = String((isEdit ? item.subject : "") || (($("#q-subject", m.mask) || {}).value || "")).trim();
    openImagePicker((name) => { if (!stemImgs.includes(name)) stemImgs.push(name); refreshStemImgs(); }, cs);
  };
  refreshStemImgs();

  function refreshBlankRows() {
    const t = typeSel.value;
    if (t !== "填空题") return;
    // 重画前先把已经填的空答案收回来，否则改题干会把刚填的答案冲掉
    syncBlanksFromDom();
    const n = countBlanks(textTa.value);
    textHint.textContent = n ? `已识别 ${n} 个空位。每个空的答案填写在下方。` : "还没有空位：请把光标放到要填空的位置，点「＋插入空位」。";
    $("#q-blanks", m.mask).innerHTML = n ? blanksEditorHtml(blankItems, n) : "";
    if (n === 0) $("#q-blanks-group", m.mask).style.display = "none";
    else $("#q-blanks-group", m.mask).style.display = "";
    if (blankItems.length !== n) blankItems = Array.from({ length: n }, (_, i) => blankItems[i] || { accept: [], group: 0 });
    // 多行答案框随内容自动长高
    $$(".fe-accept", m.mask).forEach((ta) => {
      const fit = () => {
        ta.style.height = "auto";
        ta.style.height = Math.max(34, Number(ta.scrollHeight) || 0) + "px";
      };
      ta.addEventListener("input", fit);
      fit();
    });
  }

  /* 把空格答案框里已经输入的内容同步回 blankItems */
  function syncBlanksFromDom() {
    const rows = $$(".fill-editor-row", m.mask);
    if (!rows.length) return;
    rows.forEach((row) => {
      const acc = $(".fe-accept", row);
      const grp = $(".fe-group", row);
      if (!acc) return;
      const i = Number(acc.dataset.i);
      if (!Number.isFinite(i)) return;
      const accept = String(acc.value || "").split("|").map((s) => s.trim()).filter(Boolean);
      const it = { accept };
      const g = Number((grp || {}).value) || 0;
      if (g > 0) it.group = g;
      blankItems[i] = it;
    });
  }

  const insertBlank = () => {
    const n = countBlanks(textTa.value);
    insertAtCursor(textTa, `【${n + 1}】`);
    refreshBlankRows();
  };

  $$(".q-tool-btn", m.mask).forEach((b) => b.addEventListener("click", () => {
    const tool = b.dataset.tool;
    const curSubject = String((isEdit ? item.subject : "") || (($("#q-subject", m.mask) || {}).value || "")).trim();
    if (tool === "blank") insertBlank();
    else if (tool === "img") openImagePicker((name) => insertAtCursor(textTa, `[${name}]`), curSubject);
    else if (tool === "optimg") openImagePicker((name) => {
      addOptionRow(`[${name}]`);
      refreshAnswerUI(true);
    }, curSubject);
    /* 题后配图按钮在“题后配图”区块内动态生成，统一由下面的遮罩委托处理，避免重复绑定 */
  }));
  m.mask.addEventListener("click", (e) => {
    const rm = e.target && e.target.closest && e.target.closest("[data-rem-img]");
    if (rm) {
      stemImgs.splice(Number(rm.dataset.remImg), 1);
      refreshStemImgs();
      return;
    }
    const addBtn = e.target && e.target.closest && e.target.closest('[data-tool="stemimg"]');
    if (addBtn) { openStemPick(); return; }
    // 在「参考答案」（简答/证明/计算）里插入图片
    const ansImgBtn = e.target && e.target.closest && e.target.closest('[data-tool="ansimg"]');
    if (ansImgBtn) {
      const cs = String((isEdit ? item.subject : "") || (($("#q-subject", m.mask) || {}).value || "")).trim();
      openImagePicker((name) => {
        const el = $("#q-ans", m.mask);
        if (el) insertAtCursor(el, `[${name}]`);
      }, cs);
      return;
    }
    // 在「题目解析」里插入图片
    const explainImgBtn = e.target && e.target.closest && e.target.closest('[data-tool="explainimg"]');
    if (explainImgBtn) {
      const cs = String((isEdit ? item.subject : "") || (($("#q-subject", m.mask) || {}).value || "")).trim();
      openImagePicker((name) => {
        const el = $("#q-explain", m.mask);
        if (el) insertAtCursor(el, `[${name}]`);
      }, cs);
    }
  });

  function refreshAnswerUI(keepAns) {
    const t = typeSel.value;
    const isChoice = t === "单选题" || t === "多选题";
    optGroup.style.display = isChoice ? "" : "none";
    wholeGroup.style.display = t === "填空题" && isEdit && item.wholeString ? "" : "none";
    blanksGroup.style.display = t === "填空题" ? "" : "none";
    $("#q-answer-group", m.mask).style.display = (t === "填空题") ? "none" : "";
    ansLabel.textContent = (t === "简答题" || t === "证明题") ? "参考答案" : (t === "计算题" ? "参考答案（计算结果）" : "答案");
    const lines = isChoice ? currentOptionLines() : [];
    const letters = LETTERS.slice(0, lines.length);
    // 选项变动时保留用户已填的答案（重建答案框会清掉它）
    const prevAnsEl = $("#q-ans", m.mask);
    const keepVal = keepAns && prevAnsEl ? prevAnsEl.value : null;

    if (t === "判断题") {
      tip.textContent = "";
      ansWrap.innerHTML = `<select class="answer-input" id="q-ans" style="width:auto"><option value="正确">正确</option><option value="错误">错误</option></select>`;
    } else if (t === "单选题") {
      tip.textContent = lines.length ? `有效选项：${letters.join(" / ")}` : "请先在上方输入选项";
      ansWrap.innerHTML = `<select class="answer-input" id="q-ans" style="width:auto">${letters.map((l) => `<option value="${l}">${l}</option>`).join("")}</select>`;
    } else if (t === "多选题") {
      tip.textContent = "输入正确选项字母，如 ABD（至少 2 个，可换行）";
      ansWrap.innerHTML = `<textarea class="answer-input" id="q-ans" rows="2" placeholder="如：ABD"></textarea>`;
    } else if (t === "简答题" || t === "证明题" || t === "计算题") {
      tip.textContent = "";
      ansWrap.innerHTML = `<div style="margin-bottom:6px">
          <button type="button" class="btn btn-ghost btn-sm" data-tool="ansimg">🖼 在答案里插入图片</button>
        </div>
        <textarea class="answer-input" id="q-ans" rows="3" placeholder="参考答案"></textarea>`;
    }

    /* 回填已有答案：选项变动时保留用户当前输入，其余情况用题目原答案 */
    if (keepVal !== null) {
      const el = $("#q-ans", m.mask);
      if (el) el.value = keepVal;
    } else if (isEdit && itemAnswer !== undefined && itemAnswer !== null) {
      if (t === "判断题") { const el = $("#q-ans", m.mask); if (el) el.value = itemAnswer === "错误" ? "错误" : "正确"; }
      else if (t === "单选题") { const el = $("#q-ans", m.mask); if (el && typeof itemAnswer === "string") el.value = itemAnswer.trim().toUpperCase(); }
      else if (t === "多选题") { const el = $("#q-ans", m.mask); if (el) el.value = typeof itemAnswer === "string" ? itemAnswer : (itemAnswer && itemAnswer.items ? "" : String(itemAnswer)); }
      else if (t === "简答题" || t === "证明题" || t === "计算题") { const el = $("#q-ans", m.mask); if (el) el.value = typeof itemAnswer === "string" ? itemAnswer : ""; }
    }
    if (t === "填空题") {
      const wholeEl = $("#q-whole", m.mask);
      // 整串模式的参考答案：兼容 dict 形态 answer.items[0].accept（v2）与旧字符串
      let wholeRef = "";
      if (itemAnswer && typeof itemAnswer === "object" && Array.isArray(itemAnswer.items)) {
        const first = itemAnswer.items[0] || {};
        wholeRef = (first.accept || []).join(" | ");
      } else if (typeof itemAnswer === "string") {
        wholeRef = itemAnswer;
      }
      if (wholeEl) wholeEl.value = (isEdit && item.wholeString) ? wholeRef : "";
      // 载入每空答案
      if (isEdit && !item.wholeString && itemAnswer && itemAnswer.items) {
        blankItems = (itemAnswer.items || []).map((it) => ({
          accept: (it.accept || []).slice(), group: it.group || 0,
        }));
      } else if (!isEdit) {
        blankItems = [];
      }
      refreshBlankRows();
    }
    if (t !== "填空题") textHint.textContent = t === "填空题" ? textHint.textContent : "";
  }
  typeSel.addEventListener("change", refreshAnswerUI);
  // 选项输入：自动长高 + 刷新「有效选项」提示（保留正在填的答案）
  optList.addEventListener("input", (e) => {
    if (!e.target || !e.target.closest || !e.target.closest(".q-opt-text")) return;
    fitOptTextareas();
    refreshAnswerUI(true);
  });
  // 删除选项
  optList.addEventListener("click", (e) => {
    const del = e.target && e.target.closest && e.target.closest(".q-opt-del");
    if (!del) return;
    const row = del.closest(".q-opt-row");
    if (row) row.remove();
    renumberOptRows();
    refreshAnswerUI(true);
  });
  const addOptBtn = $("#q-opt-add", m.mask);
  if (addOptBtn) addOptBtn.addEventListener("click", () => {
    addOptionRow("");
    refreshAnswerUI(true);
  });
  textTa.addEventListener("input", refreshBlankRows);
  refreshAnswerUI();

  function collectBlanksFromDom() {
    const rows = $$(".fill-editor-row", m.mask);
    const items = [];
    rows.forEach((row) => {
      const acc = $(".fe-accept", row);
      if (!acc) return;   // 不是填空行（防御：其它编辑行不许带 .fill-editor-row）
      const i = Number(acc.dataset.i);
      const acceptRaw = acc.value;
      const grp = $(".fe-group", row);
      const groupRaw = Number(grp ? grp.value : 0) || 0;
      const accept = acceptRaw.split("|").map((s) => s.trim()).filter(Boolean);
      const it = { accept };
      if (groupRaw > 0) it.group = groupRaw;
      items[i] = it;
    });
    // 填满空白位置
    const n = countBlanks(textTa.value);
    while (items.length < n) items.push({ accept: [] });
    return items.slice(0, n).map((it) => it || { accept: [] });
  }

  function buildPayload() {
    const subject = $("#q-subject", m.mask).value;
    const text = textTa.value.trim();
    const t = typeSel.value;
    if (!subject) throw new Error("请选择科目");
    if (!text) throw new Error("题干不能为空");

    if (t === "判断题") {
      const v = ($("#q-ans", m.mask) || {}).value === "错误" ? "错误" : "正确";
      return { subject, question: { type: "判断题", text, answer: v } };
    }
    if (t === "填空题") {
      if (isEdit && item.wholeString) {
        const el = $("#q-whole", m.mask) || {};
        let whole = String(el.value || "").trim();
        // 未修改时沿用原参考答案（dict 形态取 accept[0]）
        if (!whole && itemAnswer && typeof itemAnswer === "object" && Array.isArray(itemAnswer.items)) {
          whole = ((itemAnswer.items[0] || {}).accept || [""])[0] || "";
        }
        if (!whole) throw new Error("参考答案不能为空");
        return { subject, question: { type: "填空题", text, answer: { whole: true, items: [{ accept: [whole] }] } } };
      }
      const n = countBlanks(text);
      if (n === 0) throw new Error("题干里没有空位：请用「＋插入空位」在题目中插入【N】");
      const items = collectBlanksFromDom();
      if (items.some((it) => !it.accept.length)) throw new Error("每个空都要填写可接受答案");
      return { subject, question: { type: "填空题", text, answer: { items } } };
    }
    const ansEl = $("#q-ans", m.mask);
    if (!ansEl || !String(ansEl.value).trim()) throw new Error("答案不能为空");

    if (t === "单选题" || t === "多选题") {
      const lines = currentOptionLines();
      if (lines.length === 0) throw new Error("请至少输入一个选项");
      // 只去掉明确的「A.」「B)」这类选项编号前缀；不能把 "y = x + 1" 里的首字母+空格当编号剥掉
      const options = lines.map((ln, i) => [LETTERS[i], ln.replace(/^[A-Za-z][.)、．]\s*/, "").trim()]);
      if (t === "多选题" && options.length < 2) throw new Error("多选题至少需要两个选项");
      const valid = options.map(([l]) => l);
      let answer = String(ansEl.value).trim().toUpperCase().replace(/\s/g, "");
      if (t === "多选题") {
        if (answer.length < 2) throw new Error("多选题至少需要两个正确答案");
        for (const ch of answer) if (!valid.includes(ch)) throw new Error(`无效的答案选项: ${ch}`);
        if (new Set(answer.split("")).size !== answer.length) throw new Error("答案选项不能重复");
      } else {
        if (!valid.includes(answer)) throw new Error(`答案必须是 ${valid.join(" / ")} 之一`);
      }
      return { subject, question: { type: t, text, options, answer } };
    }
    if (t === "简答题" || t === "证明题" || t === "计算题") {
      return { subject, question: { type: t, text, answer: String(ansEl.value).trim() } };
    }
    throw new Error(`不支持的题型: ${t}`);
  }

  async function doSave() {
    let payload;
    try { payload = buildPayload(); } catch (e) { toast(e.message, "err"); return false; }
    payload.question.images = stemImgs.slice();
    const explainEl = $("#q-explain", m.mask);
    const explain = explainEl ? String(explainEl.value || "").trim() : "";
    if (explain) payload.question.explain = explain;
    if (isEdit) {
      payload.question.flag_star = !!item.flag_star;
      payload.question.flag_cross = !!item.flag_cross;
      await api("PUT", "/api/questions", { subject: payload.subject, index: item.index, question: payload.question });
    } else {
      await api("POST", "/api/questions", payload);
    }
    return true;
  }

  m.mask.addEventListener("click", async (e) => {
    const act = e.target && e.target.dataset && e.target.dataset.act;
    if (act === "cancel") { m.close(); return; }
    if (act === "save-continue") {
      if (await doSave()) {
        onSaved();
        textTa.value = "";
        renderOptionRows(null);
        blankItems = [];
        stemImgs = [];
        refreshStemImgs();
        refreshAnswerUI();
        toast("已保存，继续录入下一题", "ok");
      }
      return;
    }
    if (act === "save") {
      if (await doSave()) { m.close(); onSaved(); }
    }
  });
}

/* ============================================================
   刷题报告
   ============================================================ */

async function renderReports(view) {
  const data = await api("GET", "/api/reports");
  const rows = data.items.length === 0
    ? `<div class="empty"><div class="big">📄</div>还没有刷题报告。<br>完成一组练习后会<strong>自动保存</strong>，或使用终端版生成的报告也会显示在这里。</div>`
    : data.items.map((r) => `
      <div class="report-item" data-name="${esc(r.name)}">
        <span class="report-icon">📄</span>
        <span class="report-name">${esc(r.name)}</span>
        <span class="report-meta">${esc(r.mtime)}<br>${r.size} 字节</span>
        <button class="btn btn-sm btn-red-ghost report-del" data-name="${esc(r.name)}" title="删除该报告">删除</button>
      </div>`).join("");

  view.innerHTML = `
    <div class="page-head"><h2>刷题报告</h2><div class="sub">共 ${data.total} 份 · 点击查看内容，删除前请确认</div></div>
    <div class="card">${rows}</div>
    <div id="report-body" style="margin-top:16px"></div>`;

  $$(".report-item", view).forEach((item) => item.addEventListener("click", async (e) => {
    if (e.target.closest(".report-del")) return;
    const name = item.dataset.name;
    const res = await api("GET", `/api/reports/${encodeURIComponent(name)}`);
    $("#report-body", view).innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <h3 style="margin:0;font-size:16px">${esc(name)}</h3>
        <button class="btn btn-sm btn-ghost" id="report-hide">收起</button>
      </div>
      <pre class="report-content">${esc(res.content)}</pre>`;
    $("#report-hide", view).addEventListener("click", () => { $("#report-body", view).innerHTML = ""; });
  }));

  $$(".report-del", view).forEach((btn) => btn.addEventListener("click", async (e) => {
    e.stopPropagation();
    const name = btn.dataset.name;
    const ok = await confirmModal({
      title: "删除报告",
      message: `确定删除报告「${esc(name)}」吗？<br>删除后不可恢复。`,
      okText: "删除", danger: true,
    });
    if (!ok) return;
    await api("DELETE", `/api/reports?name=${encodeURIComponent(name)}`);
    toast("报告已删除", "ok");
    render();
  }));
}

/* ============================================================
   批量导入（judge 转换）
   ============================================================ */

/* 进入/重置批量导入流程 */
function resetImportFlow(prefillSubject) {
  const f = {
    step: 1,                       // 1=选年级科目，2=judge+文本+预览+导入
    grade: "",
    subject: "",
    prefill: prefillSubject || "",
    judges: [],
    judgeTotal: 0,
    judgeLoading: false,
    judgeId: "",
    raw: "",
    preview: null,
    count: 0,
    busy: false,
    done: false,
    lastInserted: 0,
  };
  state.importFlow = f;
  return f;
}

async function loadJudgeList(flow) {
  flow.judgeLoading = true;
  try {
    const data = await api("GET", "/api/import/judges");
    flow.judges = data.judges || [];
    flow.judgeTotal = data.total || 0;
  } catch (e) { /* api 已提示 */ }
  flow.judgeLoading = false;
}

function gradeOfSubject(ov, subject) {
  for (const g of ov.grades) {
    if (g.subjects.some((s) => s.name === subject)) return g.name;
  }
  return "";
}

async function renderImport(view) {
  const ov = await getOverview();
  const allSubjects = ov.grades.flatMap((g) => g.subjects);
  const flow = state.importFlow || resetImportFlow(null);
  state.importFlow = flow;

  // 每次从其它页面进入批量导入界面时，自动重新读取 judge 清单（数量与文件名实时）
  if (state.routeChanged && flow.step === 2 && !flow.busy && !flow.judgeLoading) {
    await loadJudgeList(flow);
  }

  // 预填科目 -> 自动带出年级
  if (flow.prefill && !flow.subject) {
    flow.subject = flow.prefill;
    flow.grade = gradeOfSubject(ov, flow.prefill);
  }

  /* ---------- 第 1 步：选择年级与科目 ---------- */
  if (flow.step === 1) {
    const gradeOptions = ov.grades
      .map((g) => `<option value="${esc(g.name)}" ${g.name === flow.grade ? "selected" : ""}>${esc(g.name)}</option>`)
      .join("");
    const gradeSubjects = (ov.grades.find((g) => g.name === flow.grade) || { subjects: [] }).subjects;
    const subjectOptions = gradeSubjects
      .map((s) => `<option value="${esc(s.name)}" ${s.name === flow.subject ? "selected" : ""}>${esc(s.name)}（${s.questionCount}题）</option>`)
      .join("");

    view.innerHTML = `
      <div class="page-head"><h2>批量导入题目</h2>
        <div class="sub">第 1 步：选择目标年级与科目，确定后进入转换录入界面。</div></div>
      <div class="card" style="padding:24px 28px;max-width:560px">
        <div class="form-group">
          <label>年级</label>
          <select class="answer-input" id="imp-grade" style="width:100%"><option value="">请选择</option>${gradeOptions}</select>
        </div>
        <div class="form-group">
          <label>科目</label>
          <select class="answer-input" id="imp-subject" style="width:100%">
            <option value="">${gradeSubjects.length ? "请选择科目" : "（该年级暂无科目）"}</option>${subjectOptions}
          </select>
        </div>
        <div style="display:flex;gap:10px;margin-top:16px">
          <button class="btn btn-ghost" id="imp-back">返回</button>
          <button class="btn btn-primary" id="imp-next" ${flow.subject ? "" : "disabled"}>确定，进入录入界面 →</button>
        </div>
      </div>`;

    const gradeSel = $("#imp-grade", view);
    const subjSel = $("#imp-subject", view);
    const nextBtn = $("#imp-next", view);

    gradeSel.addEventListener("change", () => {
      flow.grade = gradeSel.value;
      flow.subject = "";
      render();
    });
    subjSel.addEventListener("change", () => {
      flow.subject = subjSel.value;
      nextBtn.disabled = !flow.subject;
    });
    $("#imp-back", view).addEventListener("click", () => navTo("library"));
    nextBtn.addEventListener("click", async () => {
      if (!flow.subject) { toast("请先选择科目", "info"); return; }
      flow.step = 2;
      flow.preview = null;
      flow.done = false;
      await loadJudgeList(flow);
      render();
    });
    return;
  }

  /* ---------- 第 2 步：judge + 原始文本 + 预览 + 导入 ---------- */
  const scopeGrade = flow.grade ? `【${esc(flow.grade)}】` : "";
  const judgeOptionsHtml = (flow.judgeLoading ? [] : flow.judges).map((j) =>
    `<option value="${esc(j.id)}" ${j.id === flow.judgeId ? "selected" : ""}>${esc(j.name)} —— ${esc(j.desc)}</option>`).join("");

  let previewHtml = "";
  if (flow.preview !== null) {
    if (flow.count > 0) {
      previewHtml = `
        <div class="feedback correct" style="margin-top:14px"><b>✅ 识别到 ${flow.count} 道题</b>（下方为转换后文本预览）</div>
        <pre class="report-content" style="margin-top:8px">${esc(flow.preview)}</pre>`;
    } else {
      previewHtml = `
        <div class="feedback wrong" style="margin-top:14px"><b>⚠️ 未识别到任何题目</b><br>请检查原始文本格式，或换一个转换规则再试。</div>`;
    }
  }

  view.innerHTML = `
    <div class="page-head">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h2>批量导入题目</h2>
          <div class="sub">第 2 步 · 目标：${scopeGrade}<b>${esc(flow.subject)}</b>（确定后可直接录入题库）</div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-ghost" id="imp-back2">← 重选科目</button>
        </div>
      </div>
    </div>
    <div class="card" style="padding:20px 24px">
      <div class="form-group">
        <label>转换规则（judge）—— 共 ${flow.judgeLoading ? "…读取中" : `<b>${flow.judgeTotal}</b> 个`}（自动读取 convert_tools/ 目录）</label>
        <div style="display:flex;gap:8px">
          <select class="answer-input" id="imp-judge" style="flex:1" ${flow.judgeLoading ? "disabled" : ""}>
            <option value="">${flow.judgeLoading ? "读取中…" : "请选择转换规则"}</option>${judgeOptionsHtml}
          </select>
          <button class="btn btn-ghost" id="imp-refresh" ${flow.judgeLoading ? "disabled" : ""}>⟳ 刷新</button>
        </div>
        <div class="hint">judge 文件名即显示名；判断题答案自动存为“正确/错误”，选择题字母数≥2 自动记为多选题（v2 存储为 单选题/多选题）。</div>
      </div>
      <div class="form-group">
        <label>待导入的原始文本</label>
        <div style="margin-bottom:6px;display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-ghost" id="imp-img">🖼 从图片库插入 / 上传图片</button>
        </div>
        <textarea class="answer-input" id="imp-text" rows="10" placeholder="把考试导出的原始文本粘贴到这里（如 分数/作者/单位/题干/T/F/参考答案 格式）">${esc(flow.raw)}</textarea>
        <div class="hint">图片：文件名要写在题干/选项的<strong>同一行文本</strong>里（例如“……如下图所示。5.png”），图片本身按科目放在项目 <code>pictures/科目/</code>（当前科目图可直接用按钮插入，插入的是带科目前缀的相对路径）；转换后图片随该行文字进入题目并自动显示。</div>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-primary" id="imp-preview" ${flow.busy || flow.judgeLoading ? "disabled" : ""}>🔎 转换并预览</button>
        <button class="btn btn-green" id="imp-apply" disabled>✔ 确认导入 <span id="imp-apply-n">0</span> 题</button>
      </div>
      ${previewHtml}
    </div>`;

  const judgeSel = $("#imp-judge", view);
  const textArea = $("#imp-text", view);
  const imgBtn = $("#imp-img", view);
  if (imgBtn) imgBtn.addEventListener("click", () => openImagePicker((name) => insertAtCursor(textArea, name), flow.subject));
  const previewBtn = $("#imp-preview", view);
  const applyBtn = $("#imp-apply", view);
  const applyN = $("#imp-apply-n", view);

  const updateApply = () => {
    if (applyN) applyN.textContent = String(flow.count);
    if (applyBtn) applyBtn.disabled = !(flow.count > 0) || flow.busy || flow.done || !judgeSel.value || !textArea.value.trim();
  };
  updateApply();

  judgeSel.addEventListener("change", () => { flow.judgeId = judgeSel.value; updateApply(); });
  textArea.addEventListener("input", () => { flow.raw = textArea.value; updateApply(); });

  $("#imp-back2", view).addEventListener("click", () => {
    flow.step = 1; flow.preview = null; flow.done = false;
    render();
  });
  $("#imp-refresh", view).addEventListener("click", async () => {
    await loadJudgeList(flow);
    flow.preview = null; flow.done = false;
    render();
  });

  previewBtn.addEventListener("click", async () => {
    const judgeId = judgeSel.value;
    const text = textArea.value;
    if (!judgeId) { toast("请先选择转换规则", "info"); return; }
    if (!text.trim()) { toast("请先粘贴原始文本", "info"); return; }
    flow.busy = true;
    previewBtn.disabled = true;
    applyBtn.disabled = true;
    try {
      const res = await api("POST", "/api/import/preview", { subject: flow.subject, judge: judgeId, text });
      flow.count = res.count || 0;
      flow.preview = res.preview || "";
      flow.judgeId = judgeId;
    } catch (e) { /* api 已提示 */ }
    flow.busy = false;
    render();
  });

  applyBtn.addEventListener("click", async () => {
    if (!(flow.count > 0)) { toast("请先转换预览", "info"); return; }
    const judgeId = judgeSel.value || flow.judgeId;
    if (!judgeId) { toast("请选择转换规则并重新预览", "info"); return; }
    flow.judgeId = judgeId;
    flow.busy = true;
    applyBtn.disabled = true;
    previewBtn.disabled = true;
    let ok = false;
    try {
      const res = await api("POST", "/api/import/apply", {
        subject: flow.subject, judge: flow.judgeId, text: flow.raw,
      });
      ok = true;
      flow.lastInserted = res.inserted || 0;
      invalidateOverview();
    } catch (e) { /* api 已提示；失败时保留 raw/preview/count 便于直接重试 */ }
    flow.busy = false;
    if (ok) {
      // 成功：自动清空本批，回到“可继续粘贴下一批”的状态（无需刷新）
      flow.raw = "";
      flow.preview = null;
      flow.count = 0;
      flow.done = false;
      toast(`已导入 ${flow.lastInserted} 道题，可直接粘贴下一批继续`, "ok");
    }
    render();
  });
}

/* ============================================================
   回收站
   ============================================================ */

async function renderRecycle(view) {
  const data = await api("GET", "/api/recycle");
  const all = data.items || [];
  state.recycleFilter = state.recycleFilter || { subject: "全部科目" };
  const f = state.recycleFilter;
  const subjects = [...new Set(all.map((i) => i.subject))].sort();

  const items = f.subject === "全部科目" ? all : all.filter((i) => i.subject === f.subject);
  const sel = new Set();

  const subjOptions = `<button class="chip ${f.subject === "全部科目" ? "active" : ""}" data-k="全部科目">全部科目 (${all.length})</button>` +
    subjects.map((s) => `<button class="chip ${f.subject === s ? "active" : ""}" data-k="${esc(s)}">${esc(s)}</button>`).join("");

  const rows = items.length === 0
    ? `<div class="empty"><div class="big">🗑</div>回收站是空的。<br>在「题库管理」或「查重结果」中删除的题目会先进这里（最多保存 500 条）。</div>`
    : items.map((r) => `
      <div class="q-row" data-id="${r.id}">
        <div class="q-row-head">
          <input type="checkbox" class="row-check" data-sel="${r.id}" title="选择">
          <span class="idx">#${r.original_index + 1}</span>
          ${badgeHtml(r.label)}
          <span class="q-subject">${esc(r.subject)}</span>
          <span class="q-preview" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.preview)}</span>
          <span class="muted small" style="white-space:nowrap">${esc(r.deleted_at || "")}</span>
          <div class="q-row-actions">
            <button class="btn btn-sm btn-green" data-a="restore">恢复</button>
            <button class="btn btn-sm btn-red-ghost" data-a="purge">彻底删除</button>
          </div>
        </div>
      </div>`).join("");

  view.innerHTML = `
    <div class="page-head">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div><h2>回收站</h2><div class="sub">删除的题目先到这里 · 已存 <b>${all.length}</b> / 500 条（超出自动丢弃最旧）</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost" id="re-restore-sel" disabled>↩ 恢复所选</button>
          <button class="btn btn-red-ghost" id="re-purge-sel" disabled>🗑 彻底删除所选</button>
          <button class="btn btn-red-ghost" id="re-purge-all" ${all.length ? "" : "disabled"}>清空回收站</button>
        </div>
      </div>
    </div>
    <div class="filter-chips">${subjOptions}</div>
    <div class="muted small" style="margin:0 2px 10px">当前显示 <b>${items.length}</b> 条 · 已选 <b id="re-count">0</b> 条</div>
    ${rows}`;

  const setSelUI = () => {
    const n = sel.size;
    const c = $("#re-count", view);
    if (c) c.textContent = String(n);
    const r1 = $("#re-restore-sel", view);
    const r2 = $("#re-purge-sel", view);
    if (r1) r1.disabled = n === 0;
    if (r2) r2.disabled = n === 0;
  };

  $$(".chip", view).forEach((c) => c.addEventListener("click", () => {
    f.subject = c.dataset.k;
    render();
  }));

  $$(".row-check", view).forEach((c) => c.addEventListener("change", () => {
    if (c.checked) sel.add(c.dataset.sel); else sel.delete(c.dataset.sel);
    setSelUI();
  }));

  view.onclick = async (e) => {
    const btn = e.target.closest("[data-a]");
    if (!btn) return;
    const row = btn.closest(".q-row");
    if (!row) return;
    const id = Number(row.dataset.id);
    const act = btn.dataset.a;
    if (act === "restore") {
      await api("POST", "/api/recycle/restore", { ids: [id] });
      toast("已恢复该题", "ok");
      invalidateOverview();
      render();
    } else if (act === "purge") {
      const ok = await confirmModal({ title: "彻底删除", message: "从回收站彻底删除后<b>不可恢复</b>，确定吗？", okText: "彻底删除", danger: true });
      if (ok) {
        await api("DELETE", `/api/recycle?id=${id}`);
        toast("已彻底删除", "ok");
        render();
      }
    }
  };

  $("#re-restore-sel", view).addEventListener("click", async () => {
    if (!sel.size) return;
    await api("POST", "/api/recycle/restore", { ids: [...sel].map(Number) });
    toast(`已恢复 ${sel.size} 条`, "ok");
    invalidateOverview();
    render();
  });
  $("#re-purge-sel", view).addEventListener("click", async () => {
    if (!sel.size) return;
    const ok = await confirmModal({ title: "彻底删除所选", message: `将彻底删除选中的 <b>${sel.size}</b> 条记录，不可恢复。`, okText: "彻底删除", danger: true });
    if (ok) {
      await api("DELETE", `/api/recycle?ids=${[...sel].join(",")}`);
      toast("已彻底删除", "ok");
      render();
    }
  });
  $("#re-purge-all", view).addEventListener("click", async () => {
    const ok = await confirmModal({ title: "清空回收站", message: `将彻底删除全部 <b>${all.length}</b> 条记录，不可恢复。`, okText: "清空", danger: true });
    if (ok) {
      await api("DELETE", "/api/recycle?all=1");
      toast("回收站已清空", "ok");
      render();
    }
  });
  setSelUI();
}

/* ============================================================
   设置
   ============================================================ */

async function renderSettings(view) {
  // 汇总默认记录（含各科 records），供重置摘要显示
  let total = 0, correct = 0, wrong = 0, acc = null;
  try {
    const ov = await getOverview(true);
    const subs = ov.grades.flatMap((g) => g.subjects);
    for (const s of subs) {
      const r = s.records;
      if (r) { total += r.total || 0; correct += r.correct || 0; }
    }
    wrong = total - correct;
    acc = total ? (correct / total * 100).toFixed(1) : null;
  } catch (e) { /* ignore */ }

  view.innerHTML = `
    <div class="page-head"><h2>设置</h2><div class="sub">更改即时保存到本浏览器，下次自动生效。</div></div>
    <div class="card" style="padding:20px 24px;max-width:680px">
      <div class="form-group">
        <label>答题方式（选择题）</label>
        <label class="opt" style="cursor:pointer;display:flex;align-items:center">
          <input type="radio" name="choice-mode" value="manual" ${state.settings.choiceAutoSubmit ? "" : "checked"}>
          <span class="opt-text">单选/多选：点击选项后需点「提交答案」</span>
        </label>
        <label class="opt" style="cursor:pointer;display:flex;align-items:center">
          <input type="radio" name="choice-mode" value="auto" ${state.settings.choiceAutoSubmit ? "checked" : ""}>
          <span class="opt-text">单选：点击选项即直接提交（多选题仍为点选后手动提交）</span>
        </label>
        <div class="hint">该设置仅影响刷题中的<strong>单选题</strong>；判断题/填空题/多选题不受影响。</div>
      </div>
    </div>
    <div class="card" style="padding:20px 24px;max-width:680px;margin-top:14px">
      <div class="form-group" style="margin-bottom:6px">
        <label>刷题记录（正确率统计）</label>
        <div class="small muted">当前共答 <b>${total}</b> 题 · 答对 <span style="color:var(--green);font-weight:700">${correct}</span> · 答错 <span style="color:var(--red);font-weight:700">${wrong}</span> · 总正确率 <b>${acc === null ? "—" : acc + "%"}</b></div>
        <div class="hint">记录在首页每科卡片可见；账号功能将在后续版本接入（当前为公共记录）。</div>
      </div>
      <button class="btn btn-red-ghost" id="btn-reset-records" ${total ? "" : "disabled"}>🗑 重置刷题记录</button>
    </div>
    <div class="card" style="padding:20px 24px;max-width:680px;margin-top:14px">
      <div class="form-group">
        <label>数据存档</label>
        <div class="small muted">把当前全部题库、错题本、标记、正确率与考试记录、刷题进度打包成 zip。把文件交给新安装的程序，用「导入存档」即可直接恢复进度。</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="btn btn-primary" id="btn-archive-save">📦 保存并下载存档</button>
          <input type="file" id="archive-file" accept=".zip,application/zip" style="display:none">
          <button class="btn btn-ghost" id="btn-archive-import">📥 导入存档</button>
        </div>
        <div class="hint" id="archive-last">尚未生成存档。导入前会先自动备份当前数据到 backups/。</div>
      </div>
    </div>
    <div class="card" style="padding:20px 24px;max-width:680px;margin-top:14px">
      <div class="form-group">
        <label>题库更新（远程 GitHub）</label>
        <div class="small muted">题库由维护者发布在 GitHub 仓库。点「检查更新」联网对比远程清单；有变化时点「立即更新」下载。更新前会自动把旧题库备份到 <b>backups/</b>，更新后页面自动刷新。</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="btn btn-ghost" id="btn-bank-check">🔍 检查更新</button>
          <button class="btn btn-primary" id="btn-bank-update" disabled>⬇️ 立即更新</button>
        </div>
        <div class="hint" id="bank-status">尚未检查。用 git clone 安装的会自动识别仓库；用 zip 安装的请先按《接入GitHub完整流程.md》配置远程仓库。</div>
      </div>
    </div>
    <div class="card" style="padding:20px 24px;max-width:680px;margin-top:14px">
      <div class="form-group" style="margin-bottom:0">
        <label>运行环境</label>
        <div class="small muted" id="app-info">读取中…</div>
      </div>
    </div>`;

  /* ---------- 运行环境信息（默认模式 / Android 私有目录） ---------- */
  (async () => {
    const box = $("#app-info", view);
    if (!box) return;
    try {
      const info = await api("GET", "/api/app/info");
      const p = info.paths || {};
      const remote = info.remote
        ? `<a href="${esc(info.remote.url)}" target="_blank" rel="noopener">${esc(info.remote.url)}</a>（分支 ${esc(info.remote.branch)}）`
        : "未配置（可在题库更新卡片中检查）";
      const seed = (info.seed && info.seed.seed_version) || "—";
      box.innerHTML = `
        <div>运行形态：<b>${info.platform === "android" ? "Android 应用（数据存于应用私有目录）" : "桌面 / 浏览器"}</b>${info.app_version ? ` · 版本 ${esc(info.app_version)}` : ""}</div>
        <div>数据目录：<code>${esc(p.HOME || "")}</code></div>
        <div>题库来源：${remote}</div>
        <div>离线种子：${esc(seed)} · Python ${esc(info.python || "")}</div>`;
    } catch (e) {
      box.textContent = "读取运行环境信息失败";
    }
  })();

  $$('input[name="choice-mode"]', view).forEach((r) => r.addEventListener("change", () => {
    state.settings.choiceAutoSubmit = (r.value === "auto");
    saveSettings();
    toast(state.settings.choiceAutoSubmit ? "已开启：单选题点击即提交" : "已关闭：单选题手动提交", "ok");
  }));

  $("#btn-reset-records", view).addEventListener("click", async () => {
    const ok = await confirmModal({
      title: "重置刷题记录",
      message: "将清空全部<strong>正确率刷题记录</strong>（首页各科正确率归零），此操作不可恢复。确定重置吗？",
      okText: "重置", danger: true,
    });
    if (!ok) return;
    await api("POST", "/api/records/reset", {});
    toast("刷题记录已重置", "ok");
    invalidateOverview();
    render();
  });

  /* ---------- 数据存档 ---------- */
  const lastEl = $("#archive-last", view);
  $("#btn-archive-save", view).addEventListener("click", async () => {
    const res = await api("GET", "/api/archive/save");
    if (lastEl) lastEl.textContent = `已生成：${res.name}（含 ${res.files} 个数据文件 / ${res.questions} 题，保存于 backups/）`;
    toast("存档已生成，正在下载", "ok");
    const a = document.createElement("a");
    a.href = `/api/archive/download?name=${encodeURIComponent(res.name)}`;
    a.download = res.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  const fileInput = $("#archive-file", view);
  $("#btn-archive-import", view).addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    const ok = await confirmModal({
      title: "导入存档",
      message: `将用「${esc(file.name)}」<strong>覆盖</strong>当前题库/记录/进度。<br>导入前服务端会先自动备份当前数据到 backups/（可回退）。继续吗？`,
      okText: "导入并覆盖", danger: true,
    });
    if (!ok) return;
    try {
      const resp = await fetch("/api/archive/restore", { method: "POST", body: file });
      let data = null;
      try { data = await resp.json(); } catch (e) { /* 非 JSON */ }
      if (!resp.ok || (data && data.ok === false)) {
        toast((data && data.error) || `导入失败 (${resp.status})`, "err");
        return;
      }
      toast(`导入成功：${data.restored.length} 个文件 / ${data.questions} 题（原数据备份：${data.backup}）`, "ok");
      invalidateOverview();
      setTimeout(() => location.reload(), 1300);
    } catch (e) {
      toast("网络错误：导入失败", "err");
    }
  });

  /* ---------- 题库更新（远程 GitHub） ---------- */
  const bankStatus = $("#bank-status", view);
  const btnCheck = $("#btn-bank-check", view);
  const btnUpdate = $("#btn-bank-update", view);

  async function bankDoUpdate() {
    btnUpdate.disabled = true;
    bankStatus.textContent = "正在下载并更新题库…（需要联网，请稍候）";
    try {
      const r = await api("POST", "/api/bank/update");
      if (!r.ok) {
        bankStatus.innerHTML = `✗ ${esc(r.error || r.summary || "更新失败")}`;
        return;
      }
      bankStatus.innerHTML = `✓ ${esc(r.summary)}${r.backup ? `（旧文件已备份到 backups/${esc(r.backup)}）` : ""}`;
      toast("题库更新完成，页面即将刷新", "ok");
      setTimeout(() => location.reload(), 1500);
    } catch (e) {
      bankStatus.textContent = "网络错误：更新失败";
    } finally {
      btnUpdate.disabled = false;
    }
  }

  btnUpdate.addEventListener("click", bankDoUpdate);

  btnCheck.addEventListener("click", async () => {
    btnCheck.disabled = true;
    btnUpdate.disabled = true;
    bankStatus.textContent = "正在检查更新…（需要联网，请稍候）";
    try {
      const info = await api("GET", "/api/bank/info");
      if (!info.configured) {
        bankStatus.innerHTML = `⚠️ 未配置远程仓库。<br>${esc((info.error || "").replace(/\n/g, "<br>"))}`;
        return;
      }
      const r = await api("GET", "/api/bank/check");
      if (!r.ok) {
        bankStatus.innerHTML = `✗ ${esc(r.error || r.summary || "检查失败")}`;
        return;
      }
      bankStatus.innerHTML = `远程仓库：<a href="${esc(r.remote.url)}" target="_blank" rel="noopener">${esc(r.remote.url)}</a>（分支 ${esc(r.remote.branch)}）`;
      if (r.has_updates) {
        bankStatus.innerHTML += `<br>发现更新：${esc(r.summary)}`;
        btnUpdate.disabled = false;
      } else {
        bankStatus.innerHTML += `<br>✓ ${esc(r.summary)}`;
      }
    } catch (e) {
      bankStatus.textContent = "网络错误：检查失败";
    } finally {
      btnCheck.disabled = false;
    }
  });
}

/* ============================================================
   模拟考试
   ============================================================ */

async function openExam(subject) {
  let res;
  try {
    res = await api("POST", "/api/exams/build", { subject });
  } catch (e) { return; }
  const items = res.items || [];
  if (!items.length) { toast("该科目没有可考的题目", "info"); return; }
  state.exam = {
    subject, items,
    stage: "intro",   // intro -> run -> result
    pos: 0,
    total: items.length,
    answered: 0,
    correct: 0,
    perType: {},
    finished: false,
    saved: false,
    lastScore: null,
  };
  navTo("exam");
}

function examPerType(ex) {
  const m = {};
  for (const it of ex.items) {
    const k = it.label || it.type;
    m[k] = m[k] || { total: 0, correct: 0 };
    m[k].total += 1;
  }
  return m;
}

async function renderExamRoute(view) {
  const ex = state.exam;
  if (!ex) {
    view.innerHTML = `<div class="empty"><div class="big">📝</div>当前没有模拟考试会话。<br><button class="btn btn-primary" onclick="location.hash='#/home'">返回首页选择科目</button></div>`;
    return;
  }
  if (ex.stage === "intro") {
    const comp = examPerType(ex);
    const rows = Object.entries(comp).map(([label, c]) => `
      <tr><td>${esc(label)}</td><td>${c.total}</td></tr>`).join("");
    view.innerHTML = `
      <div class="page-head"><h2>模拟考试 · ${esc(ex.subject)}</h2>
        <div class="sub">共 ${ex.total} 题 · 抽题权重：未考过 > 错题本 > 普通（配置见 exam_config.py）</div></div>
      <div class="card" style="padding:20px 24px;max-width:560px">
        <table class="rec-table"><thead><tr><th>题型</th><th>题数</th></tr></thead><tbody>${rows}</tbody></table>
        <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
          <button class="btn btn-primary" id="exam-start">开始考试</button>
          <button class="btn btn-ghost" id="exam-cancel">返回</button>
        </div>
      </div>`;
    $("#exam-start", view).addEventListener("click", () => { ex.stage = "run"; render(); });
    $("#exam-cancel", view).addEventListener("click", () => { state.exam = null; navTo("home"); });
    return;
  }
  if (ex.stage === "result") {
    if (!ex.saved && ex.answered > 0) {
      ex.saved = true;
      try { await api("POST", "/api/exams/save", { subject: ex.subject, score: ex.lastScore }); } catch (e) { /* api 已提示 */ }
    }
    const comp = examPerType(ex);
    const rows = Object.entries(comp).map(([label, c]) => {
      const st = ex.perType[label] || { correct: 0 };
      const got = st.correct || 0;
      const wrong = c.total - got;
      const fmt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
      return `<tr><td>${esc(label)}</td><td>${c.total}</td><td style="color:var(--green)">${fmt(got)}</td><td style="color:var(--red)">${fmt(wrong)}</td></tr>`;
    }).join("");
    view.innerHTML = `
      <div class="page-head"><h2>模拟考试结果 · ${esc(ex.subject)}</h2></div>
      <div class="card" style="padding:22px 26px;max-width:620px">
        <div style="text-align:center;padding:6px 0 14px">
          <div style="font-size:52px;font-weight:800;color:${ex.lastScore >= 60 ? "var(--green)" : "var(--orange)"}">${ex.lastScore} 分</div>
          <div class="small muted">已答 ${ex.answered} / ${ex.total} 题 · 答对 ${Number.isInteger(ex.correct) ? ex.correct : ex.correct.toFixed(1)} 题（部分分已折算）</div>
        </div>
        ${ex.saved ? '<div class="feedback correct">本次成绩已计入考试记录（最近10次均分参与通过率）。</div>' : ""}
        <table class="rec-table"><thead><tr><th>题型</th><th>题数</th><th>答对</th><th>答错</th></tr></thead><tbody>${rows}</tbody></table>
        <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap">
          <button class="btn btn-primary" id="exam-again">再考一次</button>
          <button class="btn btn-ghost" id="exam-export">⬇ 导出这份试卷</button>
          <button class="btn btn-ghost" id="exam-home">返回首页</button>
        </div>
      </div>`;
    $("#exam-again", view).addEventListener("click", () => { state.exam = null; openExam(ex.subject); });
    $("#exam-export", view).addEventListener("click", () => {
      const indexes = (ex.items || []).map((it) => it.index).filter((i) => typeof i === "number");
      openExportModal({
        kind: "paper",
        subject: ex.subject,
        indexes,
        title: `${ex.subject} 试卷（${indexes.length} 题，得分 ${ex.lastScore}）`,
      });
    });
    $("#exam-home", view).addEventListener("click", () => { state.exam = null; invalidateOverview(); navTo("home"); });
    return;
  }

  /* 作答中 */
  const q = ex.items[ex.pos];
  const idx = ex.pos + 1;
  view.innerHTML = `
    <div class="practice-bar">
      <span class="badge badge-plain">模拟考试</span>
      <span class="small muted">${esc(ex.subject)}</span>
      <div class="progress-wrap">
        <div class="progress-track"><div class="progress-fill" style="width:${Math.round(ex.pos / ex.total * 100)}%"></div></div>
        <div class="progress-lbl">第 ${idx} / ${ex.total} 题</div>
      </div>
      <button class="btn btn-sm btn-red-ghost" id="exam-finish">交卷</button>
    </div>
    <div class="card q-card">
      <div class="q-head">${badgeHtml(q.label || q.type)}<span class="q-subject">${esc(q.subject)}</span><span class="q-count">题库第 ${q.index + 1} 题</span></div>
      <div class="q-text">${questionBodyHtml(q)}</div>
      <div id="exam-answer-area"></div>
    </div>`;
  buildExamAnswerArea(view, ex, q);
  $("#exam-finish", view).addEventListener("click", () => { finishExam(ex); });
}

function buildExamAnswerArea(view, ex, q) {
  const area = $("#exam-answer-area", view);

  const record = (score, count = true) => {
    if (count) ex.answered += 1;
    const got = (typeof score === "number") ? score : (score ? 1 : 0);
    ex.correct += got;                       // 支持部分分（多选漏选/填空按空）
    const st = ex.perType[q.label] || (ex.perType[q.label] = { correct: 0, answered: 0 });
    st.correct += got;
    st.answered = (st.answered || 0) + 1;
  };
  const advance = async () => {
    if (ex.pos + 1 >= ex.total) { ex.pos += 1; finishExam(ex); }
    else { ex.pos += 1; render(); }
  };
  const submitAuto = async (ans) => {
    const data = await api("POST", "/api/answer", { subject: q.subject, index: q.index, answer: ans, mode: "all", exam: true });
    if (data.auto === false) return;
    record(data.score != null ? data.score : data.correct);
    advance();
  };

  if (q.type === "判断题") {
    area.innerHTML = `<div class="tf-buttons">
      <button class="tf-btn t" data-v="正确">✓ 正确</button>
      <button class="tf-btn f" data-v="错误">✗ 错误</button></div>`;
    $$(".tf-btn", area).forEach((b) => b.addEventListener("click", () => submitAuto(b.dataset.v)));
    return;
  }

  if (q.type === "单选题" || q.type === "多选题") {
    const single = q.type === "单选题";
    const opts = (q.options || []).map(([letter, text]) => `
      <label class="opt" data-letter="${letter}"><span class="opt-key">${letter}</span><span class="opt-text">${renderRichText(text)}</span></label>`).join("");
    area.innerHTML = `<div class="opt-list" id="opt-list">${opts}</div>
      <button class="btn btn-primary" id="exam-choice-submit" disabled>提交答案</button>`;
    const list = $("#opt-list", area);
    const submit = $("#exam-choice-submit", area);
    const sel = new Set();
    const refresh = () => { submit.disabled = single ? sel.size !== 1 : sel.size < 1; };
    $$(".opt", list).forEach((o) => o.addEventListener("click", () => {
      const letter = o.dataset.letter;
      if (single) { sel.clear(); sel.add(letter); $$(".opt", list).forEach((x) => x.classList.toggle("selected", x.dataset.letter === letter)); }
      else if (sel.has(letter)) { sel.delete(letter); o.classList.remove("selected"); }
      else { sel.add(letter); o.classList.add("selected"); }
      refresh();
    }));
    submit.addEventListener("click", () => {
      const ans = LETTERS.filter((l) => sel.has(l)).join("");
      if (ans) submitAuto(ans);
    });
    return;
  }

  if (q.type === "填空题") {
    if (q.wholeString) {
      area.innerHTML = `<input class="answer-input" id="exam-fill" placeholder="请输入完整答案" autocomplete="off">
        <button class="btn btn-primary" id="exam-text-submit">提交答案</button>`;
      $("#exam-text-submit", area).addEventListener("click", () => {
        const v = $("#exam-fill", area).value.trim();
        if (v) submitAuto(v);
      });
      $("#exam-fill", area).addEventListener("keydown", (e) => { if (e.key === "Enter") { const v = e.target.value.trim(); if (v) submitAuto(v); } });
    } else {
      const n = q.blankCount || countBlanks(q.text) || 1;
      let boxes = "";
      for (let i = 1; i <= n; i++) boxes += `
        <div class="fill-row"><span class="fill-idx">第${i}空</span>
        <input class="answer-input" id="exam-blank-${i}" placeholder="填写答案" autocomplete="off" style="flex:1"></div>`;
      area.innerHTML = `<div class="fill-list">${boxes}</div>
        <button class="btn btn-primary" id="exam-fill-submit" style="margin-top:8px">提交答案</button>`;
      const doSubmit = () => {
        const vals = [];
        for (let i = 1; i <= n; i++) vals.push($(`#exam-blank-${i}`, area).value.trim());
        if (vals.every((v) => v === "")) { toast("请至少填写一个空", "info"); return; }
        submitAuto(vals);
      };
      $("#exam-fill-submit", area).addEventListener("click", doSubmit);
      $$("input", area).forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doSubmit(); } }));
    }
    return;
  }

  if (q.type === "计算题") {
    area.innerHTML = `<input class="answer-input" id="exam-fill" placeholder="请输入计算结果" autocomplete="off">
      <button class="btn btn-primary" id="exam-text-submit">提交答案</button>`;
    $("#exam-text-submit", area).addEventListener("click", () => {
      const v = $("#exam-fill", area).value.trim();
      if (v) submitAuto(v);
    });
    $("#exam-fill", area).addEventListener("keydown", (e) => { if (e.key === "Enter") { const v = e.target.value.trim(); if (v) submitAuto(v); } });
    return;
  }

  if (q.type === "简答题" || q.type === "证明题") {
    // 背诵模式：只看题 + 查看答案，不计分
    area.innerHTML = `
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <button class="btn btn-primary" id="exam-reveal">👀 查看答案</button>
        <span class="small muted">该题不计分，看完点「下一题」</span>
      </div>
      <div id="exam-reveal-area"></div>`;
    $("#exam-reveal", area).addEventListener("click", () => {
      const btn = $("#exam-reveal", area);
      if (btn) btn.remove();
      const box = $("#exam-reveal-area", area);
      if (box) {
        box.innerHTML = `
          <div class="feedback neutral" style="margin-top:10px">
            <div class="fb-title">📖 参考答案</div>
            <div class="fb-line" style="white-space:pre-wrap;line-height:1.8">${renderRichText((q.answerText != null && q.answerText !== "" ? q.answerText : q.answer) || "（无参考答案）")}</div>
          </div>
          <div style="margin-top:10px"><button class="btn btn-primary" id="exam-next">下一题 →</button></div>`;
        $("#exam-next", area).addEventListener("click", () => advance());
      }
    });
    return;
  }

  // 兜底文本输入
  area.innerHTML = `<input class="answer-input" id="exam-fill" placeholder="请输入答案" autocomplete="off">
    <button class="btn btn-primary" id="exam-text-submit">提交答案</button>`;
  $("#exam-text-submit", area).addEventListener("click", () => {
    const v = $("#exam-fill", area).value.trim();
    if (v) submitAuto(v);
  });
}

function finishExam(ex) {
  if (ex.finished) return;
  ex.finished = true;
  const score = ex.answered ? Math.round((ex.correct / ex.answered) * 1000) / 10 : 0;
  ex.lastScore = score;
  ex.stage = "result";
  render();
}



function renderHelp(view) {
  view.innerHTML = `
    <div class="page-head"><h2>使用说明</h2></div>
    <div class="card" style="padding:22px 26px">
      <div class="help-block">
        <h3>📖 与终端版的关系</h3>
        <p>网页版与终端版共用同一套题库数据（<code>data/</code>）、错题本与刷题进度，<b>数据完全互通</b>：网页版做错的题会进入错题本，终端版「刷错题」时同样能看到。</p>
      </div>
      <div class="help-block">
        <h3>🎯 开始刷题</h3>
        <ul>
          <li>在<b>仪表盘</b>点击科目卡片的「开始刷题」，或点顶部「开始刷题」选择范围与模式。</li>
          <li>支持：刷全部题目、按题型（判断/选择/填空/简答证明）、仅错题复习、全部科目混合刷题；计算题自动判分。</li>
          <li><b>简答题 / 证明题</b>为「背诵模式」：只显示题目，点「查看答案」看参考答案，不作答、不计对错，看完直接下一题。</li>
          <li>每题即时判定对错；答错的自动记入错题本；错题复习中答对会自动移出错题本。</li>
          <li>中途随时点「退出练习」，之后通过「继续答题」接着刷（终端版也能继续同一份进度）；进度边做边存，直接关标签页、刷新页面也不会丢，刷新后还停在刷题界面。</li>
        </ul>
      </div>
      <div class="help-block">
        <h3>🗂 题库管理 / 📥 批量导入</h3>
        <ul>
          <li>「题库管理」：左侧选科目（或「全部科目」跨科目搜索），可按题型过滤、搜索关键词；「＋录入题目」逐题录入。</li>
          <li>「批量导入」：选年级→科目→选转换规则（judge，数量与文件名自动读取 <code>convert_tools/</code> 目录）→ 粘贴原始文本 → 预览识别题数与转换结果 → 确认后直接入库。</li>
          <li>判断题答案自动存为「正确/错误」；选择题答案字母 ≥2 记为多选题。</li>
          <li>删除题目会同步清理该题在错题本中的记录（与终端版一致）。</li>
          <li>「题目查重」：同一题型内两两比对（判断/单选/多选/填空各自比，跨题型不比）；选择题同时比对选项，选项顺序不同不影响查重。</li>
        </ul>
      </div>
      <div class="help-block">
        <h3>🖥 终端版批量导入</h3>
        <p>终端主菜单选「批量导入题目（judge 转换）」：先把原始文本保存到 <code>convert_tools/text.txt</code>，再选 judge，程序打印识别题数并把结果写入 <code>convert_tools/text_converted.txt</code>（不自动入库）。</p>
      </div>
      <div class="help-block">
        <h3>📄 刷题报告</h3>
        <p>每组刷题完成后会<b>自动保存</b>并弹出报告；报告写入 <code>reports/</code> 目录（与终端版同目录），可在「刷题报告」页查看或删除。</p>
      </div>
      <div class="help-block">
        <h3>🖼 图片题目</h3>
        <p>图片按科目存放在 <code>pictures/科目/</code>（共用图在 <code>_shared/</code>）。两种用法：① 行内精确插图——在题干/选项文本里写 <code>[数据结构/3.png]</code>（编辑器“插入图片”生成）；② 题后配图——添加到编辑器的“题后配图”列表，显示在题干下方。旧式不带括号的 <code>数据结构/3.png</code> 也能识别显示。</p>
      </div>
    </div>`;
}

/* ============================================================
   启动
   ============================================================ */

window.addEventListener("hashchange", () => { render(); });
/* 关标签页/刷新/切走时最后兜底存一次进度（beacon 在页面销毁后仍会发出） */
window.addEventListener("pagehide", flushProgressOnUnload);
window.addEventListener("beforeunload", flushProgressOnUnload);
window.addEventListener("DOMContentLoaded", () => {
  loadSettings();
  renderNav();          // 顶部导航 + 移动端底部导航（同一 NAV_ITEMS）
  render();
});

/* ⭐/❌ 题目标记（全局点击委托，题库管理行与刷题页通用） */
document.addEventListener("click", (e) => {
  const pick = e.target.closest("[data-fav-pick]");
  if (pick) { e.preventDefault(); openFavoritePicker(pick.dataset.subj, Number(pick.dataset.idx), pick); return; }
  const btn = e.target.closest("[data-flag]");
  if (btn) { e.preventDefault(); toggleQuestionFlag(btn); }
});
