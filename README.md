# Magic Window

A small pop-up window that plays a **podcast on a second Spotify account** while your
**main account keeps playing music** in the normal Spotify app, each with its own
volume. Press **Ctrl+Alt+P** and, if Spotify is playing a podcast, it jumps into the
window at the same spot so Spotify is free for music.

<p align="center">
  <img src="docs/player.png" width="320" alt="Magic Window playing a podcast while the Spotify app plays a song, each with its own volume">
  &nbsp;&nbsp;
  <img src="docs/search.png" width="320" alt="Searching for a podcast, with results appearing as you type">
</p>

It needs **two Spotify Premium accounts** (one for music, one for the podcast). Nothing
is installed into Spotify and nothing is modified: this runs beside it.

## What it does

- **Podcast player**: cover art, seek bar, 15-second skips, playback speed (0.5x to 3.5x)
  and a sleep timer (5 minutes to 1 hour, or the end of the episode).
- **Music card**: the song your main account is playing, with its cover, previous /
  play-pause / next, and its own volume slider. When Spotify is playing a podcast instead,
  **Move here** brings it into the window.
- **Play/pause both**: the big play button and your keyboard's **Play/Pause** key pause
  everything if anything is playing, and play both otherwise. **Stop** stops both.
- **Your shows / Search / Link**: pick any podcast without copying links. Search updates as
  you type; episodes you've started show how much is left.
- **Continue listening**: close the window and it picks up the same episode where you left off.

## One-time setup

### 1. Create a Spotify developer app
1. Go to <https://developer.spotify.com/dashboard> and log in (either account is fine).
2. **Create app**:
   - **Redirect URI:** `http://127.0.0.1:8888/callback` (exactly)
   - Tick **Web API** and **Web Playback SDK**
3. Open the app's **Settings → User Management** and add **both** accounts (name + email).
4. Copy the **Client ID** from Settings. (The Client *secret* is not needed; leave it alone.)

### 2. Install the shortcut
In this folder, right-click `launcher\install-shortcut.ps1` → **Run with PowerShell**
(or run it from a terminal). This adds a **Magic Window** entry to the Start menu with a
**Ctrl+Alt+P** hotkey. Node.js and Microsoft Edge must be installed.

### 3. First run
1. Press **Ctrl+Alt+P**. The window opens on its setup screen.
2. Paste your **Client ID** and click **Save**.
3. **Log in** the music (main) account.
4. **Log in** the podcast (second) account: on Spotify's page click **"Not you?"** and
   sign in with the second account. It must be **Premium**.

The window remembers both logins, so you only do this once.

### 4. Turn on playback speed (once)
Spotify's player has no speed setting, so a tiny extension in `extension/` sets it. The
launcher loads it into the window's own Edge profile (your normal Edge is untouched). If the
**1x** button stays grey, Edge has switched the extension off: open the window's extension
page with

```
msedge --user-data-dir="%LOCALAPPDATA%\MagicWindow\edge-profile" edge://extensions
```

switch **Magic Window speed control** on, then close and reopen the window.

## Daily use

- **Ctrl+Alt+P** opens the window, or brings it to the front and moves a podcast that
  Spotify is playing into it.
- The **music** slider controls the Spotify app's volume while Spotify is playing.
- A tiny helper runs in the background while the window is open so the media keys reach
  both players. If the window can't take a key press, the key goes to Spotify as usual. The
  helper exits when you close the window.
- After updating the code, press **Ctrl+Alt+P**: the launcher restarts its background
  server and helper if their code changed.

## Good to know

- Episodes played in the window save their progress on the **second** account, not your main one.
- Spotify's developer rules discourage overlapping its audio with other audio; this is a
  personal tool, and the only realistic risk is Spotify disabling the developer key.

## Developing

```
npm test        # run the unit tests
npm start       # run the local server on http://127.0.0.1:8888
```
No dependencies; plain Node, HTML, CSS and JavaScript.
