// Rules of the app. The same file runs in Google Apps Script (live) and in the browser (preview).
// st = {pins:{who:hash}, tokens:{tok:who}, kids:[{id,name}], parents:[{id,name}], price:{short,long}, bad:{n,t}, setup}
// tasks: {"kid|sura": {s, p, at, ...}}   money is in fils (1 BD = 1000)
// s: 0 not started, 1 recording sent, 2 record again, 3 waiting for the spoken test, 4 passed (questions open), 5 finished
var CORE = (function () {
  function fail(m) { var e = new Error(m); e.user = true; throw e; }
  function price(st, n) { return n >= 93 ? st.price.short : st.price.long; }
  function money(st, tasks, pays, kid) {
    var cash = 0, locked = 0, paid = 0, done = 0, passed = 0;
    for (var k in tasks) {
      var a = k.split('|'), t = tasks[k]; if (a[0] !== kid) continue;
      if (t.s === 3) locked += Math.round(t.p * 0.4);
      if (t.s >= 4) { cash += Math.round(t.p * 0.8); passed++; }
      if (t.s === 5) { cash += Math.round(t.p * 0.05 * t.right); done++; }
    }
    pays.forEach(function (p) { if (p.kid === kid) paid += p.fils; });
    return { cash: cash, locked: locked, paid: paid, jar: cash - paid, passed: passed, done: done };
  }
  function who(st, tok) {
    var w = st.tokens[tok]; if (!w) fail('LOGIN');
    var kid = st.kids.filter(function (k) { return k.id === w; })[0];
    var par = st.parents.filter(function (k) { return k.id === w; })[0];
    if (!kid && !par) fail('LOGIN');
    return { id: w, name: (kid || par).name, parent: !!par };
  }
  function view(db, me) {
    var st = db.st, out = { me: me, now: db.now(), price: st.price, kids: [], total: 0 };
    for (var n = 78; n <= 114; n++) out.total += price(st, n);
    st.kids.forEach(function (k) {
      if (!me.parent && me.id !== k.id) return;
      var ts = {};
      for (var key in db.tasks) {
        var a = key.split('|'); if (a[0] !== k.id) continue;
        var t = JSON.parse(JSON.stringify(db.tasks[key]));
        if (!me.parent) { delete t.right; if (t.ans) t.ans = t.ans.length; delete t.by; delete t.file; }
        ts[a[1]] = t;
      }
      out.kids.push({ id: k.id, name: k.name, tasks: ts, money: money(st, db.tasks, db.pays, k.id),
        pays: db.pays.filter(function (p) { return p.kid === k.id; }) });
    });
    if (me.parent) out.parents = st.parents;
    return out;
  }
  function pinOk(p, len) { return typeof p === 'string' && new RegExp('^\\d{' + len + '}$').test(p); }
  function run(db, r) {
    var st = db.st, now = db.now();
    if (r.a === 'hello') return { setup: !st.setup };
    if (r.a === 'setup') {
      if (st.setup) fail('The app is already set up. Please enter your PIN.');
      saveFamily(db, r); st.setup = now;
      var tk = db.token(); st.tokens[tk] = st.parents[0].id; db.save(); 
      return { token: tk, view: view(db, who(st, tk)) };
    }
    if (r.a === 'login') {
      if (st.bad && st.bad.n >= 12 && now - st.bad.t < 9e5) fail('Too many wrong PINs. Please wait 15 minutes.');
      var h = db.hash(String(r.pin || '')), w = null;
      for (var id in st.pins) if (st.pins[id] === h) w = id;
      if (!w) { st.bad = { n: (st.bad && now - st.bad.t < 9e5 ? st.bad.n : 0) + 1, t: now }; db.save(); fail('That PIN is not right. Try again.'); }
      st.bad = null; var tok = db.token(); st.tokens[tok] = w; db.save();
      return { token: tok, view: view(db, who(st, tok)) };
    }
    var me = who(st, r.token);
    if (r.a === 'logout') { delete st.tokens[r.token]; db.save(); return {}; }
    if (r.a === 'view') return view(db, me);
    if (r.a === 'pay' || r.a === 'settings') {
      if (!me.parent) fail('Only a parent can do this.');
      if (r.a === 'settings') { saveFamily(db, r); db.save(); return view(db, me); }
      if (!st.kids.some(function (k) { return k.id === r.kid; })) fail('Unknown child.');
      var f = Math.round(Number(r.fils)), jar = money(st, db.tasks, db.pays, r.kid).jar;
      if (!(f > 0)) fail('Enter an amount.');
      if (f > jar) fail('That is more than the money in the jar.');
      db.addPay({ kid: r.kid, fils: f, at: now, by: me.name }); return view(db, me);
    }
    var kid = me.parent ? r.kid : me.id, n = Number(r.n);
    if (!st.kids.some(function (k) { return k.id === kid; }) || !(n >= 78 && n <= 114 && n % 1 === 0)) fail('Unknown sura.');
    var key = kid + '|' + n, t = db.tasks[key] || { s: 0 };
    if (r.a === 'audio') { if (!t.file) fail('There is no recording.'); return db.getAudio(t.file); }
    if (r.a === 'open') { if (!me.parent && !t.open) { t.open = now; db.put(key, t); } return view(db, me); }
    if (r.a === 'record') {
      if (me.parent) fail('Only the child can send a recording.');
      if (t.s > 2) fail('This recording is already accepted.');
      var old = t.file; t.file = db.putAudio(me.name, n, r.data, r.mime); t.secs = Math.round(r.secs || 0);
      t.s = 1; t.sent = now; delete t.note; db.put(key, t); if (old) db.delAudio(old); return view(db, me);
    }
    if (r.a === 'quiz') {
      if (me.parent) fail('Only the child can answer.');
      if (t.s !== 4) fail(t.s === 5 ? 'You already answered these questions.' : 'The questions open after your spoken test.');
      var a = r.ans; if (!Array.isArray(a) || a.length !== 4 || a.some(function (x) { return [0, 1, 2].indexOf(x) < 0; })) fail('Please answer all four questions.');
      t.ans = a; t.right = a.filter(function (x) { return x === 0; }).length; t.s = 5; t.fin = now; db.put(key, t); return view(db, me);
    }
    if (!me.parent) fail('Only a parent can do this.');
    if (r.a === 'accept') {
      if (t.s > 2) fail('Already accepted.');
      t.s = 3; t.p = price(st, n); t.ok = now; t.by = me.name; delete t.note; db.put(key, t); return view(db, me);
    }
    if (r.a === 'redo') {
      if (t.s !== 1) fail('There is no new recording to send back.');
      t.s = 2; t.note = String(r.note || '').slice(0, 300); db.put(key, t); return view(db, me);
    }
    if (r.a === 'verbal') {
      if (t.s !== 3) fail('Accept the recording first.');
      t.tries = (t.tries || 0) + 1;
      if (r.pass) { t.s = 4; t.pass = now; t.by = me.name; delete t.note; } else t.note = String(r.note || '').slice(0, 300);
      db.put(key, t); return view(db, me);
    }
    if (r.a === 'undo') {
      if (t.s < 3) fail('Nothing to undo.');
      var before = money(st, db.tasks, db.pays, kid), was = JSON.parse(JSON.stringify(t));
      if (t.s === 5) { t.s = 4; delete t.ans; delete t.right; delete t.fin; }
      else if (t.s === 4) { t.s = 3; delete t.pass; }
      else { t.s = t.file ? 1 : 0; delete t.p; delete t.ok; }
      db.tasks[key] = t;
      if (money(st, db.tasks, db.pays, kid).jar < 0) { db.tasks[key] = was; fail('This money was already paid in cash, so it cannot be undone.'); }
      db.put(key, t); return view(db, me);
    }
    fail('Unknown action.');
  }
  function saveFamily(db, r) {
    var st = db.st, seen = {}, first = !st.setup, pins = {};
    function people(list, pre, len, max) {
      if (!Array.isArray(list) || !list.length || list.length > max) fail('Check the names.');
      return list.map(function (x, i) {
        var id = pre + (i + 1), name = String(x.name || '').trim().slice(0, 24); if (!name) fail('Every person needs a name.');
        if (x.pin) { if (!pinOk(x.pin, len)) fail(name + ' needs a PIN of ' + len + ' numbers.'); pins[id] = db.hash(x.pin); }
        else if (first || !st.pins[id]) fail(name + ' needs a PIN of ' + len + ' numbers.'); else pins[id] = st.pins[id];
        if (seen[pins[id]]) fail('Two people have the same PIN. Each PIN must be different.'); seen[pins[id]] = 1;
        return { id: id, name: name };
      });
    }
    var kids = people(r.kids, 'k', 4, 6), parents = people(r.parents, 'p', 4, 4);
    if (st.kids && kids.length < st.kids.length) fail('A child cannot be removed.');
    var s = Math.round(Number(r.price.short)), l = Math.round(Number(r.price.long));
    if (!(s >= 100 && s <= 50000 && l >= 100 && l <= 50000)) fail('A sura price must be between 0.100 and 50 BD.');
    for (var tok in st.tokens) if (st.pins[st.tokens[tok]] !== pins[st.tokens[tok]]) { if (tok !== r.token) delete st.tokens[tok]; }
    st.kids = kids; st.parents = parents; st.price = { short: s, long: l }; st.pins = pins;
  }
  return { run: run, money: money };
})();
