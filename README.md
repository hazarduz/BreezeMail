# BreezeMail

BreezeMail is a modern email triage app for **Windows** and **Android**, built for games media. It scans your inboxes, sorts PR mail by sender and topic, pulls press kits and images to your device when you're interested, and drafts articles in your own writing voice.

## What it does

| | |
|---|---|
| **Multiple inboxes** | Add any number of IMAP accounts. Presets cover Gmail, Outlook, Yahoo, iCloud, Zoho, Fastmail and GMX, and custom domains are auto-detected. |
| **Topic sorting** | Every email is tagged as *Review Code / Key*, *Game Demo / Playtest*, *Press Release / News*, *Event / Interview Invite*, *Coverage Request*, *Newsletter*, *Sale / Promo* or *Other*. Filter by topic or account, search by sender/subject/content, or group by sender. You can re-tag any email by hand. |
| **I'm interested** | Marks the email as read, then downloads its attachments, inline images, and any press kits it links to (Dropbox, Google Drive, OneDrive, presskit()/press kit web pages, direct ZIP/image links) into `Downloads/BreezeMail/<date sender - subject>/`. Links that can only be opened in a browser (WeTransfer, Mega and similar) are listed in `_email.txt` in that folder. |
| **Pick up & write** | Marks the email as read, grabs the assets, and has Claude write a draft post as you. It learns your voice from your own posts on controllernerds.co.uk (Settings → AI writer → *Fetch my posts*). Drafts can be edited, regenerated and copied as Markdown or plain text. |
| **Light and dark mode** | Follows the system theme by default, or you can pick one. |
| **OTA updates** | On launch BreezeMail checks GitHub Releases. If there's a newer version you get **Update Now** / **Update Later** and the patch notes for *every* release since the one you have installed. |

### What BreezeMail does to your real inbox

Only one thing: it **marks an email as read** when you tap *I'm interested* or *Pick up*. Every fetch uses IMAP `BODY.PEEK`, so just scanning or opening an email never changes its read state. BreezeMail never moves, deletes, flags or sends anything.

## Install

Grab the latest build from **Releases**:

- **Android:** `BreezeMail-Android-x.y.z.apk`. The first time, allow your browser or file manager to install unknown apps. Later updates come from inside the app (allow BreezeMail to install unknown apps when asked).
- **Windows:** `BreezeMail-Windows-Setup-x.y.z.exe` installs per-user with no admin prompt. A portable zip is attached too.

## First-run setup

1. **Accounts → Add account.** Enter your address and an **app password**. Gmail, Yahoo, iCloud and most providers with 2-step verification won't accept your normal password over IMAP. Gmail also needs IMAP turned on in its settings.
   - Personal Outlook.com/Hotmail accounts: Microsoft is retiring password sign-in for IMAP. If login fails, forward that mailbox to a Gmail or other IMAP account and add that one instead.
2. **Settings → AI writer.** Paste an Anthropic API key from [console.anthropic.com](https://console.anthropic.com). It's stored in the OS keystore (Android Keystore or Windows Credential Manager). Then tap **Fetch my posts** so the writer can study your style. You can also add your own style notes.
3. **Settings → Updates.** This repository is **private**, so the updater needs a GitHub token to see releases. Create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) scoped to this repository only, with **Contents: Read-only**, and paste it in. If you make the repo public instead, no token is needed.

## Releasing a new version (the automatic builds)

GitHub Actions (`.github/workflows/release.yml`) builds the Android APK and the Windows installer on every push. When the version in `pubspec.yaml` doesn't have a release yet, it publishes one, using that version's section of `CHANGELOG.md` as the notes.

```bash
python3 scripts/bump_version.py 0.2.0 "Added X" "Fixed Y"
git commit -am "Release 0.2.0" && git push
```

### One-time: Android signing secrets

Android only installs an update over an existing app if both are signed with the **same key**, so release APKs are signed with a permanent key kept in repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the keystore file, base64-encoded on one line |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | key alias |
| `ANDROID_KEY_PASSWORD` | key password |

Until those secrets exist, CI still builds a **debug-signed test APK and the Windows installer** and attaches them to the workflow run as artifacts, but it won't publish a Release. Keep a backup of the keystore. If you lose it, future APKs can't update over existing installs.

To make your own key instead:

```bash
keytool -genkeypair -keystore breezemail-release.jks -alias breezemail -keyalg RSA -keysize 4096 -validity 10000
```

## Developing

Flutter 3.50 (stable).

```bash
flutter pub get
flutter run -d windows     # or an Android device
flutter test
```

Project layout:

```
lib/
  main.dart                 app + theme mode
  app_state.dart            accounts, scanning, interested / pick-up actions
  models.dart
  services/
    mail_service.dart       IMAP (read-only + mark as read)
    classifier.dart         offline topic classifier
    asset_downloader.dart   attachments, press kits, images
    ai_writer.dart          Claude API article writer (streams)
    style_samples.dart      pulls your posts for style matching
    updater.dart            GitHub Releases OTA
  ui/                       inbox, email detail, articles, accounts, settings, update dialog
installer/windows/          Inno Setup script
scripts/                    version bump + release-notes extraction
```
