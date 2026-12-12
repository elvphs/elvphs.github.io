# Secret Santa site

A magical Christmas Secret Santa page. People open the link, join with their name, email and a wish list (gift names or links), and get a secret code by email. Once the organizer draws names, they use the **Reveal your giftee** tab to see who they are gifting and that person's wish list.

## How it fits together

- **The website** (`index.html`, `style.css`, `app.js`, `config.js`) is static, so it runs on GitHub Pages.
- **The backend** is a Google Sheet with an Apps Script (`backend/Code.gs`). It stores sign-ups, emails codes from your Gmail, draws names and answers code lookups. It's free and needs no server.
- With `apiUrl` empty in `config.js`, the site runs in **demo mode**: nothing is emailed, entries stay in your browser, and a test panel lets you add sample people and draw.

## Setup (about 10 minutes)

1. **Sheet.** Create a new Google Sheet (e.g. "Secret Santa 2026").
2. **Script.** In the Sheet: Extensions > Apps Script. Delete the starter code, paste all of `backend/Code.gs`, and set `SITE_URL` and `EVENT_NAME` at the top. Save.
3. **Deploy.** Deploy > New deployment > type **Web app**. Execute as **Me**, Who has access **Anyone**. Deploy, approve the Google permission prompts (it needs Sheets and "send email as you"), and copy the Web app URL (ends in `/exec`).
4. **Connect the site.** Paste that URL into `apiUrl` in `config.js`. Set the budget, date and event name there too.
5. **Publish.** The site lives in the `elvphs/elvphs.github.io` repo. When ready, make the repo public (Settings > General > Danger zone > Change visibility) and turn on Settings > Pages > Deploy from branch `main` / root. The site appears at `https://elvphs.github.io/`.
6. **Test** with your own email before sharing the link.

If you change `Code.gs` later, use Deploy > Manage deployments > edit > Version: New version, so the same URL picks up the change.

## Running the exchange

- Share the site link. Each person who joins gets an email with a code like `TINSEL-7K3QP`. Joining again with the same email updates their wish list and resends the same code.
- Optional: in the Sheet's last column, list emails someone must not draw (partners, etc.).
- Reload the Sheet to see the **🎅 Secret Santa** menu:
  - **Send invites…**: paste guest emails and it sends them a styled invite from The ElvPHs (set `SIGNUP_DEADLINE` at the top of Code.gs first).
  - **Draw names**: makes one big loop so nobody gets themselves or a simple swap, respects exclusions, and hides the "Gives to" column so you can play too. Sign-ups close after the draw.
  - **Email everyone: names are drawn**: tells everyone to go unwrap.
  - **Resend a code…**: for anyone who lost their email.
  - **Reminders > Send sign-up reminder now…**: a "last call" email to invited people who haven't joined yet. The first time, it asks for your invite list if you sent invites before this existed.
  - **Reminders > Send gift reminder now**: a "got your gift yet?" email to everyone, with their code. Only after the draw.
  - **Reminders > Turn on / Turn off automatic reminders**: sends both reminders by themselves at the times set in `SIGNUP_REMINDER_AT` and `GIFT_REMINDER_AT` at the top of `Code.gs`. Turning them on asks Google for one more permission (to run on a timer).
  - **Undo the draw**: clears matches and reopens sign-ups.

## Making changes

Quick guide to which file does what:

| To change… | Edit | Where it updates |
|---|---|---|
| Event name, budget, exchange date, draw note | `config.js` | Website |
| Page text: headings, labels, intro, tab names | `index.html` | Website |
| Colors, fonts, spacing, gift box look | `style.css` | Website |
| Messages after clicking, critter names, demo samples | `app.js` | Website |
| Email wording, sender name, draw rules | `backend/Code.gs` | Apps Script (redeploy!) |

Website files: edit on GitHub (open the file, click the pencil, commit). The live site updates in about a minute.
`Code.gs`: edit it in the Sheet's **Extensions > Apps Script**, save, then **Deploy > Manage deployments > ✏️ > Version: New version > Deploy**. Copy the change into `backend/Code.gs` here too, so the repo stays in sync.

### Examples

**Change the budget or date** (`config.js`):
```js
budget: "$40",
exchangeDate: "Saturday, December 20",
```

**Change the intro line on the Join tab** (`index.html`, search for `class="lead"`):
```html
<p class="lead">Tell your Santa what would make your season bright. …</p>
```

**Rename the tabs** (`index.html`):
```html
<a href="#join" id="tab-join" role="tab">Join the exchange</a>
<a href="#unwrap" id="tab-unwrap" role="tab">Reveal your giftee</a>
```
If you rename "Reveal your giftee", also update the matching `<h2>` just below the code box and the line in `Code.gs` that says `go to <b>Reveal your giftee</b>`.

**Change the example name in the form** (`index.html`):
```html
placeholder="Cindy Lou Who"
```

**Change the colors** (`style.css`, top of the file):
```css
--night: #0a2a22;   /* background pine green */
--gold: #ffd76a;    /* glow, titles */
--berry: #c8283a;   /* buttons, active tab */
```

**Rename the critters in the sleigh** (`app.js`, search for `CRITTERS`). Keep it 8 names, in this order, because each one matches a drawing:
```js
const CRITTERS = ["Snowman", "Reindeer", "Penguin", "Gingerbread", "Polar bear", "Fox", "Owl", "Elf"];
```

**Change the email sign-off or sender** (`Code.gs`, then redeploy):
```js
name: 'The ElvPHs',                         // sender name (appears twice)
'With love,<br>the ElvPHs 🧝'               // sign-off at the bottom
```

**Change an email subject** (`Code.gs`, then redeploy):
```js
subject: '🎄 Your ' + EVENT_NAME + ' secret code',
```

**Try changes safely:** set `apiUrl: ""` in `config.js` on your own computer and open `index.html` in a browser. It runs in demo mode with a test panel, and nothing is emailed.

## Good to know

- Gmail accounts can send about 100 emails a day through Apps Script, plenty for a group.
- Codes are random enough that guessing is impractical, and wrong guesses are slowed down.
- Anyone with edit access to the Sheet could peek at matches, so keep the Sheet to yourself.

### Countdown
The countdown under the title comes from `countdownTo` and `signupDeadline` in `config.js`. Change the dates there, or set `countdownTo: ""` to hide it.
