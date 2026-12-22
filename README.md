# Somatic

A Chrome extension that recognizes hand gestures in Google Meet, Microsoft Teams, Zoom, and Slack huddles (in the browser). The name comes from D&D: a spell's somatic component is the hand gesture that casts it.

| Gesture | Default action |
| --- | --- |
| 👍 Thumbs up | 👍 reaction |
| 👍👍 Two thumbs up | Fireworks |
| 👎 Thumbs down | Rain cloud over your head |
| ✌️ Peace sign | Balloons |
| ✌️✌️ Double peace | Disco |
| 🤞 Fingers crossed | 🤞 emoji burst |
| 🤞🤞 Double crossed | 🍀 emoji rain |
| 🤟 Rock on | Lasers |
| ☝️ Point up | Spotlight |
| 🫶 Heart hands | Hearts |
| 👐 Jazz hands | Sparkles |
| 😭 Crying (fists under both eyes) | Tears |
| 🖕 Middle finger | Censored: pixelated with a "CENSORED" bar while you hold it |
| 🖕🖕 Double middle finger | Technical difficulties: TV color bars and "please stand by" (both hands censored too) |
| 🤦 Facepalm (open hand over your face) | 🤦 emoji burst |
| 🤫 Shush (finger to lips) | Mute microphone |
| 👂 Cup your ear, held 1s | Unmute microphone |
| ✊ Fist, held 1.5s | Off (assign anything) |

In a meeting, a small pill (bottom left; drag it anywhere) turns gestures on and off, opens settings with its ⚙, and briefly shows each gesture as it fires. Alt+Shift+G toggles gestures too.

**Presets** are named sets of gesture actions. Two come built in: **Work** (reactions, mute/unmute, and the censor only) and **Casual** (everything). Pick a preset for a meeting from the pill; in Meet it is remembered for that meeting link, and other meetings use the default preset. Zoom remembers it per meeting ID. Teams URLs don't identify a meeting, so in Teams the choice applies to all Teams calls, and in Slack to all huddles. Create, rename, and delete presets in settings.

**Blur my background** (in the pill's menu and in settings) blurs your background in the extension itself, so effects are drawn sharp on top of it. Use it instead of the app's own blur. Meet, Teams, and Slack draw effects on top of their own blur anyway, but Zoom blurs effects along with your background. A MediaPipe person segmenter runs on a small copy of your video about 20 times a second; the mask trails the video slightly, so fast movement can leave a soft halo.

Every gesture can be set to any action from the toolbar popup (also under the extension's Options): one of 22 in-video effects, a reaction, mute, unmute, or off. Each row has a preview button. Effects that take an emoji (reaction, emoji burst, emoji rain) get an emoji field.

Effects: balloons, bubbles, censored, code rain, confetti, disco, fireworks, glitch, hearts, lasers, math equations, rain cloud, snow, sparkles, spotlight, tears, technical difficulties, thought bubble, this is fine (room on fire), vignette pulse, zoom punch, emoji burst, emoji rain. They're all drawn in code (no image assets), and the rain cloud, spotlight, sparkles, tears, math equations, thought bubble, and zoom punch follow your face or hands.

Reactions use each app's own reactions. Teams only has 👍 💖 👏 😂 😮, and Zoom 👏 👍 😂 😮 ❤️ 🎉. Slack huddles take any emoji the extension knows Slack's name for (searched in the huddle's emoji picker). A reaction set to any other emoji is drawn into your video as an emoji burst instead.

Raising your hand isn't included, because Meet detects that gesture itself.

Video is analyzed on your device; no frames leave the browser.

## Install

Somatic isn't in the Chrome Web Store yet, so you install it by hand. It works in Chrome 116 or later and in other Chromium browsers (Edge, Brave, Arc).

1. Download `somatic-vX.Y.Z.zip` from the [latest release](https://github.com/tonymccallie/somatic/releases/latest) and unzip it somewhere you'll keep it. Chrome loads the extension from that folder, so don't delete it.
2. Open `chrome://extensions` (in Edge, `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the unzipped folder (the one containing `manifest.json`).
4. Join a meeting in Google Meet, Teams, Zoom's web client, or a Slack huddle with your camera on, and give a thumbs up. If the meeting tab was already open, reload it first.

Pin Somatic from the toolbar's puzzle-piece menu to reach its settings. To update, download the new release, replace the folder's contents, and click the reload button on the extension's card at `chrome://extensions`. Your settings are kept as long as you load it from the same folder.

## Develop

```sh
npm install        # also downloads the MediaPipe models into static/
npm run dev        # rebuilds dist/ on change
npm test           # gesture logic unit tests
npm run typecheck
```

Load it at `chrome://extensions`: turn on Developer mode, click **Load unpacked**, and pick `dist/`. After a rebuild, click the extension's reload button and reload the meeting tab.

To try the effects without making gestures, run this in the meeting tab's console (in Zoom, pick the meeting's frame in the console's context menu first):

```js
postMessage({ __somatic: true, type: "simulate", gesture: "peace" }, location.origin)
// any gesture id from src/catalog.ts, e.g. "doubleThumbsUp", "rock", "heart", "shush"
```

Logs are under `[somatic]` at the Verbose level.

## How it works

- **`src/main-world.ts`** runs in Meet's own JS context before Meet loads, and wraps `getUserMedia`. The camera track Meet receives is generated with insertable streams (`MediaStreamTrackProcessor` → transform → `MediaStreamTrackGenerator`). Frames pass through untouched unless an effect is running. About 10 times a second, a 320px copy goes to the recognizer. When the app's background blur or another of its video effects is on, effects are drawn into the output of that pipeline instead, so they land on top of the blur rather than under it. Meet, Teams, and Slack all run their video effects in a worker that writes into a `MediaStreamTrackGenerator` created in the page, which this script hooks.
- **`src/recognizer.ts`** runs in a hidden extension iframe, where MediaPipe's WASM and models are allowed to load (Meet's CSP blocks them in the page). It runs the gesture recognizer and a face detector, and returns at most one debounced gesture per frame. With background blur on, it also runs a person segmenter and returns its mask; **`src/effects/blur.ts`** blurs the background with it.
- **`src/catalog.ts`** lists every gesture and action with the default pairing; the settings page is generated from it.
- **`src/effects/`** has the effects: `particles.ts` (things that fly across the frame), `overlays.ts` (things drawn over you, several following your face), `frame.ts` (zoom and glitch, which rework the camera image), `text.ts` (code rain, math equations).
- **`src/gestures.ts`** is the classification and debouncing logic: pure functions, unit tested. Shush, heart hands, jazz hands, cupped ear, crying, middle finger, and crossed fingers are custom detectors built from finger landmarks. A facepalm is an open hand covering the last-known face box. The face box is remembered for 3s, because the hand hides the face.
- **`src/meet-actions.ts`** has every interaction with Meet's DOM, found by `aria-label`; **`src/teams-actions.ts`** the same for Teams, found by button id; **`src/zoom-actions.ts`** for Zoom, by `aria-label`; and **`src/slack-actions.ts`** for Slack, by `data-qa`. Slack shows a huddle's controls in a window it opens, so the page script keeps a reference to it, finds the controls there, and moves the pill into it. **When either app changes its UI, look here first.** **`src/platform.ts`** picks between them and decides when the pill shows.
- **`src/page-control.ts`** is the in-meeting pill, in a closed shadow root on `<html>`. **`src/background.ts`** opens settings for it and handles the shortcut.
- **`src/isolated.ts`** is the content script that has `chrome.*` access. It injects the iframe, connects it to the main-world script with a `MessageChannel`, and relays settings.

## Known limits

- Meet's button labels are matched in English only.
- Teams, Zoom, and Slack work in the browser only (`teams.cloud.microsoft`, `teams.microsoft.com`, `teams.live.com`, Zoom's web client at `*.zoom.us/wc/`, and `app.slack.com`), not their desktop apps.
- Zoom applies its background blur inside its own worker, after the extension has drawn, so with Zoom's blur on, effects are blurred too. Use the extension's **Blur my background** instead.
- Zoom's web client can show a grey tile instead of your self-view for a while after you start video. It happened with the extension's camera hook bypassed too, so it looks like Zoom's own; it clears up on its own, or switch tabs and back.
- Meet mirrors your self-view, so effects with text or emoji look mirrored to you, but not to others.
- Gestures only work while your camera is on.

## Before publishing to the Chrome Web Store

- [ ] Privacy policy (camera frames processed locally, settings in `chrome.storage.sync`, no data collected)
- [ ] Store screenshots and a 440×280 promo tile
- [ ] `npm run package` builds `somatic.zip`

Models: MediaPipe Gesture Recognizer, BlazeFace short-range, and Selfie Segmenter (landscape), Apache 2.0.

## Contributing and license

Issues are welcome; pull requests are not accepted. See [CONTRIBUTING.md](CONTRIBUTING.md).

MIT licensed; see [LICENSE](LICENSE). Bundles [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0). Not affiliated with or endorsed by Google.
