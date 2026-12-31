/* 回归测试：题目「黄色感叹号」标记（flag_exclaim）
   1) flagHtml 渲染 ⚠️ 按钮，带 on 状态
   2) toggleQuestionFlag 同步练习池的 flag_exclaim
   3) 三条题池映射与恢复进度 toCard 都带 flag_exclaim
   4) 编辑器保存时保留 flag_exclaim；筛选下拉有「黄色感叹号」选项
   5) 服务端支持 exclaim
   运行：node webui_flag_exclaim_selftest.js */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? "[ok] " : "[FAIL] ") + name + (cond ? "" : "  " + JSON.stringify(detail)));
  if (!cond) fails++;
}

const src = fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "webui", "style.css"), "utf8");
const srv = fs.readFileSync(path.join(__dirname, "webui_server.py"), "utf8");

/* ---------- 1) 渲染 ---------- */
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
const ctx = {
  console,
  document: {
    body: makeEl(), querySelector: () => makeEl(), querySelectorAll: () => [],
    createElement: () => makeEl(), addEventListener() {}, getElementById: () => null,
  },
  window: { addEventListener() {}, scrollTo() {}, location: { hash: "" } },
  location: { hash: "" }, localStorage: { getItem: () => null, setItem() {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Math, JSON, Date, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
  encodeURIComponent, decodeURIComponent, encodeURI, isNaN, parseInt, parseFloat,
  toast() {}, Blob: class {}, navigator: { sendBeacon: () => true },
  fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(src, ctx, { filename: "app.js" });

const htmlOn = ctx.flagHtml({ subject: "x", index: 0, flag_exclaim: true });
check("flagHtml 渲染 ⚠️ 按钮", htmlOn.includes('flag-exclaim') && htmlOn.includes('data-flag="exclaim"') && htmlOn.includes("⚠️"), htmlOn);
check("flag_exclaim=true 时按钮带 on 类", /flag-exclaim on/.test(htmlOn), htmlOn);
const htmlOff = ctx.flagHtml({ subject: "x", index: 0 });
check("flag_exclaim 未设置时不带 on", !/flag-exclaim on/.test(htmlOff), htmlOff);

/* ---------- 2) 切换同步 ---------- */
check("toggleQuestionFlag 同步 flag_exclaim", /else q\.flag_exclaim = next;/.test(src));
check("⚠️ 按钮走 data-flag=exclaim 的全局委托",
  /data-flag="exclaim"/.test(src) && /e\.target\.closest\("\[data-flag\]"\)/.test(src));

/* ---------- 3) 题池映射 ---------- */
check("错题池映射带 flag_exclaim", /flag_exclaim: !!r\.question\.flag_exclaim/.test(src));
check("题库/收藏夹池映射带 flag_exclaim", /flag_exclaim: !!it\.flag_exclaim/.test(src));
check("恢复进度 toCard 带 flag_exclaim", /flag_exclaim: r\.question \? !!r\.question\.flag_exclaim : false/.test(src));

/* ---------- 4) 编辑器/筛选 ---------- */
check("编辑器保存保留 flag_exclaim", /payload\.question\.flag_exclaim = !!item\.flag_exclaim;/.test(src));
check("题库标记筛选有「黄色感叹号」选项", /<option value="exclaim">⚠️ 黄色感叹号<\/option>/.test(src));
check("any 文案改为「任一标记」", /<option value="any">任一标记<\/option>/.test(src));
check("CSS 有 flag-exclaim 样式", /\.flag-exclaim\.on:hover/.test(css));

/* ---------- 5) 服务端 ---------- */
check("服务端 flag 接口允许 exclaim", /if flag not in \("star", "cross", "exclaim"\)/.test(srv));
check("服务端 flags=exclaim 筛选", /flags_filter == "exclaim" and not has_exclaim/.test(srv));
check("_q_to_item 输出 flag_exclaim", /d\["flag_exclaim"\] = bool\(getattr\(q, "flag_exclaim", False\)\)/.test(srv));
check("服务端 any 包含 exclaim", /has_star or has_cross or has_exclaim/.test(srv));
const qsrc = fs.readFileSync(path.join(__dirname, "models", "question.py"), "utf8");
check("模型 to_dict/from_dict 带 flag_exclaim",
  /"flag_exclaim": bool\(self\.flag_exclaim\)/.test(qsrc) && /q\.flag_exclaim = bool\(data\.get\("flag_exclaim", False\)\)/.test(qsrc));

console.log(fails ? `\n失败 ${fails} 项` : "\n黄色感叹号标记（前端）回归全部通过 ✔");
process.exit(fails ? 1 : 0);
