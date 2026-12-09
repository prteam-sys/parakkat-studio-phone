/* The phone's end of the encrypted mailbox (the PC's end is studio_mailbox.py). Messages travel through a free public ntfy server as sealed text; only this phone and its PC hold the key.
   Key and topics are derived from the pairing secret (HKDF-SHA256); messages are AES-256-GCM sealed, one key per direction. The server sees random-looking topic names, sizes and times - nothing else.
   One file for the browser and for Node (the tests run it against the PC's Python end). Wire format, message by message:
     control  = JSON {v:1, id, t, op | re, b?, att?}  sealed with aad "pk1|ctl|<topic>"  -> base64url -> the ntfy message text (POST), or the Message header of a PUT
     att      = "json" (the body b, too big to fit) or "blob" (raw bytes: a voice note, a film preview): sealed with aad "pk1|att|<id>" -> the ntfy attachment (PUT, at most 15 MB) */
(function (root) {
  "use strict";
  var te = new TextEncoder(), td = new TextDecoder(), SUB = root.crypto.subtle, SALT = te.encode("parakkat-studio-phone-v1");
  function b64u(u) { var s = ""; for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function unb64u(t) { t = String(t).replace(/-/g, "+").replace(/_/g, "/"); while (t.length % 4) t += "="; var s = atob(t), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function hex(u) { return Array.prototype.map.call(u, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  function rnd(n) { var u = new Uint8Array(n); root.crypto.getRandomValues(u); return u; }
  async function hkdf(secret, info, n) { var k = await SUB.importKey("raw", te.encode(secret), "HKDF", false, ["deriveBits"]); return new Uint8Array(await SUB.deriveBits({ name: "HKDF", hash: "SHA-256", salt: SALT, info: te.encode(info) }, k, n * 8)); }
  function aes(raw) { return SUB.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]); }
  async function derive(secret) {
    var r = await Promise.all([hkdf(secret, "pk1 key phone->pc", 32), hkdf(secret, "pk1 key pc->phone", 32), hkdf(secret, "pk1 topic phone->pc", 16), hkdf(secret, "pk1 topic pc->phone", 16)]);
    return { kIn: await aes(r[0]), kOut: await aes(r[1]), tIn: "pk" + hex(r[2]), tOut: "pk" + hex(r[3]) };
  }
  async function seal(key, aad, bytes) { var iv = rnd(12), ct = new Uint8Array(await SUB.encrypt({ name: "AES-GCM", iv: iv, additionalData: te.encode(aad) }, key, bytes)), o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12); return o; }
  async function unseal(key, aad, bytes) { if (bytes.length < 29) throw new Error("short"); return new Uint8Array(await SUB.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: te.encode(aad) }, key, bytes.subarray(12))); }

  function Mailbox(secret, base) { this.secret = secret; this.base = (base || "https://ntfy.sh").replace(/\/+$/, ""); this.pending = Object.create(null); this.seen = Object.create(null); this.nseen = 0; this.pushers = []; this.alive = false; this.lastId = ""; this.stopped = false; this.last = 0; }
  Mailbox.prototype.start = function () {
    var self = this;
    this.ready = derive(this.secret).then(function (k) {
      self.k = k; self.since0 = String(Math.floor(Date.now() / 1000) - 10); self.last = Date.now();       // where listening starts, fixed once: a reconnect never skips what came in between
      self.wd = setInterval(function () { if (!self.stopped && self.ctl && Date.now() - self.last > 100000) { self.last = Date.now(); self.ctl.abort(); } }, 20000);   // a connection that went silent (Wi-Fi to mobile data) is dropped and opened again
      if (self.wd.unref) self.wd.unref();
      if (typeof root.addEventListener === "function") root.addEventListener("online", function () { self.poke(); });
      return new Promise(function (res) { self._open = res; self._loop(); setTimeout(res, 8000); });
    });
    return this.ready;
  };
  Mailbox.prototype.stop = function () { this.stopped = true; clearInterval(this.wd); if (this.ctl) this.ctl.abort(); };
  Mailbox.prototype.poke = function () { if (this.ctl) this.ctl.abort(); };                 // a phone that has just woken up reconnects at once
  Mailbox.prototype.onpush = function (f) { this.pushers.push(f); };
  Mailbox.prototype._loop = async function () {
    var self = this, wait = 1000;
    while (!self.stopped) {
      try {
        self.ctl = new AbortController(); self.last = Date.now();
        var r = await fetch(self.base + "/" + self.k.tOut + "/json?since=" + encodeURIComponent(self.lastId || self.since0), { signal: self.ctl.signal, cache: "no-store" });
        if (!r.ok) throw new Error("http " + r.status);
        var rd = r.body.getReader(), buf = "";
        for (;;) {
          var c = await rd.read(); if (c.done) break;
          buf += td.decode(c.value, { stream: true }); var i;
          while ((i = buf.indexOf("\n")) >= 0) { var line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) self._line(line); }
          wait = 1000;
        }
      } catch (e) { /* reconnect below */ }
      self.alive = false; if (self.stopped) break;
      await new Promise(function (s) { setTimeout(s, wait); }); wait = Math.min(wait * 2, 30000);
    }
  };
  Mailbox.prototype._line = function (line) {
    var ev; try { ev = JSON.parse(line); } catch (e) { return; }
    this.last = Date.now();
    if (ev.event === "open") { this.alive = true; if (this._open) this._open(); } else if (ev.event === "message") { this.lastId = ev.id; this._on(ev).catch(function () {}); }
  };
  Mailbox.prototype._on = async function (ev) {
    var k = this.k, ctl;
    if (ev.topic !== k.tOut || this.seen[ev.id]) return;
    if (++this.nseen > 5000) { this.seen = Object.create(null); this.nseen = 0; }          // strangers who know the topic could fill this list: it is emptied at 5000 (a replayed answer is ignored anyway: nothing waits for it)
    this.seen[ev.id] = 1;
    try { ctl = JSON.parse(td.decode(await unseal(k.kOut, "pk1|ctl|" + k.tOut, unb64u(ev.message)))); } catch (e) { return; }            // not from this PC, or changed on the way: nothing happens
    if (!ctl || ctl.v !== 1 || typeof ctl.id !== "string" || this.seen["c" + ctl.id]) return; this.seen["c" + ctl.id] = 1;
    var b = ctl.b, blob = null;
    if (ctl.att) {
      var u = ev.attachment && ev.attachment.url; if (!u || u.indexOf(this.base + "/file/") !== 0) return;
      var raw; try { var r = await fetch(u); if (!r.ok) throw new Error("http " + r.status); raw = new Uint8Array(await r.arrayBuffer()); } catch (e) { if (this.pending[ctl.re]) { this.pending[ctl.re].no(new Error("The answer could not be downloaded.")); delete this.pending[ctl.re]; } return; }
      var p; try { p = await unseal(k.kOut, "pk1|att|" + ctl.id, raw); } catch (e) { return; }
      if (ctl.att === "json") b = JSON.parse(td.decode(p)); else blob = p;
    }
    if (ctl.re && this.pending[ctl.re]) { var w = this.pending[ctl.re]; delete this.pending[ctl.re]; w.ok({ b: b || {}, blob: blob }); }
    else if (ctl.op === "push" && Math.abs(Date.now() / 1000 - Number(ctl.t || 0)) < 86400) this.pushers.forEach(function (f) { try { f(b || {}); } catch (e) { /* a page's own handler must not stop the others */ } });
  };
  Mailbox.prototype.call = async function (op, b, blob, ms) {
    await this.ready; var self = this, k = this.k, id = hex(rnd(8)), ctl = { v: 1, id: id, t: Math.floor(Date.now() / 1000), op: op, b: b || {} }, payload = null;
    if (blob) { ctl.att = "blob"; payload = blob; }
    else if (te.encode(JSON.stringify(ctl)).length > 2400) { ctl.att = "json"; payload = te.encode(JSON.stringify(b || {})); delete ctl.b; }
    var sc = b64u(await seal(k.kIn, "pk1|ctl|" + k.tIn, te.encode(JSON.stringify(ctl))));
    var done = new Promise(function (ok, no) { self.pending[id] = { ok: ok, no: no }; setTimeout(function () { if (self.pending[id]) { delete self.pending[id]; no(new Error("timeout")); } }, ms || 70000); }), res;
    done.catch(function () {});                                                     // the answer may fail before anyone listens: that is reported by the call itself
    try {
      res = payload ? await fetch(this.base + "/" + k.tIn, { method: "PUT", headers: { "Filename": "m.bin", "Message": sc }, body: await seal(k.kIn, "pk1|att|" + id, payload) }) : await fetch(this.base + "/" + k.tIn, { method: "POST", body: sc });
    } catch (e) { delete this.pending[id]; throw new Error("Cannot reach the relay. Check this phone's internet."); }
    if (res.status === 429) { delete this.pending[id]; throw new Error("The free relay is busy. Wait a minute and try again."); }
    if (!res.ok) { delete this.pending[id]; throw new Error("The relay refused the message (" + res.status + ")."); }
    return done;
  };

  var api = { Mailbox: Mailbox, derive: derive, seal: seal, unseal: unseal, b64u: b64u, unb64u: unb64u };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PKMailbox = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
