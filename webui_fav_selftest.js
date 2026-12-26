/* 回归测试：收藏夹（⭐ 收藏）刷题
   1) buildPool 在 fav 模式只取 flags=star 的题
   2) startPracticeSession 支持 fav：state.practice.fav、快照 mode 带 _fav
   3) 恢复进度时从 mode 里识别 _fav
   4) 题目加入收藏：flag 按钮、题目详情弹窗、收藏夹页面、导航入口
   运行：node webui_fav_selftest.js */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function makeEl() {
  return {
    innerHTML: "", children: [], parentNode: null, style: {}, dataset: {}, value: "", _h: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertAdjacentHTML() {}, remove() {},
    querySelector() { return makeEl(); }, querySelectorAll() { return []; },
    focus() {}, click() {}, getAttribute() { return null; },
    closest() { return null; },
  };
}
const viewEl = makeEl();
const calls = [];

// 题库：3 道题，只有「星标题」带 flag_star
const bankAll = [
  { subject: "数据库原理", index: 0, text: "普通题", label: "单选题", type: "单选题",
    options: [["A", "甲"], ["B", "乙"]], choice_type: "single", flag_star: false, flag_cross: false,
    answerText: "A", explain: "", blankCount: null, wholeString: false },
  { subject: "数据库原理", index: 1, text: "星标题", label: "填空题", type: "填空题",
    options: null, flag_star: true, flag_cross: false, answerText: "第1空: 外模式",
    explain: "考点", blankCount: 1, wholeString: false },
  { subject: "Python", index: 0, text: "Python星标题", label: "判断题", type: "判断题",
    options: null, flag_star: true, flag_cross: false, answerText: "正确",
    explain: "", blankCount: null, wholeString: false },
];
const bankStar = bankAll.filter((q) => q.flag_star);

const ctx = {
  console,
  document: {
    body: makeEl(),
    querySelector: (sel) => (sel === "#view" ? viewEl : makeEl()),
    querySelectorAll: () => [], createElement: () => makeEl(), addEventListener() {},
    getElementById: () => null,
  },
  window: { addEventListener() {}, scrollTo() {}, location: { hash: "" } },
  location: { hash: "" },
  localStorage: { getItem: () => null, setItem() {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Math, JSON, Date, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
  encodeURIComponent, decodeURIComponent, encodeURI, isNaN, parseInt, parseFloat,
  toast() {}, Blob: class {}, navigator: { sendBeacon: () => true },
  fetch: async (url, opts) => {
    const method = (opts && opts.method) || "GET";
    const body = opts && opts.body ? JSON.parse(opts.body) : undefined;
    let data = { ok: true };
    if (url.startsWith("/api/overview")) {
      data = { grades: [{ name: "大一", subjects: [
        { name: "数据库原理", questionCount: 2, wrongCount: 0, records: {} },
        { name: "Python", questionCount: 1, wrongCount: 0, records: {} }] }],
        totalQuestions: 3, totalWrong: 0, totalStar: 2, hasProgress: false, progress: null };
    } else if (url.startsWith("/api/progress")) {
      data = { exists: false, progress: null };
    } else if (url === "/api/sessions") {
      data = { ok: true, items: [] };
    } else if (url.startsWith("/api/questions/flag")) {
      data = { ok: true };
    } else if (url.startsWith("/api/questions")) {
      const u = new URL("http://x" + url);
      const subj = u.searchParams.get("subject");
      const flags = u.searchParams.get("flags");
      let items = bankAll;
      if (subj) items = items.filter((q) => q.subject === subj);
      if (flags === "star") items = items.filter((q) => q.flag_star);
      data = { total: items.length, items };
    } else if (url === "/api/resolve") {
      data = { ok: true, items: (body.remaining || []).map((it, i) => ({ ...it, index: i, found: true })) };
    } else if (url === "/api/answer") {
      data = { auto: true, correct: true, score: 1, answer: "正确" };
    }
    calls.push([method, url, body]);
    return { ok: true, status: 200, json: async () => data };
  },
};
ctx.globalThis = ctx;
vm.createContext(ctx);
const src = fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8");
vm.runInContext(src, ctx, { filename: "app.js" });

(async () => {
  let fails = 0;
  const check = (name, cond, detail) => {
    console.log((cond ? "[ok] " : "[FAIL] ") + name + (cond ? "" : "  " + JSON.stringify(detail)));
    if (!cond) fails++;
  };

  /* ---------- 1) buildPool 按 fav 取题 ---------- */
  const pool = await ctx.buildPool({ scope: { type: "all" }, mode: "all", fav: true });
  check("fav 模式只取已收藏的题", pool.length === 2 && pool.every((q) => q.flag_star), pool.map((q) => q.text));
  check("fav 请求带 flags=star", calls.some(([m, u]) => u.includes("flags=star")), calls.map((c) => c[1]));
  const p2 = await ctx.buildPool({ scope: { type: "subject", name: "数据库原理" }, mode: "all", fav: true });
  check("fav + 指定科目只取该科收藏题", p2.length === 1 && p2[0].text === "星标题", p2.map((q) => q.text));
  check("收藏池带上了 blankCount", p2[0].blankCount === 1, p2[0]);

  /* ---------- 2) startPracticeSession 支持 fav ---------- */
  await ctx.startPracticeSession({ scope: { type: "all" }, mode: "all", fav: true });
  check("state.practice.fav 为 true", vm.runInContext("state.practice.fav", ctx) === true);
  check("state.practice.wrong 为 false", vm.runInContext("state.practice.wrong", ctx) === false);
  const snap = JSON.parse(vm.runInContext("JSON.stringify(practiceSnapshot(state.practice))", ctx));
  check("快照 mode 带 _fav 后缀", /_fav$/.test(String(snap.mode)), snap.mode);
  check("快照里题都是收藏题",
    snap.remaining.every((r) => bankStar.some((q) => q.text === r.text)), snap.remaining);

  /* ---------- 3) 恢复进度时识别 _fav ---------- */
  vm.runInContext("state.practice = null; state.practiceRestoreTried = true;", ctx);
  await ctx.startPracticeSession(null, { progress: {
    subject: "所有科目", mode: "all_fav", total: 2,
    done: [], remaining: [{ subject: "数据库原理", text: "星标题" }],
  } });
  check("恢复 _fav 进度后 fav 为 true", vm.runInContext("state.practice.fav", ctx) === true);
  check("恢复 _fav 进度后 wrong 为 false", vm.runInContext("state.practice.wrong", ctx) === false);

  /* ---------- 4) 入口与按钮 ---------- */
  check("导航有收藏夹", /route: "fav", label: "收藏夹"/.test(src), "缺导航项");
  check("路由表有 fav", /KNOWN_ROUTES = \[[^\]]*"fav"/.test(src));
  check("render() 分派到 renderFavorites", /route === "fav"\) await renderFavorites\(view\)/.test(src));
  check("⭐ 按钮提示是收藏", /title="加入收藏夹 \/ 取消收藏"/.test(src));
  check("题库筛选有已收藏选项", /<option value="star">⭐ 已收藏<\/option>/.test(src));
  check("题目详情弹窗有收藏按钮", /data-act="fav"/.test(src) && /已加入收藏夹/.test(src));
  check("开始刷题弹窗有仅刷收藏夹选项", /id="p-fav"/.test(src));
  check("两个复选框互斥", /cbWrong\.addEventListener\("change"[\s\S]{0,120}cbFav\.checked = false/.test(src)
    && /cbFav\.addEventListener\("change"[\s\S]{0,120}cbWrong\.checked = false/.test(src));
  check("首页混合刷题有仅收藏按钮", /id="btn-mix-fav"/.test(src));
  check("收藏夹页面有复习全部收藏", /id="btn-fav-review-all"/.test(src));
  check("收藏夹页面有取消收藏", /data-a="unstar"/.test(src));
  check("收藏夹模式显示为收藏夹刷题", /"收藏夹刷题"/.test(src));
  check("答题 mode 传 fav", /p\.wrong \? "wrong" : \(p\.fav \? "fav" : "all"\)/.test(src));
  check("进度命名收藏夹后缀", /p\.fav \? "（收藏夹）"/.test(src));
  check("overview 算收藏总数", fs.readFileSync(path.join(__dirname, "webui_server.py"), "utf8").includes('"totalStar"'));

  console.log(fails ? `\n失败 ${fails} 项` : "\n收藏夹回归全部通过 ✔");
  process.exit(fails ? 1 : 0);
})();
