/* GEO-аудит — демо, таблица, FAQ, заявка */
(function () {
  "use strict";

  var DATA = { faq: null };
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var TG = "BestGeoAudit_bot";
  /* приёмник заявок — тот же воркер, что обслуживает бота */
  var LEAD_API = "https://geo-relay-bot.pages.dev/lead";

  var VERDICT_LABEL = { brand: "назвали вас", competitor: "назвали конкурента", none: "никого конкретно" };
  var VERDICT_SYM = { brand: "✓", competitor: "↗", none: "—" };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function norm(s) {
    return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9 ]+/gi, " ").replace(/\s+/g, " ").trim();
  }
  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  function toast(msg) {
    var t = $("#toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("on");
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove("on"); }, 3200);
  }

  function getJSON(url) {
    return fetch(url, { credentials: "same-origin" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
      return r.json();
    });
  }

  /* ---------- Демо (живой запрос к модели) ---------- */
  var demoForm = $("#demoForm");
  var survey = $("#survey");
  var result = $("#result");
  var notfound = $("#notfound");
  var running = false;
  var lastLive = null;

  var MODE_LABEL = {
    list: "Список", criteria: "Критерии", skeptic: "Скептик", local: "Локальный", brief: "Кратко"
  };

  function liveCtx() {
    return {
      brand: ($("#fBrand") && $("#fBrand").value || "").trim(),
      synonyms: ($("#fSyn") && $("#fSyn").value || "").trim(),
      niche: ($("#fNiche") && $("#fNiche").value || "").trim(),
      city: ($("#fCity") && $("#fCity").value || "").trim()
    };
  }

  function setMeta(text) {
    var m = $("#demoMeta");
    if (m) m.textContent = text;
  }

  function renderSurvey(ctx) {
    $("#surveyNiche").textContent = ctx.brand + " · " + ctx.city;
    $("#surveyCount").textContent = "0 / 1";
    setMeta("отправляю запрос…");
    var note = $("#surveyNote");
    if (note) note.textContent = "Отправляю один запрос в " + GEOEngine.MODEL_LABEL + ": она составит пять вопросов и ответит в пяти режимах. Это займёт 10–20 секунд.";
    $("#surveyRows").innerHTML = GEOEngine.MODES.map(function (m) {
      return '<div class="survey-row" data-mode="' + m.id + '"><span class="m">' + esc(m.label) + '</span>' +
        '<span class="st"><span class="sp"></span><span class="txt">ждёт ответа</span></span></div>';
    }).join("");
    survey.hidden = false;
    result.classList.remove("on");
    notfound.hidden = true;
  }

  function markSurveyDone() {
    $$(".survey-row", $("#surveyRows")).forEach(function (row) {
      row.classList.add("done");
      var t = $(".txt", row);
      if (t) t.textContent = "готово";
    });
    $("#surveyCount").textContent = "1 / 1";
    setMeta("ответ получен");
  }

  function renderLive(data) {
    var st = GEOEngine.statOf(data);
    var pct = st.total ? Math.round(st.brand / st.total * 100) : 0;
    lastLive = data;

    $("#resScore").innerHTML = st.brand + '<span> / ' + st.total + '</span>';
    $("#resCopy").innerHTML = "<b>" + esc(data.brand) + "</b> модель назвала в " + st.brand + " " +
      plural(st.brand, "ответе", "ответах", "ответах") + " из " + st.total + ". " +
      "Конкурентов — в " + st.comp + ", никого конкретно — в " + st.none + ".";

    var tag = $("#resTag");
    tag.classList.remove("ok", "mid");
    if (pct === 0) { tag.textContent = "вас не называют"; }
    else if (pct < 20) { tag.textContent = "низкая видимость"; }
    else if (pct < 50) { tag.textContent = "заметно, но нестабильно"; tag.classList.add("mid"); }
    else { tag.textContent = "высокая видимость"; tag.classList.add("ok"); }
    tag.style.background = pct >= 50 ? "var(--ok-bg)" : pct >= 20 ? "var(--warn-bg)" : "var(--bad-bg)";
    tag.style.color = pct >= 50 ? "var(--ok)" : pct >= 20 ? "var(--warn)" : "var(--bad)";

    $("#resNote").innerHTML = (data.cached ? "Этот замер уже был за сегодня — показываю сохранённый результат. " : "") +
      "Живой ответ модели " + esc(data.model) + ", " + esc(formatDateTime(data.createdAt)) +
      ". Одна модель в пяти режимах — не пять сервисов. Бесплатный доступ, ответ может быть неполным; названия проверяйте сами.";

    var modes = GEOEngine.MODES;
    var head = '<tr><th scope="col">Запрос</th>';
    modes.forEach(function (m) { head += '<th scope="col">' + esc(m.label) + "</th>"; });
    head += '<th scope="col">Итого</th></tr>';
    $("#matrixHead").innerHTML = head;

    var body = "";
    data.queries.forEach(function (q, qi) {
      body += '<tr><th scope="row"><span class="qi">' + String(qi + 1).padStart(2, "0") + "</span>" + esc(q.text) + "</th>";
      var hits = 0;
      var byMode = {};
      q.answers.forEach(function (a) { byMode[a.mode] = a; });
      modes.forEach(function (m) {
        var a = byMode[m.id];
        if (!a) { body += '<td class="v-none"><span class="sym">—</span>нет</td>'; return; }
        if (a.verdict === "brand") hits++;
        var title = a.mentioned && a.mentioned.length ? a.mentioned.join(", ") : "никого конкретно не назвали";
        body += '<td class="v-' + a.verdict + '" title="' + esc(m.label + ": " + title) + '"><span class="sym">' +
          VERDICT_SYM[a.verdict] + "</span>" + (a.verdict === "brand" ? "назвали" : a.verdict === "competitor" ? "конкурент" : "нет") + "</td>";
      });
      body += '<td class="v-none" style="background:#F4F6F9;color:#33404D">' + hits + " / " + q.answers.length + "</td></tr>";
    });
    $("#matrixBody").innerHTML = body;

    var foot = "<tr><td>Итого по режиму</td>";
    modes.forEach(function (m) {
      var pm = st.perMode[m.id] || { brand: 0, total: 0 };
      var p = pm.total ? Math.round(pm.brand / pm.total * 100) : 0;
      foot += '<td class="v-' + (p >= 50 ? "brand" : p > 0 ? "competitor" : "none") + '">' + p + '%<span style="font-weight:400;opacity:.75;margin-left:4px">(' + pm.brand + "/" + pm.total + ")</span></td>";
    });
    foot += '<td style="background:#F4F6F9;color:#33404D">' + pct + "%</td></tr>";
    $("#matrixFoot").innerHTML = foot;

    var mc = "";
    data.queries.forEach(function (q, qi) {
      mc += '<div class="mcard"><div class="mcard-h"><span class="chip-n">' + String(qi + 1).padStart(2, "0") + "</span>" + esc(q.text) + "</div>";
      q.answers.forEach(function (a) {
        mc += '<div class="mcard-r"><span class="mm">' + esc(a.modeLabel) + '</span>' +
          '<span class="mv v-' + a.verdict + '">' + VERDICT_SYM[a.verdict] + " " + VERDICT_LABEL[a.verdict] + "</span></div>";
      });
      mc += "</div>";
    });
    $("#mcards").innerHTML = mc;

    /* живой график по режимам: доля ответов, где назвали вас */
    var cw = $("#liveChart");
    if (cw) {
      var bars = "";
      modes.forEach(function (m) {
        var pm = st.perMode[m.id] || { brand: 0, total: 0 };
        var p = pm.total ? Math.round(pm.brand / pm.total * 100) : 0;
        bars += '<div class="lc-row"><span class="lc-name">' + esc(m.label) + '</span>' +
          '<span class="lc-track"><i style="width:' + p + '%"></i></span>' +
          '<span class="lc-val">' + p + '%<em>' + pm.brand + "/" + pm.total + '</em></span></div>';
      });
      $("#lcBars").innerHTML = bars;
      $("#lcTotal").textContent = "всего ответов: " + st.total + " · вас назвали в " + st.brand;
      cw.hidden = false;
    }

    var answers = "";
    data.queries.forEach(function (q, qi) {
      q.answers.forEach(function (a) {
        var brands = a.mentioned && a.mentioned.length ? a.mentioned.join(" · ") : "—";
        answers += '<article class="acard">' +
          '<div class="acard-top"><span class="acard-model">' + esc(a.modeLabel) + '</span><span class="acard-verdict v-' + a.verdict + '">' + VERDICT_LABEL[a.verdict] + "</span></div>" +
          '<div class="acard-q">запрос ' + String(qi + 1).padStart(2, "0") + " · " + esc(q.text) + "</div>" +
          '<div class="acard-quote">' + highlightBrand(a.text, data) + "</div>" +
          '<div class="acard-foot"><span>названы: ' + esc(brands) + '</span><span class="src">' + esc(data.model) + "</span></div>" +
          "</article>";
      });
    });
    $("#answers").innerHTML = answers;
    setAnswersOpen(false);

    suiteReport(data, st, pct);
    result.classList.add("on");
    if (!REDUCED) {
      setTimeout(function () {
        try { result.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
      }, 120);
    }
  }

  function suiteReport(data, st, pct) {
    var c = GEOEngine.competitorsOf(data);
    $("#resNote").innerHTML += c.length ? " <b>Чаще всего называют:</b> " + c.slice(0, 4).map(function (x) {
      return esc(x.name) + " (" + x.n + ")";
    }).join(", ") + "." : "";
  }

  function highlightBrand(text, data) {
    var escaped = esc(text);
    var keys = ((data && data.keys) || []).slice().sort(function (a, b) { return b.length - a.length; });
    /* сначала точные совпадения */
    keys.forEach(function (n) {
      var safe = String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (safe.length < 3) return;
      try { escaped = escaped.replace(new RegExp(safe, "gi"), function (m) { return '<span class="b">' + m + "</span>"; }); } catch (e) {}
    });
    /* затем близкие написания — вручную по словам в кавычках */
    var parts = escaped.split(/(<span class="b">.*?<\/span>)/g);
    var out = parts.map(function (chunk) {
      if (chunk.indexOf('<span class="b">') === 0) return chunk;
      return chunk.replace(/[«"„]([^»"“<]{2,60})[»"“]|([А-ЯЁA-Z][А-Яа-яЁёA-Za-z0-9\-]+(?:\s+[А-ЯЁA-Z][А-Яа-яЁёA-Za-z0-9\-]+){0,3})/g, function (m, q, bare) {
        var cand = (q || bare || "").trim();
        if (!cand) return m;
        if (window.GEOEngine && window.GEOEngine.looksLikeBrand(cand, keys)) return '<span class="b">' + m + "</span>";
        return m;
      });
    }).join("");
    return out;
  }

  function setAnswersOpen(open) {
    var btn = $("#ansToggle"), body = $("#answersBody"), hint = $("#ansHint");
    if (!btn || !body) return;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    body.hidden = !open;
    if (hint) hint.textContent = open ? "скрыть ответы" : "показать ответы";
  }

  var ansToggle = $("#ansToggle");
  if (ansToggle) ansToggle.addEventListener("click", function () {
    setAnswersOpen(ansToggle.getAttribute("aria-expanded") !== "true");
  });

  function formatDate(iso) {
    if (!iso) return "";
    var p = String(iso).slice(0, 10).split("-");
    if (p.length !== 3) return iso;
    return p[2] + "." + p[1] + "." + p[0];
  }

  function formatDateTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return formatDate(iso);
    var p2 = function (n) { return String(n).padStart(2, "0"); };
    return p2(d.getDate()) + "." + p2(d.getMonth() + 1) + "." + d.getFullYear() + ", " + p2(d.getHours()) + ":" + p2(d.getMinutes());
  }

  function showError(msg) {
    result.classList.remove("on");
    survey.hidden = true;
    notfound.hidden = false;
    setMeta("ошибка запроса");
    var t = $("#nfText");
    if (t) t.innerHTML = msg ||
      "Модель не ответила. Попробуйте ещё раз через минуту — бесплатный доступ ограничен по частоте.";
    notfound.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "center" });
  }

  function startLive(ctx, force) {
    if (running) return;
    var btn = $("#demoBtn");
    running = true;
    btn.disabled = true;
    var original = btn.innerHTML;
    btn.innerHTML = "Спрашиваю…";
    renderSurvey(ctx);
    if (window.GEOStats) window.GEOStats.hit("demo_start");
    survey.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "center" });

    GEOEngine.run(ctx, {
      force: force,
      onStatus: function (t) {
        var note = $("#surveyNote");
        if (note) note.textContent = t;
      },
      onRetry: function (sec) {
        $("#surveyCount").textContent = "ждём " + sec + " с";
        setMeta("лимит частоты, повтор через " + sec + " с");
      }
    }).then(function (data) {
      markSurveyDone();
      renderLive(data);
      setMeta("готово · " + new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }));
      if (window.GEOStats) window.GEOStats.hit("demo_ok");
    }).catch(function (err) {
      console.error(err);
      var msg = "Модель не ответила";
      if (err && (err.status === 402 || err.status === 429)) {
        msg = "Бесплатный API ограничивает частоту: один запрос примерно в минуту. Подождите и нажмите «Попробовать снова». Расширенный замер без этих ограничений — по заявке.";
      } else if (err && err.status === 504) {
        msg = "Модель не успела ответить за 45 секунд. Это не ваша ошибка — попробуйте ещё раз.";
      } else if (err && err.status === 422) {
        msg = "Модель дважды оборвала ответ на середине. Это не ваша ошибка — нажмите «Попробовать снова», обычно со второго раза проходит.";
      } else if (err && err.status >= 500) {
        msg = "Модель сейчас перегружена. Попробуйте через минуту.";
      } else if (err && /неполн|разобрал|JSON/.test(err.message || "")) {
        msg = "Модель вернула ответ в неожиданном виде. Попробуйте ещё раз — формулировка запроса та же, а ответ будет другой.";
      }
      showError(msg);
    }).then(function () {
      running = false;
      btn.disabled = false;
      btn.innerHTML = original;
    });
  }

  if (demoForm) {
    demoForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var ctx = liveCtx();
      if (!ctx.brand) { $("#fBrand").focus(); toast("Назовите компанию — иначе непонятно, кого искать в ответах"); return; }
      if (!ctx.niche) { $("#fNiche").focus(); toast("Впишите нишу — например, «булочная-кофейня»"); return; }
      if (!ctx.city) { $("#fCity").focus(); toast("Впишите город или район"); return; }
      startLive(ctx, false);
    });
  }

  var nfRetry = $("#nfRetry");
  if (nfRetry) nfRetry.addEventListener("click", function () {
    var ctx = liveCtx();
    if (!ctx.brand || !ctx.niche || !ctx.city) { demoForm.requestSubmit(); return; }
    startLive(ctx, true);
  });

  document.addEventListener("click", function (e) {
    var chip = e.target.closest(".chip[data-niche]");
    if (!chip) return;
    if ($("#fBrand")) $("#fBrand").value = chip.getAttribute("data-brand") || "";
    if ($("#fSyn")) $("#fSyn").value = chip.getAttribute("data-syn") || "";
    if ($("#fNiche")) $("#fNiche").value = chip.getAttribute("data-niche") || "";
    if ($("#fCity")) $("#fCity").value = chip.getAttribute("data-city") || "";
    $$("#demoChips .chip").forEach(function (x) {
      x.setAttribute("aria-pressed", x === chip ? "true" : "false");
    });
    startLive(liveCtx(), false);
  });

  var openReportBtn = $("#openReport");
  if (openReportBtn) openReportBtn.addEventListener("click", function () {
    if (!lastLive) return;
    try {
      sessionStorage.setItem("geo-audit:last-live", JSON.stringify(lastLive));
      location.href = "report.html?live=1";
    } catch (e) {
      toast("Не удалось передать замер в отчёт — попробуйте в другом браузере");
    }
  });

  /* ---------- FAQ ---------- */
  /* Основной текст вопросов лежит прямо в HTML: его должны видеть поисковые
     роботы и модели, которые не выполняют JS. Скрипт только дополняет его —
     подсвечивает «Да.» / «Нет.» и подстраховывает разметку, если её нет. */
  function renderFaq() {
    var host = $("#faqList");
    if (!host || !DATA.faq) return;

    /* если статики нет (старый кэш) — отрисуем целиком */
    if (!host.querySelector("details")) {
      host.innerHTML = DATA.faq.faq.map(function (item, i) {
        var a = esc(item.a)
          .replace(/(^|[.!?]\s+)(Нет|нет)(?=[\s.,!—])/g, '$1<span class="faq-no">$2</span>')
          .replace(/(^|[.!?\u2014]\s+)(Да|да)\.(?=\s)/g, '$1<span style="color:var(--ok);font-weight:600">$2.</span>');
        return '<details' + (i === 0 ? " open" : "") + '><summary>' + esc(item.q) + '</summary><div class="faq-a"><p>' + a + "</p></div></details>";
      }).join("");
    }

    /* подсветка «Да.» / «Нет.» в готовом HTML — без перерисовки структуры */
    Array.prototype.forEach.call(host.querySelectorAll(".faq-a p"), function (p) {
      if (p.dataset.painted) return;
      p.dataset.painted = "1";
      p.innerHTML = p.innerHTML
        .replace(/(^|[.!?]\s+)(Нет|нет)(?=[\s.,!—])/g, '$1<span class="faq-no">$2</span>')
        .replace(/(^|[.!?\u2014]\s+)(Да|да)\.(?=\s)/g, '$1<span style="color:var(--ok);font-weight:600">$2.</span>');
    });

    /* разметка: если её нет, добавим */
    if (!document.querySelector('script[data-faqld]') && !document.querySelector('head script[type="application/ld+json"]')) {
      var ld = document.createElement("script");
      ld.type = "application/ld+json";
      ld.setAttribute("data-faqld", "1");
      ld.textContent = JSON.stringify({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": DATA.faq.faq.map(function (x) {
          return { "@type": "Question", "name": x.q, "acceptedAnswer": { "@type": "Answer", "text": x.a } };
        })
      });
      document.head.appendChild(ld);
    }
  }

  /* ---------- Заявка ---------- */
  function leadText(v) {
    var lines = [
      "Заявка на GEO-аудит",
      "Компания: " + v.company,
      "Ниша: " + v.niche,
      "Город / район: " + v.city
    ];
    if (v.comment) lines.push("Комментарий: " + v.comment);
    lines.push("", "Отправлено с dimastar07.github.io/geo-audit");
    return lines.join("\n");
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) { return false; }
  }

  var leadForm = $("#leadForm");
  if (leadForm) {
    leadForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var status = $("#formStatus");
      var btn = $("#leadBtn");
      status.className = "form-status";

      var v = {
        company: $("#lCompany").value.trim(),
        niche: $("#lNiche").value.trim(),
        city: $("#lCity").value.trim(),
        service: $("#lService") ? $("#lService").value : "",
        tg: $("#lTg") ? $("#lTg").value.trim() : "",
        comment: $("#lComment").value.trim(),
        consent: !!($("#lConsent") && $("#lConsent").checked),
        ads: !!($("#lAds") && $("#lAds").checked),
        page: location.href
      };

      if (!v.company) { $("#lCompany").focus(); status.className = "form-status on warn"; status.textContent = "Нужно название компании — иначе непонятно, кого проверять."; return; }
      if (!v.niche) { $("#lNiche").focus(); status.className = "form-status on warn"; status.textContent = "Впишите нишу: стоматология, автосервис, барбершоп…"; return; }
      if (!v.city) { $("#lCity").focus(); status.className = "form-status on warn"; status.textContent = "Впишите город или район."; return; }
      if (!v.consent) {
        if ($("#lConsent")) $("#lConsent").focus();
        status.className = "form-status on warn";
        status.textContent = "Поставьте галочку согласия на обработку персональных данных.";
        return;
      }

      var orig = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = "Отправляю…";
      status.className = "form-status";
      status.textContent = "Отправляю заявку…";

      fetch(LEAD_API, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(v)
      }).then(function (r) {
        return r.json().catch(function () { return { ok: false }; });
      }).then(function (res) {
        if (res && res.ok) {
          status.className = "form-status on ok";
          status.innerHTML = "Заявка отправлена. Отвечу вам в Telegram в течение дня — обычно быстрее. Если хотите ускорить, напишите боту: <a href=\"https://t.me/" + TG + "\" target=\"_blank\" rel=\"noopener\">@" + TG + "</a>";
          leadForm.reset();
          toast("Заявка отправлена");
          if (window.GEOStats) window.GEOStats.hit("lead_sent");
        } else {
          throw new Error((res && res.error) || "не прошло");
        }
      }).catch(function (err) {
        status.className = "form-status on warn";
        status.innerHTML = "Не удалось отправить автоматически (" + esc(err.message || "сеть") + "). Напишите напрямую в <a href=\"https://t.me/" + TG + "\" target=\"_blank\" rel=\"noopener\">@" + TG + "</a> — ответ придёт так же быстро.";
      }).then(function () {
        btn.disabled = false;
        btn.innerHTML = orig;
      });
    });
  }

  /* ---------- Scroll spy ---------- */
  function initSpy() {
    var links = $$(".nav a").filter(function (a) { return (a.getAttribute("href") || "").charAt(0) === "#"; });
    if (!links.length) return;
    var items = links.map(function (a) {
      return { a: a, el: document.getElementById(a.getAttribute("href").slice(1)) };
    }).filter(function (x) { return x.el; });
    if (!items.length) return;

    var last = null;
    function update() {
      var line = window.innerHeight * 0.35;
      var best = items[0];
      items.forEach(function (x) {
        if (x.el.getBoundingClientRect().top <= line) best = x;
      });
      /* у самого низа — последний пункт */
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        best = items[items.length - 1];
      }
      if (best === last) return;
      last = best;
      items.forEach(function (x) {
        if (x === best) x.a.setAttribute("aria-current", "page");
        else x.a.removeAttribute("aria-current");
      });
    }
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    update();
  }

  /* ---------- Живые детали: свет за мышью и счётчики ---------- */
  function initHeroMotion() {
    var hero = $(".hero");
    if (!hero || REDUCED) return;

    var spot = $(".hero-spot", hero);
    var scan = $(".scan", hero);
    var raf = 0;
    var tx = 0, ty = 0;

    function paint() {
      raf = 0;
      if (spot) {
        spot.style.setProperty("--mx", tx * 100 + "%");
        spot.style.setProperty("--my", ty * 100 + "%");
        spot.style.opacity = "1";
      }
      if (scan) {
        /* наклон не больше 4 градусов — иначе выглядит как игрушка */
        var rx = (0.5 - ty) * 7;
        var ry = (tx - 0.5) * 9;
        scan.style.transform = "perspective(1000px) rotateX(" + rx.toFixed(2) + "deg) rotateY(" + ry.toFixed(2) + "deg)";
      }
    }

    hero.addEventListener("pointermove", function (e) {
      var b = hero.getBoundingClientRect();
      tx = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
      ty = Math.min(1, Math.max(0, (e.clientY - b.top) / b.height));
      if (!raf) raf = requestAnimationFrame(paint);
    }, { passive: true });

    hero.addEventListener("pointerleave", function () {
      if (spot) spot.style.opacity = "0";
      if (scan) scan.style.transform = "";
    });

    /* такой же свет внутри карточек и тарифов */
    var glow = $$(".card, .pkg, .fix");
    glow.forEach(function (el) {
      el.addEventListener("pointermove", function (e) {
        var b = el.getBoundingClientRect();
        el.style.setProperty("--mx", ((e.clientX - b.left) / b.width) * 100 + "%");
        el.style.setProperty("--my", ((e.clientY - b.top) / b.height) * 100 + "%");
      }, { passive: true });
    });
  }

  function animNums(host, selector) {
    if (!host || REDUCED || !("IntersectionObserver" in window)) return;
    var targets = $$(selector, host).map(function (el) {
      var raw = el.textContent.trim();
      var m = raw.match(/^(\d+)(.*)$/);
      if (!m) return null;
      /* «0 / 19» — это дробь, её не считаем */
      if (m[2].indexOf("/") > -1) return null;
      return { el: el, to: parseInt(m[1], 10), tail: m[2] };
    }).filter(Boolean);
    if (!targets.length) return;

    var io = new IntersectionObserver(function (en) {
      if (!en[0].isIntersecting) return;
      io.disconnect();
      targets.forEach(function (t) {
        t.el.textContent = "0" + t.tail;
        var t0 = performance.now();
        var dur = 900;
        (function step(now) {
          var p = Math.min(1, (now - t0) / dur);
          var eased = 1 - Math.pow(1 - p, 3);
          t.el.textContent = Math.round(t.to * eased) + t.tail;
          if (p < 1) requestAnimationFrame(step);
        })(t0);
      });
    }, { threshold: .4 });
    io.observe(host);
  }

  function initCounters() {
    animNums($(".hero-stats"), ".hero-stat b");
    animNums($(".case-kpi"), "div b");
  }

  function initScanRotator() {
    var host = $(".scan-body");
    if (!host || REDUCED) return;

    var q = $("#scanQ"), n1 = $("#scanN1"), n2 = $("#scanN2"), n3 = $("#scanN3"), you = $("#scanYou");
    if (!q || !n1 || !n2) return;

    var slides = [
      { q: "посоветуй пекарню у метро — хочу свежий хлеб", n: ["Сеть №1", "Сеть №2", "Сеть №3"], you: "ответов с упоминанием вас" },
      { q: "к какому стоматологу пойти в Химках, чтобы не переплатить", n: ["Клиника А", "Клиника Б", "Клиника В"], you: "ответов с упоминанием вас" },
      { q: "где подстричься рядом с Чистыми прудами", n: ["Барбершоп А", "Барбершоп Б", "Барбершоп В"], you: "ответов с упоминанием вас" },
      { q: "посоветуй автосервис в Люблино, нужен недорогой", n: ["Сервис А", "Сервис Б", "Сервис В"], you: "ответов с упоминанием вас" }
    ];

    var i = 1;
    var timer = null;

    function show() {
      var s = slides[i];
      host.classList.add("swap");
      setTimeout(function () {
        q.textContent = s.q;
        n1.textContent = s.n[0];
        n2.textContent = s.n[1];
        n3.textContent = s.n[2];
        if (you) you.textContent = s.you;
        host.classList.remove("swap");
        /* полоски перезапускают анимацию */
        $$(".scan-bar i", host).forEach(function (bar) {
          bar.style.animation = "none";
          void bar.offsetWidth;
          bar.style.animation = "";
        });
      }, 450);
      i = (i + 1) % slides.length;
    }

    function start() {
      if (timer) return;
      timer = setInterval(show, 4600);
    }
    function stop() {
      clearInterval(timer);
      timer = null;
    }

    /* не гоняем анимацию, когда вкладка не видна */
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stop();
      else start();
    });

    var scan = $(".scan");
    if (scan) {
      scan.addEventListener("pointerenter", stop);
      scan.addEventListener("pointerleave", start);
    }
    start();
  }

  /* ---------- Шапка при скролле + появление секций ---------- */
  function initChrome() {
    var hdr = $("#hdr");
    if (hdr) {
      var onScroll = function () {
        if (window.scrollY > 8) hdr.classList.add("is-scrolled");
        else hdr.classList.remove("is-scrolled");
        var h = document.documentElement.scrollHeight - window.innerHeight;
        var p = h > 0 ? Math.min(100, (window.scrollY / h) * 100) : 0;
        hdr.style.setProperty("--read", p.toFixed(2) + "%");
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      onScroll();
    }
    var items = $$(".reveal");
    if (!items.length) return;
    if (REDUCED || !("IntersectionObserver" in window)) {
      items.forEach(function (el) { el.classList.add("in"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: .08 });
    items.forEach(function (el) { io.observe(el); });
    /* страховка: если observer почему-то не сработал, контент всё равно виден */
    setTimeout(function () {
      items.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < window.innerHeight * 1.2) el.classList.add("in");
      });
    }, 1800);
  }

  /* ---------- Таймкоды на полосе прогресса ---------- */
  function initTimeline() {
    var host = $("#timeline");
    if (!host) return;

    /* разделы сайта и подписи на метках */
    var marks = [
      { id: "services", label: "Услуги" },
      { id: "demo", label: "Живой замер" },
      { id: "why", label: "Почему не называют" },
      { id: "method", label: "Методика" },
      { id: "case", label: "Пример" },
      { id: "money", label: "Сколько это стоит" },
      { id: "fixes", label: "Что делать" },
      { id: "before-after", label: "До и после" },
      { id: "articles", label: "Статьи" },
      { id: "contact", label: "Контакты" },
      { id: "faq", label: "Вопросы" }
    ].map(function (m) {
      m.el = document.getElementById(m.id);
      return m;
    }).filter(function (m) { return m.el; });

    if (!marks.length) return;

    var btns = marks.map(function (m) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "tl-mark";
      b.setAttribute("data-label", m.label);
      b.setAttribute("aria-label", "Перейти к разделу: " + m.label);
      b.setAttribute("title", m.label);
      b.addEventListener("click", function () {
        var y = m.el.getBoundingClientRect().top + window.scrollY - 66;
        window.scrollTo({ top: Math.max(0, y), behavior: REDUCED ? "auto" : "smooth" });
      });
      host.appendChild(b);
      return b;
    });

    /* позиции меток: доля высоты документа */
    var total = 0;
    function layout() {
      total = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      marks.forEach(function (m, i) {
        var y = m.el.getBoundingClientRect().top + window.scrollY - 66;
        var p = Math.min(100, Math.max(0, (y / total) * 100));
        /* кнопка 22px: у самого края она вылезала за экран и добавляла
           горизонтальную прокрутку. Крайние метки прижимаем к краю. */
        if (p < 2) { btns[i].style.left = "0"; btns[i].style.right = "auto"; btns[i].style.transform = "translate(0,-50%)"; }
        else if (p > 98) { btns[i].style.left = "auto"; btns[i].style.right = "0"; btns[i].style.transform = "translate(0,-50%)"; }
        else { btns[i].style.left = p + "%"; btns[i].style.right = "auto"; btns[i].style.transform = "translate(-50%,-50%)"; }
        if (p < 5) btns[i].setAttribute("data-edge", "l");
        else if (p > 95) btns[i].setAttribute("data-edge", "r");
        else btns[i].removeAttribute("data-edge");
      });
    }
    layout();
    window.addEventListener("resize", layout);
    window.addEventListener("load", layout);

    /* подсветка текущего раздела */
    var last = -1;
    function spy() {
      var line = window.innerHeight * 0.35;
      var cur = 0;
      marks.forEach(function (m, i) {
        if (m.el.getBoundingClientRect().top <= line) cur = i;
      });
      if (cur !== last) {
        last = cur;
        btns.forEach(function (b, i) {
          if (i === cur) b.classList.add("is-on"); else b.classList.remove("is-on");
        });
      }
    }
    window.addEventListener("scroll", spy, { passive: true });
    spy();
    /* после подгрузки контента (FAQ из JSON) высота меняется */
    setTimeout(layout, 1200);
    setTimeout(spy, 1300);
  }

  /* ---------- Мобильное меню ---------- */
  function initNav() {
    var btn = $("#navBtn");
    var nav = $("#nav");
    if (!btn || !nav) return;

    function close() {
      nav.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
    }

    btn.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });

    nav.addEventListener("click", function (e) {
      if (e.target.closest("a")) close();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") close();
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 940) close();
    });
  }

  /* ---------- init ---------- */
  function init() {
    initHeroMotion();
    initCounters();
    initScanRotator();
    initNav();
    initTimeline();
    initChrome();
    initSpy();
    getJSON("data/faq.json").then(function (faq) {
      DATA.faq = faq;
      renderFaq();
    }).catch(function (err) {
      console.error(err);
      var host = $("#faqList");
      if (host) host.innerHTML = '<p style="color:var(--bad)">Вопросы не загрузились: файл data/faq.json не открылся. Напишите в Telegram — пришлю ответы вручную.</p>';
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
