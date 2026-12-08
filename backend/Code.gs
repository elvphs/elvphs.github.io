/**
 * Secret Santa backend: Google Sheet + Apps Script.
 * Stores sign-ups, emails each person a secret code, draws names,
 * and answers "who did I get?" for a valid code.
 *
 * Setup is in README.md. In short: make a Google Sheet, open
 * Extensions > Apps Script, paste this file, set SITE_URL below,
 * then Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 */

const SITE_URL = 'https://elvphs.github.io/'; // where people unwrap their person
const EVENT_NAME = 'Secret Santa 2026';
const SHEET_NAME = 'Participants';
const HEADERS = ['Joined', 'Name', 'Email', 'Wish list', 'Hints', 'Secret code', 'Gives to (email)', "Can't draw (emails, comma separated)"];
const COL = { joined: 0, name: 1, email: 2, items: 3, notes: 4, code: 5, givesTo: 6, exclude: 7 };

/* ---------------- web app ---------------- */

function doGet() {
  return ContentService.createTextOutput('The Secret Santa elves are awake.');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    if (req.action === 'signup') out = signup_(req);
    else if (req.action === 'reveal') out = reveal_(req);
    else if (req.action === 'count') { const rows = rows_(sheet_()); out = { ok: true, count: rows.length, names: rows.map(function (r) { return r[COL.name]; }), drawn: isDrawn_(rows) }; }
    else out = { ok: false, error: 'Unknown request.' };
  } catch (err) {
    out = { ok: false, error: 'The elves dropped something: ' + (err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function signup_(req) {
  const name = clean_(req.name, 60);
  const email = clean_(req.email, 120).toLowerCase();
  const notes = clean_(req.notes, 500);
  const items = (Array.isArray(req.items) ? req.items : []).map(function (x) { return clean_(x, 300); }).filter(String).slice(0, 10);
  if (!name) return { ok: false, error: 'Santa needs your name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "That email doesn't look quite right." };
  if (!items.length) return { ok: false, error: 'Add at least one wish.' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_();
    const rows = rows_(sh);
    if (isDrawn_(rows)) return { ok: false, error: 'Names have already been drawn, so sign-ups are closed. Ask the organizer!' };

    const i = rows.findIndex(function (r) { return String(r[COL.email]).toLowerCase() === email; });
    let code, updated = i >= 0;
    if (updated) {
      code = rows[i][COL.code];
      sh.getRange(i + 2, COL.name + 1, 1, 3).setValues([[name, email, JSON.stringify(items)]]);
      sh.getRange(i + 2, COL.notes + 1).setValue(notes);
    } else {
      const used = rows.map(function (r) { return r[COL.code]; });
      do { code = makeCode_(); } while (used.indexOf(code) >= 0);
      sh.appendRow([new Date(), name, email, JSON.stringify(items), notes, code, '', '']);
    }
    sendCode_(name, email, code, updated);
    return { ok: true, updated: updated };
  } finally {
    lock.releaseLock();
  }
}

function reveal_(req) {
  const code = clean_(req.code, 20).toUpperCase();
  const rows = rows_(sheet_());
  const me = rows.find(function (r) { return String(r[COL.code]).toUpperCase() === code; });
  if (!me) {
    Utilities.sleep(800); // slows down guessing
    return { ok: false, error: "That code doesn't match any elf on our list. Check your email and try again." };
  }
  if (!me[COL.givesTo]) return { ok: true, drawn: false, you: me[COL.name] };
  const them = rows.find(function (r) { return String(r[COL.email]).toLowerCase() === String(me[COL.givesTo]).toLowerCase(); });
  if (!them) return { ok: false, error: 'Your match went missing. Please tell the organizer.' };
  return {
    ok: true, drawn: true, you: me[COL.name],
    recipient: { name: them[COL.name], items: parseItems_(them[COL.items]), notes: them[COL.notes] }
  };
}

/* ---------------- organizer menu in the Sheet ---------------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🎅 Secret Santa')
    .addItem('Draw names', 'drawNames')
    .addItem('Email everyone: names are drawn', 'emailDrawDone')
    .addItem('Resend a code…', 'resendCode')
    .addSeparator()
    .addItem('Undo the draw', 'resetDraw')
    .addToUi();
  sheet_();
}

function drawNames() {
  const ui = SpreadsheetApp.getUi();
  const sh = sheet_();
  const rows = rows_(sh);
  if (rows.length < 3) return ui.alert('You need at least 3 people to draw names.');
  if (isDrawn_(rows) && ui.alert('Names are already drawn. Draw again from scratch?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;

  const emails = rows.map(function (r) { return String(r[COL.email]).toLowerCase(); });
  const dup = emails.find(function (e, i) { return emails.indexOf(e) !== i; });
  if (dup) return ui.alert(dup + ' is in the list twice. Delete one of the rows, then draw again.');
  const people = rows.map(function (r) {
    return {
      email: String(r[COL.email]).toLowerCase(),
      no: String(r[COL.exclude] || '').toLowerCase().split(/[,;\s]+/).filter(String)
    };
  });
  // Shuffle into one big loop (A gives to B, B to C, ... last to A).
  // Nobody gets themselves and nobody simply swaps with one person.
  for (let tries = 0; tries < 5000; tries++) {
    const order = people.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = order[i]; order[i] = order[j]; order[j] = t;
    }
    const ok = order.every(function (p, i) {
      const next = order[(i + 1) % order.length].email;
      return next !== p.email && p.no.indexOf(next) < 0; // never yourself, never an exclusion
    });
    if (!ok) continue;
    const givesTo = {};
    order.forEach(function (p, i) { givesTo[p.email] = order[(i + 1) % order.length].email; });
    sh.hideColumns(COL.givesTo + 1); // so the organizer doesn't spoil their own surprise
    sh.getRange(2, COL.givesTo + 1, rows.length, 1).setValues(people.map(function (p) { return [givesTo[p.email]]; }));
    return ui.alert('Names drawn for ' + rows.length + ' people. 🎁\n\nNext: use "Email everyone: names are drawn" so people know to check. The "Gives to" column is now hidden so you do not spoil your own surprise.');
  }
  ui.alert("Couldn't find a draw that respects everyone's exclusions. Loosen the \"Can't draw\" column and try again.");
}

function emailDrawDone() {
  const ui = SpreadsheetApp.getUi();
  const rows = rows_(sheet_());
  if (!isDrawn_(rows)) return ui.alert('Draw names first.');
  if (ui.alert('Email all ' + rows.length + ' people that names are drawn?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  rows.forEach(function (r) {
    MailApp.sendEmail({
      to: r[COL.email], name: 'The ElvPHs', subject: '🎁 ' + EVENT_NAME + ': names are drawn!',
      htmlBody: letter_(r[COL.name], '<p>The names are out of the hat! Go to <a href="' + SITE_URL + '#unwrap">' + SITE_URL + '</a> and reveal your giftee with your secret code:</p>' + codeBlock_(r[COL.code]))
    });
  });
  ui.alert('Sent ' + rows.length + ' emails.');
}

function resendCode() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('Resend a secret code', 'Email address of the person:', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const email = res.getResponseText().trim().toLowerCase();
  const r = rows_(sheet_()).find(function (x) { return String(x[COL.email]).toLowerCase() === email; });
  if (!r) return ui.alert('Nobody with that email has joined.');
  sendCode_(r[COL.name], r[COL.email], r[COL.code], true);
  ui.alert('Code resent to ' + email + '.');
}

function resetDraw() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Clear all matches so people can join again?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const sh = sheet_();
  const n = sh.getLastRow() - 1;
  if (n > 0) sh.getRange(2, COL.givesTo + 1, n, 1).clearContent();
}

/* ---------------- helpers ---------------- */

function sendCode_(name, email, code, again) {
  MailApp.sendEmail({
    to: email, name: 'The ElvPHs',
    subject: '🎄 Your ' + EVENT_NAME + ' secret code',
    htmlBody: letter_(name,
      '<p>' + (again ? 'Your wish list is updated. ' : 'Your wish has reached the North Pole! ') +
      'Here is your secret code. Keep it safe and don\'t share it:</p>' + codeBlock_(code) +
      '<p>Once names are drawn, open <a href="' + SITE_URL + '#unwrap">' + SITE_URL + '</a>, go to <b>Reveal your giftee</b>, and enter your code to see who you are gifting.</p>')
  });
}

function letter_(name, body) {
  return '<div style="font-family:Georgia,serif;max-width:520px;margin:auto;padding:28px;background:#0a2a22;color:#fbf5e6;border-radius:18px">' +
    '<h1 style="color:#ffd76a;font-size:30px;margin:0 0 12px;text-align:center">✨ ' + esc_(EVENT_NAME) + ' ✨</h1>' +
    '<p>Dear ' + esc_(name) + ',</p>' + body + '<p style="color:#c9d8cf">With love,<br>the ElvPHs 🧝</p></div>';
}

function codeBlock_(code) {
  return '<p style="text-align:center;font:bold 26px monospace;letter-spacing:3px;color:#ffd76a;border:2px dashed #ffd76a;border-radius:12px;padding:14px">' + esc_(code) + '</p>';
}

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function rows_(sh) {
  const n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, HEADERS.length).getValues() : [];
}

function isDrawn_(rows) {
  return rows.some(function (r) { return r[COL.givesTo]; });
}

function parseItems_(v) {
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : [String(v)]; } catch (e) { return String(v).split('\n').filter(String); }
}

function makeCode_() {
  const words = ['TINSEL', 'COCOA', 'SLEIGH', 'HOLLY', 'GARLAND', 'COMET', 'VIXEN', 'SNOWY', 'JINGLE', 'MISTLE', 'GINGER', 'FROSTY', 'PINE', 'CANDY', 'STAR', 'RUDOLPH'];
  const alpha = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = words[Math.floor(Math.random() * words.length)] + '-';
  for (let i = 0; i < 5; i++) s += alpha[Math.floor(Math.random() * alpha.length)];
  return s;
}

function clean_(v, max) {
  return String(v == null ? '' : v).trim().slice(0, max);
}

function esc_(s) {
  return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}
