# Changelog

Each version's section becomes its GitHub Release notes. When you press "Update Now",
BreezeMail shows every section between the version you're running and the latest.

## [0.21.0] - 2026-12-15

- New WordPress drafts button on the Articles page opens your site's draft posts in WordPress admin

## [0.20.1] - 2026-12-15

- The embargo banner now sits just above the email, under any press kit links
- The quoted line no longer starts with a stray bullet or quote mark

## [0.20.0] - 2026-12-15

- Embargo warning: a soft red banner at the top of any email that mentions an embargo, quoting the line that says when it lifts
- No banner when the email says there isn't one ("No embargo", "There is no embargo", "Embargo: none" and so on)
- Articles written from an embargoed email show the same warning

## [0.19.0] - 2026-12-15

- Removed the 20-word sentence limit: the AI writer goes back to mixing short punchy sentences with longer ones, in the rhythm of your own posts
- Articles no longer highlight long sentences or show the sentence-length note

## [0.18.0] - 2026-12-15

- Pick up starts the AI draft straight away: the press kit now downloads at the same time instead of first
- Claude has a new Writing speed setting: Quick (now the default, faster than before), Careful, or Fast mode (up to 2.5× faster, at twice the price)
- Drafts with Ollama start sooner, as BreezeMail sends it a shorter set of your posts to copy your style from

## [0.17.0] - 2026-12-15

- Double-click an email in Mail to open it in its own large window, like a desktop mail app
- Reply, forward, star, pin, move, delete and Pick up all work from that window; close it with the X, Escape or a click outside it

## [0.16.2] - 2026-12-10

- Shift-click emails in Mail to select a whole run of them at once; Ctrl-click (Cmd on a Mac) adds one more
- Press Delete to delete the selected emails, or Escape to clear the selection

## [0.16.1] - 2026-12-10

- Emails now open at their full size straight away, instead of in a short box until every image has downloaded
- An open email no longer jumps back to a short box when the list refreshes

## [0.16.0] - 2026-12-10

- Collapse an account's folders in Mail with the arrow beside its name (remembered between visits)
- Show 50, 100, 250 or 500 emails a page, so you can select lots at once and clear them out
- Pin emails to the top of a folder; pins follow an email when you move it
- New Starred filter, and star or pin several selected emails at once

## [0.15.0] - 2026-12-10

- New Mail section: a full webmail client for every account, with folders, search, reply, reply all, forward, compose with attachments, star, mark unread, move to folder and delete
- Connect Gmail with the new Add Gmail button (uses a Google app password)
- Pick up & write, I'm interested and Send to WordPress work from any email you open in Mail
- Smart features switch per account: turn it off for personal inboxes so they're never scanned and the press actions don't appear
- Outgoing (SMTP) server can be set per account

## [0.14.0] - 2026-12-09

- New: press kit files and attachments over 10 MB are skipped, so trailers and b-roll don't fill your server. Skipped files are listed in the kit's _email.txt, and a message tells you which ones.
- New: Settings → Downloads → Largest file to download, from 5 MB to no limit.

## [0.13.0] - 2026-12-09

- New: Pick up finds press kits hidden behind click-tracking and short links (SendGrid, Mailchimp, bit.ly and the like) and downloads them automatically. Unsubscribe and preference links are never followed.
- New: downloads whole shared Google Drive folders (subfolders included) and large Drive files, plus WeTransfer links and press kit pages that link on to Drive or Dropbox.
- Pick up tries the download again if an earlier attempt only found links it couldn't fetch, and tells you how many files it got.

## [0.12.0] - 2026-12-09

- New: the AI writer keeps every sentence to 20 words or fewer, so drafts pass readability checks such as Yoast's.
- New: any sentence that still runs over 20 words is highlighted on the article page, with a count at the top, so it's easy to split before you publish. The highlight never goes to WordPress.

## [0.11.0] - 2026-12-09

- New: connect WordPress with a Mail app key, for sites with the email drafts plugin. It works even when app connections (Application Passwords) are switched off: make a key under Users → Profile → Mail app key and paste it into Settings → WordPress.
- New: Send to WordPress on emails. It makes a draft from the whole email, or just the part you've selected, with the sender shown beside it in the editor.
- With a Mail app key, finished articles are sent as drafts in your name. Add the featured image and category in WordPress.

## [0.10.1] - 2026-12-09

- Fixed: after Pick up and write, the article page could say "Article not found" until you refreshed. It now opens straight onto the draft as it's written.
- Fixed: live updates that arrived together could be missed, so lists sometimes didn't update until a refresh.

## [0.10.0] - 2026-12-09

- Move emails you pick up into a folder in your mailbox: on the Accounts page, press After pick up and choose a folder (or create one, e.g. Press/Covered). Each account has its own choice; by default emails stay where they are.
- BreezeMail keeps its own copy, so the article, email and press kit still work after the email is moved, and emails show where they were moved to.
- If a move fails, the pick-up still goes ahead and BreezeMail tells you why.

## [0.9.2] - 2026-12-09

- Emails now show as their senders designed them (images, layout, buttons, links), with a Plain text switch. They're shown safely: scripts and forms are removed and blocked.
- Fixed emails from PR platforms such as PressEngine showing raw HTML code: some send their HTML as the 'plain text' version, which BreezeMail now recognises. Previews, search and the AI writer get clean text.
- Press kits behind links like 'Download the press kit here' are now found. Emails already in your inbox are tidied up and re-checked automatically after updating.

## [0.9.1] - 2026-12-09

- Download the press kit from the article page: a Press kit button (showing how many files) downloads every file and image from the original email as a .zip.
- If the press kit wasn't fetched yet, Get press kit finds and downloads it from the article page. With a server folder set, a folder button saves the .zip there too.

## [0.9.0] - 2026-12-09

- Saving to a NAS works like your other containers: BreezeMail now stays in the users group (100), as linuxserver.io images do, which Synology, QNAP and Unraid shares are usually writable by.
- Run BreezeMail as root (like containers without PUID/PGID) by setting PUID and PGID to 0, and join extra groups with EXTRA_GIDS.
- The folder picker now really tries writing instead of trusting permission checks, which are often wrong on NFS and SMB shares and could wrongly block you from selecting a folder.
- If BreezeMail can't use a folder, the picker explains why (who owns it, what kind of share it is, who BreezeMail runs as) and shows the exact lines to add to your stack. Settings → Downloads shows which user BreezeMail writes as.

## [0.8.3] - 2026-12-08

- Boxes now show generic examples (like https://www.yourwpsite.com) instead of site-specific ones.
- New installs start with your name, site name and feed address empty, ready for your own. Existing settings are kept as they are.

## [0.8.2] - 2026-12-08

- If your WordPress site has app connections (Application Passwords) switched off, BreezeMail now spots which plugin is responsible (Wordfence, Solid Security, All-In-One Security, Sucuri) or whether WordPress thinks your site isn't HTTPS, and tells you the exact setting to change. Then press Check again.
- New Copy for WordPress button on articles: copies the article with its formatting, ready to paste into a new WordPress post, for when you can't connect.

## [0.8.1] - 2026-12-08

- Connecting WordPress now works with Google sign-in (or any login plugin): press Connect, log in to WordPress as you normally do, approve BreezeMail, and paste the password WordPress shows you. No WordPress username or password needed.
- If you use BreezeMail over https://, WordPress sends you back and connects automatically.
- Clear advice if your site has app connections switched off by a security plugin.

## [0.8.0] - 2026-12-08

- Send articles straight to WordPress. Connect your site in Settings → WordPress with an Application Password, then press Send to WordPress on any finished article.
- Posts go in as drafts by default (or pending review, or published straight away), in the category you choose, with a press kit image as the featured image. BreezeMail suggests the key art; you can pick another or none.
- Already sent? The button becomes Update on WordPress and replaces that same post, and Edit in WordPress opens it in your dashboard.
- Notes such as [Martin: add your first impressions here] are highlighted in the WordPress editor so you don't miss them.
- The article toolbar fits better on phones.

## [0.7.0] - 2026-12-08

- AI writing no longer fails when Gemini is busy: BreezeMail retries, then switches to another free Gemini model by itself.
- New free AI writers: Groq, OpenRouter (free models), Cerebras and Mistral, plus any OpenAI-compatible service. Each key is checked when you save it.
- Choose a backup writer in Settings → AI writer. If your main writer is busy or out of free quota, the backup takes over automatically and the article page tells you.
- Run an AI on your own server with Ollama: free, private and never busy. Add the Ollama container (see README), then download a model from Settings with one click.
- Pick a model for each AI service, or leave it on Automatic.
- The inbox is now resizable: drag the divider between the email list and the email to make the list wider or narrower. Double-click it to reset. Your size is remembered.

## [0.6.1] - 2026-12-08

- After an update, browsers and the installed app now always load the new version's screens straight away, instead of possibly showing the previous version's files.

## [0.6.0] - 2026-12-08

- One-click updates are back: "Update Now" downloads and installs the new version for you, then BreezeMail reloads. If the new version won't start, the previous one is restored automatically and you're told why. It needs the Docker socket line in your stack (see below); without it, Update Now shows how to redeploy instead.
- To switch on one-click updates, add - /var/run/docker.sock:/var/run/docker.sock under volumes: in your stack and redeploy once. Future updates are then a single click.
- Adding an email account on a custom domain now checks your domain's mail records to find the right server (Google Workspace, Microsoft 365, Zoho, Fastmail, IONOS, GoDaddy, Hostinger and more), instead of guessing imap.yourdomain.
- Login errors now say what the mail server actually replied, and suggest the right server when your domain's mail is handled elsewhere.
- Fixed the Add email account window cutting off its buttons on smaller screens; errors and buttons now always stay visible.

## [0.5.0] - 2026-12-08

- Save press kit zips to a folder on your server: Settings → Downloads → Browse opens a Sonarr-style folder picker (with shortcuts, breadcrumbs and New folder). After "I'm interested", a zip is saved there too, and each email has a "Save .zip to folder" button.
- To use folders such as /mnt/DRIVE or /opt/FILES, add them as volumes to your stack (e.g. /mnt:/mnt). See the README for the details, including PUID/PGID if BreezeMail can't write to your drive.

## [0.4.0] - 2026-12-08

- Removed the separate breezemail-updater container. BreezeMail is now a single container and no longer needs access to Docker.
- Update Now now shows how to redeploy in Portainer (or with docker compose), and BreezeMail reloads by itself once the new version is running.
- To finish moving over: in Portainer, replace your stack's text with the new docker-compose.yml from this release and press Update the stack with Re-pull image turned on. If a breezemail-updater container is still listed under Containers afterwards, remove it.
- Clearer message if GitHub's limit on update checks is reached.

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
