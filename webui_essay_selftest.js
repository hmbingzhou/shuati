/* 回归测试：简答题/证明题「只看题 + 查看答案」模式（不作答、不计分）
   运行：node webui_essay_selftest.js */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? "[ok] " : "[FAIL] ") + name + (cond ? "" : "  " + JSON.stringify(detail)));
  if (!cond) fails++;
}

/* 记忆化 DOM 桩：同一选择器（含子元素）返回同一个元素，才能取到绑定的事件 */
function makeEl() {
  const kids = new Map();
  const el = {
    innerHTML: "", children: [], parentNode: null, style: {}, dataset: {}, value: "", disabled: false, _h: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertAdjacentHTML(pos, html) { this.innerHTML += html; },
    remove() { this.removed = true; },
    querySelector(sel) {
      if (!kids.has(sel)) kids.set(sel, makeEl());
      return kids.get(sel);
    },
    querySelectorAll() { return []; },
    focus() {}, click() {}, getAttribute() { return null; },
  };
  return el;
}
function memoEl() { return makeEl(); }

const documentStub = {
  body: makeEl(), querySelector: () => makeEl(), querySelectorAll: () => [],
  createElement: () => makeEl(), addEventListener() {}, getElementById: () => null,
};
const ctx = {
  console, document: documentStub, window: { addEventListener() {}, location: { hash: "" } },
  location: { hash: "" }, localStorage: { getItem: () => null, setItem() {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Math, JSON, Date, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
  encodeURIComponent, decodeURIComponent, encodeURI, isNaN, parseInt, parseFloat,
  toast() {}, Blob: class Blob { constructor(p) { this.parts = p; } },
  navigator: { sendBeacon: () => true }, fetch: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8"), ctx, { filename: "app.js" });

function run(q) {
  const view = memoEl();
  const p = { pos: 0, pool: [q], history: [], answered: false, cursor: 0, stats: { total: 0, correct: 0, wrong: 0 }, subjects: {} };
  ctx.buildAnswerArea(view, p, q);
  const area = view.querySelector("#answer-area");
  return { view, p, area };
}

/* ---------- 简答题 ---------- */
const q1 = { type: "简答题", text: "什么是中断？", answer: "CPU 暂停现行程序去处理紧急事件。", label: "简答题", index: 1, subject: "计算机组成原理" };
let { view, p, area } = run(q1);
check("简答题不渲染作答输入框", !area.innerHTML.includes("<textarea") && !area.innerHTML.includes("提交答案"));
check("简答题有「查看答案」按钮", area.innerHTML.includes("查看答案"));
check("简答题提示不计对错", area.innerHTML.includes("不计入对错"));

const btn = area.querySelector("#reveal-answer");
const box = area.querySelector("#reveal-area");
(btn._h.click || []).forEach((f) => f());
check("点「查看答案」后显示参考答案", box.innerHTML.includes("CPU 暂停现行程序"), box.innerHTML);
check("答案区标题为参考答案", box.innerHTML.includes("参考答案"));
check("查看后置为已答", p.answered === true);
check("查看后记入 history（correct 为 null，表示不计对错）",
  p.history.length === 1 && p.history[0].correct === null, p.history);
check("查看后出现下一题按钮", view.querySelector("#action-area").innerHTML.includes("下一题") ||
  view.querySelector("#action-area").innerHTML.includes("查看结果"));

/* ---------- 证明题 ---------- */
const q2 = { type: "证明题", text: "证明：二叉树的结点数 n = 2n0 + n1 - 1", answer: "证明过程……", label: "证明题", index: 2, subject: "数据结构" };
const r2 = run(q2);
check("证明题同样走查看答案模式", r2.area.innerHTML.includes("查看答案") && !r2.area.innerHTML.includes("<textarea"));
const btn2 = r2.area.querySelector("#reveal-answer");
const box2 = r2.area.querySelector("#reveal-area");
(btn2._h.click || []).forEach((f) => f());
check("证明题能显示参考答案", box2.innerHTML.includes("证明过程"), box2.innerHTML);

/* ---------- 回看（review）里的简答/证明 ---------- */
const reviewHtml = ctx.reviewHtmlFor(q1, { userAnswer: "", correct: null, correctAnswer: q1.answer }, 0);
check("回看时简答题显示参考答案而不是对错", reviewHtml.includes("已查看答案") && !reviewHtml.includes("回答错误"), reviewHtml);

/* ---------- 只有 answerText（接口返回形态）时也要能显示 ---------- */
const q4 = { type: "简答题", text: "什么是特征值？\n[线性代数/1.jpg]",
  answerText: "若存在非零向量 x 使 Ax=λx，则 λ 为特征值。", label: "简答题", index: 4, subject: "线性代数" };
const r4 = run(q4);
const btn4 = r4.area.querySelector("#reveal-answer");
const box4 = r4.area.querySelector("#reveal-area");
(btn4._h.click || []).forEach((f) => f());
check("只有 answerText 时也能显示参考答案（不再显示「无参考答案」）",
  box4.innerHTML.includes("Ax=λx") && !box4.innerHTML.includes("无参考答案"), box4.innerHTML);

/* ---------- 自动判分题型不受影响 ---------- */
const q3 = { type: "判断题", text: "1+1=2", answer: "正确", label: "判断题", index: 3, subject: "x" };
const r3 = run(q3);
check("判断题仍是选项按钮", r3.area.innerHTML.includes("tf-btn"));

/* ---------- 答案/解析可插入图片（简答/证明/计算题 + 题目解析） ---------- */
const src = fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8");
check("简答/证明/计算题答案区有「在答案里插入图片」按钮",
  /data-tool="ansimg"[\s\S]{0,40}在答案里插入图片/.test(src));
check("题目解析区有「在解析里插入图片」按钮",
  /data-tool="explainimg"[\s\S]{0,40}在解析里插入图片/.test(src));
check("插入答案图片：选中图片后把 [图名] 插到 #q-ans",
  /data-tool="ansimg"[\s\S]{0,600}insertAtCursor\(el, `\[\$\{name\}\]`\)/.test(src));
check("插入解析图片：选中图片后把 [图名] 插到 #q-explain",
  /data-tool="explainimg"[\s\S]{0,600}insertAtCursor\(el, `\[\$\{name\}\]`\)/.test(src));
check("参考答案展示用 renderRichText（支持 [图名] 渲染成图片）",
  /renderRichText\(h\.correctAnswer \|\| "（无参考答案）"\)/.test(src)
  && /renderRichText\(ansTxt \|\| "（无参考答案）"\)/.test(src));
check("题目详情/查重/错题本/收藏夹的答案改用 renderRichText",
  /font-weight:700">\$\{renderRichText\(ansShow\(item, item\.answer\)\)\}/.test(src)
  && /答案：<b>\$\{renderRichText\(ansShow\(it, it\.answer\)\)\}<\/b>/.test(src)
  && /wa-correct">\$\{renderRichText\(r\.correct_answer \|\| "（空）"\)\}/.test(src)
  && /wa-correct">\$\{renderRichText\(ansShow\(it, it\.answer\)\)\}/.test(src));
check("解析本身用 renderRichText 显示",
  /<div class="q-explain-body">\$\{renderRichText\(t\)\}<\/div>/.test(src));
const rendered = ctx.renderRichText("如右图 [数据结构/1.png]\n第二行");
check("renderRichText 把 [图名] 渲染成图片并保留换行",
  rendered.includes('src="pictures/' + encodeURI("数据结构/1.png") + '"') && rendered.includes("\n"), rendered);

/* ---------- 按题型拆开：简答/证明/计算 各自独立模式 ---------- */
check("按题型有简答题/证明题/计算题三个选项按钮",
  /data-mode="by_type_essay">简答题</.test(src)
  && /data-mode="by_type_proof">证明题</.test(src)
  && /data-mode="by_type_calc">计算题</.test(src));
check("TYPE_OF_MODE 三种题型分别映射",
  /by_type_essay: "简答题", by_type_proof: "证明题", by_type_calc: "计算题"/.test(src));
check("不再有「简答证明」合并模式", !/简答证明/.test(src));
check("错题/收藏夹「复习全部」的题型映射带计算题",
  (src.match(/"计算题": "by_type_calc"/g) || []).length >= 2);

/* ---------- 编辑题目：同结构题型可相互转换（简答/证明/计算、单选/多选） ---------- */
check("编辑时简答/证明/计算题型可改",
  /\["简答题", "证明题", "计算题"\]/.test(src)
  && /CONVERT_GROUPS\.find\(\(g\) => g\.includes\(initType\)\)/.test(src));
check("编辑时单选/多选也可互转",
  /\[\s*"单选题", "多选题"\s*\]/.test(src));
check("多选转单选：答案取第一个有效字母（否则第一个选项）",
  /const pick = String\(keepVal \|\| ""\)\.toUpperCase\(\)\.split\(""\)\.find\(\(c\) => letters\.includes\(c\)\);/.test(src)
  && /el\.value = pick \|\| \(letters\[0\] \|\| ""\);/.test(src));
check("题型下拉编辑时按可转换条件决定是否禁用",
  /id="q-type" \$\{canEditType \? "" : "disabled"\}/.test(src));
check("切换题型时保留已填答案", /typeSel\.addEventListener\("change", \(\) => refreshAnswerUI\(true\)\)/.test(src));

/* ---------- 证明/计算题型标签有颜色 ---------- */
const cssSrc = fs.readFileSync(path.join(__dirname, "webui", "style.css"), "utf8");
check("证明题 badge 有颜色", /\.badge-证明题 \{ background: #[0-9a-fA-F]{6}; color: #[0-9a-fA-F]{6}; \}/.test(cssSrc));
check("计算题 badge 有颜色", /\.badge-计算题 \{ background: #[0-9a-fA-F]{6}; color: #[0-9a-fA-F]{6}; \}/.test(cssSrc));

console.log("\n" + (fails ? `失败 ${fails} 项` : "简答/证明「查看答案」模式回归全部通过 ✔"));
process.exit(fails ? 1 : 0);
