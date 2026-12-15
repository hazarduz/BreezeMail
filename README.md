# BreezeMail

A self-hosted inbox sorter for games press. Run it in Docker on a PC, NAS or Raspberry Pi, then open it from any browser on Windows, Android or anything else. You can also install it as an app.

- **Multiple accounts.** Add as many IMAP inboxes as you like (Gmail, Outlook, Yahoo, iCloud, Zoho, Fastmail and GMX presets, with auto-detect for other domains).
- **Sorting.** Mail is grouped by sender and topic: review code or key, game demo or playtest, press release or news, event or interview invite, coverage request, newsletter, and sale or promo. You can change a category by hand.
- **I'm interested.** Marks the email as read and downloads its attachments, press kits and images to the server (Pick up does this too). It finds kit links even behind click trackers and short links, and downloads Google Drive files and whole shared folders (subfolders included), Dropbox files and folders, WeTransfer, OneDrive, zips and press kit pages, including pages that link on to Drive or Dropbox. Links it can't fetch, such as private Drive folders, are listed to open in a browser. Files over 10 MB (usually trailers and b-roll) are skipped and listed in the kit's `_email.txt`. Change the limit in **Settings → Downloads**. It can also hand you everything as a one-click zip.
- **Pick up & write.** Marks the email as read (and, if you like, moves it to a folder of your choice), then AI drafts a post in your voice (free with Google Gemini, Groq, OpenRouter, Cerebras or Mistral, on your own server with Ollama, or Claude if you have an Anthropic API key; if one is busy BreezeMail switches to a backup automatically), learned from your own published posts. You can edit it, copy it as Markdown or plain text, regenerate it, or send it straight to your WordPress site as a draft.
- **Mail.** A full webmail client for every account, Gmail included: folders and labels with unread counts, search, read, reply, reply all, forward (with attachments), compose, star (with a **Starred** filter), pin emails to the top of a folder, mark unread, move to a folder (or make a new one) and delete to the Bin. Select several emails (Shift-click selects a whole run, Ctrl/Cmd-click adds one more, the Delete key deletes them and Escape clears the selection) to star, pin, move or delete them together, and show 50, 100, 250 or 500 emails a page to clear out a folder quickly. Collapse an account's folders with the arrow beside its name. Double-click an email to open it in its own large window over everything else, with all the same buttons; close it with ✕, Escape or a click outside it. Pick up & write, I'm interested and Send to WordPress work right from the email you're reading.
- **Embargo warnings.** If an email's subject or text mentions an embargo, a soft red banner at the top of the email (and on any article written from it) says so, quoting the line that says when it lifts. Emails that say there's no embargo ("No embargo", "There is no embargo", "Embargo: none", "not under embargo", "embargo-free") don't get a banner.
- **Smart features per account.** Each account has a **Smart features** switch. Turn it off for personal inboxes: they stay in Mail, but are never scanned, sorted or shown in Smart, and Pick up and the other press actions don't appear on their emails.
- **Gentle with your mailbox.** The Smart inbox only marks an email as read when you act on it. If you choose a folder for an account (**Accounts → After pick up**), emails you pick up are also moved there, e.g. into `Press/Covered`; otherwise they stay where they are. Scanning uses peek fetches, so just looking doesn't mark anything read. Deleting, moving and sending only happen when you ask for them in Mail.
- **Themes.** Light and dark modes, or follow the system setting.
- **Your folders.** Pick a folder on the server (for example `/mnt/DRIVE`) with a Sonarr-style folder browser, and press kit zips are saved there too.
- **Updates.** On launch BreezeMail checks GitHub Releases. If there's a newer version it shows the patch notes for every release since yours, with **Update Now** (one click, with automatic rollback if the new version won't start) and **Update Later**.

## Install

### Make the image pullable

The image on GitHub's registry has its own visibility, separate from the repository's. It must be public for Portainer and "Update Now" to pull it without logging in. Go to [the package settings](https://github.com/users/hazarduz/packages/container/breezemail/settings) → **Danger Zone** → **Change visibility** → **Public**. The image contains only BreezeMail's code; your accounts, keys and passwords live in your own data volume.

- **If you keep it private instead:** create a [token](https://github.com/settings/tokens) with `read:packages`. Add ghcr.io as a registry in Portainer (**Registries → Add registry → Custom**, URL `ghcr.io`, your GitHub username and the token), or run `docker login ghcr.io` on the host.

### Portainer

**Stacks → Add stack → Web editor**, paste [`docker-compose.yml`](docker-compose.yml) and press **Deploy the stack**. No environment variables are required. You can set `TZ` (your time zone) under **Environment variables**.

### Docker Compose (command line)

Put `docker-compose.yml` in a folder (optionally with a `.env` copied from `.env.example`), then:

```bash
docker compose up -d
```

### Then

Open `http://<host>:8080` and create your login: an email address and a password (8+ characters). This login is just for BreezeMail; it isn't the password of any inbox you'll scan.

Your data (database, encrypted secrets, downloads) lives in the Docker volume `breezemail-data`. To get at downloaded press kits from the host instead, change `breezemail-data:/data` to a folder path such as `/srv/breezemail:/data` in **both** services.

## First steps in the app

1. **Accounts → Add account** (or **Add Gmail**). Enter the email address and an *app password*.
   - Gmail: turn on [2-Step Verification](https://myaccount.google.com/signinoptions/two-step-verification), then create an app password at <https://myaccount.google.com/apppasswords> (name it `BreezeMail`) and paste the 16 letters. **Add Gmail** walks you through it. Gmail labels show up as folders in Mail; moving an email to the Bin deletes it as it would in Gmail.
   - Turn **Smart features** off for personal accounts you only want to read and send from.
   - Sending uses the provider's outgoing server (e.g. `smtp.gmail.com`) with the same password. For a custom domain, BreezeMail guesses `smtp.yourdomain`; set **Outgoing (SMTP) server** in the account if yours is different.
   - Yahoo, iCloud, Zoho and Fastmail work the same way.
   - Outlook.com/Hotmail may refuse password IMAP logins on some accounts (Microsoft is moving to OAuth-only). If you get a login error there, forward that mail to another inbox, or use a custom domain hosted elsewhere.
2. **Settings → AI writer.** Choose a **main writer** and, ideally, a **backup writer**. If the main one is busy or out of free quota, BreezeMail tries its other free models, then hands the draft to the backup, and tells you on the article page. Open a service in the list to paste its key and (optionally) pick a model.

   | Writer | Cost | Get a key | Notes |
   |---|---|---|---|
   | Google Gemini | Free | <https://aistudio.google.com/apikey> | Good writer; often busy at peak times. Free-tier requests may be used by Google to improve its products. |
   | Groq | Free | <https://console.groq.com/keys> | Very fast, generous free daily allowance. A great backup. |
   | OpenRouter | Free | <https://openrouter.ai/keys> | One key, many models; BreezeMail only uses the `:free` ones. Small daily cap. |
   | Cerebras | Free | <https://cloud.cerebras.ai> | Very fast, large free daily allowance. |
   | Mistral | Free | <https://console.mistral.ai/api-keys> | Free "Experiment" plan; requests may be used for training. |
   | Ollama | Free | none | Runs on your own server: private and never busy, but slower and less polished on a normal CPU. See below. |
   | Other | — | — | Any OpenAI-compatible server (LM Studio, LocalAI…): enter its URL. |
   | Claude | Paid | <https://console.anthropic.com> | Billed per use, separate from a Claude.ai subscription. Best at sounding like you. |

   A good free setup: **Gemini as main, Groq as backup.** Free allowances change from time to time; each key is checked when you save it.

   **Speed.** Pick up starts the draft straight away, and the press kit downloads at the same time, so a big kit no longer holds up the writing. Groq and Cerebras are the fastest writers. With Claude, choose a **Writing speed**: **Quick** (the default), **Careful** (thinks for longer before writing, so it's slower), or **Fast mode** (writes up to 2.5× faster, and each draft costs twice as much).

   Then fill in **Your name**, **Site** and **Your site feed** (usually your site address followed by `/feed/`, e.g. `https://www.yourwpsite.com/feed/`) and press **Fetch my posts**. BreezeMail reads your recent posts so the AI can copy your voice. You can add your own style notes too.
3. **Settings → Updates.** Nothing to do: the repository is public, so update checks need no token. (If you ever make it private again, add a GitHub token with *Contents: read-only* access to it here.)

### Sending articles to WordPress

**Settings → WordPress** connects your site, and it works with Google sign-in (or any other login plugin):

1. Enter your site address and press **Connect**. Your WordPress opens in a new tab.
2. Log in the way you normally do (e.g. **Sign in with Google**) and press **Yes, I approve of this connection**.
3. WordPress shows a password made just for BreezeMail. Paste it back into BreezeMail along with the email address you sign in with, and press **Finish connecting**. (If you reach BreezeMail over `https://`, WordPress sends you straight back and this step happens by itself.)

Nothing is shared with Google, and you never need to know a WordPress username or password. You can see or revoke BreezeMail's access any time under **Users → Profile → Application Passwords** in WordPress.

If BreezeMail says app connections are switched off on your site, it lists the plugin and setting responsible where it can tell. The usual one is **Wordfence → Login Security → Settings → "Disable WordPress application passwords"**: untick it and save, then press **Check again**. Other causes: WordPress not knowing the site is HTTPS (Settings → General, both addresses should start with `https://`; behind Cloudflare use SSL mode "Full"), or a host or another security plugin turning them off.

Can't change that setting? **Copy for WordPress** on any article copies it with its formatting (headings, bold, links, lists), ready to paste into a new post.

Once connected, every finished article has a **Send to WordPress** button. It creates the post with your chosen status (a **draft** by default, so nothing goes live until you publish it), category, and a featured image picked from the press kit (BreezeMail suggests the key art; you can pick another or none). Bracketed notes such as *[Alex: add your first impressions here]* are highlighted so you spot them in the editor. Sent it already? The button becomes **Update on WordPress** and replaces that same post, and **Edit in WordPress** opens it in your dashboard.

#### Mail app keys (sites with the email drafts plugin)

If your site runs the email drafts plugin (it adds **Mail app key** to **Users → Profile**), BreezeMail can connect with a key instead, even when app connections are switched off. BreezeMail notices the plugin when you press **Connect**, or choose **I have a Mail app key**:

1. In WordPress open **Users → Profile**, type `breezemail` as the app ID under **Mail app key**, and press **Make a key**.
2. Paste the key (it starts with `cnk_`, and WordPress shows it once) into BreezeMail with the same app ID, and press **Connect**.

The key can only make drafts in your name: it can't sign in, open the admin or publish. Finished articles then get **Send to WordPress**, and every email gets a **Send to WordPress** button too: it makes a draft from the whole email, or just the part you've selected, with the sender, subject and date shown beside the draft in the editor. Your site keeps the text, links and simple formatting (images, tables and styles are removed there), so add the featured image and category in WordPress. Each send makes a new draft. **Revoke** in your WordPress profile stops the key at once.

Your WordPress user needs to be an Author, Editor or Administrator. If BreezeMail says it got a web page instead of the API, a security plugin or firewall (e.g. Wordfence, Cloudflare) is blocking WordPress's REST API for outside apps.

### Running an AI on your own server (Ollama)

Add the `ollama` service shown (commented out) at the bottom of `docker-compose.yml` to your stack and redeploy. Then in **Settings → AI writer**, open **Ollama (on your server)**, type a model name and press **Download model**:

- `llama3.2:3b`: about 2 GB, runs on almost anything (4 GB+ RAM).
- `gemma3:4b`: about 3 GB, a little better.
- `qwen3:8b`: about 5 GB, writes noticeably better; needs 8 GB+ RAM.

BreezeMail sends Ollama a shorter set of your posts as samples, because a model on your own server reads the prompt slowly before it writes. Even so, without a graphics card a draft can take a few minutes, and small models write less naturally than the cloud ones, so Ollama works best as the **backup writer**. If Ollama runs somewhere else, put its address (e.g. `http://192.168.1.20:11434/v1`) in the Server URL box.

### Install as an app

- **Windows (Edge/Chrome):** open BreezeMail, then use the install icon in the address bar, or *Settings → Install app*.
- **Android (Chrome):** menu → *Add to Home screen* / *Install app*.

Browsers only allow installing from HTTPS or localhost. To use BreezeMail away from home or install it on your phone, put it behind HTTPS. Two good options are [Tailscale](https://tailscale.com) (`tailscale serve 8080`), or a reverse proxy such as Caddy or Nginx Proxy Manager. Behind a proxy, set `TRUST_PROXY=true` so login rate limiting sees real client IPs. Don't expose port 8080 directly to the internet.

### Forgotten your login?

Set `BREEZEMAIL_RESET_LOGIN=true` on the `breezemail` service (in Portainer: the stack's environment variables, or an `environment:` line), redeploy, and open BreezeMail. You'll see the first-run screen and can create a new login. Your accounts, emails, articles and keys are kept. **Then remove the variable and redeploy again**, otherwise every restart clears the login.

You can change your login email and password at any time in **Settings → Security**.

## Saving press kit zips to a folder on your server

In **Settings → Downloads → Save a .zip to a folder on the server**, press **Browse** to pick a folder, much like Sonarr or Radarr. After **I'm interested**, BreezeMail saves a zip of the press kit there, and each email also gets a **Save .zip to folder** button.

BreezeMail runs in a container, so it only sees folders you share with it:

1. Add the folders as volumes on the `breezemail` service. To use `/mnt/DRIVE` or `/opt/FILES`:
   ```yaml
       volumes:
         - breezemail-data:/data
         - /mnt:/mnt
         - /opt:/opt
   ```
2. BreezeMail writes files as user and group 1000 (and is a member of the `users` group, 100, like linuxserver.io images). Use the same user as your other containers that write to the share:
   - Containers with `PUID`/`PGID` set (e.g. linuxserver.io ones): copy the same `PUID` and `PGID` into BreezeMail's environment.
   - Containers without `PUID`/`PGID` usually run as root. To do the same, set `PUID: "0"` and `PGID: "0"`.
   - Share writable by a particular group? Add `EXTRA_GIDS: "1001"` (comma-separate several).
3. Redeploy the stack, then press **Browse**. If BreezeMail can't use a folder, the picker explains why, using who owns it, what kind of share it is (NFS, SMB/CIFS…) and who BreezeMail runs as, and shows the exact lines to add. **New folder** makes a sub-folder such as `/mnt/DRIVE/Press Kits`.

**NAS tips.** Synology users usually start at uid 1026 (group 100). On an SMB/CIFS mount, the server's `uid=`/`gid=` mount options decide who may write. If a folder looks empty in the picker but has files on the server, the share was mounted after BreezeMail started: restart BreezeMail, or add `:rslave` to the volume (`- /mnt:/mnt:rslave`).

Zips are named after the date, sender and subject. They never overwrite an existing file; a second copy gets ` (2)` added.

## Updates

Every time you open BreezeMail it checks GitHub for a newer release. If there is one, it shows the patch notes for every release since your version, with **Update Later** and **Update Now**.

**Update Now** installs the update for you, as long as the stack shares the Docker socket with BreezeMail (the provided `docker-compose.yml` does):

```yaml
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
```

When you press it, BreezeMail starts a short-lived helper container from its own image. The helper downloads the new image and recreates the `breezemail` container with the same ports, volumes, variables and Portainer labels. It waits for the new version to pass its health check, then removes itself. If the new version won't start, the previous one is put back and BreezeMail tells you why. Your data lives in the `breezemail-data` volume, so it's kept either way.

Sharing the Docker socket gives BreezeMail control of Docker on that machine (the same access Portainer and Watchtower have), so keep BreezeMail behind its login and don't expose it to the internet without HTTPS. If you'd rather not, remove that line: **Update Now** then shows how to redeploy in Portainer (**Stacks** → your stack → **Editor** → **Update the stack** with **Re-pull image and redeploy**) or with `docker compose pull && docker compose up -d`.

If you run BreezeMail from a git checkout instead of Docker (see below), set `UPDATE_MODE=git` and **Update Now** checks out the new tag, runs `npm ci` and exits so your process manager (systemd, pm2) restarts it.

## Running without Docker

You need Node.js 22.13 or later.

```bash
npm ci
```

```bash
npm start
```

Useful environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | Port the web app listens on |
| `DATA_DIR` | `./data` | Where the database, secrets and downloads are stored |
| `BREEZEMAIL_EMAIL` / `BREEZEMAIL_PASSWORD` | *(unset)* | Creates the login on first run, skipping the setup screen |
| `BREEZEMAIL_RESET_LOGIN` | `false` | Set to `true` and restart if you forget your login (see below) |
| `BREEZEMAIL_SECRET` | *(generated)* | Encryption key for stored secrets; if unset, one is generated in `DATA_DIR/secret.key` |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy |
| `UPDATE_MODE` | *(unset)* | `git` for git-checkout installs; see [Updates](#updates) |
| `UPDATE_REPO` | `hazarduz/BreezeMail` | Repo whose Releases are checked |
| `IMAP_ALLOW_SELF_SIGNED` | `false` | Accept self-signed IMAP certificates (home mail servers) |
| `PUID` / `PGID` | `1000` | User and group BreezeMail runs and writes files as. `0` runs as root |
| `EXTRA_GIDS` | | Extra groups to be a member of, e.g. `1001,65536` (`100`/users is always included) |

## Releasing a new version

```bash
node scripts/bump-version.js 0.2.0 "Added something" "Fixed something else"
```

Then commit and push to `main`. GitHub Actions runs the tests, builds the multi-arch image (`ghcr.io/hazarduz/breezemail:<version>` and `:latest`), and publishes a `v0.2.0` Release whose notes come from `CHANGELOG.md`. Running copies of BreezeMail will offer the update the next time they're opened.

Pushes to other branches only publish `:edge` and `:sha-<commit>` images for testing; releases and `:latest` come from `main` alone.

## Development

```bash
npm run dev
```

```bash
npm test
```

The server is plain Node (Express, `node:sqlite`, imapflow). The front end is dependency-free vanilla JS in `public/`.
