/* Parakkat Studio on the phone: films, notes (typed or spoken), tasks. No outside code. Every text the Studio sends is put on the page as text, never as markup. */
(function () {
  "use strict";
  /* Two ways to reach the PC, never mixed: the same Wi-Fi (the page comes from the PC itself; a key, plain requests) or the internet (the page comes from GitHub Pages; a pairing secret, an encrypted mailbox on a free relay, see mailbox.js). */
  var app = document.getElementById("app"), KEY = localStorage.getItem("pk_key") || "", MBS = localStorage.getItem("pk_mb") || "", PC = localStorage.getItem("pk_pc") || "";
  var S = { view: "films", films: null, film: null, tasks: null, projects: null, hello: null, timer: 0 };
  var m = /[#&]k=([\w-]+)/.exec(location.hash), ms = /[#&]s=([\w-]+)/.exec(location.hash), pn = /[#&]pc=([^&]+)/.exec(location.hash);
  if (m) { KEY = m[1]; localStorage.setItem("pk_key", KEY); history.replaceState(null, "", location.pathname); }   // the key came in the part of the link no server ever sees; it is kept on this phone only
  if (ms) { MBS = ms[1]; localStorage.setItem("pk_mb", MBS); try { PC = decodeURIComponent(pn ? pn[1] : ""); } catch (e) { PC = ""; } localStorage.setItem("pk_pc", PC); history.replaceState(null, "", location.pathname); }
  var MB = null, VW = {};                                                 // the mailbox (made when first needed) and the voice notes waiting for their words
  function paired() { return !!(KEY || MBS); }
  function mailbox() {
    if (!MB) { MB = new PKMailbox.Mailbox(MBS); MB.onpush(function (b) { if (b && b.kind === "voice_done" && VW[b.id]) VW[b.id](b); }); MB.start(); document.addEventListener("visibilitychange", function () { if (!document.hidden && MB) MB.poke(); }); }
    return MB;
  }

  function h(tag, props) {
    var e = document.createElement(tag); props = props || {};
    Object.keys(props).forEach(function (k) { var v = props[k]; if (k === "class") e.className = v; else if (k.indexOf("on") === 0) e[k] = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v); });
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c == null || c === false) continue; (Array.isArray(c) ? c : [c]).forEach(function (x) { if (x != null && x !== false) e.appendChild(typeof x === "object" ? x : document.createTextNode(String(x))); }); }
    return e;
  }
  function toast(t) { var d = h("div", { class: "toast" }, t); document.body.appendChild(d); setTimeout(function () { d.remove(); }, 4200); }
  function fail(e) { toast(e && e.message && e.message !== "Failed to fetch" ? e.message : MBS ? "Cannot reach the relay. Check this phone's internet." : "Cannot reach the Studio. Is the PC on, and is this phone on the same Wi-Fi?"); }
  var NOANSWER = "No answer from the PC yet. It must be on, with the Studio running. Your request waits at the relay and is answered when the PC is back (for about 12 hours).";
  function callMB(op, body, blob, ms) {                                    // -> {b, blob}: through the encrypted mailbox
    return mailbox().call(op, body, blob, ms).then(function (r) { if (r.b && r.b.error) throw new Error(r.b.error); return r; }, function (e) { throw new Error(e.message === "timeout" ? NOANSWER : e.message); });
  }
  function call(op, body) {
    if (MBS) return callMB(op, body, null, op === "voice" ? 90000 : 70000).then(function (r) { return r.b; });
    return fetch("api/" + op, { method: "POST", headers: { "Authorization": "Bearer " + KEY, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }).then(function (r) {
      if (r.status === 401) { KEY = ""; localStorage.removeItem("pk_key"); render(); throw new Error("This phone is not paired any more. Open a new pairing link from the Studio's Setup page."); }
      return r.json();
    }).then(function (j) { if (j.error) throw new Error(j.error); return j; });
  }
  function clock(t) { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ":" + ("0" + (t % 60)).slice(-2); }
  function when(ts) { var d = new Date(ts * 1000); return d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }

  /* ---- a spoken note: record (or pick a recording) -> the Studio turns it into text on the PC -> the words land in the box to be checked */
  function voice(box, lang, onStart) {
    var recorder = null, chunks = [], stopper = 0;
    var ok = window.isSecureContext && navigator.mediaDevices && window.MediaRecorder;
    var btn = h("button", { class: "btn", type: "button" }, "🎙 Speak"), label = btn.textContent;
    function busy(on, t) { btn.disabled = on; btn.textContent = on ? t : label; btn.classList.remove("rec"); }
    function words(v) { busy(false); if (v.state === "done") { box.value = (box.value.trim() ? box.value.trim() + " " : "") + v.text; box.focus(); } else toast(v.error || "Could not turn that into text."); }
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
      var fr = new FileReader();
      fr.onload = function () {
        call("voice", { audio: String(fr.result).split(",")[1] || "", ext: ext, lang: lang() }).then(function (r) {
          var n = 0; (function tick() { call("voice_status", { id: r.id }).then(function (v) {
            if (v.state === "working" && n++ < 150) return setTimeout(tick, 1500);
            busy(false); if (v.state === "done") { box.value = (box.value.trim() ? box.value.trim() + " " : "") + v.text; box.focus(); } else toast(v.error || "Could not turn that into text.");
          }).catch(function (e) { busy(false); fail(e); }); })();
        }).catch(function (e) { busy(false); fail(e); });
      }; fr.readAsDataURL(blob);
    }
    if (!ok) {                                                   // a plain http page (the same Wi-Fi) cannot use the microphone: the phone's own recorder is used instead
      var f = h("input", { type: "file", accept: "audio/*", capture: "microphone", class: "hide" });
      f.onchange = function () { var x = f.files[0]; if (!x) return; if (onStart) onStart(); var e = (x.name.split(".").pop() || "").toLowerCase(); send(x, e === x.name.toLowerCase() || !e ? "m4a" : e); f.value = ""; };
      btn.textContent = label = "🎙 Record or pick a voice note"; btn.onclick = function () { f.click(); }; return h("span", null, btn, f);
    }
    btn.onclick = function () {
      if (recorder) { recorder.stop(); return; }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) {
        var mt = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].filter(function (t) { return MediaRecorder.isTypeSupported(t); })[0] || "";
        recorder = new MediaRecorder(s, mt ? { mimeType: mt } : {}); chunks = []; if (onStart) onStart();
        recorder.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
        recorder.onstop = function () { s.getTracks().forEach(function (t) { t.stop(); }); clearTimeout(stopper); var type = recorder.mimeType || mt || "audio/webm"; recorder = null; send(new Blob(chunks, { type: type }), type.indexOf("mp4") >= 0 ? "mp4" : type.indexOf("ogg") >= 0 ? "ogg" : "webm"); };
        recorder.start(); btn.classList.add("rec"); btn.textContent = "Stop"; stopper = setTimeout(function () { if (recorder) recorder.stop(); }, 120000);
      }).catch(function () { toast("The microphone is blocked. Allow it for this page, then try again."); });
    };
    return btn;
  }

  /* ---- screens */
  function pairing() {
    return h("div", { class: "card" }, h("h1", null, "Parakkat Studio"), h("p", null, "This phone is not paired yet."), h("p", { class: "mute" }, "On the PC: open the Studio, go to Setup, switch on the Phone link, press Add a phone, and open the link it shows on this phone."));
  }
  function header() {
    var tabs = [["films", "Films"], ["tasks", "Tasks"], ["phone", "Phone"]];
    return h("div", { class: "top" }, h("div", { class: "brand" }, "Parakkat Studio", S.hello ? h("span", { class: "mute" }, " · " + S.hello.pc) : null),
      h("nav", null, tabs.map(function (t) { return h("button", { class: "tab" + (S.view === t[0] || (t[0] === "films" && S.view === "film") ? " on" : ""), onclick: function () { go(t[0]); } }, t[1]); })));
  }
  function films() {
    var box = h("div", null, h("div", { class: "row" }, h("h2", null, "Finished films"), h("button", { class: "btn small", onclick: function () { S.films = null; load(); } }, "Refresh")));
    if (!S.films) return h("div", null, box, h("p", { class: "mute" }, "Loading..."));
    if (!S.films.length) box.appendChild(h("p", { class: "mute" }, "No finished film yet. Films appear here when the Studio has made them."));
    S.films.forEach(function (f) {
      box.appendChild(h("button", { class: "card film", onclick: function () { openFilm(f.id); } }, h("div", { class: "name" }, f.name), h("div", { class: "mute" }, f.made + " · " + f.mb + " MB"),
        h("div", { class: "chips" }, f.verdict === "ok" ? h("span", { class: "chip ok" }, "Looks good") : null, f.verdict === "changes" ? h("span", { class: "chip warn" }, "Needs changes") : null, f.unsent ? h("span", { class: "chip" }, f.unsent + " note" + (f.unsent > 1 ? "s" : "") + " to send") : null)));
    });
    return box;
  }
  function film() {
    var f = S.film; if (!f) return h("p", { class: "mute" }, "Loading...");
    var vid = h("video", { controls: true, playsinline: true, preload: "metadata" }), pin = "", pinChip = h("span", { class: "chip" }, "no time pinned");
    var pv = null;
    if (MBS) {                                                    // over the internet a film is a small copy made on the PC (about 10 MB, a minute to arrive): asked for with a tap, not every time a film is opened
      pv = h("button", { class: "btn wide", onclick: function () {
        pv.disabled = true; pv.textContent = "The PC is making a small preview... (about a minute)";
        callMB("preview", { id: f.id }, null, 300000).then(function (r) { vid.src = URL.createObjectURL(new Blob([r.blob], { type: r.b.mime || "video/mp4" })); pv.remove(); }).catch(function (e) { pv.disabled = false; pv.textContent = "▶ Load a small preview of the film"; fail(e); });
      } }, "▶ Load a small preview of the film");
    } else call("video", { id: f.id }).then(function (r) { vid.src = r.url; }).catch(fail);
    function setPin(t) { pin = t == null ? "" : clock(t); pinChip.textContent = pin ? "pinned at " + pin : "no time pinned"; }
    var ta = h("textarea", { rows: 3, placeholder: "What should change? (Speak it, or type it)", "aria-label": "Your note" }), lang = h("select", { "aria-label": "Language of your voice note" }, [["", "Any language"], ["ml", "Malayalam"], ["en", "English"], ["hi", "Hindi"], ["ta", "Tamil"]].map(function (o) { return h("option", { value: o[0] }, o[1]); }));
    var sp = voice(ta, function () { return lang.value; }, function () { vid.pause(); setPin(vid.currentTime); });
    var list = h("div", null); (f.notes || []).forEach(function (n) {
      if (n.kind !== "note") return;
      list.appendChild(h("div", { class: "note" }, h("div", null, n.at ? h("b", null, n.at + " ") : null, n.text), h("div", { class: "mute small" }, n.by + (n.sent ? " · sent to Claude" : ""),
        n.sent ? null : h("button", { class: "link", onclick: function () { call("note_del", { id: f.id, note: n.id }).then(function () { openFilm(f.id); }).catch(fail); } }, " Delete"))));
    });
    var unsent = (f.notes || []).filter(function (n) { return n.kind === "note" && !n.sent; }).length, vd = (f.notes || []).filter(function (n) { return n.kind === "verdict"; })[0];
    return h("div", null, h("button", { class: "link", onclick: function () { go("films"); } }, "‹ All films"), h("h2", null, f.name), vid, pv,
      h("details", null, h("summary", null, "Quality check"), h("pre", null, f.qc || "(no report)")),
      h("div", { class: "row wrap" }, h("button", { class: "btn" + (vd && vd.ok ? " on" : ""), onclick: function () { call("verdict", { id: f.id, ok: true }).then(function () { toast("Marked: looks good."); openFilm(f.id); }).catch(fail); } }, "👍 Looks good"),
        h("button", { class: "btn" + (vd && !vd.ok ? " on" : ""), onclick: function () { call("verdict", { id: f.id, ok: false }).then(function () { toast("Marked: needs changes."); openFilm(f.id); }).catch(fail); } }, "✏ Needs changes")),
      h("h3", null, "Notes"), list, unsent || (f.notes || []).some(function (n) { return n.kind === "note"; }) ? null : h("p", { class: "mute" }, "No notes yet."),
      h("div", { class: "card" }, h("div", { class: "row wrap" }, pinChip, h("button", { class: "btn small", onclick: function () { setPin(vid.currentTime); } }, "Pin the time shown"), h("button", { class: "btn small", onclick: function () { setPin(null); } }, "No time")), ta, h("div", { class: "row wrap" }, sp, lang),
        h("button", { class: "btn primary", onclick: function () { call("note", { id: f.id, text: ta.value, at: pin }).then(function () { toast("Note saved."); openFilm(f.id); }).catch(fail); } }, "Save note")),
      unsent ? h("button", { class: "btn primary wide", onclick: function () { if (!confirm("Send " + unsent + " note(s) to Claude now? Claude will start working on this film.")) return; call("send_notes", { id: f.id }).then(function (r) { toast(r.message); openFilm(f.id); }).catch(fail); } }, "Send " + unsent + " note" + (unsent > 1 ? "s" : "") + " to Claude") : null);
  }
  var STATUS = { waiting: "Waiting", running: "Starting", done: "Started", failed: "Could not start", missed: "Missed (the Studio was off)", cancelled: "Cancelled" };
  function tasks() {
    var box = h("div", null, h("h2", null, "Tasks for later"), h("p", { class: "mute" }, "The Studio does these at the time you choose. The PC must be on and the Studio running."));
    var kinds = S.hello ? S.hello.kinds : {}, kind = h("select", { "aria-label": "What to do" }, Object.keys(kinds).map(function (k) { return h("option", { value: k }, kinds[k]); })), target = h("select", { "aria-label": "Which film" });
    var d = new Date(Date.now() + 3600e3 - new Date().getTimezoneOffset() * 60e3), at = h("input", { type: "datetime-local", value: d.toISOString().slice(0, 16), "aria-label": "When" });
    function fill() { target.innerHTML = ""; var opts = kind.value === "send_notes" ? (S.films || []).filter(function (f) { return f.unsent; }).map(function (f) { return [f.id, f.name]; }) : (S.projects || []).map(function (p) { return [p.id, p.name]; }); if (!opts.length) opts = [["", kind.value === "send_notes" ? "(no film has notes to send)" : "(no saved film)"]]; opts.forEach(function (o) { target.appendChild(h("option", { value: o[0] }, o[1])); }); }
    kind.onchange = fill; fill();
    box.appendChild(h("div", { class: "card" }, kind, target, at, h("button", { class: "btn primary", onclick: function () { call("task_add", { kind: kind.value, target: target.value, when: Math.floor(new Date(at.value).getTime() / 1000) }).then(function () { toast("Task added."); S.tasks = null; load(); }).catch(fail); } }, "Add task")));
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
      h("button", { class: "btn", onclick: function () { if (confirm("Forget the Studio on this phone? You will need a new pairing link.")) { ["pk_key", "pk_mb", "pk_pc"].forEach(function (k) { localStorage.removeItem(k); }); KEY = ""; MBS = ""; if (MB) MB.stop(); MB = null; render(); } } }, "Forget the Studio on this phone")));
  }

  /* ---- plumbing */
  function render() {
    clearInterval(S.timer); app.innerHTML = "";
    if (!paired()) return app.appendChild(pairing());
    app.appendChild(header()); app.appendChild(S.view === "films" ? films() : S.view === "film" ? film() : S.view === "tasks" ? tasks() : phone());
    if (S.view === "tasks") S.timer = setInterval(function () { call("tasks").then(function (r) { S.tasks = r.tasks; render(); }).catch(function () {}); }, MBS ? 120000 : 30000);
  }
  function load() {
    if (!paired()) return;
    if (S.view === "films" && !S.films) call("films").then(function (r) { S.films = r.films; render(); }).catch(function (e) { S.films = []; render(); fail(e); });
    if (S.view === "tasks") {
      if (!S.films) call("films").then(function (r) { S.films = r.films; render(); }).catch(function () {});
      if (!S.projects) call("projects").then(function (r) { S.projects = r.projects; render(); }).catch(function () {});
      if (!S.tasks) call("tasks").then(function (r) { S.tasks = r.tasks; render(); }).catch(fail);
    }
  }
  function go(v) { S.view = v; if (v === "films") S.films = null; render(); load(); }
  function openFilm(id) { S.view = "film"; S.film = null; render(); call("film", { id: id }).then(function (r) { S.film = r; render(); }).catch(function (e) { S.view = "films"; render(); fail(e); }); }
  render();
  if (paired()) { call("hello").then(function (r) { S.hello = r; render(); }).catch(fail); load(); }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(function () {});
})();
