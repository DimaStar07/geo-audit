/* Отчёт GEO-аудита: живой замер из sessionStorage или сохранённый пример. */
(function () {
  "use strict";

  var MODE_LABEL = { list: "Список", criteria: "Критерии", skeptic: "Скептик", local: "Локальный", brief: "Кратко" };
  var MODES = ["list", "criteria", "skeptic", "local", "brief"];
  var VERDICT_SYM = { brand: "✓", competitor: "↗", none: "—" };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function fmtDate(iso) {
    if (!iso) return "";
    var p = String(iso).slice(0, 10).split("-");
    return p.length === 3 ? p[2] + "." + p[1] + "." + p[0] : iso;
  }
  function fmtDateTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return fmtDate(iso);
    var p2 = function (n) { return String(n).padStart(2, "0"); };
    return p2(d.getDate()) + "." + p2(d.getMonth() + 1) + "." + d.getFullYear() + ", " + p2(d.getHours()) + ":" + p2(d.getMinutes());
  }
  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function statOf(data) {
    var total = 0, brand = 0, comp = 0, none = 0;
    var perMode = {}, perQuery = [];
    MODES.forEach(function (m) { perMode[m] = { brand: 0, total: 0 }; });
    data.queries.forEach(function (q) {
      var row = { text: q.text, brand: 0, comp: 0, none: 0, total: 0 };
      q.answers.forEach(function (a) {
        total++; row.total++;
        var pm = perMode[a.mode] || (perMode[a.mode] = { brand: 0, total: 0 });
        pm.total++;
        if (a.verdict === "brand") { brand++; row.brand++; pm.brand++; }
        else if (a.verdict === "competitor") { comp++; row.comp++; }
        else { none++; row.none++; }
      });
      perQuery.push(row);
    });
    return { total: total, brand: brand, comp: comp, none: none, perMode: perMode, perQuery: perQuery };
  }

  function topCompetitors(data) {
    var counts = {};
    data.queries.forEach(function (q) {
      q.answers.forEach(function (a) {
        (a.mentioned || []).forEach(function (b) {
          var k = String(b || "").trim();
          if (!k) return;
          counts[k] = (counts[k] || 0) + 1;
        });
      });
    });
    return Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })
      .slice(0, 6).map(function (b) { return { name: b, n: counts[b] }; });
  }

  function render(data) {
    var st = statOf(data);
    var pct = st.total ? Math.round(st.brand / st.total * 100) : 0;
    var comps = topCompetitors(data);

    document.title = "Отчёт GEO-аудита — " + data.niche + ", " + data.city;
    $("repTitle").textContent = "Что модель отвечает о компании " + data.brand;
    $("repSub").textContent = data.niche + " · " + data.city + " · " + data.queries.length +
      " запросов · 5 режимов · " + st.total + " ответов";
    $("mNiche").textContent = data.niche;
    $("mCity").textContent = data.city;
    $("mDate").textContent = fmtDateTime(data.createdAt);
    $("repDate").textContent = "замер " + fmtDateTime(data.createdAt);
    $("repDataDate").textContent = fmtDate(data.createdAt);
    $("mModel").textContent = data.model + " · 5 режимов";
    $("mBrand").textContent = data.brand;
    $("mSyn").textContent = data.synonyms ? data.synonyms : "не указаны";

    var now = new Date();
    var gen = String(now.getDate()).padStart(2, "0") + "." + String(now.getMonth() + 1).padStart(2, "0") + "." + now.getFullYear();
    $("repGenerated").textContent = gen;
    $("printFooter").textContent = "GEO-аудит · dimastar07.github.io/geo-audit · сформирован " + gen + " · замер " + fmtDate(data.createdAt);

    var matrix = '<div class="rsec avoid">' +
      "<h2>2. Таблица попаданий</h2>" +
      "<p>Строки — вопросы, которые модель составила по вашей нише. Колонки — режимы, в которых она отвечала. <b>✓</b> — назвала компанию, <b>↗</b> — назвала других, <b>—</b> — никого конкретно. Внизу — доля ответов, где компания названа.</p>" +
      '<div class="rep-table-wrap"><table class="rep-table"><thead><tr><th>№</th><th>Запрос</th>' +
      MODES.map(function (m) { return "<th>" + esc(MODE_LABEL[m]) + "</th>"; }).join("") +
      "<th>Итого</th></tr></thead><tbody>";
    data.queries.forEach(function (q, qi) {
      matrix += "<tr><td>" + String(qi + 1).padStart(2, "0") + "</td><td>" + esc(q.text) + "</td>";
      MODES.forEach(function (mid) {
        var a = q.answers.filter(function (x) { return x.mode === mid; })[0];
        if (!a) { matrix += '<td class="c">—</td>'; return; }
        matrix += '<td class="c" title="' + esc((a.mentioned || []).join(", ") || "никого конкретно") + '">' + VERDICT_SYM[a.verdict] + "</td>";
      });
      matrix += '<td class="c">' + q.answers.filter(function (a) { return a.verdict === "brand"; }).length + " / " + q.answers.length + "</td></tr>";
    });
    matrix += "</tbody><tfoot><tr><td></td><td>Итого по режиму</td>";
    MODES.forEach(function (m) {
      var pm = st.perMode[m] || { brand: 0, total: 0 };
      matrix += '<td class="c">' + (pm.total ? Math.round(pm.brand / pm.total * 100) : 0) + "% (" + pm.brand + "/" + pm.total + ")</td>";
    });
    matrix += '<td class="c">' + pct + "%</td></tr></tfoot></table></div>";

    matrix += '<div class="rep-cards">';
    data.queries.forEach(function (q, qi) {
      matrix += '<div class="rep-card"><div class="rep-card-h">' + String(qi + 1).padStart(2, "0") + ". " + esc(q.text) + "</div>";
      q.answers.forEach(function (a) {
        matrix += '<div class="rep-card-r"><span>' + esc(a.modeLabel || MODE_LABEL[a.mode]) + '</span><span class="rv ' + a.verdict + '">' +
          VERDICT_SYM[a.verdict] + " " + (a.verdict === "brand" ? "назвали" : a.verdict === "competitor" ? "другие" : "нет") + "</span></div>";
      });
      matrix += "</div>";
    });
    matrix += "</div></div>";

    var verdict = '<div class="rsec">' +
      "<h2>1. Короткий вывод</h2>" +
      '<p class="claim">Из ' + st.total + " ответов компанию <b>" + esc(data.brand) + "</b> назвали <b>" + st.brand + " " +
      plural(st.brand, "раз", "раза", "раз") + "</b> — это " + pct + "%. Другие компании названы в " + st.comp + " ответах, " +
      "никого конкретно — в " + st.none + ".</p>" +
      "<p>Если человек спросит модель про нишу «" + esc(data.niche) + "» в " + esc(data.city) +
      ", он получит список, где " + (st.brand ? "вы появляетесь не всегда" : "вас нет") + ". Ниже — кого называют вместо вас и что с этим делать.</p>" +
      (comps.length ? "<p><b>Кого называют чаще всего:</b> " + comps.map(function (c) {
        return esc(c.name) + " (" + c.n + ")";
      }).join(", ") + ".</p>" : "") +
      "</div>";

    var reasons = '<div class="rsec">' +
      "<h2>3. Почему так происходит</h2>" +
      "<p>Это не оценка качества компании. Это описание того, что модель видит в открытых источниках.</p>" +
      "<ul>" +
      "<li><b>Модель пересказывает подборки.</b> В ответах фигурируют заведения, которые чаще встречаются в списках, на картах и в справочниках. Компании вне этих списков модель просто не вспоминает.</li>" +
      "<li><b>Название не сходится.</b> Если в одном месте «Булочные Ф. Вольчека», в другом просто «Вольчека», а в третьем название точки с номером, модель может не связать их в одну компанию. Одно написание на всех площадках — обязательное условие.</li>" +
      "<li><b>Нет фактов, которые можно процитировать.</b> Цены, адрес, часы, состав — если этого нет текстом, модели нечего повторять. Она берёт то, что уже написано у других.</li>" +
      "</ul></div>";

    var answers = '<div class="rsec page-break"><h2>4. Ответы модели дословно</h2>' +
      "<p>Цитаты без правок. Это живой ответ " + esc(data.model) + " в пяти режимах: один и тот же вопрос — разные формулировки ответа. Бесплатная модель может ошибаться в фактах, поэтому названия и адреса проверяйте сами.</p>";
    data.queries.forEach(function (q, qi) {
      answers += '<div class="rep-q"><h3>' + String(qi + 1).padStart(2, "0") + ". " + esc(q.text) + "</h3>" +
        '<p class="mini">' + (q.intent ? "интент: " + esc(q.intent) : "живой запрос") + "</p>";
      q.answers.forEach(function (a) {
        answers += '<div class="rep-quote"><b>' + esc(a.modeLabel || MODE_LABEL[a.mode]) + " · " +
          (a.verdict === "brand" ? "названа ваша компания" : a.verdict === "competitor" ? "названы другие" : "никого конкретно") +
          "</b>" + esc(a.text) + "</div>";
      });
      answers += "</div>";
    });
    answers += "</div>";

    var actions = '<div class="rsec page-break"><h2>5. Пять действий на месяц</h2>' +
      "<p>По приоритету: сверху — то, что даёт эффект быстрее и стоит дешевле.</p>" +
      '<ol class="rep-actions">' +
      "<li><b>Свести название к одному виду.</b> " + esc(data.brand) + " — одинаково на сайте, в Яндекс Картах, 2ГИС и справочниках. Синонимы (" + esc(data.synonyms || "сокращения, латиница") + ") указать на сайте как альтернативные написания, чтобы модель связывала их с вами.</li>" +
      "<li><b>Добавить факты на сайт.</b> Цены списком, адрес, часы, состав, годы работы. Одна страница с цифрами, которые можно процитировать.</li>" +
      "<li><b>Поставить разметку.</b> schema.org LocalBusiness и FAQPage, прайс обычным списком, файл llms.txt с короткой выжимкой о компании.</li>" +
      "<li><b>Попасть в 3–5 подборок.</b> Городские и районные списки, отраслевые каталоги. Писать редакциям напрямую: короткое письмо с фактами, без «мы лучшие».</li>" +
      "<li><b>Наладить отзывы.</b> Просить у довольных клиентов, отвечать на все отзывы. Только реальные: накрутка — статья 14.2 135-ФЗ.</li>" +
      "</ol>" +
      '<div class="honest" style="margin-top:8px"><p style="font-size:12.5px"><b>Чего эти действия не делают:</b> не гарантируют попадание в ответ. Модели обновляются и отвечают по-разному. Через месяц нужен повторный замер — это и есть чек-ап.</p></div>' +
      "</div>";

    var method = '<div class="rsec">' +
      "<h2>6. Как считали</h2>" +
      "<p>5 вопросов × 5 режимов = " + st.total + " ответов. Все они получены одним живым запросом к " + esc(data.model) +
      " " + esc(fmtDateTime(data.createdAt)) + ". Это не пять разных сервисов: одна модель отвечала в пяти ролях (список, критерии, скептик, локальный, кратко).</p>" +
      "<p>Классификация автоматическая и прозрачная: ответ считается попаданием, если в нём встречается название компании или указанный синоним. Проверить можно глазами — все цитаты выше.</p>" +
      '<p><a href="how.html">Полная методика: что считаем, чего не делаем, границы метода</a>.</p>' +
      "</div>";

    $("repBody").innerHTML = verdict + matrix + reasons + answers + actions + method;
  }

  function loadLive() {
    try {
      var raw = sessionStorage.getItem("geo-audit:last-live");
      if (!raw) return null;
      var d = JSON.parse(raw);
      return d && d.queries && d.queries.length ? d : null;
    } catch (e) { return null; }
  }

  var live = new URLSearchParams(location.search).get("live") === "1" ? loadLive() : null;

  var pb = $("printBtn");
  if (pb) pb.addEventListener("click", function () { window.print(); });

  if (live) {
    render(live);
    return;
  }

  $("repBody").innerHTML = '<div class="notfound"><h3>Нет данных для отчёта</h3>' +
    "<p>Отчёт собирается из вашего замера. Вернитесь на главную, введите компанию, нишу и город — и нажмите «Собрать отчёт из этого замера».</p>" +
    '<div class="nf-actions"><a class="btn btn-primary btn-sm" href="index.html#demo">Сделать замер</a></div></div>';
})();
