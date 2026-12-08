/* ─────────────────────────────────────────────────────────────
   Учёт событий на сайте — без cookies, без трекеров и без запросов
   к рекламным сетям.

   Считаем только обезличенные факты: сколько раз открыли страницу,
   сколько раз запустили замер, сколько дошли до низа и до формы.
   Ни IP, ни идентификатора браузера не сохраняется: каждый ответ —
   просто +1 к счётчику.

   Счётчики лежат в бесплатном сервисе abacus.jasoncameron.dev
   (публичный счётчик, отдаёт JSON, работает из браузера).
   Прочитать сводку: node stats.js
   ───────────────────────────────────────────────────────────── */
(function () {
  "use strict";

  var BASE = "https://abacus.jasoncameron.dev";
  var NS = "geo-audit-ru-v2";
  var sent = {};

  /* с локальной копии и из превью статистику не портим */
  var LIVE = /(^|\.)dimastar07\.github\.io$/.test(location.hostname);
  if (!LIVE) { window.GEOStats = { hit: function () {}, get: function () { return Promise.resolve(null); } }; return; }

  function hit(name) {
    /* один и тот же факт в рамках одной загрузки страницы не дублируем */
    if (sent[name]) return;
    sent[name] = 1;
    var url = BASE + "/hit/" + NS + "/" + name + "?t=" + Date.now();
    try {
      if (navigator.sendBeacon) {
        /* sendBeacon не умеет GET, поэтому обычный fetch с keepalive */
      }
      fetch(url, { mode: "cors", cache: "no-store", keepalive: true }).catch(function () {});
    } catch (e) {}
  }

  /* чтение счётчика — нужно для живых цифр на странице */
  function get(name) {
    return fetch(BASE + "/get/" + NS + "/" + name, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j && typeof j.value === "number" ? j.value : null; })
      .catch(function () { return null; });
  }

  window.GEOStats = { hit: hit, get: get };

  /* 1. просмотр страницы */
  var page = location.pathname.split("/").pop() || "index";
  page = page.replace(/\.html$/, "") || "index";
  hit("pv_" + page);

  /* 2. глубина прокрутки: 50% и 90% */
  var marks = { 50: false, 90: false };
  function onScroll() {
    var h = document.documentElement.scrollHeight - window.innerHeight;
    if (h <= 0) return;
    var p = (window.scrollY / h) * 100;
    if (!marks[50] && p >= 50) { marks[50] = true; hit("scroll50"); }
    if (!marks[90] && p >= 90) { marks[90] = true; hit("scroll_bottom"); }
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* 3. переход к форме: клик по любой ссылке на #contact */
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href="#contact"]');
    if (a) hit("contact_click");
  }, true);

  /* 4. отправка заявки — событие ставит сама форма (см. app.js) */
})();
