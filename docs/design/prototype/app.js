(() => {
  const D = window.PROTO;
  const store = {
    get(key, fallback) { try { return localStorage.getItem("proto." + key) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem("proto." + key, value); } catch { /* storage may be blocked */ } },
  };
  const query = new URLSearchParams(location.search);
  const prefersDark = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
  const state = {
    lang: query.get("lang") || store.get("lang", (navigator.language || "ko").startsWith("ko") ? "ko" : "en"),
    theme: query.get("theme") || store.get("theme", prefersDark ? "dark" : "light"),
    year: query.get("year") || store.get("year", "2026"),
    position: "practitioner", role: "solution-systems-architect", industry: "",
    interests: new Set(["agentic-ai", "cost-optimization"]),
    tab: query.get("tab") || "summary", playAt: null,
  };

  const t = () => window.TEXT[state.lang];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const label = (facet, id) => (D.labels[facet][id] || {})[state.lang] || String(id);
  const num = (n) => n.toLocaleString("en-US");
  const pad = (n) => String(n).padStart(2, "0");
  const clock = (sec) => {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h ? h + ":" + pad(m) : pad(m)) + ":" + pad(s);
  };
  const parts = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return { y, m, d, wd: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
  };
  const shortDate = (iso) => {
    const p = parts(iso), x = t();
    return state.lang === "ko" ? `${p.m}.${pad(p.d)} (${x.weekdays[p.wd]})` : `${x.weekdays[p.wd]} ${x.month(p.m)} ${p.d}`;
  };
  const todayIso = () => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`; };
  const levelTicks = (level) => {
    const on = Math.round(level / 100);
    return `<div class="lv" role="img" aria-label="${esc(t().fLevel)} ${level}">${[1, 2, 3, 4, 5].map((i) => `<i${i <= on ? ' class="on"' : ""}></i>`).join("")}<span>${level}</span></div>`;
  };
  const ICON = {
    moon: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M13.5 9.6A5.8 5.8 0 0 1 6.4 2.5a5.8 5.8 0 1 0 7.1 7.1Z"/></svg>',
    sun: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6 13 13M3 13l1.4-1.4M11.6 4.4 13 3"/></svg>',
    play: '<svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path d="M3 1.5v11l9-5.5-9-5.5Z"/></svg>',
  };

  function header(route) {
    const x = t();
    const nav = [[x.navSessions, route === "session"], [x.navAgenda, false], [x.navNews, false], [x.navChat, false]];
    const seg = (name, aria, options) => `<div class="seg" role="group" aria-label="${esc(aria)}">${options.map(([value, text, title]) =>
      `<button type="button" id="${name}-${value}" data-act="${name}" data-value="${value}" aria-pressed="${state[name] === value}"${title ? ` title="${title}"` : ""}>${text}</button>`).join("")}</div>`;
    const dark = state.theme === "dark";
    return `<header class="top"><div class="wrap top-in">
      <a class="brand" href="#/"><b>re:Invent</b><span>${esc(x.brandSub)}</span><span class="unofficial">${esc(x.unofficial)}</span></a>
      <nav class="nav" aria-label="${state.lang === "ko" ? "주 메뉴" : "Main"}">${nav.map(([text, current]) =>
        `<a href="${current ? "#/session" : "#/soon"}"${current ? ' aria-current="page"' : ""}>${esc(text)}</a>`).join("")}</nav>
      <div class="controls">
        ${seg("year", x.yearLabel, [["2026", "2026"], ["2025", "2025"]])}
        ${seg("lang", x.langLabel, [["ko", "KO", "한국어"], ["en", "EN", "English"]])}
        <button type="button" class="theme" id="theme-toggle" data-act="theme" aria-label="${esc(x.themeLabel)}: ${esc(dark ? x.toLight : x.toDark)}">${dark ? ICON.sun : ICON.moon}<span>${esc(dark ? x.toLight : x.toDark)}</span></button>
      </div></div></header>`;
  }

  function dday() {
    const x = t(), day = 86400000, start = Date.UTC(2026, 10, 30), end = Date.UTC(2026, 11, 4);
    const n = new Date(), today = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
    if (today < start) return x.dBefore(Math.round((start - today) / day));
    return today > end ? x.dAfter : x.dDuring(Math.round((today - start) / day) + 1);
  }

  function hero() {
    const x = t(), is26 = state.year === "2026", y = is26 ? D.y2026 : D.y2025;
    let columns, noteLine, eyebrow, quick;
    if (is26) {
      const week = y.days.filter((d) => d.date >= "2026-11-30"), max = Math.max(...week.map((d) => d.count));
      const sunday = y.days.find((d) => d.date === "2026-11-29");
      columns = week.map((d) => {
        const p = parts(d.date), kn = y.keynotes.filter((k) => k.date === d.date);
        return `<a class="day${d.date === todayIso() ? " today" : ""}" href="#/soon">
          <div class="day-head"><span class="day-num">${pad(p.d)}</span><span class="day-name">${x.weekdays[p.wd]} · ${x.month(p.m)}</span></div>
          <div class="day-count"><b>${num(d.count)}</b> ${esc(x.sessions)}</div>
          <div class="meter"><i style="width:${Math.round((d.count / max) * 100)}%"></i></div>
          <ul class="kn">${kn.length ? kn.map((k) => `<li><time>${k.start} – ${k.end}</time>${esc(k.title)}</li>`).join("") : `<li class="none">${esc(x.noKeynote)}</li>`}</ul></a>`;
      }).join("");
      noteLine = `${esc(x.weekNote(sunday.count))} <a href="#/soon">${esc(x.weekNoteLink)}</a>`;
      eyebrow = `LAS VEGAS · 2026.11.30 – 12.04 · <b>${esc(dday())}</b>`;
      const newCount = 111;
      quick = [label("interest", "agentic-ai"), label("interest", "cost-optimization"), x.qLevel, label("type", "workshop"), x.qNew(newCount)];
    } else {
      const top = y.types.slice(0, 5), max = top[0].count;
      columns = top.map((ty) => `<a class="day" href="#/soon">
        <div class="day-head"><span class="day-num">${num(ty.count)}</span><span class="day-name">${esc(label("type", ty.id))}</span></div>
        <div class="day-count">${esc(x.videos)}</div>
        <div class="meter"><i style="width:${Math.max(3, Math.round((ty.count / max) * 100))}%"></i></div></a>`).join("");
      noteLine = esc(x.weekNote2025);
      eyebrow = `LAS VEGAS · 2025.12.01 – 12.05 · ${esc(x.dAfter)}`;
      quick = y.topics.slice(0, 4).map((tp) => label("topic", tp.id)).concat(x.qLevel);
    }
    return `<section class="hero"><div class="wrap">
      <p class="eyebrow">${eyebrow}</p>
      <h1>${esc(is26 ? x.h1_2026 : x.h1_2025)}</h1>
      <p class="lead">${esc(is26 ? x.lead_2026(num(y.total)) : x.lead_2025(num(y.total), y.hours))}</p>
      <form class="search" role="search" data-act="search">
        <label class="sr" for="q">${esc(x.searchLabel)}</label>
        <input id="q" type="search" placeholder="${esc(x.searchPh)}" autocomplete="off">
        <button class="btn btn-primary" type="submit">${esc(x.searchBtn)}</button>
      </form>
      <ul class="quick" aria-label="${esc(x.quick)}">${quick.map((q) => `<li><a href="#/soon">${esc(q)}</a></li>`).join("")}</ul>
      <div class="week">${columns}</div>
      <p class="week-note">${noteLine}</p>
    </div></section>`;
  }

  const POSITION = {
    exec: { levels: [100, 200], types: ["breakout-session", "lightning-talk"] },
    manager: { levels: [200, 300], types: ["breakout-session", "chalk-talk"] },
    practitioner: { levels: [300, 400], types: ["workshop", "builders-session", "chalk-talk", "code-talk"] },
    beginner: { levels: [100, 200], types: ["workshop", "breakout-session"] },
  };

  function recommend() {
    const x = t(), pos = POSITION[state.position];
    const scored = D.y2026.sample.map((s) => {
      let score = 0;
      const why = [];
      if (pos && pos.levels.includes(s.level)) { score += 2; why.push([x.whyLevel, String(s.level)]); }
      if (pos && pos.types.includes(s.type)) { score += 1; why.push([x.whyType, label("type", s.type)]); }
      if (state.role && s.roles.includes(state.role)) { score += 3; why.push([x.whyRole, label("role", state.role)]); }
      if (state.industry && s.industries.includes(state.industry)) { score += 3; why.push([x.whyIndustry, label("industry", state.industry)]); }
      const hit = s.interests.filter((i) => state.interests.has(i));
      if (hit.length) { score += 2 * hit.length; why.push([x.whyInterest, hit.map((i) => label("interest", i)).join(", ")]); }
      return { s, score, why };
    }).filter((r) => r.score > 0);
    scored.sort((a, b) => b.score - a.score || (a.s.time.date + a.s.time.start).localeCompare(b.s.time.date + b.s.time.start));
    return scored;
  }

  function sessionRow(s, why) {
    const x = t();
    const when = s.time ? `<span class="mono">${shortDate(s.time.date)} ${s.time.start}</span> · ${esc(label("venue", s.time.venue))}` : "";
    const length = s.durationSec ? `<span class="mono">${clock(s.durationSec)}</span>` : "";
    const meta = [s.code ? esc(label("type", s.type)) : "", when, length, s.slots > 1 ? esc(x.slots(s.slots)) : ""].filter(Boolean).join(" · ");
    return `<article class="srow">
      <div><span class="code">${esc(s.code || label("type", s.type).toUpperCase())}</span>${s.level ? levelTicks(s.level) : ""}</div>
      <div><h3><a href="#/session">${esc(s.title)}</a>${s.newLaunch ? `<span class="new">${esc(x.newLaunch)}</span>` : ""}</h3>
        <p class="meta">${meta}</p>
        ${why && why.length ? `<ul class="why">${why.map(([k, v]) => `<li><b>${esc(k)}</b> ${esc(v)}</li>`).join("")}</ul>` : ""}</div>
    </article>`;
  }

  function pickList() {
    const x = t(), all = recommend();
    if (!all.length) return `<p class="meta" style="padding:18px 0">${esc(x.pickEmpty)}</p>`;
    return all.slice(0, 4).map((r) => sessionRow(r.s, r.why)).join("") +
      `<div class="foot-row"><span>${esc(x.pickCount(all.length))}</span><span style="display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn" href="#/soon">${esc(x.pickAll)}</a><a class="btn btn-primary" href="#/soon">${esc(x.makeAgenda)}</a></span></div>`;
  }

  function pickPanel() {
    const x = t(), y = D.y2026;
    const select = (field, text, options) => `<div class="field"><label for="f-${field}">${esc(text)}</label>
      <select id="f-${field}" data-field="${field}"><option value="">${esc(x.any)}</option>${options.map(([value, name]) =>
        `<option value="${value}"${state[field] === value ? " selected" : ""}>${esc(name)}</option>`).join("")}</select></div>`;
    return `<section class="section" aria-labelledby="pick-h">
      <div class="section-head"><h2 id="pick-h">${esc(x.pickTitle)}</h2><p>${esc(x.pickSub)}</p></div>
      <div class="panel pick">
        <div class="pick-form">
          ${select("position", x.position, [["exec", x.posExec], ["manager", x.posManager], ["practitioner", x.posPractitioner], ["beginner", x.posBeginner]])}
          ${select("role", x.role, y.roles.map((id) => [id, label("role", id)]))}
          ${select("industry", x.industry, y.industries.map((id) => [id, label("industry", id)]))}
          <div class="field"><span class="label" id="int-l">${esc(x.interests)}</span><div class="chips" role="group" aria-labelledby="int-l">${y.interests.map((id) =>
            `<button type="button" class="chip" id="int-${id}" data-act="interest" data-value="${id}" aria-pressed="${state.interests.has(id)}">${esc(label("interest", id))}</button>`).join("")}</div></div>
          <p class="hint">${esc(x.pickHint)}</p>
        </div>
        <div class="pick-list" id="pick-list" aria-live="polite">${pickList()}</div>
      </div></section>`;
  }

  function keynotePanel() {
    const x = t();
    return `<section class="section" aria-labelledby="kn-h">
      <div class="section-head"><h2 id="kn-h">${esc(x.keynotesTitle)}</h2><p>${esc(x.keynotesSub)}</p></div>
      <div class="panel" style="padding:6px 24px 8px">${D.y2025.keynotes.map((k) =>
        sessionRow({ code: "", title: k.title, type: "keynote", durationSec: k.durationSec, slots: 1 })).join("")}</div></section>`;
  }

  function topicsAndNews() {
    const x = t(), y = state.year === "2026" ? D.y2026 : D.y2025, max = y.topics[0].count;
    return `<div class="section cols">
      <section aria-labelledby="tp-h"><div class="section-head"><h2 id="tp-h">${esc(x.topicsTitle)}</h2><a class="more" href="#/soon">${esc(x.topicsAll(y.topics.length))}</a></div>
        <ol class="panel rank">${y.topics.slice(0, 8).map((tp) => `<li><a href="#/soon"><span class="rank-name">${esc(label("topic", tp.id))}</span><span class="rank-count">${num(tp.count)}</span>
          <span class="meter"><i style="width:${Math.max(2, Math.round((tp.count / max) * 100))}%"></i></span></a></li>`).join("")}</ol></section>
      <section aria-labelledby="nw-h"><div class="section-head"><h2 id="nw-h">${esc(x.newsTitle)}</h2><p>${esc(x.newsSub(y.newsTotal))}</p></div>
        <ul class="panel news">${y.news.map((n) => { const p = parts(n.date); return `<li><time datetime="${n.date}">${pad(p.m)}.${pad(p.d)}</time>
          <div><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><small>${esc(n.category[state.lang])}</small></div></li>`; }).join("")}
          <li><span></span><a class="more" href="#/soon">${esc(x.newsAll)}</a></li></ul></section></div>`;
  }

  const protoNote = () => `<p class="note"><b>${esc(t().note)}</b>${esc(t().noteBody)}</p>`;

  function home() {
    return hero() + `<main><div class="wrap">${protoNote()}${state.year === "2026" ? pickPanel() : keynotePanel()}${topicsAndNews()}</div></main>`;
  }

  function videoBox() {
    const x = t(), d = D.detail;
    if (state.playAt !== null) {
      return `<iframe title="${esc(d.title)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen
        src="https://www.youtube-nocookie.com/embed/${d.video.id}?autoplay=1&amp;start=${state.playAt}"></iframe>`;
    }
    return `<div class="poster" style="background-image:url(${d.thumb})"><button type="button" class="btn btn-primary play" data-act="play" data-value="0">${ICON.play}${esc(x.play)} <span class="mono">${clock(d.video.durationSec)}</span></button></div>`;
  }

  function tabArea() {
    const x = t(), c = window.DETAIL_TEXT[state.lang];
    const tab = (id, text) => `<button type="button" role="tab" id="tab-${id}" data-act="tab" data-value="${id}" aria-selected="${state.tab === id}" aria-controls="tabpanel" tabindex="${state.tab === id ? 0 : -1}">${esc(text)}</button>`;
    const body = state.tab === "summary"
      ? `<p style="margin:0;max-width:46em;line-height:1.75">${esc(c.summary)}</p><h3 class="sr">${esc(x.points)}</h3><ul class="points">${c.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`
      : `<p class="meta" style="margin:0 0 18px"><span class="sample" style="margin-left:0;margin-right:8px">${esc(x.sample)}</span>${esc(c.detailNote)}</p><div class="md">${c.detail}</div>`;
    return `<div class="tabs" role="tablist" aria-label="${esc(x.tabSummary)}, ${esc(x.tabDetail)}">${tab("summary", x.tabSummary)}${tab("detail", x.tabDetail)}</div>
      <div class="tabpanel" id="tabpanel" role="tabpanel" aria-labelledby="tab-${state.tab}">${body}</div>`;
  }

  function detail() {
    const x = t(), d = D.detail, c = window.DETAIL_TEXT[state.lang], p = parts(d.video.publishedAt);
    const published = state.lang === "ko" ? `${p.y}년 ${p.m}월 ${p.d}일` : `${x.month(p.m)} ${p.d}, ${p.y}`;
    return `<main><div class="wrap">
      <p class="crumb"><a href="#/soon">${esc(x.crumbSessions(d.video.publishedAt.slice(0, 4)))}</a> / <span class="mono">${esc(d.code)}</span></p>
      <div class="dhead"><div><div class="ids"><span class="code">${esc(d.code)}</span>${levelTicks(d.level)}<span>${esc(label("type", d.type))}</span></div>
        <h1>${esc(d.title)}</h1><p class="lead">${esc(c.oneLine)}</p></div>
        <div class="dhead-actions"><a href="${esc(d.video.url)}" target="_blank" rel="noopener">${esc(x.watch)}</a><a class="btn" href="#/soon">${esc(x.download)}</a></div></div>
      <div class="dgrid"><div class="dmain">
        <div class="video" id="video">${videoBox()}</div><p class="video-note">${esc(x.playNote)}</p>
        <div id="tab-area">${tabArea()}</div>
        <p class="ai-note">${esc(x.aiNote)}</p>
      </div>
      <aside class="rail" aria-label="${esc(x.facts)}">
        <section class="panel"><h2>${esc(x.chapters)}<span class="sample">${esc(x.sample)}</span></h2><ol class="chapters">${c.chapters.map(([sec, title]) =>
          `<li><button type="button" data-act="play" data-value="${sec}"><time>${clock(sec)}</time><span>${esc(title)}</span></button></li>`).join("")}</ol></section>
        <section class="panel"><h2>${esc(x.facts)}</h2><dl class="facts">
          <dt>${esc(x.fType)}</dt><dd>${esc(label("type", d.type))}</dd><dt>${esc(x.fLevel)}</dt><dd>${esc(label("level", d.level))}</dd>
          <dt>${esc(x.fLength)}</dt><dd class="mono">${clock(d.video.durationSec)}</dd><dt>${esc(x.fPublished)}</dt><dd>${published}</dd></dl>
          <ul class="tags" aria-label="${esc(x.fTopic)}">${d.topics.map((id) => `<li><a href="#/soon">${esc(label("topic", id))}</a></li>`).join("")}</ul></section>
        <section class="panel"><h2>${esc(x.relNews)}<span class="sample">${esc(x.sample)}</span></h2><ul class="links">${d.news.map((n, i) =>
          `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><small><span class="mono">${n.date}</span> · ${esc(i === 0 ? x.covered : x.related)}</small></li>`).join("")}</ul></section>
        <section class="panel"><h2>${esc(x.relSessions)}</h2><ul class="links">${d.related.map((r) =>
          `<li><a href="#/session">${esc(r.title)}</a><small><span class="mono">${esc(r.code)} · ${r.level} · ${clock(r.durationSec)}</span></small></li>`).join("")}</ul></section>
      </aside></div></div></main>`;
  }

  function soon() {
    const x = t();
    return `<main><div class="wrap"><div class="panel" style="margin-top:32px;padding:28px 28px 30px;max-width:640px">
      <h1 style="margin:0 0 8px;font-size:22px">${esc(x.soonTitle)}</h1><p style="margin:0 0 18px;color:var(--text-2)">${esc(x.soonBody)}</p>
      <a class="btn" href="#/">${esc(x.soonBack)}</a></div></div></main>`;
  }

  function footer() {
    const x = t();
    return `<footer class="foot"><div class="wrap"><p>${esc(x.foot1)}</p><p>${esc(x.foot2(D.generatedAt))}</p><ul>
      <li><a href="https://registration.awsevents.com/flow/awsevents/reinvent2026/eventcatalog/page/eventcatalog" target="_blank" rel="noopener">${esc(x.srcCatalog)}</a></li>
      <li><a href="https://www.youtube.com/@AWSEventsChannel" target="_blank" rel="noopener">${esc(x.srcYoutube)}</a></li>
      <li><a href="https://aws.amazon.com/new/" target="_blank" rel="noopener">${esc(x.srcNews)}</a></li></ul></div></footer>`;
  }

  const route = () => (location.hash === "#/session" ? "session" : location.hash === "#/soon" ? "soon" : "home");

  function render(focusId) {
    const r = route();
    document.documentElement.lang = state.lang;
    document.documentElement.dataset.theme = state.theme;
    document.title = `re:Invent ${t().brandSub}`;
    document.getElementById("app").innerHTML = header(r) + (r === "session" ? detail() : r === "soon" ? soon() : home()) + footer();
    if (focusId) { const el = document.getElementById(focusId); if (el) el.focus(); }
  }

  document.addEventListener("click", (event) => {
    const el = event.target.closest("[data-act]");
    if (!el || el.tagName === "FORM") return;
    const act = el.dataset.act, value = el.dataset.value;
    if (act === "lang" || act === "year") { state[act] = value; store.set(act, value); render(el.id); }
    else if (act === "theme") { state.theme = state.theme === "dark" ? "light" : "dark"; store.set("theme", state.theme); render("theme-toggle"); }
    else if (act === "interest") {
      state.interests.has(value) ? state.interests.delete(value) : state.interests.add(value);
      el.setAttribute("aria-pressed", String(state.interests.has(value)));
      document.getElementById("pick-list").innerHTML = pickList();
    } else if (act === "tab") { state.tab = value; document.getElementById("tab-area").innerHTML = tabArea(); document.getElementById("tab-" + value).focus(); }
    else if (act === "play") { state.playAt = Number(value); document.getElementById("video").innerHTML = videoBox(); document.getElementById("video").scrollIntoView({ block: "nearest" }); }
  });
  document.addEventListener("change", (event) => {
    const field = event.target.dataset && event.target.dataset.field;
    if (!field) return;
    state[field] = event.target.value;
    document.getElementById("pick-list").innerHTML = pickList();
  });
  document.addEventListener("keydown", (event) => {
    if (event.target.getAttribute && event.target.getAttribute("role") === "tab" && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
      state.tab = state.tab === "summary" ? "detail" : "summary";
      document.getElementById("tab-area").innerHTML = tabArea();
      document.getElementById("tab-" + state.tab).focus();
    }
  });
  document.addEventListener("submit", (event) => { event.preventDefault(); location.hash = "#/soon"; });
  window.addEventListener("hashchange", () => { state.playAt = null; render(); window.scrollTo(0, 0); });
  render();
})();
