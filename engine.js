/* GEO-аудит — движок живого замера.
   Реальный запрос к языковой модели из браузера, без бэкенда.
   Модель: GPT-6 Luna (открытый API pollinations.ai, без ключа).
   Пять режимов ответа — это одна модель в пяти ролях, а не пять сервисов.
*/
(function (global) {
  "use strict";

  var ENDPOINT = "https://text.pollinations.ai/openai";
  var MODEL_LABEL = "GPT-6 Luna";
  var REFERRER = (location.hostname || "geo-audit.local").replace(/[^a-z0-9.-]/gi, "");
  var CACHE_PREFIX = "geo-audit:live:v1:";

  var MODES = [
    { id: "list", label: "Список" },
    { id: "criteria", label: "Критерии" },
    { id: "skeptic", label: "Скептик" },
    { id: "local", label: "Локальный" },
    { id: "brief", label: "Кратко" }
  ];

  var GEN_PREFIX = /^(клиника|стоматология|барбершоп|автосервис|ветклиника|ветцентр|техцентр|клининг|кофейня|булочная|пекарня|ресторан|кафе|салон|красота|магазин|фирма|компания|центр|студия|агентство|сервис)\s+/i;

  function norm(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[«»"'`’]/g, " ")
      .replace(/[^a-zа-я0-9]+/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* Транслитерация: чтобы «Folc» и «Фольчика» можно было сравнивать */
  var TRANSLIT = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z", и: "i", й: "i",
    к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u",
    ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e",
    ю: "yu", я: "ya"
  };

  function translit(s) {
    var t = String(s || "").toLowerCase().replace(/ё/g, "е");
    var out = "";
    for (var i = 0; i < t.length; i++) {
      var ch = t.charAt(i);
      out += Object.prototype.hasOwnProperty.call(TRANSLIT, ch) ? TRANSLIT[ch] : ch;
    }
    return out.replace(/[^a-z0-9]+/g, "");
  }

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var prev = new Array(b.length + 1);
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      var cur = [i];
      for (var k = 1; k <= b.length; k++) {
        cur[k] = Math.min(
          prev[k] + 1,
          cur[k - 1] + 1,
          prev[k - 1] + (a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1)
        );
      }
      prev = cur;
    }
    return prev[b.length];
  }

  function similarity(a, b) {
    var A = translit(a), B = translit(b);
    if (!A || !B) return 0;
    if (A === B) return 1;
    var d = levenshtein(A, B);
    return 1 - d / Math.max(A.length, B.length);
  }

  /* Похоже ли слово на бренд: опечатка, другое написание, латиница */
  var GENERIC = /^(клиника|стоматология|барбершоп|автосервис|ветклиника|ветцентр|техцентр|клининг|кофейня|булочная|пекарня|ресторан|кафе|салон|красота|магазин|фирма|компания|центр|студия|агентство|сервис|москва|петербург|казань|район|улица)$/;

  function looksLikeBrand(word, keys) {
    var w = String(word || "").trim();
    if (translit(w).length < 4) return null;
    var best = null, bestScore = 0;
    keys.forEach(function (k) {
      var parts = String(k).split(/\s+/).filter(function (p) {
        var np = norm(p).replace(/[^a-zа-я]/g, "");
        return translit(p).length >= 4 && !GENERIC.test(np);
      });
      /* целое название тоже сравниваем, но только если в нём есть редкое слово */
      var wholeRare = String(k).split(/\s+/).some(function (p) { return !GENERIC.test(norm(p).replace(/[^a-zа-я]/g, "")); });
      if (wholeRare) parts.push(k);
      parts.forEach(function (p) {
        var sc = similarity(w, p);
        /* для коротких слов требуем почти полного совпадения */
        var len = Math.min(translit(w).length, translit(p).length);
        var need = len <= 4 ? 0.9 : len <= 6 ? 0.82 : len <= 9 ? 0.72 : 0.7;
        if (sc >= need && sc > bestScore) { bestScore = sc; best = k; }
      });
    });
    return best;
  }

  /* Варианты названия: как ввели, без родового слова, синонимы, латиница */
  function brandKeys(brand, synonyms) {
    var raw = [brand].concat(String(synonyms || "").split(/[,;|\n]+/));
    var keys = [];
    raw.forEach(function (r) {
      var t = String(r || "").trim();
      if (!t) return;
      keys.push(t);
      var stripped = t.replace(GEN_PREFIX, "").trim();
      if (stripped && norm(stripped) !== norm(t)) keys.push(stripped);
      var noNum = t.replace(/\s*(№|#|no\.?)\s*\d+\s*$/i, "").trim();
      if (noNum && norm(noNum) !== norm(t)) keys.push(noNum);
    });
    var seen = {};
    return keys.filter(function (k) {
      var n = norm(k);
      if (n.length < 3) return false;
      if (seen[n]) return false;
      seen[n] = 1;
      return true;
    });
  }

  /* Названия в кавычках/с заглавной — грубый, но прозрачный разбор */
  function extractPlaces(text, keys) {
    var found = [];
    var brandNorm = keys.map(norm);
    var rx = /[«"„]([^»"“]{2,60})[»"“]|([А-ЯЁA-Z][А-Яа-яЁёA-Za-z0-9\-]+(?:\s+[А-ЯЁA-Z][А-Яа-яЁёA-Za-z0-9\-]+){0,3})/g;
    var m;
    while ((m = rx.exec(text)) !== null) {
      var cand = (m[1] || m[2] || "").trim();
      if (!cand) continue;
      var n = norm(cand);
      if (n.length < 3) continue;
      if (brandNorm.some(function (b) { return n.indexOf(b) >= 0 || b.indexOf(n) >= 0; })) continue;
      if (/^(если|или|для|при|что|это|также|тогда|лучше|можно|нужно|стоит|проверьте|ищите|выбирайте|обратите|сравните|учтите|рядом|около|центр|москва|казань|петербург|спб)$/.test(n)) continue;
      if (found.some(function (f) { return norm(f) === n; })) continue;
      found.push(cand);
    }
    return found.slice(0, 6);
  }

  function classify(text, keys) {
    var n = norm(text);
    var hit = null;
    for (var i = 0; i < keys.length; i++) {
      var k = norm(keys[i]);
      if (k.length >= 3 && n.indexOf(k) >= 0) { hit = keys[i]; break; }
    }
    if (hit) return hit;
    /* нечётко: ищем похожие названия в кавычках и с заглавной */
    var rx = /[«"„]([^»"“]{2,60})[»"“]|([А-ЯЁA-Z][А-Яа-яЁёA-Za-z0-9\-]+(?:\s+[А-ЯЁA-Z][А-Яа-яЁёA-Za-z0-9\-]+){0,3})/g;
    var m;
    while ((m = rx.exec(text)) !== null) {
      var cand = (m[1] || m[2] || "").trim();
      if (!cand) continue;
      var fuzzy = looksLikeBrand(cand, keys);
      if (fuzzy) return fuzzy;
    }
    return null;
  }

  /* ---------- HTTP с разбором лимита ---------- */
  function waitFrom(body) {
    var m = /retry after (\d+)/i.exec(body || "");
    if (m) return parseInt(m[1], 10) * 1000 + 700;
    return 20000;
  }

  function callModel(payload, onNote) {
    /* без таймаута зависший запрос держал кнопку «Спрашиваю…» бесконечно */
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 45000) : null;
    return fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) {
      return r.text().then(function (txt) {
        return { ok: r.ok, status: r.status, txt: txt };
      });
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (res.ok) {
        var j;
        try { j = JSON.parse(res.txt); } catch (e) { throw new Error("Модель вернула не JSON"); }
        var content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (!content) throw new Error("Пустой ответ модели");
        var data;
        try { data = JSON.parse(content); } catch (e) {
          var a = content.indexOf("{"), b = content.lastIndexOf("}");
          if (a >= 0 && b > a) {
            try { data = JSON.parse(content.slice(a, b + 1)); } catch (e2) {
              /* модель обрывает ответ — это повторяемая ошибка, а не фатальная */
              var broken = new Error("Ответ модели обрезан на середине");
              broken.status = 422;
              throw broken;
            }
          } else {
            var bad = new Error("Ответ модели не разобрался");
            bad.status = 422;
            throw bad;
          }
        }
        /* Какую модель реально прислали — берём из ответа, а не пишем от себя. */
        if (data && typeof data === "object") data._engine = j.model || "";
        return data;
      }
      var err = new Error("HTTP " + res.status);
      err.status = res.status;
      err.body = res.txt;
      err.retryMs = waitFrom(res.txt);
      throw err;
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      /* прерванный по таймауту запрос приходит как AbortError без статуса */
      if (err && err.name === "AbortError") {
        var t = new Error("Модель не ответила за 45 секунд");
        t.status = 504;
        throw t;
      }
      throw err;
    });
  }

  function buildPrompt(ctx) {
    var sys = "Ты — движок GEO-замера. Отвечай только валидным JSON, без markdown и пояснений.";
    var user = [
      "Ниша: " + ctx.niche + ". Локация: " + ctx.city + ".",
      "",
      "Задача: показать, что нейросеть отвечает человеку, который ищет такую услугу.",
      "1) Составь 5 типичных запросов, как их задают живые люди (разные интенты: выбор, отзывы, цена, срочно, рядом со мной).",
      "2) На каждый запрос дай 5 ответов в разных режимах ассистента:",
      "   list — сразу перечисляет конкретные заведения;",
      "   criteria — объясняет критерии выбора и приводит примеры;",
      "   skeptic — осторожен, предупреждает о наценках и устаревших данных;",
      "   local — опирается на карты, районы и отзывы;",
      "   brief — одно короткое предложение.",
      "",
      "Формат ответа:",
      '{"queries":[{"text":"запрос","intent":"выбор","answers":[{"mode":"list","text":"до 150 символов","mentioned":["Название заведения"]}]}]}',
      "",
      "Правила: ровно 5 queries, в каждом ровно 5 answers; mode по порядку list, criteria, skeptic, local, brief;",
      "mentioned — только конкретные названия заведений, которые реально есть в тексте;",
      "если не уверен в существовании заведения — честно скажи об этом, не выдумывай;",
      "по-русски, без воды."
    ].join("\n");
    return {
      model: "openai",
      referrer: REFERRER,
      temperature: 0.9,
      /* 1500 не хватало: модель начинала отвечать и обрывалась на середине JSON,
         из-за чего демо показывало вечную «Отправляю запрос в модель…».
         3000 тоже мало: на 5 запросов × 5 ответов ответ обрывался на 4,5 КБ
         и парсер падал с «Expected ',' or ']'».
         4500 берём с запасом, тексты в промпте сокращены до 150 символов. */
      max_tokens: 4500,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: sys },
        { role: "user", content: user }
      ]
    };
  }

  function validate(data) {
    if (!data || !Array.isArray(data.queries) || data.queries.length < 3) return false;
    return data.queries.every(function (q) {
      return q && typeof q.text === "string" && Array.isArray(q.answers) && q.answers.length >= 3;
    });
  }

  function normalizeData(data, ctx) {
    var keys = brandKeys(ctx.brand, ctx.synonyms);
    var queries = data.queries.slice(0, 5).map(function (q) {
      var answers = q.answers.slice(0, 5).map(function (a, ai) {
        var text = String(a.text || "").trim();
        var matched = classify(text, keys);
        /* названия бренда и его синонимы не должны попасть в «конкурентов» */
        var mentioned = Array.isArray(a.mentioned) ? a.mentioned.filter(function (x) {
          var nx = norm(x);
          if (!nx) return false;
          if (keys.some(function (k) { return nx.indexOf(norm(k)) >= 0; })) return false;
          return !looksLikeBrand(x, keys);
        }) : extractPlaces(text, keys);
        var verdict = matched ? "brand" : (mentioned.length ? "competitor" : "none");
        return {
          mode: (MODES[ai] || MODES[0]).id,
          modeLabel: (MODES[ai] || MODES[0]).label,
          text: text,
          mentioned: mentioned.slice(0, 5),
          verdict: verdict,
          matched: matched || null
        };
      });
      return {
        text: String(q.text || "").trim(),
        intent: String(q.intent || "").trim(),
        answers: answers
      };
    });
    return {
      live: true,
      model: (data && data._engine) || MODEL_LABEL,
      createdAt: new Date().toISOString(),
      brand: ctx.brand,
      synonyms: ctx.synonyms || "",
      niche: ctx.niche,
      city: ctx.city,
      keys: keys,
      queries: queries
    };
  }

  function statOf(data) {
    var total = 0, brand = 0, comp = 0, none = 0;
    var perMode = {};
    MODES.forEach(function (m) { perMode[m.id] = { label: m.label, brand: 0, total: 0 }; });
    data.queries.forEach(function (q) {
      q.answers.forEach(function (a) {
        total++;
        var pm = perMode[a.mode] || (perMode[a.mode] = { label: a.modeLabel, brand: 0, total: 0 });
        pm.total++;
        if (a.verdict === "brand") { brand++; pm.brand++; }
        else if (a.verdict === "competitor") comp++;
        else none++;
      });
    });
    return { total: total, brand: brand, comp: comp, none: none, perMode: perMode };
  }

  function competitorsOf(data) {
    var counts = {};
    data.queries.forEach(function (q) {
      q.answers.forEach(function (a) {
        a.mentioned.forEach(function (name) {
          var k = name.trim();
          if (!k) return;
          counts[k] = (counts[k] || 0) + 1;
        });
      });
    });
    return Object.keys(counts)
      .map(function (k) { return { name: k, n: counts[k] }; })
      .sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name, "ru"); })
      .slice(0, 8);
  }

  function cacheKey(ctx) {
    return CACHE_PREFIX + norm(ctx.brand) + "|" + norm(ctx.niche) + "|" + norm(ctx.city) + "|" + new Date().toISOString().slice(0, 10);
  }

  function readCache(ctx) {
    try {
      var raw = localStorage.getItem(cacheKey(ctx));
      if (!raw) return null;
      var d = JSON.parse(raw);
      if (!d || !d.queries || !d.queries.length) return null;
      d.cached = true;
      return d;
    } catch (e) { return null; }
  }

  function writeCache(ctx, data) {
    try { localStorage.setItem(cacheKey(ctx), JSON.stringify(data)); } catch (e) {}
  }

  /* ctx: {brand, synonyms, niche, city}
     opts: {onStatus(text), onRetry(sec, attempt), force} */
  function run(ctx, opts) {
    opts = opts || {};
    var status = opts.onStatus || function () {};
    var keys = brandKeys(ctx.brand, ctx.synonyms);
    if (!keys.length) return Promise.reject(new Error("Нужно название компании"));

    if (!opts.force) {
      var cached = readCache(ctx);
      if (cached) {
        status("Нашёл этот замер за сегодня — показываю без нового запроса.");
        return Promise.resolve(cached);
      }
    }

    var payload = buildPrompt(ctx);
    var attempt = 0;

    function once() {
      attempt++;
      status(attempt === 1 ? "Отправляю запрос в модель…" : "Повторяю запрос…");
      return callModel(payload, status).then(function (data) {
        if (!validate(data)) throw new Error("Модель вернула неполный набор ответов");
        var out = normalizeData(data, ctx);
        writeCache(ctx, out);
        return out;
      });
    }

    function attemptLoop() {
      return once().catch(function (err) {
        var isLimit = err.status === 402 || err.status === 429;
        var isServer = err.status >= 500;
        /* 422 — модель обрезала JSON. Это лечится повтором: ответ генерируется заново. */
        var isBroken = err.status === 422 || /обрез|неполн|не разобрал/i.test(err.message || "");
        /* Две попытки, а не три: посетитель демо не будет ждать полторы минуты.
           Пауза тоже ограничена — иначе суммарное ожидание уходит за минуту. */
        if ((isLimit || isServer || isBroken) && attempt < 2) {
          var ms = isLimit ? Math.min(err.retryMs || 12000, 12000) : isBroken ? 1200 : 3000;
          var sec = Math.max(1, Math.ceil(ms / 1000));
          if (opts.onRetry) opts.onRetry(sec, attempt);
          status(isBroken ? "Модель оборвала ответ — спрашиваю ещё раз." : "Бесплатный API ограничивает частоту: ждём " + sec + " с и повторяю.");
          return new Promise(function (res) { setTimeout(res, ms); }).then(attemptLoop);
        }
        throw err;
      });
    }

    return attemptLoop();
  }

  global.GEOEngine = {
    run: run,
    statOf: statOf,
    competitorsOf: competitorsOf,
    classify: classify,
    brandKeys: brandKeys,
    similarity: similarity,
    looksLikeBrand: looksLikeBrand,
    norm: norm,
    esc: esc,
    MODES: MODES,
    MODEL_LABEL: MODEL_LABEL
  };
})(window);
