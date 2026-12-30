/* 回归测试：保存/找回刷题进度（可存多份，开始新刷题也不覆盖）
   运行：node webui_sessions_selftest.js */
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
const documentStub = {
  body: makeEl(),
  querySelector: (sel) => (sel === "#view" ? viewEl : makeEl()),
  querySelectorAll: () => [],
  createElement: () => makeEl(),
  addEventListener() {},
  getElementById: () => null,
};

const calls = [];
const sessions = [
  { id: "s1", name: "数据结构·刷到第3题", saved_at: "2026-12-01 10:00:00",
    subject: "数据结构", mode: "all", total: 20, doneCount: 3, remainingCount: 17 },
  { id: "s2", name: "计网·错题复习", saved_at: "2026-11-30 21:00:00",
    subject: "计算机网络技术", mode: "all_wrong", total: 50, doneCount: 12, remainingCount: 38 },
];

const ctx = {
  console, document: documentStub,
  window: { addEventListener() {}, location: { hash: "#/practice" } },
  location: { hash: "#/practice" },
  localStorage: { getItem: () => null, setItem() {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
  Math, JSON, Date, Promise, Set, Map, Array, Object, String, Number, Boolean, RegExp, Error,
  encodeURIComponent, decodeURIComponent, encodeURI, isNaN, parseInt, parseFloat,
  toast() {}, Blob: class {}, navigator: { sendBeacon: () => true },
  fetch: async (url, opts) => {
    const method = (opts && opts.method) || "GET";
    const body = opts && opts.body ? JSON.parse(opts.body) : undefined;
    calls.push([method, url, body]);
    let data = { ok: true };
    if (url === "/api/overview") {
      data = {
        grades: [{ name: "大一上", subjects: [{ name: "数据结构", questionCount: 20, wrongCount: 0,
          records: { types: [], total: 0, correct: 0, wrong: 0, accuracy: null } }] }],
        totalQuestions: 20, totalWrong: 0, hasProgress: false, progress: null,
      };
    } else if (url === "/api/sessions" && method === "GET") {
      data = { ok: true, items: sessions.map((s) => Object.assign({}, s)) };
    } else if (url === "/api/progress" && method === "GET") {
      data = { exists: false, progress: null };
    } else if (url === "/api/sessions/s1/restore") {
      data = { ok: true, progress: { subject: "数据结构", total: 20,
        done: [], remaining: [{ subject: "数据结构", text: "题一" }, { subject: "数据结构", text: "题二" }] } };
    } else if (url === "/api/resolve") {
      data = { ok: true, items: (body.remaining || []).map((it, i) => ({
        subject: it.subject, text: it.text, index: i, found: true,
        question: { label: "单选题", type: "单选题", options: [["A", "甲"], ["B", "乙"]],
          choice_type: "single", blankCount: null, wholeString: false,
          flag_star: false, flag_cross: false, answerText: "A", explain: "" },
      })) };
    } else if (url === "/api/sessions/s1" && method === "DELETE") {
      data = { ok: true };
    } else if (url.startsWith("/api/questions")) {
      data = { ok: true, total: 1, items: [{
        subject: "数据结构", index: 0, text: "题一", label: "单选题", type: "单选题",
        options: [["A", "甲"], ["B", "乙"]], choice_type: "single", blankCount: null,
        wholeString: false, flag_star: false, flag_cross: false, answerText: "A", explain: "",
      }] };
    }
    return { ok: true, status: 200, json: async () => data };
  },
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8"), ctx, { filename: "app.js" });

(async () => {
  /* ---------- 1) 开始刷题页：列出已保存的进度 ---------- */
  await ctx.renderPractice(viewEl);
  const home = viewEl.innerHTML;
  check("首页请求了 /api/sessions", calls.some((c) => c[1] === "/api/sessions"), calls.map((c) => c[1]));
  check("首页显示「已保存的进度（2）」", home.includes("已保存的进度（2）"), home.slice(0, 200));
  check("列出两份进度的名字", home.includes("数据结构·刷到第3题") && home.includes("计网·错题复习"));
  check("显示完成进度与剩余", home.includes("已完成 3 / 20 题") && home.includes("剩余 17 题"));
  check("每项有「继续」和「删除」按钮",
    (home.match(/>▶ 继续</g) || []).length === 2 && (home.match(/>删除</g) || []).length === 2, home.slice(0, 400));
  check("提示开始新刷题不会覆盖", home.includes("开始新的刷题也不会被覆盖"));
  /* 多选删除 */
  check("已保存进度每项带多选复选框",
    (home.match(/class="saved-check"/g) || []).length === 2, home.slice(0, 600));
  check("有全选复选框", home.includes('id="saved-check-all"'));
  check("有删除所选按钮（初始禁用）",
    home.includes('id="saved-del-checked"') && /id="saved-del-checked"[^>]*disabled/.test(home), home.slice(0, 600));
  const srcAll = fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8");
  check("多选删除：确认后逐个 DELETE /api/sessions/<id>",
    /savedChecks\(\)\.filter\(\(c\) => c\.checked\)/.test(srcAll)
    && /for \(const id of ids\)[\s\S]{0,220}DELETE", `\/api\/sessions\/\$\{encodeURIComponent\(id\)\}`/.test(srcAll));
  check("全选会勾选全部进度", /savedChecks\(\)\.forEach\(\(c\) => \{ c\.checked = chkAllEl\.checked; \}\)/.test(srcAll));
  check("勾选变化同步按钮计数与全选状态",
    /delBtn\.disabled = n === 0/.test(srcAll) && /删除所选（\$\{n\}）/.test(srcAll)
    && /chkAll\.checked = checks\.length > 0 && n === checks\.length/.test(srcAll));

  /* ---------- 2) 没有保存时，不显示这一块 ---------- */
  sessions.length = 0;
  await ctx.renderPractice(viewEl);
  check("没有已保存进度时不显示该区块", !viewEl.innerHTML.includes("已保存的进度"), viewEl.innerHTML.slice(0, 120));

  /* ---------- 3) 刷题页有「保存进度」按钮 ---------- */
  vm.runInContext(`state.practice = {
    cfg: { scope: { type: "subject", name: "数据结构" }, typeLabel: null },
    wrong: false, modeKey: "all", totalBase: 20, doneBefore: 0, pos: 2, answered: false,
    finished: false, cursor: 2,
    pool: [{subject:"数据结构",text:"题一",label:"单选题",type:"单选题",options:[["A","甲"],["B","乙"]]},
           {subject:"数据结构",text:"题二",label:"单选题",type:"单选题",options:[["A","甲"],["B","乙"]]},
           {subject:"数据结构",text:"题三",label:"单选题",type:"单选题",options:[["A","甲"],["B","乙"]]}],
    stats: { total: 2, correct: 2, wrong: 0 }, subjects: {}, history: [],
  }`, ctx);
  await ctx.renderPractice(viewEl);
  check("刷题页有「保存进度」按钮", viewEl.innerHTML.includes("保存进度"), viewEl.innerHTML.slice(0, 200));

  /* ---------- 4) 保存时会带上完整快照 ---------- */
  calls.length = 0;
  const p = vm.runInContext("state.practice", ctx);
  ctx.autosaveProgress(p);
  await new Promise((r) => setTimeout(r, 10));
  const saveSnap = vm.runInContext("JSON.stringify(practiceSnapshot(state.practice))", ctx);
  check("practiceSnapshot 能生成快照", !!saveSnap && JSON.parse(saveSnap).remaining.length >= 1, saveSnap);
  const snap = JSON.parse(saveSnap);
  check("快照带 subject/total/remaining", snap.subject === "数据结构" && snap.total === 20 && snap.remaining.length === 1, snap);

  /* ---------- 5) 「继续」必须先确认再覆盖当前进度 ---------- */
  const src = fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8");
  const fnStart = src.indexOf("async function resumeSavedSession");
  const fnEnd = src.indexOf("async function deleteSavedSession");
  const fnBody = fnStart >= 0 && fnEnd > fnStart ? src.slice(fnStart, fnEnd) : "";
  const posConfirm = fnBody.indexOf("confirmModal");
  const posRestore = fnBody.indexOf("/restore");
  check("找到 resumeSavedSession 函数体", fnBody.length > 0, fnBody.length);
  check("确认弹窗在 restore 之前（点取消不会动当前进度）",
    posConfirm >= 0 && posRestore >= 0 && posConfirm < posRestore,
    { posConfirm, posRestore });
  check("确认文案提示会替换且不可找回", /替换|找不回/.test(fnBody), fnBody.slice(0, 120));

  /* ---------- 6) 恢复后题目顺序与快照完全一致 ---------- */
  const orderProg = {
    subject: "数据结构", mode: "all", total: 6,
    done: [
      { subject: "数据结构", text: "题一", userAnswer: "A", correct: true, correctAnswer: "A" },
      { subject: "数据结构", text: "题二", userAnswer: "B", correct: false, correctAnswer: "A" },
    ],
    remaining: [
      { subject: "数据结构", text: "题三" },
      { subject: "数据结构", text: "题四" },
      { subject: "数据结构", text: "题五" },
      { subject: "数据结构", text: "题六" },
    ],
  };
  vm.runInContext("state.practice = null; state.practiceRestoreTried = true;", ctx);
  await ctx.startPracticeSession(null, { progress: orderProg });
  const poolOrder = JSON.parse(vm.runInContext(
    "JSON.stringify((state.practice.pool || []).map(q => q && q.text))", ctx) || "[]");
  check("恢复后顺序 = 快照里 done + remaining 的顺序",
    JSON.stringify(poolOrder) === JSON.stringify(["题一", "题二", "题三", "题四", "题五", "题六"]),
    poolOrder);
  const posAfter = vm.runInContext("state.practice.pos", ctx);
  check("续做位置接在已答题之后（第 3 题）", posAfter === 2, posAfter);
  const historyAfter = vm.runInContext("JSON.stringify(state.practice.history.slice(0, 2))", ctx);
  check("已答题的作答记录按原顺序恢复",
    JSON.parse(historyAfter).map((h) => h.correct).join(",") === "true,false", historyAfter);

  /* ---------- 7) 会话与「已保存的进度」联动 ---------- */
  // 7.1 从快照恢复时继承 sessionId，之后退出会覆盖同一条
  vm.runInContext("state.practice = null; state.practiceRestoreTried = true;", ctx);
  await ctx.startPracticeSession(null, { progress: orderProg, sessionId: "sid-123", sessionName: "我的进度" });
  check("从已保存进度恢复时记住 sessionId",
    vm.runInContext("state.practice.sessionId", ctx) === "sid-123",
    vm.runInContext("state.practice.sessionId", ctx));
  check("同时记住名字", vm.runInContext("state.practice.sessionName", ctx) === "我的进度");
  check("快照里也带上 sessionId（刷新续做能接上）",
    JSON.parse(vm.runInContext("JSON.stringify(practiceSnapshot(state.practice))", ctx)).sessionId === "sid-123",
    vm.runInContext("JSON.stringify(practiceSnapshot(state.practice))", ctx).slice(0, 120));

  // 7.2 新开一局没有 sessionId
  vm.runInContext("state.practice = null; state.practiceRestoreTried = true;", ctx);
  await ctx.startPracticeSession({ scope: { type: "subject", name: "数据结构" }, mode: "all", wrong: false });
  check("新开一局的 sessionId 为空", vm.runInContext("state.practice.sessionId", ctx) === "",
    vm.runInContext("state.practice.sessionId", ctx));

  // 7.3 源码级：退出自动存、做完自动删
  const quitBody = src.slice(src.indexOf("async function autoSaveSession"),
                             src.indexOf("async function saveSessionPrompt"));
  check("退出时会调用自动保存", /autoSaveSession\(p\)/.test(quitBody) && /\/api\/sessions/.test(quitBody),
    quitBody.slice(0, 200));
  check("自动保存带上 id（覆盖同一条）", /id:\s*p\.sessionId/.test(quitBody), quitBody.slice(0, 400));
  const finishBody = src.slice(src.indexOf("async function finishPractice"),
                               src.indexOf("async function savePracticeReport"));
  check("做完后删除对应的已保存进度",
    /api\("DELETE",\s*`\/api\/sessions\//.test(finishBody), finishBody.slice(0, 400));
  check("做完后仍会生成报告", /savePracticeReport/.test(finishBody), finishBody.slice(0, 300));

  /* ---------- 8) 自动命名：科目|题目类型 ---------- */
  const nameCases = [
    [{ modeKey: "all", wrong: false, cfg: {} }, "数据结构", "数据结构|全部题目"],
    [{ modeKey: "by_type_choice", wrong: false, cfg: {} }, "数据结构", "数据结构|选择题"],
    [{ modeKey: "by_type_tf", wrong: false, cfg: {} }, "毛概", "毛概|判断题"],
    [{ modeKey: "by_type_essay", wrong: false, cfg: {} }, "Java", "Java|简答题"],
    [{ modeKey: "by_type_proof", wrong: false, cfg: {} }, "Java", "Java|证明题"],
    [{ modeKey: "by_type_calc", wrong: false, cfg: {} }, "Java", "Java|计算题"],
    [{ modeKey: "all", wrong: true, cfg: {} }, "计网", "计网|全部题目（错题复习）"],
  ];
  check("默认名字是「科目|题型」",
    nameCases.every(([p, subj, want]) => ctx.defaultSessionName(p, { subject: subj }) === want),
    nameCases.map(([p, subj]) => ctx.defaultSessionName(p, { subject: subj })));

  /* ---------- 9) 统计报告里的时长 = 每次刷题累加 ---------- */
  vm.runInContext("state.practice = null; state.practiceRestoreTried = true;", ctx);
  await ctx.startPracticeSession(null, {
    progress: {
      subject: "数据结构", mode: "all", total: 2, sessionId: "s1",
      start_time: "2026-01-01 09:00:00", elapsed_ms: 600000,   // 之前累计 10 分钟
      done: [], remaining: [{ subject: "数据结构", text: "题一" }],
    },
  });
  check("续做时沿用第一次的开始时间",
    vm.runInContext("state.practice.startTime", ctx) === "2026-01-01 09:00:00",
    vm.runInContext("state.practice.startTime", ctx));
  check("续做时带上之前累计的时长",
    vm.runInContext("state.practice.elapsedMs", ctx) === 600000,
    vm.runInContext("state.practice.elapsedMs", ctx));

  vm.runInContext("state.practice.stretchStart = Date.now() - 5000", ctx);   // 这一次刷了 5 秒
  const totalMs = vm.runInContext("elapsedMsNow(state.practice)", ctx);
  check("累计时长 = 之前 + 这一次", totalMs >= 604000 && totalMs < 620000, totalMs);

  const snapTime = JSON.parse(vm.runInContext("JSON.stringify(practiceSnapshot(state.practice))", ctx));
  check("快照带 start_time", snapTime.start_time === "2026-01-01 09:00:00", snapTime.start_time);
  check("快照带 elapsed_ms（含这一次）", snapTime.elapsed_ms >= 604000, snapTime.elapsed_ms);

  // 生成报告时要把累加秒数传给后端
  check("报告请求带上 elapsed_seconds",
    /elapsed_seconds:\s*Math\.round\(elapsedMsNow\(p\)/.test(src), "缺少 elapsed_seconds");

  console.log("\n" + (fails ? `失败 ${fails} 项` : "保存/找回刷题进度回归全部通过 ✔"));
  process.exit(fails ? 1 : 0);
})();
