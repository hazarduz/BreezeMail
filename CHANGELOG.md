# Changelog

Each version's section becomes its GitHub Release notes. When you press "Update Now",
BreezeMail shows every section between the version you're running and the latest.

## [0.3.0] - 2026-12-08

- Log in with an email address and password. The first time you open this version, enter your existing password plus the email you'd like to log in with from now on.
- Change your login email or password in Settings → Security.
- Forgotten your login? Set BREEZEMAIL_RESET_LOGIN=true and restart to create a new one (your accounts, emails and articles are kept).
- Settings forms no longer squash up on phones.

## [0.2.0] - 2026-12-07

- Free AI writing with Google Gemini: add a free key from Google AI Studio in Settings → AI writer. BreezeMail picks Google's newest free model automatically, or you can choose one.
- Claude is still available as a paid option, and you can switch between them at any time.
- Clearer messages when an AI key is wrong or the free daily limit runs out.

## [0.1.1] - 2026-12-07

- Deploys as a Portainer stack (or plain docker compose) with no environment variables: BreezeMail and its updater now agree their secret token automatically.
- Data now lives in a named Docker volume (breezemail-data), which works the same in Portainer and on the command line.
- The updater container no longer shows as unhealthy.

## [0.1.0] - 2026-12-07

- First release of BreezeMail as a self-hosted web app (Docker), usable from any browser on Windows, Android or anything else, and installable as an app.
- Password-protected, with email passwords and API keys encrypted on your server.
- Add any number of IMAP email accounts (Gmail, Outlook, Yahoo, iCloud, Zoho, Fastmail and GMX presets, plus auto-detect for custom domains).
- Scans inboxes in the background and sorts mail by sender and topic: Review Code / Key, Game Demo / Playtest, Press Release / News, Event / Interview Invite, Coverage Request, Newsletter, Sale / Promo.
- "I'm interested" marks the email as read and downloads attachments, press kits (Dropbox, Google Drive, OneDrive, press kit pages) and images to the server, plus a one-click zip to your device.
- "Pick up & write" marks the email as read and has Claude draft a post in your own voice, learned from your posts on Controller Nerds.
- Light and dark themes (or follow the system).
- Over-the-air updates from GitHub Releases with the full patch notes since your installed version.
