/* 回归测试：题库编辑里选择题的「选项文本」支持多行
   （每个选项一个输入框，选项里的换行原样保存，不再按每行一个选项拆分）
   运行：node webui_choice_options_selftest.js */
"use strict";
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "webui", "app.js"), "utf8");
let fails = 0;

function check(name, cond, detail) {
  console.log((cond ? "[ok] " : "[FAIL] ") + name + (cond ? "" : "  " + JSON.stringify(detail)));
  if (!cond) fails++;
}

/* ---------- 1) 选项编辑器：每项一个输入框，不再是一行一个选项的单个 textarea ---------- */
check("不再有旧的单个选项 textarea", !/id="q-options"/.test(src) && !/optTa\./.test(src));
check("选项区是列表容器", /id="q-options-list"/.test(src) && /id="q-opt-add"/.test(src));
check("每个选项一个 textarea", /<textarea class="answer-input q-opt-text"/.test(src));
check("选项有删除按钮", /class="btn btn-ghost btn-sm q-opt-del"/.test(src));
check("选项行用独立类 .q-opt-row（不与填空行 .fill-editor-row 共用）",
  /<div class="q-opt-row">/.test(src) && !/fill-editor-row q-opt-row/.test(src));
check("填空收集跳过不是填空的行（不会对 null 读 dataset）",
  /const acc = \$\("\.fe-accept", row\);\s*\n\s*if \(!acc\) return;/.test(src));
check("编辑时逐项载入选项（保留选项内换行）",
  /item\.options\.map\(\(\[, txt\]\) => txt\)/.test(src) && !/item\.options\.map\(\(\[, txt\]\) => txt\)\.join\("\\n"\)/.test(src),
  "仍在 join(\"\\n\")");
check("选项文本从 .q-opt-text 读，不再 split(\\n) 拆选项",
  /\$\$\("\.q-opt-text"[\s\S]{0,160}\.trim\(\)\)/.test(src) && !/optTa\.value\.split\("\\n"\)/.test(src));

/* ---------- 2) 编辑交互 ---------- */
check("选项输入自动长高并刷新答案区", /fitOptTextareas\(\);\s*refreshAnswerUI\(true\);/.test(src));
check("删除选项后重编号", /q-opt-del[\s\S]{0,200}renumberOptRows\(\)/.test(src));
check("添加选项按钮可用", /addOptionRow\(""\);/.test(src));
check("图片选项走 addOptionRow", /addOptionRow\(`\[\$\{name\}\]`\)/.test(src));
check("重建答案区时保留当前输入", /keepAns && prevAnsEl \? prevAnsEl\.value : null/.test(src)
  && /if \(keepVal !== null\)/.test(src));
check("保存并继续录入会重置选项列表", /textTa\.value = "";\s*renderOptionRows\(null\);/.test(src));

/* ---------- 3) 保存时保留换行 ---------- */
check("保存选项时不再清掉空白与换行",
  /const options = lines\.map\(\(ln, i\) => \[LETTERS\[i\], ln\.replace\(\/\^\[A-Za-z\]\[\.\)、．\]\\s\*\/, ""\)\.trim\(\)\]\);/.test(src),
  "选项清理表达式变了");
const bad = /ln\.replace\(\/\^\[A-Za-z\]\[\.\)、．．\\s\]\+\/, ""\)/.test(src);
check("不再用会误删代码首字母的旧前缀正则", !bad);

/* 正则行为验证：只去「A.」「B)」类前缀，不碰 \"y = x + 1\" 这种代码 */
const strip = (s) => String(s).replace(/^[A-Za-z][.)、．]\s*/, "").trim();
check("选项前缀 'A. 甲' → '甲'", strip("A. 甲") === "甲", strip("A. 甲"));
check("选项前缀 'B) 乙' → '乙'", strip("B) 乙") === "乙", strip("B) 乙"));
check("代码选项 'y = x + 1' 不被剥首字母", strip("y = x + 1") === "y = x + 1", strip("y = x + 1"));
check("多行代码选项首行不被剥", strip("y = x + 1\nif x >= 0:\n    y = x") === "y = x + 1\nif x >= 0:\n    y = x");

/* ---------- 4) 题目模板/展示保持换行 ---------- */
check("选项展示保留换行（opt-text pre-wrap）",
  fs.readFileSync(path.join(__dirname, "webui", "style.css"), "utf8").includes(".opt-text { white-space: pre-wrap"));

/* ---------- 5) 录入题目弹窗：点界面外不关闭 ---------- */
check("openModal 支持 maskClose 开关（默认仍可点遮罩关闭）",
  /function openModal\(html, cls = "", opts = \{\}\)/.test(src)
  && /if \(opts\.maskClose !== false\)/.test(src));
check("录入题目弹窗禁用点遮罩关闭",
  /`, "modal-lg", \{ maskClose: false \}\);/.test(src));
check("只有录入题目弹窗禁用遮罩关闭（其它弹窗行为不变）",
  (src.match(/maskClose: false/g) || []).length === 1);
check("录入弹窗仍保留 ✕ 关闭按钮与取消按钮",
  /<div class="modal-head"><h3>\$\{isEdit \? "编辑题目" : "录入题目（逐题导入）"\}<\/h3><button class="modal-close">✕<\/button><\/div>/.test(src)
  && /data-act="cancel"/.test(src));

console.log(fails ? `\n失败 ${fails} 项` : "\n选择题多行选项（前端）回归全部通过 ✔");
process.exit(fails ? 1 : 0);
