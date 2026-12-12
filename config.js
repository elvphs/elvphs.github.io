// Secret Santa settings. Edit these, then reload the page.
window.SANTA = {
  // Paste your Google Apps Script web app URL here (ends in /exec).
  // Leave it empty to run in demo mode: entries stay in this browser only
  // and the secret code is shown on screen instead of emailed.
  apiUrl: "https://script.google.com/macros/s/AKfycbyxy3wZix1hOB6mzx6kGh2vrXYZ4DFwQKBE5SZx5FFu2WZkcUoaXqG-QxG4abHkFLdt/exec",

  // Guesses: change to match your group.
  eventName: "Secret Santa 2026",
  budget: "$25–30",
  exchangeDate: "Friday, December 25",

  // Countdown on the home page (in each visitor's own time zone).
  // Leave countdownTo empty to hide it. Leave signupDeadline empty to skip that line.
  countdownTo: "2026-12-25T00:00",
  signupDeadline: "2026-12-13T23:59",
  drawNote: "Names are drawn once everyone has joined."
};
