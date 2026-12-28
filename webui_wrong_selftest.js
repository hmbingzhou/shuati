/* 回归测试：错题本按科目刷错题
   1) 池子必须只是错题，不能是本科目所有题
   2) 错题池要带上 blankCount / wholeString / answerText / explain
   3) 「复习全部错题」按当前筛选的科目/题型
   4) 页面点击监听用 onclick 赋值，不在 #view 上越绑越多
   运行：node webui_wrong_selftest.js */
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

const bank = [
  { subject: "数据库原理", index: 0, text: "题库题一", label: "单选题", type: "单选题",
    options: [["A", "甲"], ["B", "乙"]], choice_type: "single", flag_star: false, flag_cross: false,
    answerText: "A", explain: "", blankCount: null, wholeString: false },
  { subject: "数据库原理", index: 1, text: "题库题二", label: "填空题", type: "填空题",
    options: null, flag_star: false, flag_cross: false, answerText: "第1空: 外模式",
    explain: "考点解析", blankCount: 1, wholeString: false },
  { subject: "数据库原理", index: 2, text: "题库题三", label: "单选题", type: "单选题",
    options: [["A", "甲"], ["B", "乙"]], choice_type: "single", flag_star: false, flag_cross: false,
    answerText: "A", explain: "", blankCount: null, wholeString: false },
];

// 错题本：数据库只有「题库题二」是错题；另有一条其他科目的错题
const wrongItems = [
  { index: 7, subject: "数据库原理", question_type: "填空题", question_text: "题库题二",
    correct_answer: "外模式", wrong_answer: "内模式", timestamp: "2026-01-01 10:00:00",
    found: true, question: bank[1] },
  { index: 8, subject: "Python", question_type: "判断题", question_text: "Python错题",
    correct_answer: "正确", wrong_answer: "错误", timestamp: "2026-01-01 11:00:00",
    found: true, question: { subject: "Python", index: 0, text: "Python错题", label: "判断题",
      type: "判断题", options: null, choice_type: null, flag_star: false, flag_cross: false,
      answerText: "正确", explain: "", blankCount: null, wholeString: false } },
];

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
  URLSearchParams, URL,
  toast() {}, Blob: class {}, navigator: { sendBeacon: () => true },
  fetch: async (url, opts) => {
    const method = (opts && opts.method) || "GET";
    const body = opts && opts.body ? JSON.parse(opts.body) : undefined;
    let data = { ok: true };
    if (url.startsWith("/api/overview")) {
      data = { grades: [{ name: "大一", subjects: [
        { name: "数据库原理", questionCount: 3, wrongCount: 1, records: {} },
        { name: "Python", questionCount: 1, wrongCount: 1, records: {} }] }],
        totalQuestions: 4, totalWrong: 2, hasProgress: false, progress: null };
    } else if (url.startsWith("/api/progress")) {
      data = { exists: false, progress: null };
    } else if (url === "/api/sessions") {
      data = { ok: true, items: [] };
    } else if (url === "/api/wrong" || url.startsWith("/api/wrong?")) {
      data = { total: wrongItems.length, items: wrongItems };
    } else if (url.startsWith("/api/questions")) {
      data = { total: bank.length, items: bank };
    } else if (url === "/api/resolve") {
      data = { ok: true, items: (body.remaining || []).map((it, i) => ({ ...it, index: i, found: true })) };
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
  const poolOf = () => JSON.parse(vm.runInContext(
    "JSON.stringify((state.practice && state.practice.pool || []).map(q => ({t: q.text, s: q.subject, bc: q.blankCount, ws: q.wholeString, at: q.answerText, ex: q.explain})))", ctx));

  /* ---------- 1) 按科目错题复习：池子只有错题 ---------- */
  await ctx.startPracticeSession({ scope: { type: "subject", name: "数据库原理" }, mode: "all", wrong: true });
  const poolArr = poolOf();
  check("池子里只有该科目错题（1 道）", poolArr.length === 1, poolArr);
  check("刷的是数据库错题而不是本科目全部题",
    poolArr[0] && poolArr[0].t === "题库题二" && poolArr[0].s === "数据库原理", poolArr);
  check("state.practice.wrong 为 true", vm.runInContext("state.practice.wrong", ctx) === true);
  check("没有去拉题库接口", !calls.some(([m, u]) => u.startsWith("/api/questions")), calls);
  check("错题池带上了 blankCount", poolArr[0].bc === 1, poolArr[0]);
  check("错题池带上了 wholeString", poolArr[0].ws === false, poolArr[0]);
  check("错题池带上了 answerText", poolArr[0].at === "第1空: 外模式", poolArr[0]);
  check("错题池带上了 explain", poolArr[0].ex === "考点解析", poolArr[0]);

  /* ---------- 2) 错题复习按「选择题」模式：包含单选+多选，排除填空 ---------- */
  const wrongMixed = [
    { index: 1, subject: "数据库原理", question_type: "单选题", question_text: "题库题一",
      found: true, question: bank[0], timestamp: "2026-01-01 10:00:00" },
    { index: 2, subject: "数据库原理", question_type: "填空题", question_text: "题库题二",
      found: true, question: bank[1], timestamp: "2026-01-01 10:00:00" },
    { index: 3, subject: "数据库原理", question_type: "多选题", question_text: "多选错题",
      found: true, question: { subject: "数据库原理", index: 5, text: "多选错题", label: "多选题",
        type: "多选题", options: [["A", "甲"], ["B", "乙"]], choice_type: "multiple",
        flag_star: false, flag_cross: false, answerText: "AB", explain: "", blankCount: null, wholeString: false },
      timestamp: "2026-01-01 10:00:00" },
  ];
  const savedWrong = wrongItems.splice(0, wrongItems.length);
  wrongMixed.forEach((w) => wrongItems.push(w));
  await ctx.startPracticeSession({ scope: { type: "subject", name: "数据库原理" }, mode: "by_type_choice", wrong: true });
  const pick = poolOf().map((q) => q.t).sort();
  check("「选择题」模式错题复习包含单选和多选", JSON.stringify(pick) === JSON.stringify(["多选错题", "题库题一"]), pick);
  wrongItems.length = 0;
  savedWrong.forEach((w) => wrongItems.push(w));

  /* ---------- 3) 「复习全部错题」要按当前筛选的科目 ---------- */
  check("复习全部错题按筛选科目建 scope",
    /const scope = f\.subject && f\.subject !== "全部科目"\s*\n\s*\? \{ type: "subject", name: f\.subject \}\s*\n\s*: \{ type: "all" \}/.test(src),
    "复习全部错题还是固定 all");
  check("复习全部错题带上题型 mode", /modeMap\[f\.type\] \|\| "all"/.test(src), "缺题型映射");
  check("openPracticeConfig 支持初始 mode", /async function openPracticeConfig\(\{ scope = null, wrong = false, mode = "all"(?:, fav = false)? \} = \{\}\)/.test(src));

  /* ---------- 4) 点击监听不再累积 ---------- */
  check("render() 每次先清空 view.onclick", /view\.onclick = null;/.test(src), "render 里没清理");
  check("不再往 #view 上 addEventListener(\"click\")", !/view\.addEventListener\("click"/.test(src),
    "还有 view.addEventListener click（会越绑越多）");
  check("错题本点击处理改用 view.onclick", /view\.onclick = async \(e\) => \{\s*\n\s*const chk =/.test(src));

  /* ---------- 5) 错题本支持多选删除 ---------- */
  await ctx.renderWrong(viewEl);
  const whtml = viewEl.innerHTML;
  check("错题本每条渲染出复选框", (whtml.match(/class="wrong-check"/g) || []).length === 2, whtml.slice(0, 400));
  check("错题本页面有全选复选框", whtml.includes('id="wrong-check-all"'));
  check("错题本页面有删除所选按钮", whtml.includes('id="btn-del-checked"'));
  check("错题本 checkbox 带原始错题下标", /class="wrong-check" data-idx="7"/.test(whtml) && /class="wrong-check" data-idx="8"/.test(whtml),
    whtml.match(/class="wrong-check"[^>]*/g));
  check("多选删除：拿到勾选的下标", /wrongChecks\(\)\.filter\(\(c\) => c\.checked\)\.map\(\(c\) => Number\(c\.dataset\.idx\)\)/.test(src));
  check("多选删除走 DELETE /api/wrong?indexes=...",
    /DELETE", `\/api\/wrong\?indexes=\$\{idxs\.join\(","\)\}`/.test(src));
  check("全选会勾选全部错题", /wrongChecks\(\)\.forEach\(\(c\) => \{ c\.checked = wrongChkAll\.checked; \}\)/.test(src));
  check("勾选变化同步按钮计数与全选状态",
    /delBtn\.textContent = n \? `删除所选（\$\{n\}）` : "删除所选"/.test(src)
    && /chkAll\.checked = checks\.length > 0 && n === checks\.length/.test(src));

  console.log(fails ? `\n失败 ${fails} 项` : "\n错题复习回归全部通过 ✔");
  process.exit(fails ? 1 : 0);
})();
