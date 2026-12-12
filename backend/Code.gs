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
const BUDGET = '$25–30';
const EXCHANGE_DATE = 'Friday, December 25';
const SIGNUP_DEADLINE = 'Sunday, December 13'; // shown in the invite email
// Automatic reminders (Sheet menu > Reminders > Turn on automatic reminders).
// Times use this script's time zone (Project Settings in Apps Script).
const SIGNUP_REMINDER_AT = '2026-12-13T10:00:00'; // "last call" to invited people who haven't joined
const GIFT_REMINDER_AT = '2026-12-20T10:00:00';   // "got your gift yet?" to everyone, after the draw
const EXCHANGE_DAY = '2026-12-25T00:00:00';       // used to count the days left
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
    else if (req.action === 'message') out = message_(req);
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

const MSG_SHEET = 'Messages';
const MSG_DAILY_LIMIT = 15;

// Anonymous messages: a Santa asks their giftee, or a giftee answers their Santa.
// The email comes from the ElvPHs, so neither side sees the other's address.
function message_(req) {
  const code = clean_(req.code, 20).toUpperCase();
  const text = clean_(req.text, 1000);
  const dir = req.dir === 'toSanta' ? 'toSanta' : 'toGiftee';
  if (!text) return { ok: false, error: 'Write a message first.' };
  const rows = rows_(sheet_());
  const me = rows.find(function (r) { return String(r[COL.code]).toUpperCase() === code; });
  if (!me) { Utilities.sleep(800); return { ok: false, error: "That code doesn't match any elf on our list. Check your email and try again." }; }
  if (!isDrawn_(rows)) return { ok: false, error: "Names haven't been drawn yet, so there's nobody to message. Check back after the draw!" };
  const myEmail = String(me[COL.email]).toLowerCase();
  const to = dir === 'toGiftee'
    ? rows.find(function (r) { return String(r[COL.email]).toLowerCase() === String(me[COL.givesTo]).toLowerCase(); })
    : rows.find(function (r) { return String(r[COL.givesTo]).toLowerCase() === myEmail; });
  if (!to) return { ok: false, error: 'Your match went missing. Please tell the organizer.' };

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const log = msgSheet_();
    const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
    const n = log.getLastRow() > 1 ? log.getRange(2, 1, log.getLastRow() - 1, 2).getValues().filter(function (r) {
      return Utilities.formatDate(new Date(r[0]), Session.getScriptTimeZone(), 'yyyy-MM-dd') === today && String(r[1]).toLowerCase() === myEmail;
    }).length : 0;
    if (n >= MSG_DAILY_LIMIT) return { ok: false, error: "That's a lot of messages for one day! The elves need a rest. Try again tomorrow." };

    const quote = '<blockquote style="margin:16px 0;padding:14px 16px;background:rgba(255,215,106,.1);border-left:4px solid #ffd76a;border-radius:8px;white-space:pre-wrap">' + esc_(text) + '</blockquote>';
    const howTo = '<p>To reply, go to <a href="' + SITE_URL + '#ask" style="color:#ffd76a">' + SITE_URL + '#ask</a>, choose <b>' +
      (dir === 'toGiftee' ? 'Answer my Santa' : 'Ask my giftee') + '</b>, and enter your secret code.</p>' +
      '<p style="color:#c9d8cf;font-size:13px">Please don\'t reply to this email directly. Replies here don\'t go to your ' + (dir === 'toGiftee' ? 'Santa' : 'giftee') + ' and won\'t stay anonymous.</p>';
    const intro = dir === 'toGiftee'
      ? '<p>Psst! Your Secret Santa has a question for you:</p>'
      : '<p>Good news! Your giftee answered your message:</p>';
    MailApp.sendEmail({
      to: to[COL.email], name: 'The ElvPHs',
      subject: dir === 'toGiftee' ? '🎅 Your Secret Santa has a question' : '🎁 Your giftee replied',
      htmlBody: letter_(to[COL.name], intro + quote + howTo)
    });
    log.appendRow([new Date(), myEmail, dir]); // only what the daily limit needs, so the log can't spoil who has whom
    return { ok: true, toName: dir === 'toGiftee' ? to[COL.name] : 'your Secret Santa' };
  } finally {
    lock.releaseLock();
  }
}

function msgSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(MSG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(MSG_SHEET);
    sh.getRange(1, 1, 1, 3).setValues([['Sent', 'From (email)', 'Direction']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.hideSheet();
  }
  return sh;
}

/* ---------------- organizer menu in the Sheet ---------------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🎅 Secret Santa')
    .addItem('Send invites…', 'sendInvites')
    .addSeparator()
    .addItem('Draw names', 'drawNames')
    .addItem('Email everyone: names are drawn', 'emailDrawDone')
    .addItem('Resend a code…', 'resendCode')
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu('Reminders')
      .addItem('Send sign-up reminder now…', 'sendSignupReminder')
      .addItem('Send gift reminder now', 'sendGiftReminder')
      .addSeparator()
      .addItem('Turn on automatic reminders', 'turnOnReminders')
      .addItem('Turn off automatic reminders', 'turnOffReminders'))
    .addSeparator()
    .addItem('Undo the draw', 'resetDraw')
    .addToUi();
  sheet_();
}

function sendInvites() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('Send invites', 'Paste the email addresses to invite, separated by commas, spaces or new lines:', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;
  const emails = res.getResponseText().split(/[\s,;]+/).map(function (e) { return e.trim().toLowerCase(); })
    .filter(function (e, i, a) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && a.indexOf(e) === i; });
  if (!emails.length) return ui.alert('No valid email addresses found.');
  const left = MailApp.getRemainingDailyQuota();
  if (emails.length > left) return ui.alert('Google lets you send ' + left + ' more emails today, but you listed ' + emails.length + '. Send fewer now and the rest tomorrow.');
  if (ui.alert('Send the invite to ' + emails.length + ' people?\n\n' + emails.join(', '), ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  emails.forEach(function (to) {
    MailApp.sendEmail({ to: to, name: 'The ElvPHs', subject: "🎄 You're invited to " + EVENT_NAME + '!', htmlBody: inviteHtml_() });
  });
  rememberInvites_(emails);
  ui.alert('Invites sent to ' + emails.length + ' people. 🎁');
}

function inviteHtml_() {
  const li = 'style="margin:0 0 10px"';
  const body =
    '<p>It\'s that time of year again, and you\'re invited to our Secret Santa gift exchange! 🎁</p>' +
    '<p style="text-align:center;margin:22px 0"><a href="' + SITE_URL + '" style="display:inline-block;background:#c8283a;color:#fff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:12px;border:1px solid #ffd76a">Join the exchange</a></p>' +
    '<p style="color:#ffd76a;font-weight:bold;margin-bottom:6px">How it works</p><ol style="padding-left:20px;margin-top:0">' +
    '<li ' + li + '>Go to <a href="' + SITE_URL + '" style="color:#ffd76a">' + SITE_URL + '</a> and click <b>Join the exchange</b>.</li>' +
    '<li ' + li + '>Enter your name, your email and a few gift ideas (or links to things you\'d love).</li>' +
    '<li ' + li + '>You\'ll get an email from <b>The ElvPHs</b> with your secret code. Keep it safe! (Peek in spam if you don\'t see it.)</li>' +
    '<li ' + li + '>Once everyone has joined, names are drawn and you\'ll hear from us. Then open <b>Reveal your giftee</b>, enter your code, and see who you\'re shopping for and their wish list.</li></ol>' +
    '<p style="background:rgba(255,215,106,.1);border-radius:12px;padding:12px 14px">✏️ <b>Changed your mind about a gift?</b> Fill out the form again with the same email. Your new wish list replaces the old one and your code stays the same. You can make changes any time before names are drawn.</p>' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;margin:18px 0;text-align:center"><tr>' +
    '<td style="padding:10px;border:1px dashed #ffd76a;border-radius:12px"><div style="color:#c9d8cf;font-size:13px">Budget</div><div style="color:#ffd76a;font-size:20px;font-weight:bold">' + esc_(BUDGET) + '</div></td>' +
    '<td style="width:10px"></td>' +
    '<td style="padding:10px;border:1px dashed #ffd76a;border-radius:12px"><div style="color:#c9d8cf;font-size:13px">Sign up by</div><div style="color:#ffd76a;font-size:16px;font-weight:bold">' + esc_(SIGNUP_DEADLINE) + '</div></td>' +
    '<td style="width:10px"></td>' +
    '<td style="padding:10px;border:1px dashed #ffd76a;border-radius:12px"><div style="color:#c9d8cf;font-size:13px">Gift exchange</div><div style="color:#ffd76a;font-size:16px;font-weight:bold">' + esc_(EXCHANGE_DATE) + '</div></td>' +
    '</tr></table>' +
    '<p>You can watch everyone hop into the sleigh on the site as they join. Can\'t wait to see who\'s in!</p>';
  return letter_('friend', body).replace('<p>Dear friend,</p>', '<p>Hi there!</p>');
}

/* ---------------- reminders ---------------- */

const INVITE_SHEET = 'Invites';

// Keeps a hidden list of everyone invited, so the sign-up reminder knows who hasn't joined.
function rememberInvites_(emails) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(INVITE_SHEET);
  if (!sh) {
    sh = ss.insertSheet(INVITE_SHEET);
    sh.getRange(1, 1, 1, 2).setValues([['Invited (email)', 'When']]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.hideSheet();
  }
  const have = invited_();
  emails.filter(function (e) { return have.indexOf(e) < 0; }).forEach(function (e) { sh.appendRow([e, new Date()]); });
}

function invited_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(INVITE_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]).trim().toLowerCase(); }).filter(String);
}

// Asks for the invite list once if invites went out before this feature existed.
function askForInvites_(ui) {
  if (invited_().length) return true;
  const res = ui.prompt('Who did you invite?', "I don't have your invite list yet. Paste the email addresses you invited (commas, spaces or new lines). People who already joined are skipped automatically.", ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return false;
  const emails = res.getResponseText().split(/[\s,;]+/).map(function (e) { return e.trim().toLowerCase(); })
    .filter(function (e, i, a) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && a.indexOf(e) === i; });
  if (!emails.length) { ui.alert('No valid email addresses found.'); return false; }
  rememberInvites_(emails);
  return true;
}

function notJoinedYet_() {
  const joined = rows_(sheet_()).map(function (r) { return String(r[COL.email]).toLowerCase(); });
  return invited_().filter(function (e) { return joined.indexOf(e) < 0; });
}

function signupReminderSend_(emails) {
  emails.forEach(function (to) {
    MailApp.sendEmail({ to: to, name: 'The ElvPHs', subject: '⏳ Last call for ' + EVENT_NAME + '!', htmlBody: signupReminderHtml_() });
  });
}

function signupReminderHtml_() {
  const body =
    '<p>The sleigh is almost full, and there\'s still a seat with your name on it! 🛷</p>' +
    '<p>Sign-ups for ' + esc_(EVENT_NAME) + ' close on <b style="color:#ffd76a">' + esc_(SIGNUP_DEADLINE) + '</b>. It only takes a minute: add your name, your email and a few gift ideas.</p>' +
    '<p style="text-align:center;margin:22px 0"><a href="' + SITE_URL + '" style="display:inline-block;background:#c8283a;color:#fff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:12px;border:1px solid #ffd76a">Join the exchange</a></p>' +
    '<p style="color:#c9d8cf;font-size:13px">Budget ' + esc_(BUDGET) + ' · Gift exchange on ' + esc_(EXCHANGE_DATE) + '. Not joining this year? No worries, just ignore this email.</p>';
  return letter_('friend', body).replace('<p>Dear friend,</p>', '<p>Hi there!</p>');
}

function giftReminderSend_(rows) {
  const days = daysLeft_();
  rows.forEach(function (r) {
    MailApp.sendEmail({
      to: r[COL.email], name: 'The ElvPHs',
      subject: '🎁 ' + (days > 1 ? days + ' days' : days === 1 ? '1 day' : 'Almost time') + ' until ' + EVENT_NAME + '!',
      htmlBody: giftReminderHtml_(r[COL.name], r[COL.code], days)
    });
  });
}

function giftReminderHtml_(name, code, days) {
  const when = days > 1 ? 'only <b style="color:#ffd76a">' + days + ' days</b> away' : days === 1 ? '<b style="color:#ffd76a">tomorrow</b>' : 'almost here';
  return letter_(name,
    '<p>The gift exchange is ' + when + ' (' + esc_(EXCHANGE_DATE) + ')! Have you found something for your giftee yet? 🎄</p>' +
    '<p>Need a reminder of who it is, or another peek at their wish list? Go to <a href="' + SITE_URL + '#unwrap" style="color:#ffd76a">' + SITE_URL + '</a>, open <b>Reveal your giftee</b> and enter your code:</p>' +
    codeBlock_(code) +
    '<p>Stuck on a size or a color? Use the <b>Ask anonymously</b> tab and the ElvPHs will pass your question along without saying who it\'s from.</p>' +
    '<p style="color:#c9d8cf;font-size:13px">Budget ' + esc_(BUDGET) + '. Already wrapped and ready? You\'re a star ⭐ Ignore this email.</p>');
}

function daysLeft_() {
  const tz = Session.getScriptTimeZone();
  const today = new Date(Utilities.formatDate(new Date(), tz, "yyyy-MM-dd'T'00:00:00"));
  return Math.max(0, Math.round((new Date(EXCHANGE_DAY) - today) / 86400000));
}

function sendSignupReminder() {
  const ui = SpreadsheetApp.getUi();
  if (isDrawn_(rows_(sheet_()))) return ui.alert('Names are already drawn, so sign-ups are closed.');
  if (!askForInvites_(ui)) return;
  const to = notJoinedYet_();
  if (!to.length) return ui.alert('Everyone you invited has already joined! 🎉');
  if (ui.alert('Send the "last call" reminder to ' + to.length + " people who haven't joined yet?\n\n" + to.join(', '), ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  signupReminderSend_(to);
  ui.alert('Reminder sent to ' + to.length + ' people.');
}

function sendGiftReminder() {
  const ui = SpreadsheetApp.getUi();
  const rows = rows_(sheet_());
  if (!isDrawn_(rows)) return ui.alert('Draw names first.');
  if (ui.alert('Send the "got your gift yet?" reminder to all ' + rows.length + ' people?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  giftReminderSend_(rows);
  ui.alert('Reminder sent to ' + rows.length + ' people.');
}

function turnOnReminders() {
  const ui = SpreadsheetApp.getUi();
  const now = new Date(), a = new Date(SIGNUP_REMINDER_AT), b = new Date(GIFT_REMINDER_AT);
  const fmt = function (d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), "EEEE, MMMM d 'at' h:mm a"); };
  const plan = [];
  if (a > now) { if (!askForInvites_(ui)) return; plan.push('Sign-up "last call": ' + fmt(a) + " (only to invited people who haven't joined)"); }
  if (b > now) plan.push('Gift reminder: ' + fmt(b) + ' (everyone, only if names are drawn)');
  if (!plan.length) return ui.alert('Both reminder times have already passed. Change SIGNUP_REMINDER_AT and GIFT_REMINDER_AT at the top of the script.');
  if (ui.alert('Turn on these automatic reminders?\n\n' + plan.join('\n'), ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  clearReminderTriggers_();
  if (a > now) ScriptApp.newTrigger('autoSignupReminder').timeBased().at(a).create();
  if (b > now) ScriptApp.newTrigger('autoGiftReminder').timeBased().at(b).create();
  ui.alert('Reminders are on. ⏰ You can turn them off from the same menu.');
}

function turnOffReminders() {
  const n = clearReminderTriggers_();
  SpreadsheetApp.getUi().alert(n ? 'Automatic reminders are off.' : 'No automatic reminders were on.');
}

function clearReminderTriggers_() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['autoSignupReminder', 'autoGiftReminder'].indexOf(t.getHandlerFunction()) >= 0) { ScriptApp.deleteTrigger(t); n++; }
  });
  return n;
}

// Run by the timers above. They check again at send time, so nothing goes out at the wrong moment.
function autoSignupReminder() {
  if (isDrawn_(rows_(sheet_()))) return;
  const to = notJoinedYet_();
  if (to.length) signupReminderSend_(to);
}

function autoGiftReminder() {
  const rows = rows_(sheet_());
  if (isDrawn_(rows)) giftReminderSend_(rows);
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
    '<p style="text-align:center;margin:0 0 6px"><img src="' + SITE_URL + 'elf.png" width="96" height="96" alt="The ElvPHs" style="border-radius:50%"></p>' +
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
