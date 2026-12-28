/* 回归测试：刷题时题干里的「题后配图」(images) 不能丢
   buildPool 三条路径（题库/收藏夹/错题）+ 恢复进度都要带上 images
   运行：node webui_images_selftest.js */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? "[ok] " : "[FAIL] ") + name + (cond ? "" : "  " + JSON.stringify(detail)));
  if (!cond) fails++;
}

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
const IMG = "Python/fc0f3b9f-0fdb-427f-84c4-9b7fc02d88e2.jpg";
const IMAGES = [IMG];
const TEXT = "阅读下面的代码，分析其执行结果（ ）。";

function qItem(extra) {
  return Object.assign({
    subject: "Python", index: 702, text: TEXT,
    label: "单选题", type: "单选题",
    options: [["A", "1"], ["B", "2"]], choice_type: "single",
    flag_star: true, flag_cross: false, blankCount: null, wholeString: false,
    answerText: "A", explain: "", images: IMAGES.slice(),
  }, extra || {});
}

const ctx = {
  console,
  document: {
    body: makeEl(),
    querySelector: (sel) => (sel === "#view" ? viewEl : makeEl()),
    querySelectorAll: () => [],
    createElement: () => makeEl(),
    addEventListener() {},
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
    if (url === "/api/overview") {
      data = { grades: [{ name: "g", subjects: [{ name: "Python", questionCount: 1, wrongCount: 0, records: {} }] }],
        totalQuestions: 1, totalWrong: 0, totalStar: 1, hasProgress: false, progress: null };
    } else if (url === "/api/favorites") {
      data = { folders: [{ id: "f1", name: "重点", count: 1 }], total: 1 };
    } else if (url === "/api/favorites/f1") {
      data = { folder: { id: "f1", name: "重点", count: 1 }, total: 1,
        items: [{ subject: "Python", text: TEXT, found: true, index: 702, question: qItem() }] };
    } else if (url === "/api/wrong") {
      data = { total: 1, items: [{ index: 0, subject: "Python", question_type: "单选题",
        question_text: TEXT, correct_answer: "A", wrong_answer: "B", timestamp: "",
        found: true, question: qItem() }] };
    } else if (url === "/api/resolve") {
      data = { ok: true, items: (body.remaining || []).map((it) => ({
        subject: it.subject, text: it.text, index: 702, found: true, question: qItem(),
      })) };
    } else if (url === "/api/progress") {
      data = { exists: false, progress: null };
    } else if (url === "/api/sessions") {
      data = { ok: true, items: [] };
    } else if (url.startsWith("/api/questions")) {
      data = { total: 1, page: 1, pageSize: 2000, items: [qItem()] };
    }
    return { ok: true, status: 200, json: async () => data };
  },
};
ctx.globalThis = ctx;
vm.createContext(ctx);
const src = fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8");
vm.runInContext(src, ctx, { filename: "app.js" });

(async () => {
  const p1 = await ctx.buildPool({ scope: { type: "subject", name: "Python" }, mode: "all" });
  check("题库刷题池带 images", JSON.stringify((p1[0] || {}).images) === JSON.stringify(IMAGES), p1[0]);

  const p2 = await ctx.buildPool({ scope: { type: "subject", name: "Python" }, mode: "all", fav: true });
  check("全部收藏夹刷题池带 images", JSON.stringify((p2[0] || {}).images) === JSON.stringify(IMAGES), p2[0]);

  const p3 = await ctx.buildPool({ scope: { type: "subject", name: "Python" }, mode: "all", fav: "f1" });
  check("指定收藏夹刷题池带 images", JSON.stringify((p3[0] || {}).images) === JSON.stringify(IMAGES), p3[0]);

  const p4 = await ctx.buildPool({ scope: { type: "subject", name: "Python" }, mode: "all", wrong: true });
  check("错题复习池带 images", JSON.stringify((p4[0] || {}).images) === JSON.stringify(IMAGES), p4[0]);

  // 恢复进度：/api/resolve 返回的 question.images 要进 pool
  await ctx.startPracticeSession(null, { progress: {
    subject: "Python", mode: "all", total: 1, done: [],
    remaining: [{ subject: "Python", text: TEXT }],
  } });
  const pool = vm.runInContext("state.practice.pool", ctx);
  check("恢复进度后题带 images", JSON.stringify((pool[0] || {}).images) === JSON.stringify(IMAGES), pool[0]);

  // 渲染：questionBodyHtml 会输出题后配图
  const html = vm.runInContext(`questionBodyHtml(${JSON.stringify({ type: "单选题", text: "题干", images: IMAGES })})`, ctx);
  check("questionBodyHtml 输出题后配图 img", html.includes("stem-img") && html.includes("pictures/" + IMG), html);

  // 源码：三处映射都要复制 images
  check("buildPool 题库/收藏夹映射有 images", /images: Array\.isArray\(it\.images\)/.test(src));
  check("buildPool 错题映射有 images", /images: Array\.isArray\(r\.question\.images\)/.test(src));
  check("恢复进度 toCard 有 images", /images: r\.question && Array\.isArray\(r\.question\.images\)/.test(src));

  console.log(fails ? `\n失败 ${fails} 项` : "\n刷题图片回归全部通过 ✔");
  process.exit(fails ? 1 : 0);
})();
