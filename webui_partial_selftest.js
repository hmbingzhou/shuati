/* 回归测试：部分分（多选漏选 / 填空按空）在练习页的展示
   运行：node webui_partial_selftest.js */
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
  const kids = new Map();
  const el = {
    innerHTML: "", children: [], style: {}, dataset: {}, value: "", disabled: false, _h: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); },
    appendChild(c) { this.children.push(c); return c; },
    insertAdjacentHTML(p, h) { this.innerHTML += h; },
    remove() {},
    querySelector(sel) { if (!kids.has(sel)) kids.set(sel, makeEl()); return kids.get(sel); },
    querySelectorAll() { return []; },
    focus() {}, click() {}, getAttribute() { return null; },
  };
  return el;
}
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
  toast() {}, fetch: async () => ({ ok: true, json: async () => ({}) }),
  navigator: { sendBeacon: () => true }, Blob: class {},
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8"), ctx, { filename: "app.js" });

/* 隔离外部副作用 */
ctx.showNextButton = () => {};
ctx.autosaveProgress = () => {};

function mkP() {
  return { pos: 0, pool: [{}], answered: false, cursor: 0,
    stats: { total: 0, correct: 0, wrong: 0 }, subjects: {}, history: [] };
}

/* ---------- 多选漏选：0.667 ---------- */
{
  const view = makeEl();
  const fb = makeEl();
  const p = mkP();
  ctx.finishAnsweredResult(view, p, { type: "多选题", subject: "计组", label: "多选题" },
    "AB", false, "ABD", fb, 0.6667);
  check("部分分显示「部分正确」", fb.innerHTML.includes("部分正确"), fb.innerHTML);
  check("部分分显示百分比 67%", fb.innerHTML.includes("67%"), fb.innerHTML);
  check("部分分仍显示正确答案", fb.innerHTML.includes("ABD"), fb.innerHTML);
  check("部分分提示计入错题本", fb.innerHTML.includes("错题本"), fb.innerHTML);
  check("部分分记为答错", p.stats.wrong === 1 && p.stats.correct === 0, p.stats);
  check("history 记录分数", Math.abs((p.history[0].score || 0) - 0.6667) < 1e-6, p.history[0]);
}

/* ---------- 全对 ---------- */
{
  const fb = makeEl();
  const p = mkP();
  ctx.finishAnsweredResult(makeEl(), p, { type: "多选题", subject: "计组", label: "多选题" },
    "ABD", true, "ABD", fb, 1);
  check("全对显示「回答正确」", fb.innerHTML.includes("回答正确") && !fb.innerHTML.includes("部分正确"), fb.innerHTML);
  check("全对记为答对", p.stats.correct === 1 && p.stats.wrong === 0, p.stats);
}

/* ---------- 全错 ---------- */
{
  const fb = makeEl();
  const p = mkP();
  ctx.finishAnsweredResult(makeEl(), p, { type: "多选题", subject: "计组", label: "多选题" },
    "ABC", false, "ABD", fb, 0);
  check("全错显示「回答错误」", fb.innerHTML.includes("回答错误") && !fb.innerHTML.includes("部分正确"), fb.innerHTML);
}

/* ---------- 老接口：不传 score 时按布尔处理 ---------- */
{
  const fb = makeEl();
  const p = mkP();
  ctx.finishAnsweredResult(makeEl(), p, { type: "判断题", subject: "计组", label: "判断题" },
    "正确", true, "正确", fb);
  check("不传 score 时按布尔判分", fb.innerHTML.includes("回答正确") && p.stats.correct === 1, fb.innerHTML);
  check("不传 score 时 history.score = 1", p.history[0].score === 1, p.history[0]);
}

/* ---------- 题目解析：有就显示，没有就什么都不显示 ---------- */
{
  const fb = makeEl();
  const p = mkP();
  ctx.finishAnsweredResult(makeEl(), p, {
    type: "单选题", subject: "计组", label: "单选题",
    explain: "因为冯·诺依曼机按地址顺序执行指令，所以选 B。",
  }, "B", true, "B", fb, 1);
  check("答完题后显示解析", fb.innerHTML.includes("解析") && fb.innerHTML.includes("冯·诺依曼机按地址顺序执行指令"), fb.innerHTML);
  check("解析块有独立样式类", fb.innerHTML.includes('class="q-explain"'), fb.innerHTML);
}
{
  const fb = makeEl();
  const p = mkP();
  ctx.finishAnsweredResult(makeEl(), p, { type: "单选题", subject: "计组", label: "单选题" },
    "B", true, "B", fb, 1);
  check("没有解析时不渲染解析块", !fb.innerHTML.includes("q-explain") && !fb.innerHTML.includes("💡"), fb.innerHTML);
}
{
  const fb = makeEl();
  const p = mkP();
  ctx.finishAnsweredResult(makeEl(), p, { type: "单选题", subject: "计组", label: "单选题", explain: "   " },
    "B", true, "B", fb, 1);
  check("解析只有空白时也不渲染", !fb.innerHTML.includes("q-explain"), fb.innerHTML);
}
{
  const p = mkP();
  const q = { type: "单选题", index: 1, subject: "计组", text: "题干", label: "单选题", explain: "考点是总线分类" };
  p.pool = [q];
  p.history = [{ userAnswer: "A", correct: false, correctAnswer: "B" }];
  const html = ctx.reviewHtmlFor(q, p.history[0], 0);
  check("回看上一题也显示解析", html.includes("考点是总线分类") && html.includes("q-explain"), html);
}
{
  const q = { type: "简答题", subject: "计组", text: "题干", label: "简答题", explain: "答题要点：三点" };
  const html = ctx.reviewHtmlFor(q, { correct: null, correctAnswer: "参考答案", userAnswer: "" }, 0);
  check("简答回看也显示解析", html.includes("答题要点：三点"), html);
}

/* ---------- 正确率扇形图 ---------- */
{
  const pie = (ok, no) => ctx.accuracyPieHtml({ stats: { correct: ok, wrong: no } });
  const pctOf = (h) => (h.match(/acc-txt[^>]*>([^<]*)</) || [])[1];
  const dashOf = (h) => (h.match(/acc-ok[^>]*stroke-dasharray="([^"]*)"/) || [])[1];

  const empty = pie(0, 0);
  check("还没作答时显示占位而不是 0%", empty.includes("acc-pie") && pctOf(empty) === "—", pctOf(empty));
  check("还没作答时只有底环", !empty.includes("acc-ok") && !empty.includes("acc-no"), empty);

  const three = pie(3, 1);
  check("3 对 1 错显示 75%", pctOf(three) === "75%", pctOf(three));
  check("绿弧长度按比例（75%）", dashOf(three) === "75 25", dashOf(three));
  check("有 tooltip 说明正确率和样本数", /正确率 75%/.test(three) && /答对 3/.test(three), three.slice(0, 120));

  check("全对显示 100%", pctOf(pie(5, 0)) === "100%", pctOf(pie(5, 0)));
  check("全错显示 0%", pctOf(pie(0, 4)) === "0%", pctOf(pie(0, 4)));

  // 页面里要真的放在「答对/答错」右边
  const src = require("fs").readFileSync(require("path").join(__dirname, "webui", "app.js"), "utf8");
  const barIdx = src.indexOf('class="session-stats"');
  const pieIdx = src.indexOf("${accuracyPieHtml(p)}", barIdx);
  check("扇形图放在统计对错的右侧", barIdx > 0 && pieIdx > barIdx, { barIdx, pieIdx });
}

/* ---------- 进度显示：短进度条+百分比 / 100 格正确率 ---------- */
{
  const pctOf = (h) => (h.match(/class="progress-pct">([^<]*)</) || [])[1];
  const mkP = (o) => Object.assign({
    totalBase: 740, doneBefore: 0, pos: 0, answered: false,
    stats: { correct: 0, wrong: 0 },
  }, o);

  /* --- 样式一：截短的进度条 + 百分比 --- */
  vm.runInContext('state.settings.progressStyle = "bar"', ctx);
  const bar = ctx.progressViewHtml(mkP({ pos: 282, stats: { correct: 189, wrong: 93 } }));
  check("样式一有进度条", bar.includes("progress-track") && bar.includes("progress-fill"), bar.slice(0, 120));
  check("进度条后面跟着百分比", pctOf(bar) === "38%", pctOf(bar));
  check("进度条宽度按已答比例", /width:38\.1%/.test(bar), (bar.match(/width:[\d.]+%/) || [])[0]);
  check("样式一不再有旧的彩色分段条", !bar.includes("spb-"), bar.slice(0, 120));
  const barEmpty = ctx.progressViewHtml(mkP({}));
  check("没作答时百分比是 0% 且条是空的", pctOf(barEmpty) === "0%" && /width:0%/.test(barEmpty), barEmpty);

  /* --- 样式二：100 格正确率 --- */
  vm.runInContext('state.settings.progressStyle = "grid"', ctx);
  const runGrid = (n, maker) => {
    const pool = Array.from({ length: n }, (_, i) => ({ text: "q" + i }));
    const history = pool.map((_, i) => maker(i, n));
    ctx.__gp = { totalBase: n, pool, history, doneBefore: 0, pos: n,
      stats: { correct: 0, wrong: 0 } };
    const h = ctx.progressGridHtml(ctx.__gp);
    const cells = [...h.matchAll(/class="pg-cell (pg-[a-z0-9]+)"/g)].map((m) => m[1]);
    const count = {};
    cells.forEach((c) => { count[c] = (count[c] || 0) + 1; });
    return { html: h, cells, count };
  };

  const g1 = runGrid(100, (i) => ({ correct: i < 80 }));
  check("网格固定 100 格", g1.cells.length === 100, g1.cells.length);
  check("前 80 题全对 → 80 格绿色", g1.count["pg-g80"] === 80, g1.count);
  check("后 20 题全错 → 20 格红色", g1.count["pg-g0"] === 20, g1.count);
  const g2 = runGrid(100, () => null);
  check("没作答的格子是灰的", g2.count["pg-none"] === 100, g2.count);
  const g3 = runGrid(30, () => null);
  check("题数不足 100 时空白格更多（仍固定 100 格）",
    g3.cells.length === 100 && g3.count["pg-none"] === 100, g3.count);

  // 每格 10 题，验证四个阈值档
  const g4 = runGrid(1000, (i) => {
    const c = Math.floor(i / 10);
    const correctInCell = c < 10 ? 10 : c < 20 ? 8 : c < 30 ? 7 : c < 40 ? 5 : 2;
    return { correct: (i % 10) < correctInCell };
  });
  check("≥80% 是绿", g4.count["pg-g80"] === 20 && g4.cells[20] === "pg-g60", [g4.count, g4.cells.slice(18, 22)]);
  check("60%~80% 是黄", g4.count["pg-g60"] === 10, g4.count);
  check("40%~60% 是橙", g4.count["pg-g40"] === 10, g4.count);
  check("<40% 是红", g4.count["pg-g0"] === 60, g4.count);
  check("每格有 tooltip 显示该段正确率", /答对 8 \/ 10（80%）/.test(g4.html), g4.html.slice(0, 200));

  // 简答题（correct 是 null）单独一种颜色，不算进正确率
  const g5 = runGrid(100, (i) => (i < 10 ? { correct: null } : null));
  check("已答但无对错的格子单独着色", g5.count["pg-other"] === 10 && g5.count["pg-none"] === 90, g5.count);

  // 切换按钮存在，且切换逻辑会写入 settings
  const srcNow = require("fs").readFileSync(require("path").join(__dirname, "webui", "app.js"), "utf8");
  check("练习页有切换按钮", srcNow.includes('id="progress-toggle"'), "缺少 progress-toggle");
  check("切换按钮在两种样式间切换",
    /progressStyle === "grid"[\s\S]{0,80}"bar"/.test(srcNow), "缺少切换逻辑");
  check("切换后保存设置", /saveSettings\(\)/.test(srcNow.slice(srcNow.indexOf("progressToggle"))), "未保存");
  check("progressStyle 有默认值", /progressStyle:\s*"bar"/.test(srcNow), "缺默认值");

  // 进度条要占满原来的宽度（不再固定 190px）
  const cssNow = require("fs").readFileSync(require("path").join(__dirname, "webui", "style.css"), "utf8");
  const trackCss = (cssNow.match(/\.progress-track\s*\{[^}]*\}/) || [""])[0];
  check("进度条用 flex 占满宽度", /flex:\s*1/.test(trackCss), trackCss);
  check("进度条不再写死 190px", !/width:\s*190px/.test(trackCss), trackCss);
  const gridCss = (cssNow.match(/\.progress-grid\s*\{[^}]*\}/) || [""])[0];
  check("100 格网格用 grid 布局", /display:\s*grid/.test(gridCss), gridCss);
  check("小格模式总长度和进度条一致（占满）", /flex:\s*1/.test(gridCss), gridCss);
  check("100 格一行放下（100 列，每格是原来的一半宽）",
    /grid-template-columns:\s*repeat\(100,/.test(gridCss), gridCss);
  check("进度条高度改回 9px", /height:\s*9px/.test(trackCss) && !/height:\s*18px/.test(trackCss), trackCss);
  check("100 格网格高度同样是 9px", /height:\s*9px/.test(gridCss), gridCss);
}

console.log("\n" + (fails ? `失败 ${fails} 项` : "部分分展示回归全部通过 ✔"));
process.exit(fails ? 1 : 0);
