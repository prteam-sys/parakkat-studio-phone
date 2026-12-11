/* Parakkat Studio on the phone: films, notes (typed or spoken), tasks. No outside code. Every text the Studio sends is put on the page as text, never as markup. */
(function () {
  "use strict";
  /* Two ways to reach the PC, never mixed: the same Wi-Fi (the page comes from the PC itself; a key, plain requests) or the internet (the page comes from GitHub Pages; a pairing secret, an encrypted mailbox on a free relay, see mailbox.js). */
  var LS = (function () { try { localStorage.setItem("pk_t", "1"); localStorage.removeItem("pk_t"); return localStorage; } catch (e) { var m = {}; return { getItem: function (k) { return m[k] || null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } }; } })();
  var app = document.getElementById("app"), KEY = LS.getItem("pk_key") || "", MBS = LS.getItem("pk_mb") || "", PC = LS.getItem("pk_pc") || "";
  var S = { view: "films", films: null, film: null, tasks: null, projects: null, hello: null, chat: null, draft: "", timer: 0 };
  function adopt(txt) {                                                   // a pairing link (opened, or pasted): the key / secret came after '#', the part no server ever sees; it is kept on this phone only
    var k = /[#&]k=([\w-]+)/.exec(txt), s = /[#&]s=([\w-]+)/.exec(txt), p = /[#&]pc=([^&]+)/.exec(txt);
    if (!k && !s) return false;
    if (((s && MBS && MBS !== s[1]) || (k && KEY && KEY !== k[1])) && !confirm("This phone is already paired with a Studio. Replace that with the new link? Only say yes if you made this link yourself, on your own PC.")) return false;
    if (k) { KEY = k[1]; LS.setItem("pk_key", KEY); }
    if (s) { MBS = s[1]; LS.setItem("pk_mb", MBS); try { PC = decodeURIComponent(p ? p[1] : ""); } catch (e) { PC = ""; } LS.setItem("pk_pc", PC); }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* only a request */ }
    return true;
  }
  if (location.hash) { adopt(location.hash); history.replaceState(null, "", location.pathname); }
  window.addEventListener("hashchange", function () { if (adopt(location.hash)) { history.replaceState(null, "", location.pathname); location.reload(); } else if (location.hash) history.replaceState(null, "", location.pathname); });
  var MB = null, VW = {}, IW = {};                                        // the mailbox (made when first needed), the voice notes waiting for their words, the notes waiting for Claude's clean-up
  function paired() { return !!(KEY || MBS); }
  function mailbox() {
    if (!MB) { MB = new PKMailbox.Mailbox(MBS); MB.onpush(function (b) { if (!b) return; if (b.kind === "voice_done" && VW[b.id]) VW[b.id](b); else if (b.kind === "interpret_done" && IW[b.id]) IW[b.id](b); else if (b.kind === "chat_done" && S.view === "chat" && S.chat && S.chat.id === b.id) refreshChat(true); if (b.kind === "film_ready") ready(b); }); MB.start(); document.addEventListener("visibilitychange", function () { if (!document.hidden && MB) MB.poke(); }); }
    return MB;
  }

  /* ---- "a film is ready": a banner (and a notification while the page is in the background); asked for by the person on the Phone tab */
  function seen(n) { if (n > (S.alertSeq || 0)) { S.alertSeq = n; LS.setItem("pk_seq", n); } }
  function notify(text) {
    if (!window.Notification || Notification.permission !== "granted") return;
    function plain() { try { new Notification("Parakkat Studio", { body: text, tag: "pk-ready" }); } catch (e) {} }
    try { navigator.serviceWorker.ready.then(function (r) { return r.showNotification("Parakkat Studio", { body: text, tag: "pk-ready", icon: "icon-192.png" }); }).catch(plain); } catch (e) { plain(); }
  }
  function ready(ev) {
    if (!ev || typeof ev !== "object") return;
    if (ev.seq && !ev.test && ev.seq <= (S.alertSeq || 0)) return;
    if (ev.seq) seen(ev.seq);
    var f = (ev.films || [])[0], n = ev.n || 1, text = ev.test ? "Test message: the Studio can reach this phone." : n > 1 ? n + " films are ready" : "A film is ready" + (f && f.name ? ": " + f.name : "");
    S.films = null; S.filmsAt = 0;
    var old = document.querySelector(".banner"); if (old) old.remove();
    var b = h("div", { class: "banner", role: "status" }, h("span", null, text),
      ev.test ? null : h("button", { class: "btn small primary", onclick: function () { b.remove(); if (n === 1 && f && f.id) openFilm(f.id); else go("films"); } }, n === 1 && f ? "Open" : "Films"),
      h("button", { class: "btn small", "aria-label": "Dismiss", onclick: function () { b.remove(); } }, "×"));
    document.body.appendChild(b); setTimeout(function () { if (b.parentNode) b.remove(); }, 30000);
    if (document.hidden) notify(text);
    if (S.view === "films") load();
  }
  function alertPoll() {                                                  // the same Wi-Fi: ask every half minute while the page is showing (over the internet the PC pushes instead)
    clearTimeout(S.apT);
    if (!paired() || MBS || !S.alerts || !S.alerts.page) return;
    S.apT = setTimeout(function () {
      if (!document.hidden) call("events", { since: S.alertSeq || 0 }).then(function (r) { (r.events || []).forEach(ready); seen(r.seq || 0); }).catch(function () {});
      alertPoll();
    }, 30000);
  }
  function alertsInit() {
    if (!can("alerts")) return;
    call("alerts").then(function (a) {
      S.alerts = a; var stored = parseInt(LS.getItem("pk_seq"), 10), since = isNaN(stored) ? a.seq : stored; S.alertSeq = since;          // first time here: nothing old is shown
      if (a.page && since < a.seq) call("events", { since: since }).then(function (r) { var e = (r.events || []).filter(function (x) { return !x.test; }).pop(); if (e) ready(e); seen(r.seq || a.seq); }).catch(function () {});
      else seen(a.seq);
      alertPoll(); render();
    }).catch(function () {});
  }
  function webpush(on, key) {                                             // this browser's own notifications, sent by the PC itself (Web Push): the sign-up goes to the PC like any other request
    return Promise.resolve(on ? Notification.requestPermission() : "granted").then(function (p) {          // asked first, straight from the tap (an iPhone asks only then)
      if (p !== "granted") throw new Error("Notifications are blocked for this page. Allow them in the phone's settings, then try again.");
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      return reg.pushManager.getSubscription().then(function (s) { return s && s.unsubscribe(); }).then(function () {
        return on ? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: PKMailbox.unb64u(key) }).then(function (s) { var j = s.toJSON(); return { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }; }) : false;
      });
    });
  }
  function alertsCard() {
    if (!can("alerts")) return null;
    var a = S.alerts; if (!a) return h("div", { class: "card" }, h("p", { class: "mute" }, "Loading..."));
    function set(body) { return call("alerts", body).then(function (r) { S.alerts = r; alertPoll(); render(); }).catch(function (e) { fail(e); render(); }); }
    var box = h("div", { class: "card" }, h("h3", null, "Tell me when a film is ready"));
    if (!a.master) box.appendChild(h("p", { class: "mute" }, "This is switched off on the PC (Studio > Setup > Phone link), so nothing will be sent."));
    box.appendChild(h("label", { class: "row" }, h("span", null, "On this page: a banner, and a notification while the page is open in the background"), h("input", { type: "checkbox", checked: a.page, onchange: function () { var on = this.checked; if (on && window.Notification && Notification.permission === "default") { try { Notification.requestPermission(); } catch (e) {} } set({ page: on }); } })));
    box.appendChild(h("label", { class: "row" }, h("span", null, "In the free ntfy app: a message even when this page is closed"), h("input", { type: "checkbox", checked: a.app, onchange: function () { set({ app: this.checked }); } })));
    if (a.app) box.appendChild(h("div", null, h("p", { class: "mute small" }, "1. Install the free ntfy app (Google Play, F-Droid or the App Store). 2. In the app tap + and subscribe to this topic, on the server " + (a.server || "ntfy.sh") + ". 3. Tap the test button below. The message says only \"A film is ready\" (no film name) and tapping it opens this page. Anyone who knows the topic could read those words: keep it to yourself."), h("input", { readonly: true, value: a.topic, onfocus: function () { this.select(); }, "aria-label": "ntfy topic" })));
    if (a.vapid && window.isSecureContext && "serviceWorker" in navigator && window.PushManager && window.Notification) {          // https only (the internet page): a plain-http page cannot sign up
      box.appendChild(h("label", { class: "row" }, h("span", null, "As a phone notification, even when this page is closed (no app needed)"), h("input", { type: "checkbox", checked: a.push, onchange: function () { webpush(this.checked, a.vapid).then(function (p) { return set({ push: p }); }).catch(function (e) { toast(e.message || "Notifications could not be switched on here."); render(); }); } })));
      box.appendChild(h("p", { class: "mute small" }, "On an iPhone this works only after Share > Add to Home Screen (iOS 16.4 or newer), with the Studio opened from that icon."));
    }
    if (a.page || a.app || a.push) box.appendChild(h("button", { class: "btn small", onclick: function () { once(this, function () { return call("alerts_test").then(function () { toast("A test message was sent."); }).catch(fail); }); } }, "Send me a test message"));
    if (a.page && window.Notification && Notification.permission === "denied") box.appendChild(h("p", { class: "mute small" }, "Notifications are blocked for this page in the phone's settings: the banner still shows while the page is open."));
    return box;
  }

  function h(tag, props) {
    var e = document.createElement(tag); props = props || {};
    Object.keys(props).forEach(function (k) { var v = props[k]; if (k === "class") e.className = v; else if (k.indexOf("on") === 0) e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v); });
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c == null || c === false) continue; (Array.isArray(c) ? c : [c]).forEach(function (x) { if (x != null && x !== false) e.appendChild(typeof x === "object" ? x : document.createTextNode(String(x))); }); }
    return e;
  }
  function toast(t) { var d = h("div", { class: "toast" }, t); document.body.appendChild(d); setTimeout(function () { d.remove(); }, Math.max(4200, String(t).length * 70)); }
  function once(btn, fn) { if (btn.disabled) return; btn.disabled = true; var re = function () { btn.disabled = false; }; try { var p = fn(); if (p && p.then) p.then(re, re); else re(); } catch (e) { re(); throw e; } }          // a button works once until its answer is back
  function fail(e) { toast(e && e.message && e.message !== "Failed to fetch" && e.message !== "Load failed" ? e.message : MBS ? "Cannot reach the relay. Check this phone's internet." : "Cannot reach the Studio. Is the PC on, and is this phone on the same Wi-Fi?"); }
  var NOANSWER = "No answer from the PC yet. It must be on, with the Studio running. What you just sent waits at the relay and is done when the PC is back (up to 12 hours): do not send it again.";
  function callMB(op, body, blob, ms) {                                    // -> {b, blob}: through the encrypted mailbox
    return mailbox().call(op, body, blob, ms).then(function (r) { if (r.b && r.b.error) throw new Error(r.b.error); return r; }, function (e) { throw new Error(e.message === "timeout" ? NOANSWER : e.message); });
  }
  function call(op, body) {
    if (MBS) return callMB(op, body, null, op === "voice" ? 90000 : 70000).then(function (r) { return r.b; });
    return fetch("api/" + op, { method: "POST", headers: { "Authorization": "Bearer " + KEY, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }).then(function (r) {
      if (r.status === 401) { KEY = ""; LS.removeItem("pk_key"); render(); throw new Error("This phone is not paired any more. Open a new pairing link from the Studio's Setup page."); }
      return r.json();
    }).then(function (j) { if (j.error) throw new Error(j.error); return j; });
  }
  function shotAt(f, t) { var s = (f && f.shots) || []; for (var i = 0; i < s.length; i++) if (t >= s[i][1] - 1e-6 && t < s[i][2] - 1e-6) return { id: s[i][0], n: i + 1, off: t - s[i][1] }; return null; }          // which shot of the film is on screen at second t
  function secs(at) { var m = /^(\d{1,3}):(\d{2})$/.exec(at || ""); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function clock(t) { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ":" + ("0" + (t % 60)).slice(-2); }
  function when(ts) { var d = new Date(ts * 1000); return d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }

  /* ---- a spoken note: record (or pick a recording) -> the Studio turns it into text on the PC -> the words land in the box to be checked */
  function voice(box, lang, onStart) {
    var recorder = null, chunks = [], stopper = 0;
    var ok = window.isSecureContext && navigator.mediaDevices && window.MediaRecorder;
    var btn = h("button", { class: "btn", type: "button" }, "🎙 Speak"), label = btn.textContent;
    function busy(on, t) { btn.disabled = on; btn.textContent = on ? t : label; btn.classList.remove("rec"); }
    function words(v) { busy(false); if (v.note) toast(v.note); if (v.state === "done") { box.value = (box.value.trim() ? box.value.trim() + " " : "") + v.text; box.dispatchEvent(new Event("input")); box.focus(); } else toast(v.error || "Could not turn that into text."); }
    function sendMB(blob, ext) {                                // over the internet: the recording goes as one sealed file; the words come back as a push (asked for as a fallback if none comes)
      busy(true, "Turning your voice into text...");
      blob.arrayBuffer().then(function (ab) { return callMB("voice", { ext: ext, lang: lang() }, new Uint8Array(ab), 120000); }).then(function (r) {
        var id = r.b.id, done = false, n = 0, t0 = Date.now();
        function fin(v) { if (done) return; done = true; delete VW[id]; words(v); }
        VW[id] = fin;
        (function ask() { if (done) return; if (Date.now() - t0 > 240000) return fin({ state: "failed", error: "The words did not come back. Try again." }); setTimeout(function () { if (done) return; call("voice_status", { id: id }).then(function (v) { if (v.state === "working") ask(); else fin(v); }).catch(function () { ask(); }); }, n++ ? 10000 : 25000); })();
      }).catch(function (e) { busy(false); fail(e); });
    }
    function send(blob, ext) {
      if (MBS) return sendMB(blob, ext);
      busy(true, "Turning your voice into text...");
      var fr = new FileReader(); fr.onerror = function () { busy(false); toast("That recording could not be read."); };
      fr.onload = function () {
        call("voice", { audio: String(fr.result).split(",")[1] || "", ext: ext, lang: lang() }).then(function (r) {
          var n = 0; (function tick() { call("voice_status", { id: r.id }).then(function (v) {
            if (v.state === "working" && n++ < 150) return setTimeout(tick, 1500);
            busy(false); if (v.note) toast(v.note); if (v.state === "done") { box.value = (box.value.trim() ? box.value.trim() + " " : "") + v.text; box.dispatchEvent(new Event("input")); box.focus(); } else toast(v.error || "Could not turn that into text.");
          }).catch(function (e) { busy(false); fail(e); }); })();
        }).catch(function (e) { busy(false); fail(e); });
      }; fr.readAsDataURL(blob);
    }
    if (!ok) {                                                   // a plain http page (the same Wi-Fi) cannot use the microphone: the phone's own recorder is used instead
      var f = h("input", { type: "file", accept: "audio/*", capture: "microphone", class: "hide" });
      f.onchange = function () { var x = f.files[0]; if (!x) return; if (x.size > 5 * 1024 * 1024) { toast("That recording is too long. Keep a voice note under about two minutes."); f.value = ""; return; } if (onStart) onStart(); var e = (x.name.split(".").pop() || "").toLowerCase(); send(x, e === x.name.toLowerCase() || !e ? "m4a" : e); f.value = ""; };
      btn.textContent = label = "🎙 Record or pick a voice note"; btn.onclick = function () { f.click(); }; return h("span", null, btn, f);
    }
    btn.onclick = function () {
      if (recorder) { if (recorder.state === "recording") recorder.stop(); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
        var mt = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].filter(function (t) { return MediaRecorder.isTypeSupported(t); })[0] || "";
        try { recorder = new MediaRecorder(s, mt ? { mimeType: mt } : {}); } catch (e) { s.getTracks().forEach(function (t) { t.stop(); }); toast("This phone's browser cannot record here. Use the phone's own recorder and pick the file."); return; }
        chunks = []; if (onStart) onStart();
        recorder.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = function () { s.getTracks().forEach(function (t) { t.stop(); }); clearTimeout(stopper); var type = recorder.mimeType || mt || "audio/webm"; recorder = null; send(new Blob(chunks, { type: type }), type.indexOf("mp4") >= 0 ? "mp4" : type.indexOf("ogg") >= 0 ? "ogg" : "webm"); };
        recorder.start(); btn.classList.add("rec"); btn.textContent = "Stop"; stopper = setTimeout(function () { if (recorder) recorder.stop(); }, 120000);
      }).catch(function () { toast("The microphone is blocked. Allow it for this page, then try again."); });
    };
    return btn;
  }

  /* ---- "Clean up with Claude": the PC's own Claude (no tools) reads ONE note and repairs mis-heard words; the person chooses what to keep */
  function can(f) { return !!(S.hello && S.hello.features && S.hello.features.indexOf(f) >= 0); }
  function tidy(ta, filmId, lang) {
    var out = h("div", null), btn = h("button", { class: "btn small", type: "button" }, "✨ Clean up with Claude");
    function show(v) {
      out.textContent = ""; if (v.state !== "done") return toast(v.error || "Claude could not clean this up just now. The words as heard are still there.");
      if (!v.clean) { out.textContent = "Claude found nothing to change."; return; }
      out.appendChild(h("div", { class: "card" }, h("div", { class: "mute small" }, "Cleaned up"), h("div", null, v.clean), v.english ? h("div", { class: "mute small" }, "In English") : null, v.english ? h("div", null, v.english) : null,
        v.unsure && v.unsure.length ? h("div", { class: "mute small" }, "Look at these words: " + v.unsure.join(", ")) : null,
        h("div", { class: "row wrap" }, h("button", { class: "btn primary small", onclick: function () { ta.value = v.clean + (v.english ? "\n(In English: " + v.english + ")" : ""); ta.dispatchEvent(new Event("input")); out.textContent = ""; } }, "Use this"), h("button", { class: "btn small", onclick: function () { out.textContent = ""; } }, "Keep mine"))));
    }
    btn.onclick = function () {
      var t = ta.value.trim(); if (!t) return toast("Write or speak the note first.");
      btn.disabled = true; out.textContent = "Claude is reading the note...";
      call("interpret", { id: filmId, text: t, lang: lang.value }).then(function (r) {
        var id = r.id, done = false, n = 0, t0 = Date.now();
        function fin(v) { if (done) return; done = true; delete IW[id]; btn.disabled = false; show(v); }
        IW[id] = fin;
        (function ask() { if (done) return; if (Date.now() - t0 > 240000) return fin({ state: "failed", error: "Claude did not answer. Try again." }); setTimeout(function () { if (done) return; call("interpret_status", { id: id }).then(function (v) { if (v.state === "working") ask(); else fin(v); }).catch(function () { ask(); }); }, n++ ? (MBS ? 10000 : 2000) : (MBS ? 20000 : 3000)); })();
      }).catch(function (e) { btn.disabled = false; out.textContent = ""; fail(e); });
    };
    return [btn, out];
  }

  /* ---- the film's own chat with Claude (the same conversation the PC shows): speak or type, check the words, send */
  function langSelect() { return h("select", { "aria-label": "Language of your voice note" }, [["", "Any language"], ["ml", "Malayalam"], ["en", "English"], ["hi", "Hindi"], ["ta", "Tamil"]].map(function (o) { return h("option", { value: o[0] }, o[1]); })); }
  function chat() {
    var c = S.chat; if (!c) return h("p", { class: "mute" }, "Loading...");
    var ta = h("textarea", { rows: 4, placeholder: "Tell Claude what to change... (speak it, or type it)", "aria-label": "Your message to Claude" }), lang = langSelect(); ta.value = S.draft || ""; ta.oninput = function () { S.draft = ta.value; };
    var sp = voice(ta, function () { return lang.value; }, null), log = h("div", { class: "chatlog" });
    c.messages.forEach(function (m) { log.appendChild(h("div", { class: "msg " + (m.role === "you" ? "me" : "ai") }, h("div", { class: "mute small" }, m.role === "you" ? "You" : "Claude"), h("div", { class: "txt" }, m.text))); });
    if (!c.messages.length) log.appendChild(h("p", { class: "mute" }, "Nothing said yet."));
    return h("div", null, h("button", { class: "link", onclick: function () { S.draft = ta.value; openFilm(c.id); } }, "‹ Back to the film"), h("h2", null, c.name),
      h("p", { class: "mute small" }, "This is the film's own chat with Claude, the same one the PC shows. Your words are written out here first: check them, then send."), log,
      c.busy ? h("p", { class: "mute" }, "Claude is working" + (c.activity ? ": " + c.activity : "...") + " The answer appears here when it is ready.") : null,
      h("div", { class: "card" }, ta, h("div", { class: "row wrap" }, sp, lang, can("interpret") ? tidy(ta, c.id, lang) : null),
        h("button", { class: "btn primary wide", onclick: function () {
          var t = ta.value.trim(); if (!t) return toast("Write or speak a message first."); if (c.busy) return toast("Claude is still working on the last message. Wait for it.");
          once(this, function () { return call("chat_send", { id: c.id, text: t }).then(function () { S.draft = ""; toast("Sent to Claude."); return refreshChat(true); }).catch(fail); });
        } }, "Send to Claude")),
      h("button", { class: "btn small", onclick: function () { refreshChat(true); } }, "Refresh"));
  }
  function refreshChat(force) {
    var c = S.chat, q = S.seq; if (!c) return Promise.resolve();
    return call("chat", { id: c.id }).then(function (r) { if (q !== S.seq || S.view !== "chat" || !S.chat || S.chat.id !== r.id) return; var a = document.activeElement; S.chat = r; if (force || !(a && a.tagName === "TEXTAREA")) render(); }).catch(function () {});
  }
  function openChat(id) { var q = S.seq = (S.seq || 0) + 1; S.view = "chat"; S.chat = null; render(); call("chat", { id: id }).then(function (r) { if (q !== S.seq) return; S.chat = r; render(); }).catch(function (e) { if (q !== S.seq) return; openFilm(id); fail(e); }); }

  /* ---- screens */
  function pairing() {
    var box = h("input", { type: "text", placeholder: "Paste the pairing link here", "aria-label": "Pairing link" });
    return h("div", { class: "card" }, h("h1", null, "Parakkat Studio"), h("p", null, "This phone is not paired yet."), h("p", { class: "mute" }, "On the PC: open the Studio, go to Setup, switch on the Phone link, press Add a phone, and open the link it shows on this phone. If this app was added to the home screen, paste the link below instead."),
      box, h("button", { class: "btn primary", onclick: function () { var t = box.value, i = t.indexOf("#"); if (adopt(i >= 0 ? t.slice(i) : t)) location.reload(); else toast("That is not a pairing link from the Studio."); } }, "Pair this phone"));
  }
  function header() {
    var tabs = [["films", "Films"], ["tasks", "Tasks"], ["phone", "Phone"]];
    return h("div", { class: "top" }, h("div", { class: "brand" }, "Parakkat Studio", S.hello ? h("span", { class: "mute" }, " · " + S.hello.pc) : null),
      h("nav", null, tabs.map(function (t) { return h("button", { class: "tab" + (S.view === t[0] || (t[0] === "films" && (S.view === "film" || S.view === "chat")) ? " on" : ""), onclick: function () { go(t[0]); } }, t[1]); })));
  }
  function films() {
    var box = h("div", null, h("div", { class: "row" }, h("h2", null, "Finished films"), h("button", { class: "btn small", onclick: function () { S.films = null; S.filmsAt = 0; load(); } }, "Refresh")));
    if (!S.films) return h("div", null, box, h("p", { class: "mute" }, "Loading..."));
    if (!S.films.length) box.appendChild(h("p", { class: "mute" }, "No finished film yet. Films appear here when the Studio has made them."));
    S.films.forEach(function (f) {
      box.appendChild(h("button", { class: "card film", onclick: function () { openFilm(f.id); } }, h("div", { class: "name" }, f.name), h("div", { class: "mute" }, f.made + " · " + f.mb + " MB"),
        h("div", { class: "chips" }, f.verdict === "ok" ? h("span", { class: "chip ok" }, "Looks good") : null, f.verdict === "changes" ? h("span", { class: "chip warn" }, "Needs changes") : null, f.unsent ? h("span", { class: "chip" }, f.unsent + " note" + (f.unsent > 1 ? "s" : "") + " to send") : null)));
    });
    return box;
  }
  function place(x, y) { var v = y < 1 / 3 ? "top" : y > 2 / 3 ? "bottom" : "middle", z = x < 1 / 3 ? "left" : x > 2 / 3 ? "right" : "centre"; return v === "middle" && z === "centre" ? "centre" : v + " " + z; }          // the same words the PC gives Claude
  function film() {
    var f = S.film; if (!f) return h("p", { class: "mute" }, "Loading...");
    var rv = can("review"), vid = h("video", { controls: true, playsinline: true, preload: "metadata" }), pin = "", pinChip = h("span", { class: "chip" }, "no time pinned");
    var pv = null, ver = "", bns = [];
    var zones = h("div", { class: "zones hide", "aria-hidden": "true" }, h("i", { class: "t" }, "top: Instagram's name and header"), h("i", { class: "b" }, "bottom: caption and buttons"), h("i", { class: "l" }), h("i", { class: "r" }));
    var cv = h("canvas", { class: "mark", "aria-hidden": "true" }), wrap = h("div", { class: "vwrap" }, vid, zones, cv), mark = { spot: null, draw: [], mode: "" }, cur = null, tl = h("span", { class: "row wrap" });
    var zb = h("button", { class: "btn small hide", onclick: function () { var on = zones.classList.toggle("hide") === false; zb.classList.toggle("on", on); zb.textContent = on ? "Hide safe zones" : "Show safe zones"; } }, "Show safe zones");
    vid.addEventListener("loadedmetadata", function () { if (vid.videoHeight && Math.abs(vid.videoWidth / vid.videoHeight - 9 / 16) < 0.02) { wrap.classList.add("vert"); zb.classList.remove("hide"); } });
    var rb = [0.5, 1].map(function (r) { var b = h("button", { class: "btn small" + (r === 1 ? " on" : ""), "aria-label": "Play at " + r + " times the speed", onclick: function () { vid.playbackRate = r; rb.forEach(function (x) { x.classList.toggle("on", x === b); }); } }, r + "×"); return b; });
    /* Before / Now: the PC keeps a small copy of the version before the latest render; switching keeps the time point */
    function src(v) {
      if (!MBS) return call("video", v === "before" ? { id: f.id, before: true } : { id: f.id }).then(function (r) { return r.url; });
      var k = v === "before" ? "pvB" : "pvUrl", ki = k + "Id";
      if (S[k] && S[ki] === f.id) return Promise.resolve(S[k]);
      return callMB("preview", v === "before" ? { id: f.id, before: true } : { id: f.id }, null, 300000).then(function (r) { if (S[k]) URL.revokeObjectURL(S[k]); S[k] = URL.createObjectURL(new Blob([r.blob], { type: r.b.mime || "video/mp4" })); S[ki] = f.id; return S[k]; });
    }
    function show(v) {
      var t = vid.currentTime || 0, play = ver && !vid.paused;
      return src(v).then(function (u) {
        if (ver) vid.addEventListener("loadedmetadata", function () { try { vid.currentTime = t; } catch (e) { /* not seekable yet */ } if (play) vid.play().catch(function () {}); paint(); }, { once: true });
        ver = v; vid.src = u; bns.forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-v") === v); }); if (pv) pv.remove();
      });
    }
    if (rv && f.before) bns = [["before", "Before (" + f.before + ")"], ["now", "Now"]].map(function (o) { var b = h("button", { class: "btn small", "data-v": o[0], "aria-label": o[0] === "before" ? "The film as it was before its latest render" : "The film as it is now", onclick: function () { if (ver !== o[0]) once(b, function () { return show(o[0]).catch(fail); }); } }, o[1]); return b; });
    var lp = h("button", { class: "btn small", onclick: function () { vid.loop = !vid.loop; lp.classList.toggle("on", vid.loop); lp.textContent = vid.loop ? "Looping" : "Loop"; } }, "Loop"), ctl = h("div", { class: "ctl" }, rb, lp, zb, bns);
    if (MBS && S.pvUrlId === f.id && S.pvUrl) show("now");
    else if (MBS) {                                                    // over the internet a film is a small copy made on the PC (about 10 MB, a minute to arrive): asked for with a tap, not every time a film is opened
      pv = h("button", { class: "btn wide", onclick: function () {
        pv.disabled = true; pv.textContent = "The PC is making a small preview... (about a minute)";
        show("now").catch(function (e) { pv.disabled = false; pv.textContent = "▶ Load a small preview of the film"; fail(e); });
      } }, "▶ Load a small preview of the film");
    } else show("now").catch(fail);
    /* a spot or a few strokes on the paused picture, kept as shares of the picture (0-1) so they fit any screen; drawn again when the film is at that second */
    function box() { var w = cv.clientWidth, hh = cv.clientHeight, vw = vid.videoWidth || w, vh = vid.videoHeight || hh, k = Math.min(w / vw, hh / vh) || 1; return { l: (w - vw * k) / 2, t: (hh - vh * k) / 2, w: vw * k, h: vh * k }; }
    function at(e) { var r = cv.getBoundingClientRect(), b = box(), c = function (v) { return Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000; }; return [c((e.clientX - r.left - b.l) / b.w), c((e.clientY - r.top - b.t) / b.h)]; }
    function points() { return mark.draw.reduce(function (a, s) { return a + s.length; }, 0); }
    function paint() {
      var d = window.devicePixelRatio || 1, w = cv.clientWidth, hh = cv.clientHeight; if (!w || !hh) return;
      if (cv.width !== Math.round(w * d) || cv.height !== Math.round(hh * d)) { cv.width = Math.round(w * d); cv.height = Math.round(hh * d); }
      var g = cv.getContext("2d"), b = box(), now = Math.floor(vid.currentTime || 0); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, hh); g.lineCap = g.lineJoin = "round"; g.lineWidth = Math.max(3, b.w / 110);
      function one(x, y, s) {
        g.strokeStyle = "#ff2828"; (s || []).forEach(function (st) { g.beginPath(); st.forEach(function (p, k) { g[k ? "lineTo" : "moveTo"](b.l + p[0] * b.w, b.t + p[1] * b.h); }); if (st.length === 1) g.lineTo(b.l + st[0][0] * b.w + 0.5, b.t + st[0][1] * b.h); g.stroke(); });
        if (x != null) { g.strokeStyle = "#ffd600"; g.beginPath(); g.arc(b.l + x * b.w, b.t + y * b.h, Math.max(10, b.w / 16), 0, Math.PI * 2); g.stroke(); }
      }
      (f.notes || []).forEach(function (n) { if (n.kind === "note" && secs(n.at) === now && (n.x != null || n.draw)) one(n.x, n.y, n.draw); });
      if (pin && secs(pin) === now) one(mark.spot && mark.spot[0], mark.spot && mark.spot[1], mark.draw);
    }
    ["seeked", "timeupdate", "loadedmetadata"].forEach(function (e) { vid.addEventListener(e, paint); });
    function chip() { var s = pin ? shotAt(f, secs(pin)) : null; pinChip.textContent = pin ? "pinned at " + pin + (s ? " · shot " + s.id + ", " + s.off.toFixed(1) + " s in" : "") + (mark.spot ? " · " + place(mark.spot[0], mark.spot[1]) : "") + (mark.draw.length ? " · drawing" : "") : "no time pinned"; }
    function setPin(t) { var p = t == null ? "" : clock(t); if (p !== pin) { mark.spot = null; mark.draw = []; } pin = p; chip(); tools(); paint(); }          // a spot belongs to its second: a new time clears it
    function setMode(m) {
      mark.mode = m; cv.classList.toggle("on", !!m);
      if (m) { vid.pause(); var t = Math.floor(vid.currentTime || 0); vid.currentTime = t; setPin(t); toast(m === "pin" ? "Tap the spot on the picture." : "Draw on the picture with your finger, then tap Done."); }
      tools(); paint();
    }
    function tools() {
      tl.textContent = ""; if (!rv) return;
      tl.appendChild(h("button", { class: "btn small" + (mark.mode === "pin" ? " on" : ""), onclick: function () { setMode(mark.mode === "pin" ? "" : "pin"); } }, "📍 Tap the picture"));
      tl.appendChild(h("button", { class: "btn small" + (mark.mode === "draw" ? " on" : ""), onclick: function () { setMode(mark.mode === "draw" ? "" : "draw"); } }, mark.mode === "draw" ? "✓ Done drawing" : "✏ Draw on it"));
      if (mark.spot || mark.draw.length) tl.appendChild(h("button", { class: "btn small", onclick: function () { mark.spot = null; mark.draw = []; chip(); tools(); paint(); } }, "Clear"));
    }
    cv.addEventListener("pointerdown", function (e) {
      if (!mark.mode) return; e.preventDefault(); var p = at(e);
      if (mark.mode === "pin") { mark.spot = p; setMode(""); }
      else if (mark.draw.length < 8 && points() < 400) { cur = [p]; mark.draw.push(cur); try { cv.setPointerCapture(e.pointerId); } catch (x) { /* fine without */ } }
      else toast("That is as much drawing as one note can carry.");
      chip(); paint();
    });
    cv.addEventListener("pointermove", function (e) { if (!cur) return; var p = at(e), q = cur[cur.length - 1]; if (Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 0.012 && points() < 400) { cur.push(p); paint(); } });          // points close together are dropped: a stroke stays small
    cv.addEventListener("pointerup", function () { if (cur) { cur = null; tools(); } }); cv.addEventListener("pointercancel", function () { cur = null; });
    tools();
    var ta = h("textarea", { rows: 3, placeholder: "What should change? (Speak it, or type it)", "aria-label": "Your note" }), lang = h("select", { "aria-label": "Language of your voice note" }, [["", "Any language"], ["ml", "Malayalam"], ["en", "English"], ["hi", "Hindi"], ["ta", "Tamil"]].map(function (o) { return h("option", { value: o[0] }, o[1]); }));
    var sp = voice(ta, function () { return lang.value; }, function () { vid.pause(); setPin(vid.currentTime); });
    function replyForm(n, holder) {
      if (holder.querySelector("input")) return;
      var inp = h("input", { type: "text", maxlength: 800, placeholder: "Your reply", "aria-label": "Your reply" });
      holder.appendChild(h("div", { class: "row" }, inp, h("button", { class: "btn small primary", onclick: function () { var t = inp.value.trim(); if (!t) return toast("Write a reply first."); once(this, function () { return call("note_reply", { id: f.id, note: n.id, text: t }).then(function () { openFilm(f.id); }).catch(fail); }); } }, "Send"))); inp.focus();
    }
    var list = h("div", null); (f.notes || []).forEach(function (n) {
      if (n.kind !== "note") return;
      var sec = secs(n.at), sh = sec == null ? null : shotAt(f, sec), rp = h("div", null, (n.replies || []).map(function (r) { return h("div", { class: "reply" }, h("span", { class: "mute small" }, r.by + ": "), r.text); }));
      list.appendChild(h("div", { class: "note" + (n.fixed ? " fixed" : "") }, h("div", null, n.at ? h("button", { class: "link at", "aria-label": "Go to " + n.at + " in the film", onclick: function () { if (sec != null && vid.readyState) { vid.currentTime = sec; paint(); wrap.scrollIntoView({ block: "center", behavior: "smooth" }); } else toast("Load the film first."); } }, n.at) : null, sh ? h("span", { class: "chip" }, "shot " + sh.id) : null,
        n.draw ? h("span", { class: "chip" }, "✏ drawing") : n.x != null ? h("span", { class: "chip" }, "📍 " + place(n.x, n.y)) : null, " ", n.text), rp, h("div", { class: "mute small" }, n.by + (n.sent ? " · sent to Claude" : ""),
        n.sent ? h("button", { class: "link", onclick: function () { call("note_fix", { id: f.id, note: n.id, fixed: !n.fixed }).then(function () { openFilm(f.id); }).catch(fail); } }, n.fixed ? " ✓ Fixed (undo)" : " Mark fixed")
          : h("button", { class: "link", onclick: function () { call("note_del", { id: f.id, note: n.id }).then(function () { openFilm(f.id); }).catch(fail); } }, " Delete"),
        rv ? h("button", { class: "link", onclick: function () { replyForm(n, rp); } }, " Reply") : null)));
    });
    var unsent = (f.notes || []).filter(function (n) { return n.kind === "note" && !n.sent; }).length, vd = (f.notes || []).filter(function (n) { return n.kind === "verdict"; })[0];
    return h("div", null, h("button", { class: "link", onclick: function () { go("films"); } }, "‹ All films"), h("h2", null, f.name), wrap, ctl, pv,
      h("details", null, h("summary", null, "Quality check"), h("pre", null, f.qc || "(no report)")),
      h("div", { class: "row wrap" }, h("button", { class: "btn" + (vd && vd.ok ? " on" : ""), onclick: function () { once(this, function () { return call("verdict", { id: f.id, ok: true }).then(function () { toast("Marked: looks good."); openFilm(f.id); }).catch(fail); }); } }, "👍 Looks good"),
        h("button", { class: "btn" + (vd && !vd.ok ? " on" : ""), onclick: function () { once(this, function () { return call("verdict", { id: f.id, ok: false }).then(function () { toast("Marked: needs changes."); openFilm(f.id); }).catch(fail); }); } }, "✏ Needs changes")),
      h("h3", null, "Notes"), list, unsent || (f.notes || []).some(function (n) { return n.kind === "note"; }) ? null : h("p", { class: "mute" }, "No notes yet."),
      h("div", { class: "card" }, h("div", { class: "row wrap" }, pinChip, h("button", { class: "btn small", onclick: function () { setPin(vid.currentTime); } }, "Pin the time shown"), h("button", { class: "btn small", onclick: function () { setPin(null); } }, "No time")), tl, ta, h("div", { class: "row wrap" }, sp, lang, can("interpret") ? tidy(ta, f.id, lang) : null),
        h("button", { class: "btn primary", onclick: function () { once(this, function () { return call("note", { id: f.id, text: ta.value, at: pin, x: mark.spot ? mark.spot[0] : undefined, y: mark.spot ? mark.spot[1] : undefined, draw: mark.draw.length ? mark.draw : undefined }).then(function () { toast("Note saved."); openFilm(f.id); }).catch(fail); }); } }, "Save note")),
      can("chat") ? h("button", { class: "btn wide", onclick: function () { openChat(f.id); } }, "💬 Talk to Claude about this film") : null,
      unsent ? h("button", { class: "btn primary wide", onclick: function () { if (!confirm("Send " + unsent + " note(s) to Claude now? Claude will start working on this film.")) return; once(this, function () { return call("send_notes", { id: f.id }).then(function (r) { toast(r.message); openFilm(f.id); }).catch(fail); }); } }, "Send " + unsent + " note" + (unsent > 1 ? "s" : "") + " to Claude") : null);
  }
  var STATUS = { waiting: "Waiting", running: "Starting", done: "Started", failed: "Could not start", missed: "Missed (the Studio was off)", cancelled: "Cancelled" };
  function tasks() {
    var box = h("div", null, h("h2", null, "Tasks for later"), h("p", { class: "mute" }, "The Studio does these at the time you choose. The PC must be on and the Studio running."));
    var kinds = S.hello ? S.hello.kinds : {}, kind = h("select", { "aria-label": "What to do" }, Object.keys(kinds).map(function (k) { return h("option", { value: k }, kinds[k]); })), target = h("select", { "aria-label": "Which film" });
    var d = new Date(Date.now() + 3600e3 - new Date().getTimezoneOffset() * 60e3), at = h("input", { type: "datetime-local", value: d.toISOString().slice(0, 16), "aria-label": "When" });
    function fill() { target.innerHTML = ""; var opts = kind.value === "send_notes" ? (S.films || []).filter(function (f) { return f.unsent; }).map(function (f) { return [f.id, f.name]; }) : (S.projects || []).map(function (p) { return [p.id, p.name]; }); if (!opts.length) opts = [["", kind.value === "send_notes" ? "(no film has notes to send)" : "(no saved film)"]]; opts.forEach(function (o) { target.appendChild(h("option", { value: o[0] }, o[1])); }); }
    kind.onchange = fill; fill();
    box.appendChild(h("div", { class: "card" }, kind, target, at, h("button", { class: "btn primary", onclick: function () { once(this, function () { return call("task_add", { kind: kind.value, target: target.value, when: Math.floor(new Date(at.value).getTime() / 1000) }).then(function () { toast("Task added."); S.tasks = null; load(); }).catch(fail); }); } }, "Add task")));
    if (!S.tasks) return box.appendChild(h("p", { class: "mute" }, "Loading...")), box;
    if (!S.tasks.length) box.appendChild(h("p", { class: "mute" }, "No tasks yet."));
    S.tasks.slice().reverse().forEach(function (t) {
      box.appendChild(h("div", { class: "card" }, h("div", { class: "name" }, (kinds[t.kind] || t.kind) + ": " + t.name), h("div", { class: "mute" }, when(t.when) + " · " + (STATUS[t.status] || t.status) + (t.result ? " · " + t.result : "")),
        t.status === "waiting" ? h("button", { class: "btn small", onclick: function () { call("task_cancel", { id: t.id }).then(function () { S.tasks = null; load(); }).catch(fail); } }, "Cancel") : null));
    });
    return box;
  }
  function phone() {
    return h("div", null, h("h2", null, "This phone"), h("div", { class: "card" }, h("p", null, "Paired with ", h("b", null, S.hello ? S.hello.pc : PC || "the Studio"), S.hello ? " as " + S.hello.device : "", MBS ? " over the internet." : " on this Wi-Fi."), h("p", { class: "mute" }, "Studio version " + (S.hello ? S.hello.version : "")),
      MBS ? h("p", { class: "mute" }, "Everything is locked with a key only this phone and your PC hold, and passes through a free public relay (ntfy.sh). The relay can see that messages exist, and when, and how large: never a word, a note or a film. A voice note is turned into text on your PC. Notes are only sent to Claude when you press the button.")
        : h("p", { class: "mute" }, "Everything you speak is turned into text on the PC; the sound never goes to the internet. Notes are only sent to Claude when you press the button."),
      alertsCard(), h("button", { class: "btn", onclick: function () { if (confirm("Forget the Studio on this phone? You will need a new pairing link.")) { ["pk_key", "pk_mb", "pk_pc"].forEach(function (k) { LS.removeItem(k); }); KEY = ""; MBS = ""; if (MB) MB.stop(); MB = null; render(); } } }, "Forget the Studio on this phone")));
  }

  /* ---- plumbing */
  function render() {
    clearInterval(S.timer); app.innerHTML = "";
    if (!paired()) return app.appendChild(pairing());
    app.appendChild(header()); app.appendChild(S.view === "films" ? films() : S.view === "film" ? film() : S.view === "chat" ? chat() : S.view === "tasks" ? tasks() : phone());
    if (S.view === "chat" && S.chat && S.chat.busy) S.timer = setInterval(function () { if (!document.hidden) refreshChat(false); }, MBS ? 90000 : 5000);          // while Claude works: asked for now and then (over the internet a push arrives as well, so rarely)
    if (S.view === "tasks") S.timer = setInterval(function () { var a = document.activeElement; if (document.hidden || (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) return; call("tasks").then(function (r) { S.tasks = r.tasks; render(); }).catch(function () {}); }, MBS ? 120000 : 30000);
  }
  function load() {
    if (!paired()) return;
    if (S.view === "films" && !S.films) call("films").then(function (r) { S.films = r.films; S.filmsAt = Date.now(); render(); }).catch(function (e) { S.films = []; render(); fail(e); });
    if (S.view === "tasks") {
      if (!S.films) call("films").then(function (r) { S.films = r.films; render(); }).catch(function () {});
      if (!S.projects) call("projects").then(function (r) { S.projects = r.projects; render(); }).catch(function () {});
      if (!S.tasks) call("tasks").then(function (r) { S.tasks = r.tasks; render(); }).catch(fail);
    }
  }
  function go(v) { S.seq = (S.seq || 0) + 1; S.view = v; if (v === "films" && !(MBS && S.films && Date.now() - (S.filmsAt || 0) < 60000)) S.films = null; render(); load(); }          // over the internet the film list is kept a minute: every request counts against the free relay
  function openFilm(id) { var q = S.seq = (S.seq || 0) + 1; S.view = "film"; S.film = null; render(); call("film", { id: id }).then(function (r) { if (q !== S.seq) return; S.film = r; render(); }).catch(function (e) { if (q !== S.seq) return; S.view = "films"; render(); fail(e); }); }
  render();
  if (paired()) { call("hello").then(function (r) { S.hello = r; render(); alertsInit(); }).catch(fail); load(); }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
