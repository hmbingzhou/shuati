/* 回归测试：填空题必须按空位数渲染多个输入框（曾经只出 1 个空，多空题永远判错）
   运行：node webui_fillblank_selftest.js */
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
  const el = {
    innerHTML: "", children: [], parentNode: null, style: {}, dataset: {}, value: "", _h: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener(t, f) { (this._h[t] = this._h[t] || []).push(f); },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertAdjacentHTML() {}, remove() {},
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
    focus() {}, click() {}, getAttribute() { return null; },
  };
  return el;
}

const documentStub = {
  body: makeEl(),
  querySelector: () => makeEl(),
  querySelectorAll: () => [],
  createElement: () => makeEl(),
  addEventListener() {},
  getElementById: () => null,
};
const ctx = {
  console, document: documentStub, window: { addEventListener() {}, location: { hash: "" } },
  location: { hash: "" }, localStorage: { getItem: () => null, setItem() {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Math, JSON, Date, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
  encodeURIComponent, decodeURIComponent, encodeURI, isNaN, parseInt, parseFloat,
  toast() {}, confirm: () => true, alert() {},
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8"), ctx, { filename: "app.js" });

const TEXT4 = "计算机网络数据传输的总时延是【1】、【2】、【3】和【4】";

/* ---------- 1) buildPool 必须把 blankCount / wholeString 带到练习池 ---------- */
const apiItems = [{
  subject: "计算机网络技术", index: 113, text: TEXT4, label: "填空题", type: "填空题",
  options: null, choice_type: null, flag_star: false, flag_cross: false,
  blankCount: 4, wholeString: false,
}];
ctx.api = async () => ({ items: apiItems, total: 1 });

(async () => {
  const pool = await ctx.buildPool({ scope: { type: "subject", name: "计算机网络技术" }, mode: "all" });
  check("buildPool 保留 blankCount", pool[0].blankCount === 4, pool[0]);
  check("buildPool 保留 wholeString", pool[0].wholeString === false, pool[0]);

  /* ---------- 2) 练习页：四空题渲染 4 个输入框 ---------- */
  const area = makeEl();
  const view = { querySelector: (sel) => (sel === "#answer-area" ? area : makeEl()), querySelectorAll: () => [] };
  ctx.buildAnswerArea(view, { pos: 0 }, pool[0]);
  const boxes = (area.innerHTML.match(/id="blank-\d+"/g) || []);
  check("练习页四空题渲染 4 个输入框", boxes.length === 4, boxes);
  check("练习页渲染含第4空", area.innerHTML.includes('id="blank-4"'));
  check("练习页四空题不走整串单输入", !area.innerHTML.includes("请输入完整答案"));

  /* ---------- 3) 兜底：池子里没有 blankCount，也要按题干【N】数出 4 个空 ---------- */
  const area2 = makeEl();
  const view2 = { querySelector: (sel) => (sel === "#answer-area" ? area2 : makeEl()), querySelectorAll: () => [] };
  ctx.buildAnswerArea(view2, { pos: 0 }, { type: "填空题", text: TEXT4, label: "填空题" });
  const boxes2 = (area2.innerHTML.match(/id="blank-\d+"/g) || []);
  check("缺 blankCount 时按【N】兜底为 4 个输入框", boxes2.length === 4, boxes2);

  /* ---------- 4) 整串模式仍是单输入 ---------- */
  const area3 = makeEl();
  const view3 = { querySelector: (sel) => (sel === "#answer-area" ? area3 : makeEl()), querySelectorAll: () => [] };
  ctx.buildAnswerArea(view3, { pos: 0 }, {
    type: "填空题", text: "code输出", label: "填空题", wholeString: true, blankCount: 1,
  });
  check("整串模式渲染单输入", area3.innerHTML.includes("请输入完整答案") && !area3.innerHTML.includes("blank-2"), area3.innerHTML);

  /* ---------- 5) 考试页同样按空位数渲染 ---------- */
  const examArea = makeEl();
  const examView = { querySelector: (sel) => (sel === "#exam-answer-area" ? examArea : makeEl()), querySelectorAll: () => [] };
  ctx.buildExamAnswerArea(examView, { unit: { index: 1 }, pos: 0 }, pool[0]);
  const examBoxes = (examArea.innerHTML.match(/id="exam-blank-\d+"/g) || []);
  check("考试页四空题渲染 4 个输入框", examBoxes.length === 4, examBoxes);

  /* ---------- 6) 题干里没编号的 ____ / （ ） 也要显示编号 ---------- */
  const single = vm.runInContext('blankTagHtml("描述局部数据的逻辑结构的是____。")', ctx);
  check("单个 ____ 自动编号成【1】", single.includes("【1】") && !single.includes("____"), single);
  const two = vm.runInContext('blankTagHtml("关系操作包括____和____两类。")', ctx);
  check("两个 ____ 依次编号【1】【2】",
    two.includes("【1】") && two.includes("【2】") && !two.includes("____"), two);
  const brackets = vm.runInContext('blankTagHtml("用（  ）实现参照完整性。")', ctx);
  check("空括号也编号成【1】", brackets.includes("【1】"), brackets);
  const mixed = vm.runInContext('blankTagHtml("已有【1】和____")', ctx);
  check("已有【N】时不再把 ____ 当空位（原样保留）",
    mixed.includes("【1】") && !mixed.includes("【2】") && mixed.includes("____"), mixed);
  const mixedParen = vm.runInContext('blankTagHtml("已有【1】和（ ）")', ctx);
  check("已有【N】时不再把（ ）当空位（原样保留）",
    mixedParen.includes("【1】") && !mixedParen.includes("【2】") && mixedParen.includes("（ ）"), mixedParen);
  const mixedCall = vm.runInContext('blankTagHtml("已知【1】，调用 f() 即可")', ctx);
  check("已有【N】时不再把空括号 f() 当空位",
    mixedCall.includes("【1】") && !mixedCall.includes("【2】") && mixedCall.includes("f()"), mixedCall);
  check("编号都包成 blank-tag 标签", (two.match(/class="blank-tag"/g) || []).length === 2, two);

  /* ---------- 7) 作答框支持多行（整串填空）；计算题改为查看答案模式 ---------- */
  const src = fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8");
  check("整串填空作答框是 textarea",
    /<textarea[^>]*id="fill-input"[^>]*rows="2"[\s\S]{0,160}完整答案/.test(src), "整串填空还是 <input>");
  check("计算题不再走自动判分分支，与简答/证明一样查看答案",
    /if \(q\.type === "简答题" \|\| q\.type === "证明题" \|\| q\.type === "计算题"\)/.test(src)
    && !/if \(q\.type === "计算题"\) \{\s*\n\s*\/\/ 计算结果/.test(src), "计算题还是自动判分分支");
  check("考试页计算题也走查看答案",
    (src.match(/if \(q\.type === "简答题" \|\| q\.type === "证明题" \|\| q\.type === "计算题"\)/g) || []).length >= 2,
    "考试页还没合并计算题");
  check("多行作答用 Ctrl+Enter 提交", /e\.key === "Enter" && \(e\.ctrlKey \|\| e\.metaKey\)/.test(src),
    "没找到 Ctrl+Enter 提交");
  const multiSeg = src.slice(src.indexOf("整串模式"), src.indexOf("// 兜底"));
  check("普通 Enter 不再直接提交多行答案",
    multiSeg.length > 0 && !/if \(e\.key === "Enter"\) doSubmit\(\)/.test(multiSeg),
    "多行作答分支里还有 Enter 直接提交");

  // 真实渲染一遍：整串填空
  let submitted = null;
  ctx.submitAnswer = (_v, _p, _q, val) => { submitted = val; };
  const inEl = makeEl(), subEl = makeEl();
  const areaWhole = {
    innerHTML: "",
    querySelector: (sel) => (sel === "#fill-input" ? inEl : sel === "#text-submit" ? subEl : makeEl()),
    querySelectorAll: () => [],
  };
  const viewWhole = { querySelector: (sel) => (sel === "#answer-area" ? areaWhole : makeEl()) };
  ctx.buildAnswerArea(viewWhole, { pos: 0 }, { type: "填空题", text: "输出是【1】", wholeString: true, blankCount: 1 });
  check("整串填空渲染出多行输入框", /<textarea/.test(areaWhole.innerHTML) && /fill-input/.test(areaWhole.innerHTML),
    areaWhole.innerHTML.slice(0, 120));
  inEl.value = "第一行\n第二行";
  const enterEv = { key: "Enter", ctrlKey: false, metaKey: false, preventDefault() {} };
  (inEl._h.keydown || []).forEach((f) => f(enterEv));
  check("只按 Enter 不提交（换行用）", submitted === null, submitted);
  const ctrlEv = { key: "Enter", ctrlKey: true, metaKey: false, preventDefault() {} };
  (inEl._h.keydown || []).forEach((f) => f(ctrlEv));
  check("Ctrl+Enter 才提交", submitted === "第一行\n第二行", submitted);

  // 真实渲染一遍：计算题改为「查看答案」模式（不自动判分）
  submitted = null;
  const calcReveal = makeEl();
  const areaCalc = {
    innerHTML: "",
    querySelector: (sel) => (sel === "#reveal-answer" ? calcReveal : makeEl()),
    querySelectorAll: () => [],
  };
  const viewCalc = { querySelector: (sel) => (sel === "#answer-area" ? areaCalc : makeEl()) };
  ctx.buildAnswerArea(viewCalc, { pos: 0 }, { type: "计算题", text: "算一下", answerText: "42", answer: "42" });
  check("计算题渲染「查看答案」按钮",
    areaCalc.innerHTML.includes('id="reveal-answer"') && areaCalc.innerHTML.includes("查看答案"),
    areaCalc.innerHTML.slice(0, 200));
  check("计算题不再渲染作答输入框", !areaCalc.innerHTML.includes("fill-input") && !areaCalc.innerHTML.includes("提交答案"),
    areaCalc.innerHTML.slice(0, 200));

  // 答案展示处保留换行
  check("题目详情里答案保留换行",
    /class="small" style="white-space:pre-wrap"><b>正确答案：<\/b>/.test(src), "题目详情缺 pre-wrap");
  check("查重预览里答案保留换行",
    /class="small" style="margin-top:4px;white-space:pre-wrap">答案：/.test(src), "查重缺 pre-wrap");

  /* ---------- 8) 题库编辑：填空每空 / 多选题的答案框也支持多行 ---------- */
  check("填空每空答案框是 textarea",
    /<textarea class="answer-input fe-accept"[^>]*rows="1"/.test(src), "填空每空还是 <input>");
  check("多选题答案框是 textarea",
    /<textarea class="answer-input" id="q-ans" rows="2" placeholder="如：ABD">/.test(src), "多选题还是 <input>");
  check("填空答案框随内容自动长高", /ta\.scrollHeight/.test(src), "缺少自动长高");
  check("重画空答案行前会把已填内容收回", /syncBlanksFromDom\(\)/.test(src), "缺少 syncBlanksFromDom");

  // 渲染一遍 blanksEditorHtml
  const rowsHtml = ctx.blanksEditorHtml([{ accept: ["4", "四"], group: 0 }], 1);
  check("每空渲染成 textarea 且值已填好",
    rowsHtml.includes("<textarea") && rowsHtml.includes(">4 | 四</textarea>"), rowsHtml.slice(0, 200));
  check("每空 textarea 保留 data-i 属性", /class="answer-input fe-accept" data-i="0"/.test(rowsHtml), rowsHtml.slice(0, 200));

  console.log("\n" + (fails ? `失败 ${fails} 项` : "填空题多空渲染回归全部通过 ✔"));
  process.exit(fails ? 1 : 0);
})();
