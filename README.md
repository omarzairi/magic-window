<h1 align="center">🪟 Magic Window</h1>

<p align="center">
  <b>Spotify plays one thing at a time. Magic Window plays two.</b><br>
  No dual play in Spotify, so I built it: music in the app, a podcast in the window, each at its own volume.
</p>

<p align="center">
  <img alt="Windows" src="https://img.shields.io/badge/Windows-11-0078D4?logo=windows&logoColor=white">
  <img alt="Spotify Premium" src="https://img.shields.io/badge/Spotify-Premium%20×2-1ED760?logo=spotify&logoColor=white">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-22%2B-5FA04E?logo=nodedotjs&logoColor=white">
  <img alt="No dependencies" src="https://img.shields.io/badge/dependencies-none-555">
</p>

<p align="center">
  <img src="docs/bubble.png" width="110" alt="The Magic Window bubble: the podcast cover spinning, with the song in a small bubble on top">
</p>

<p align="center">
  <img src="docs/player.png" width="260" alt="The player with a podcast, a song, auto-duck and your library">
  <img src="docs/scenes.png" width="260" alt="Scenes: save what is playing and start it again in one click">
  <img src="docs/search.png" width="260" alt="Search for any podcast, episode or audiobook">
</p>

Magic Window is a small pop-up player. Your **music keeps playing in the Spotify app** while a
**podcast plays in the window**, each with its own volume. It uses a second Spotify account
for the podcast, so Spotify never makes you choose one or the other.

## ✨ Features

| | |
|---|---|
| 🎧 **Podcast + music together** | Two players, two volume sliders, one window |
| 🫧 **A bubble on your screen** | Covers spin while they play; click to open the player, drag or throw it to a side |
| 🔉 **Auto-duck** | Music gets quieter while the podcast talks and comes back when it pauses |
| ⇅ **Swap** | One tap puts the music in front and the podcast underneath |
| 🎬 **Scenes** | Save a podcast and a playlist together and start both in one tap |
| ⏯️ **One key for both** | Your keyboard's Play/Pause pauses or plays both; Stop stops both |
| 🎵 **Music card** | Cover art, song and artist, previous / play / next for the Spotify app |
| 🔎 **Search as you type** | Find any podcast, episode or audiobook, no links to copy |
| 📚 **Audiobooks** | Your saved audiobooks, chapter by chapter; the next chapter starts by itself |
| 📝 **Queue** | Line up episodes and chapters with ➕; the next one starts when the current one ends |
| ⏩ **Playback speed** | 0.5x to 3.5x, like Spotify |
| 🌙 **Sleep timer** | 5 minutes to 1 hour, or the end of the episode |
| ↩️ **Continue listening** | Reopen the window and pick up where you left off |
| ⌨️ **Ctrl+Alt+P** | Opens the window and moves a podcast Spotify is playing into it |

## 📋 You'll need

- Windows with **Microsoft Edge** and **Node.js 22+**
- **Two Spotify Premium accounts**: one for music, one for the podcast

## 🚀 Setup (once)

**1. Create a Spotify app**
- Go to the [Spotify developer dashboard](https://developer.spotify.com/dashboard) → **Create app**
- Redirect URI: `http://127.0.0.1:8888/callback`
- Tick **Web API** and **Web Playback SDK**
- In **Settings → User Management**, add **both** accounts
- Copy the **Client ID** (you don't need the secret)

**2. Add the shortcut**
- Right-click `launcher\install-shortcut.ps1` → **Run with PowerShell**
- This adds **Magic Window** to the Start menu with the **Ctrl+Alt+P** hotkey

**3. Log in**
- Press **Ctrl+Alt+P**, paste the Client ID, click **Save**
- Log in your **music** account, then your **podcast** account (click **"Not you?"** on Spotify's page to switch)

**4. Turn on speed control**
- Open the window's extensions page:
  `msedge --user-data-dir="%LOCALAPPDATA%\MagicWindow\edge-profile" edge://extensions`
- Turn on **Developer mode** and switch on **Magic Window speed control**
  (or **Load unpacked** → choose the `extension` folder)
- Close the window and press **Ctrl+Alt+P** again

## 🎮 Using it

- **Ctrl+Alt+P** opens the window, or brings it to the front
- Pick something from **Library** (podcasts and audiobooks), **Search** or a **Link**
- Press ➕ on an episode or chapter to add it to the **Queue**
- The big ▶ button and your **Play/Pause** key control **both** players
- Each player has its own 🔊 slider; click the speaker to mute

## 💡 Good to know

- Podcast progress is saved on the **second** account
- Audiobooks play on the second account, so it needs Premium in a country where Spotify sells
  them (US, UK, Canada, Ireland, Australia, New Zealand). Listening uses that account's audiobook hours
- A tiny helper runs while the window is open so the media keys reach both players. It
  hands keys to Spotify if the window can't take them, and exits when you close the window
- This is a personal tool: Spotify's developer rules discourage mixing its audio with other audio

## 🛠️ Developing

```
npm test      # run the tests
npm start     # local server on http://127.0.0.1:8888
```
