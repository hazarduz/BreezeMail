# BreezeMail

A self-hosted inbox sorter for games press. Run it in Docker on a PC, NAS or Raspberry Pi, then open it from any browser on Windows, Android or anything else. You can also install it as an app.

- **Multiple accounts.** Add as many IMAP inboxes as you like (Gmail, Outlook, Yahoo, iCloud, Zoho, Fastmail and GMX presets, with auto-detect for other domains).
- **Sorting.** Mail is grouped by sender and topic: review code or key, game demo or playtest, press release or news, event or interview invite, coverage request, newsletter, and sale or promo. You can change a category by hand.
- **I'm interested.** Marks the email as read and downloads its attachments, press kits (Dropbox, Google Drive, OneDrive and press kit pages) and images to the server. It can also hand you everything as a one-click zip.
- **Pick up & write.** Marks the email as read, then Claude drafts a post in your voice, learned from your own posts on Controller Nerds. You can edit it, copy it as Markdown or plain text, or regenerate it.
- **Read-only.** The only change BreezeMail ever makes to your real mailbox is setting the "read" flag on an email you chose. It never deletes, moves, replies or sends. Scanning uses peek fetches, so just looking doesn't mark anything read.
- **Themes.** Light and dark modes, or follow the system setting.
- **Updates.** On launch BreezeMail checks GitHub Releases. If there's a newer version it shows the patch notes for every release since yours, with **Update Now** and **Update Later** buttons.

## Install (Docker Compose)

1. Create a folder on the machine that will host BreezeMail and put `docker-compose.yml` and `.env.example` in it. Both are in this repo and attached to every Release.
2. Copy `.env.example` to `.env` and set `UPDATER_TOKEN` to a random string:
   ```bash
   openssl rand -hex 32
   ```
3. The repository is private, so its image on GHCR is private too. Either make the package public (GitHub → your profile → Packages → breezemail → Package settings → Change visibility), or log the host in once with a [personal access token](https://github.com/settings/tokens) that has `read:packages`:
   ```bash
   echo YOUR_TOKEN | docker login ghcr.io -u hazarduz --password-stdin
   ```
   Also put the same username and token in `.env` as `GHCR_USERNAME` / `GHCR_TOKEN`, so the updater can pull new versions.
4. Start it:
   ```bash
   docker compose up -d
   ```
5. Open `http://<host>:8080` and choose a password. That's the first-run screen.

Your data (database, encrypted secrets, downloads) lives in `./data`.

## First steps in the app

1. **Accounts → Add account.** Enter the email address and an *app password*.
   - Gmail: turn on 2-Step Verification, then create one at <https://myaccount.google.com/apppasswords>.
   - Yahoo, iCloud, Zoho and Fastmail work the same way.
   - Outlook.com/Hotmail may refuse password IMAP logins on some accounts (Microsoft is moving to OAuth-only). If you get a login error there, forward that mail to another inbox, or use a custom domain hosted elsewhere.
2. **Settings → AI writing.** Paste an Anthropic API key from <https://console.anthropic.com>, then press **Fetch my posts**. BreezeMail reads your recent Controller Nerds posts so it can copy your voice. You can add your own style notes too.
3. **Settings → Updates.** Because the repo is private, add a GitHub token with read access to it (a fine-grained token with *Contents: read-only* on hazarduz/BreezeMail). Without it the update check can't see Releases.

### Install as an app

- **Windows (Edge/Chrome):** open BreezeMail, then use the install icon in the address bar, or *Settings → Install app*.
- **Android (Chrome):** menu → *Add to Home screen* / *Install app*.

Browsers only allow installing from HTTPS or localhost. To use BreezeMail away from home or install it on your phone, put it behind HTTPS. Two good options are [Tailscale](https://tailscale.com) (`tailscale serve 8080`), or a reverse proxy such as Caddy or Nginx Proxy Manager. Behind a proxy, set `TRUST_PROXY=true` so login rate limiting sees real client IPs. Don't expose port 8080 directly to the internet.

## Updates

`UPDATE_MODE` controls what **Update Now** does:

| Mode | How it updates |
| --- | --- |
| `docker` (compose default) | The small `breezemail-updater` sidecar pulls the new image and recreates the container with the same settings and volume. If the new one fails to start, it rolls back. |
| `git` | For running from a git checkout with `npm start` under a process manager (systemd, pm2). BreezeMail checks out the new tag, runs `npm ci` and exits so the manager restarts it. |
| `none` | Shows the notes and tells you to update manually (`docker compose pull && docker compose up -d`). |

The sidecar needs the Docker socket. It only accepts requests carrying `UPDATER_TOKEN` and only ever touches the container named `breezemail`.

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
| `BREEZEMAIL_PASSWORD` | *(unset)* | Skips the first-run password screen |
| `BREEZEMAIL_SECRET` | *(generated)* | Encryption key for stored secrets; if unset, one is generated in `DATA_DIR/secret.key` |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy |
| `UPDATE_MODE` | `none` | See [Updates](#updates) |
| `UPDATE_REPO` | `hazarduz/BreezeMail` | Repo whose Releases are checked |
| `IMAP_ALLOW_SELF_SIGNED` | `false` | Accept self-signed IMAP certificates (home mail servers) |
| `PUID` / `PGID` | `1000` | User the container drops to |

## Releasing a new version

```bash
node scripts/bump-version.js 0.2.0 "Added something" "Fixed something else"
```

Then commit and push. GitHub Actions runs the tests, builds the multi-arch image (`ghcr.io/hazarduz/breezemail:<version>` and `:latest`), and publishes a `v0.2.0` Release whose notes come from `CHANGELOG.md`. Running copies of BreezeMail will offer the update the next time they're opened.

Every push also publishes `:edge` and `:sha-<commit>` images for testing.

## Development

```bash
npm run dev
```

```bash
npm test
```

The server is plain Node (Express, `node:sqlite`, imapflow). The front end is dependency-free vanilla JS in `public/`.
