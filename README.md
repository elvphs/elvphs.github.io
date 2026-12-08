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
  - **Draw names**: makes one big loop so nobody gets themselves or a simple swap, respects exclusions, and hides the "Gives to" column so you can play too. Sign-ups close after the draw.
  - **Email everyone: names are drawn**: tells everyone to go unwrap.
  - **Resend a code…**: for anyone who lost their email.
  - **Undo the draw**: clears matches and reopens sign-ups.

## Good to know

- Gmail accounts can send about 100 emails a day through Apps Script, plenty for a group.
- Codes are random enough that guessing is impractical, and wrong guesses are slowed down.
- Anyone with edit access to the Sheet could peek at matches, so keep the Sheet to yourself.
