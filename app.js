{
  const CFG = Object.assign({ apiUrl: "", eventName: "Secret Santa", budget: "", exchangeDate: "", drawNote: "" }, window.SANTA || {});
  const DEMO = !CFG.apiUrl;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const isUrl = (s) => /^https?:\/\/\S+$/i.test(s);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

  /* ---------- header ---------- */
  $("eventName").textContent = CFG.eventName;
  document.title = CFG.eventName;
  $("eventMeta").textContent = [CFG.budget && "Gift budget " + CFG.budget, CFG.exchangeDate && "Exchange on " + CFG.exchangeDate].filter(Boolean).join(" · ");

  /* ---------- countdown ---------- */
  const goal = CFG.countdownTo ? new Date(CFG.countdownTo) : null;
  const deadline = CFG.signupDeadline ? new Date(CFG.signupDeadline) : null;
  if (goal && !isNaN(goal)) {
    $("countdown").hidden = false;
    const pad = (n) => String(n).padStart(2, "0");
    const tick = () => {
      const now = Date.now(), left = goal - now;
      if (left <= 0) {
        $("countdown").classList.add("done");
        $("countdown").querySelector(".cd-tiles").hidden = true;
        $("cdLabel").textContent = "🎄 It's gift exchange day! Merry Christmas! 🎄";
        $("cdDeadline").hidden = true;
        return false;
      }
      const t = Math.floor(left / 1000);
      $("cdD").textContent = Math.floor(t / 86400);
      $("cdH").textContent = pad(Math.floor(t / 3600) % 24);
      $("cdM").textContent = pad(Math.floor(t / 60) % 60);
      $("cdS").textContent = pad(t % 60);
      if (deadline && !isNaN(deadline)) {
        const d = deadline - now;
        $("cdDeadline").hidden = false;
        if (d <= 0) $("cdDeadline").textContent = "Sign-ups are closed. The elves are drawing names! ✨";
        else {
          const h = Math.floor(d / 3600000), days = Math.floor(h / 24);
          $("cdDeadline").textContent = "⏳ Sign-ups close in " +
            (days >= 1 ? days + (days === 1 ? " day" : " days") + (h % 24 ? " " + (h % 24) + " hr" : "") : h >= 1 ? h + (h === 1 ? " hour" : " hours") : Math.max(1, Math.ceil(d / 60000)) + " min");
        }
      }
      return true;
    };
    if (tick()) { const id = setInterval(() => { if (!tick()) clearInterval(id); }, 1000); }
  }

  /* ---------- views (#join / #unwrap) ---------- */
  function route() {
    const v = { "#unwrap": "unwrap", "#ask": "ask" }[location.hash] || "join";
    for (const k of ["join", "unwrap", "ask"]) {
      $("view-" + k).hidden = k !== v;
      $("tab-" + k).setAttribute("aria-selected", k === v);
    }
    if (v === "unwrap") setTimeout(() => $("code").focus({ preventScroll: true }), 50);
  }
  addEventListener("hashchange", route);

  /* ---------- backend: Apps Script, or demo in this browser ---------- */
  const WORDS = ["TINSEL", "COCOA", "SLEIGH", "HOLLY", "GARLAND", "COMET", "VIXEN", "SNOWY", "JINGLE", "MISTLE", "GINGER", "FROSTY", "PINE", "CANDY", "STAR", "RUDOLPH"];
  const ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const makeCode = () => WORDS[Math.random() * WORDS.length | 0] + "-" + Array.from({ length: 5 }, () => ALPHA[Math.random() * ALPHA.length | 0]).join("");

  let memStore = { people: [], drawn: false };
  const load = () => { try { return JSON.parse(localStorage.getItem("santa-demo")) || memStore; } catch { return memStore; } };
  const save = (s) => { memStore = s; try { localStorage.setItem("santa-demo", JSON.stringify(s)); } catch {} };

  const demo = {
    signup({ name, email, items, notes }) {
      const s = load();
      if (s.drawn) return { ok: false, error: "Names have already been drawn, so sign-ups are closed." };
      let p = s.people.find((x) => x.email === email.toLowerCase());
      const updated = !!p;
      if (!p) { p = { code: makeCode() }; s.people.push(p); }
      Object.assign(p, { name, email: email.toLowerCase(), items, notes });
      save(s);
      return { ok: true, updated, code: p.code };
    },
    message({ code, text, dir }) {
      const s = load();
      const me = s.people.find((x) => x.code === code);
      if (!me) return { ok: false, error: "That code doesn't match any elf on our list. Check your email and try again." };
      if (!s.drawn) return { ok: false, error: "Names haven't been drawn yet, so there's nobody to message. Check back after the draw!" };
      const to = dir === "toGiftee" ? s.people.find((x) => x.email === me.givesTo) : s.people.find((x) => x.givesTo === me.email);
      return { ok: true, toName: dir === "toGiftee" ? to.name : "your Secret Santa", demoTo: to.name };
    },
    count() {
      const s = load();
      return { ok: true, count: s.people.length, names: s.people.map((p) => p.name), drawn: s.drawn };
    },
    reveal({ code }) {
      const s = load();
      const p = s.people.find((x) => x.code === code);
      if (!p) return { ok: false, error: "That code doesn't match any elf on our list. Check your email and try again." };
      if (!s.drawn) return { ok: true, drawn: false, you: p.name };
      const r = s.people.find((x) => x.email === p.givesTo);
      return { ok: true, drawn: true, you: p.name, recipient: { name: r.name, items: r.items, notes: r.notes } };
    }
  };

  async function api(action, data) {
    if (DEMO) { await new Promise((r) => setTimeout(r, 500)); return demo[action](data); }
    const res = await fetch(CFG.apiUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, ...data }) });
    if (!res.ok) throw new Error("The North Pole didn't answer (" + res.status + ").");
    return res.json();
  }

  /* ---------- join form ---------- */
  const wishes = $("wishes");
  function addWish(value = "") {
    if (wishes.children.length >= 10) return;
    const li = document.createElement("li");
    const n = wishes.children.length + 1;
    li.innerHTML = `<input maxlength="300" aria-label="Wish ${n}" placeholder="${n === 1 ? "Cozy wool socks" : n === 2 ? "https://example.com/the-perfect-mug" : "Another idea or link"}"><button type="button" aria-label="Remove wish">×</button>`;
    li.querySelector("input").value = value;
    li.querySelector("button").onclick = () => { if (wishes.children.length > 1) li.remove(); else li.querySelector("input").value = ""; };
    wishes.append(li);
    return li;
  }
  addWish(); addWish(); addWish();
  $("addWish").onclick = () => addWish()?.querySelector("input").focus();

  $("joinForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("name").value.trim(), email = $("email").value.trim(), notes = $("notes").value.trim();
    const items = [...wishes.querySelectorAll("input")].map((i) => i.value.trim()).filter(Boolean);
    const err = $("joinError");
    err.textContent = "";
    if (!name) return (err.textContent = "Santa needs your name.", $("name").focus());
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return (err.textContent = "That email doesn't look quite right.", $("email").focus());
    if (!items.length) return (err.textContent = "Add at least one wish, even a small one.", wishes.querySelector("input").focus());
    const btn = $("joinBtn");
    btn.disabled = true; btn.textContent = "Flying to the North Pole…";
    try {
      const r = await api("signup", { name, email, items, notes });
      if (!r.ok) throw new Error(r.error);
      $("joinForm").hidden = true; $("joinDone").hidden = false;
      $("doneTitle").textContent = r.updated ? "Your wish list is updated" : "Your wish is on its way";
      $("doneText").textContent = DEMO
        ? "In the real site this code arrives by email. Here it is for testing:"
        : `We sent your secret code to ${email}${r.updated ? " again" : ""}. Keep it safe: it unlocks the person you will be gifting. ${CFG.drawNote}`;
      $("demoCode").hidden = !DEMO; $("demoCode").textContent = r.code || "";
      renderDemo(); refreshCrew(true);
    } catch (ex) {
      err.textContent = ex.message || "Something went wrong. Please try again.";
    } finally {
      btn.disabled = false; btn.textContent = "Send my wish to the North Pole";
    }
  });
  $("editAgain").onclick = () => { $("joinDone").hidden = true; $("joinForm").hidden = false; };

  /* ---------- unwrap ---------- */
  const gift = $("gift");
  gift.querySelector(".sparks").innerHTML = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2, d = 60 + (i % 3) * 22;
    return `<i style="--x:calc(-50% + ${Math.round(Math.cos(a) * d)}px);--y:calc(-50% + ${Math.round(Math.sin(a) * d - 30)}px);animation-delay:${(i % 4) * 60}ms"></i>`;
  }).join("");

  $("code").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ""); });

  $("unwrapForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("code").value.trim().toUpperCase();
    const err = $("unwrapError"), out = $("result"), btn = $("unwrapBtn");
    err.textContent = ""; out.hidden = true; gift.classList.remove("open");
    if (code.length < 6) return (err.textContent = "Type the full code from your email.");
    btn.disabled = true; btn.textContent = "Untying the ribbon…"; gift.classList.add("wiggle");
    try {
      const [r] = await Promise.all([api("reveal", { code }), new Promise((ok) => setTimeout(ok, 1200))]);
      if (!r.ok) throw new Error(r.error);
      gift.classList.remove("wiggle");
      if (!r.drawn) {
        out.innerHTML = `<h2>Hello, ${esc(r.you)}!</h2><p class="lead">Your code works, but the names are still in Santa's hat. ${esc(CFG.drawNote)} Come back after the draw to reveal your giftee.</p>`;
      } else {
        gift.classList.add("open");
        const p = r.recipient;
        const items = (p.items || []).map((it) => isUrl(it)
          ? `<li><a href="${esc(it)}" target="_blank" rel="noopener noreferrer">${esc(host(it))}</a><small>${esc(it)}</small></li>`
          : `<li>${esc(it)}</li>`).join("");
        out.innerHTML = `<p class="lead">${esc(r.you)}, you are the Secret Santa for</p>
          <div class="reveal-name">${esc(p.name)}</div>
          <h2>Their wish list</h2><ul class="wishlist">${items || "<li>No wishes listed. Surprise them!</li>"}</ul>
          ${p.notes ? `<p class="notes"><strong>Hints:</strong> ${esc(p.notes)}</p>` : ""}
          <p class="hint">Shh! Keep it secret.${CFG.budget ? " Budget " + esc(CFG.budget) + "." : ""}</p>`;
      }
      out.hidden = false;
    } catch (ex) {
      gift.classList.remove("wiggle");
      err.textContent = ex.message || "Something went wrong. Please try again.";
    } finally {
      btn.disabled = false; btn.textContent = "Reveal";
    }
  });

  /* ---------- ask anonymously ---------- */
  const askCopy = {
    toGiftee: ["Your giftee gets your question from The ElvPHs and can answer you here.", "Your question", "Do you prefer tea or coffee?"],
    toSanta: ["Got a question from your Santa? Answer it here. It goes to them from The ElvPHs, and they never see your email.", "Your answer", "Tea, please! Anything with chai."]
  };
  const dirNow = () => document.querySelector('input[name="dir"]:checked').value;
  function syncAsk() { const [h, l, ph] = askCopy[dirNow()]; $("askHint").textContent = h; $("askLabel").textContent = l; $("askText").placeholder = ph; }
  for (const r of document.querySelectorAll('input[name="dir"]')) r.addEventListener("change", syncAsk);
  $("askCode").addEventListener("input", (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ""); });
  $("askForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("askCode").value.trim(), text = $("askText").value.trim(), dir = dirNow();
    const err = $("askError"), btn = $("askBtn");
    err.textContent = "";
    if (code.length < 6) return (err.textContent = "Type the full secret code from your email.", $("askCode").focus());
    if (!text) return (err.textContent = dir === "toGiftee" ? "Write your question first." : "Write your answer first.", $("askText").focus());
    btn.disabled = true; btn.textContent = "Elves on the way…";
    try {
      const r = await api("message", { code, text, dir });
      if (!r.ok) throw new Error(r.error);
      $("askForm").hidden = true; $("askDone").hidden = false;
      $("askDoneText").textContent = dir === "toGiftee"
        ? `The ElvPHs are delivering your question to ${r.toName}. They won't see who asked. If they answer, it will arrive in your inbox from The ElvPHs.`
        : "The ElvPHs are delivering your answer to your Secret Santa. Your identity stays hidden too.";
      if (DEMO && r.demoTo) $("askDoneText").textContent += ` (Demo: in real life this would be emailed to ${r.demoTo}.)`;
      $("askText").value = "";
    } catch (ex) {
      err.textContent = ex.message || "Something went wrong. Please try again.";
    } finally {
      btn.disabled = false; btn.textContent = "Send via the ElvPHs";
    }
  });
  $("askAgain").onclick = () => { $("askDone").hidden = true; $("askForm").hidden = false; };

  /* ---------- who's in the sleigh ---------- */
  const CRITTERS = ["Snowman", "Reindeer", "Penguin", "Gingerbread", "Polar bear", "Fox", "Owl", "Elf"];
  const HUES = ["#1d5c4a", "#7a1d2a", "#24456b", "#6b4a1d", "#3d2a63", "#1d5c5c"];
  let shown = 0;
  async function refreshCrew(celebrate) {
    let r;
    try { r = await api("count", {}); } catch { return; }
    if (!r || !r.ok) return;
    const n = r.count, crew = $("crew");
    $("sleighTitle").textContent = n ? `${n} ${n === 1 ? "friend is" : "friends are"} in the sleigh` : "Who's in the sleigh";
    $("sleighHint").textContent = r.drawn ? "Names are drawn! Head to the reveal tab with your code." : "Everyone who joins hops in here with a festive critter. Matches stay secret.";
    if (!n) { crew.innerHTML = '<li class="empty">The sleigh is empty. Be the first to hop in!</li>'; shown = 0; return; }
    crew.innerHTML = Array.from({ length: n }, (_, i) => {
      const k = i % CRITTERS.length, round = Math.floor(i / CRITTERS.length);
      const who = (r.names && r.names[i]) || CRITTERS[k];
      const fresh = celebrate ? i === n - 1 : i >= shown && shown > 0;
      return `<li${fresh ? ' class="new"' : ""}><span class="av" style="--h:${HUES[(k + round) % HUES.length]}"><svg aria-hidden="true"><use href="#c${k}"/></svg></span><span class="nm">${esc(who)}</span></li>`;
    }).join("");
    shown = n;
  }
  setInterval(() => { if (!document.hidden) refreshCrew(false); }, 60000);

  /* ---------- demo organizer panel ---------- */
  function renderDemo() {
    if (!DEMO) return;
    const s = load();
    $("demoCount").textContent = `${s.people.length} ${s.people.length === 1 ? "person has" : "people have"} joined. ${s.drawn ? "Names are drawn." : "Names are not drawn yet."}`;
    $("demoCodes").innerHTML = s.people.map((p, i) => `<li>${esc(p.name)}: <button type="button" data-i="${i}">${esc(p.code)}</button></li>`).join("");
  }
  $("demoCodes").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    $("code").value = b.textContent; location.hash = "#unwrap";
    $("unwrapForm").requestSubmit();
  });
  $("demoSeed").onclick = () => {
    const sample = [
      ["Cindy Lou Who", "cindylou@whoville.com", ["Cozy wool socks", "https://www.example.com/peppermint-candle", "A good mystery novel"], "Size M, loves green and roast beast"],
      ["Buddy the Elf", "buddy@northpole.com", ["Maple syrup (lots)", "Board game: anything co-op"], ""],
      ["Kevin McCallister", "kevin@homealone.com", ["https://www.example.com/watercolor-set", "Houseplant"], "No more mugs please!"],
      ["Clark Griswold", "clark@griswold.com", ["Coffee beans", "Extra-long extension cords"], ""]
    ];
    for (const [name, email, items, notes] of sample) demo.signup({ name, email, items, notes });
    renderDemo(); refreshCrew(false);
  };
  $("demoDraw").onclick = () => {
    const s = load();
    if (s.people.length < 3) { $("demoCount").textContent = "Add at least 3 people before drawing."; return; }
    const order = [...s.people].sort(() => Math.random() - .5);
    order.forEach((p, i) => { p.givesTo = order[(i + 1) % order.length].email; });
    s.drawn = true; save(s); renderDemo(); refreshCrew(false);
  };
  $("demoReset").onclick = () => { save({ people: [], drawn: false }); renderDemo(); refreshCrew(false); };

  /* ---------- snow ---------- */
  const cv = $("snow"), ctx = cv.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let flakes = [];
  function size() {
    cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio;
    const n = Math.min(160, Math.round(innerWidth / 9));
    flakes = Array.from({ length: n }, () => ({ x: Math.random() * cv.width, y: Math.random() * cv.height, r: (Math.random() * 2.2 + .6) * devicePixelRatio, s: Math.random() * .7 + .3, w: Math.random() * Math.PI * 2 }));
  }
  function frame() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const f of flakes) {
      if (!still) { f.y += f.s * devicePixelRatio; f.w += .01; f.x += Math.sin(f.w) * .4 * devicePixelRatio; }
      if (f.y > cv.height) { f.y = -5; f.x = Math.random() * cv.width; }
      ctx.globalAlpha = .4 + f.r / (4 * devicePixelRatio);
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.fillStyle = "#fff"; ctx.fill();
    }
    if (!still) requestAnimationFrame(frame);
  }
  addEventListener("resize", () => { size(); if (still) frame(); });
  // Snow piles up on the trees over a couple of minutes; skip straight to the end for reduced motion.
  if (still) { const pines = document.querySelector(".pines"); try { pines.pauseAnimations(); pines.setCurrentTime(300); } catch {} }
  size(); frame();

  /* ---------- start ---------- */
  $("demoBar").hidden = !DEMO; $("demoAdmin").hidden = !DEMO;
  renderDemo(); route(); refreshCrew(false);
}
