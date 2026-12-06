/* Шапка, мобильное меню и полоса прочитанного — для всех страниц */
(function () {
  "use strict";
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* меню на телефоне */
  var btn = $("#navBtn");
  var nav = $("#nav");
  if (btn && nav) {
    var close = function () {
      nav.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
    };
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

  /* тень шапки + полоса прочитанного */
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

  /* плавное появление блоков */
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
  setTimeout(function () {
    items.forEach(function (el) {
      if (el.getBoundingClientRect().top < window.innerHeight * 1.2) el.classList.add("in");
    });
  }, 1800);
})();
