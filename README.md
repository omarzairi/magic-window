# Magic Window

A small pop-up window that plays a **podcast on a second Spotify account** while your
**main account keeps playing music** in the normal Spotify app — each with its own
volume. Press **Ctrl+Alt+P** and, if Spotify is playing a podcast, it jumps into the
window at the same spot so Spotify is free for music.

It needs **two Spotify Premium accounts** (one for music, one for the podcast). Nothing
is installed into Spotify and nothing is modified — this runs beside it.

## One-time setup

### 1. Create a Spotify developer app
1. Go to <https://developer.spotify.com/dashboard> and log in (either account is fine).
2. **Create app**:
   - **Redirect URI:** `http://127.0.0.1:8888/callback` (exactly)
   - Tick **Web API** and **Web Playback SDK**
3. Open the app's **Settings → User Management** and add **both** accounts (name + email).
4. Copy the **Client ID** from Settings. (The Client *secret* is not needed — leave it alone.)

### 2. Install the shortcut
In this folder, right-click `launcher\install-shortcut.ps1` → **Run with PowerShell**
(or run it from a terminal). This adds a **Magic Window** entry to the Start menu with a
**Ctrl+Alt+P** hotkey. Node.js and Microsoft Edge must be installed.

### 3. First run
1. Press **Ctrl+Alt+P**. The window opens on its setup screen.
2. Paste your **Client ID** and click **Save**.
3. **Log in** the music (main) account.
4. **Log in** the podcast (second) account — on Spotify's page click **"Not you?"** and
   sign in with the second account. It must be **Premium**.

The window remembers both logins, so you only do this once.

## Daily use

- **Ctrl+Alt+P** — opens the window. If your main account is *playing a podcast*, it moves
  into the window and Spotify pauses, ready for music.
- **Your shows / Search / Link** — pick a podcast to play in the window; no copying needed.
- **Podcast** slider — the window's volume. **Music** slider — the Spotify app's volume
  (works while Spotify is actively playing).
- **Take over** — moves a podcast playing in Spotify into the window at any time.
- **Play/pause both** — the window's play button, your keyboard's **Play/Pause media key**,
  and the on-screen media controls all pause and resume the podcast *and* the music together.
  A tiny helper runs in the background while the window is open so the media key reaches both;
  it releases the key and exits when you close the window.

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
