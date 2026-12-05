#!/usr/bin/env node
/*
 * Сменить базовый адрес сайта во всех публичных файлах.
 *   node set-base.js https://dimastar07.github.io/geo-audit
 *   node set-base.js https://geo-audit.ru
 *   node set-base.js            (показать текущий)
 */
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const STATE = path.join(ROOT, ".base");
const FILES = ["index.html", "geo-audit.html", "how.html", "report.html", "sitemap.xml", "robots.txt", "llms.txt"];

const oldBase = fs.existsSync(STATE) ? fs.readFileSync(STATE, "utf8").trim() : "https://geo-audit.surge.sh";
let newBase = process.argv[2];

if (!newBase) {
  console.log("Текущий адрес:", oldBase);
  console.log("Сменить:  node set-base.js https://example.com   (можно с путём: https://user.github.io/repo)");
  process.exit(0);
}
newBase = newBase.trim().replace(/\/+$/, "");
if (!/^https:\/\/[a-z0-9.-]+(\/[A-Za-z0-9._~-]+)*$/i.test(newBase)) {
  console.error("Нужен https-адрес без слеша на конце:", newBase);
  process.exit(2);
}
if (newBase === oldBase) {
  console.log("Уже стоит:", oldBase);
  process.exit(0);
}

let changed = 0;
for (const f of FILES) {
  const p = path.join(ROOT, f);
  if (!fs.existsSync(p)) continue;
  const text = fs.readFileSync(p, "utf8");
  if (!text.includes(oldBase)) continue;
  fs.writeFileSync(p, text.split(oldBase).join(newBase), "utf8");
  console.log("  обновлён", f);
  changed++;
}
fs.writeFileSync(STATE, newBase, "utf8");
console.log(`\n${oldBase}  ->  ${newBase}\nФайлов: ${changed}`);
