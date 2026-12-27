# PrimalWeb

A gorilla tag fan game for the browser. VR headsets play as gorillas; PCs and phones watch with a free-flying camera.
Unofficial, not affiliated with Another Axiom.

## 1. Set up Photon (multiplayer)

1. Make a free account: https://id.photonengine.com/account/signup
2. Open https://dashboard.photonengine.com/publiccloud and click **Create a New App**.
3. Set **Select Photon SDK** to **Realtime**. (Not Fusion, PUN, Quantum or Voice.) Name it and click **Create**.
4. Copy the **App ID** from the new app's card.
5. Open `js/config.js` and paste it between the quotes: `photonAppId: 'your-app-id'`
6. Set `photonRegion` to the region nearest your players: `'us'`, `'eu'` or `'asia'`. Players in different regions can't meet.

The App ID ends up in a public web page, so others can read it. Treat it as public, and never put your Photon password or a secret key in these files.
The free Realtime plan allows 20 people online at once and is meant for development and testing. Spectators count too.

## 2. Voice chat

There is nothing to create in Photon for voice. Photon Voice is made for Unity, and Photon's JavaScript voice SDK needs a paid membership.
PrimalWeb sends voice directly between browsers (WebRTC) and uses your Realtime app only to introduce the players.

- Players press **Mic** (or X / A in VR) and allow the microphone. In VR, allow it from the menu before pressing **Play in VR**.
- Microphones and VR only work on `https://` pages. GitHub Pages is https.
- If two players can't hear each other, a strict router is blocking direct connections. Add a TURN server to `iceServers` in `js/config.js`. TURN logins there are public as well, so use one with a usage limit.
- Direct connections mean players in a room could find out each other's IP address.

## 3. Put it on GitHub Pages

1. Create a public repository and upload everything **inside** this folder, so `index.html` is at the top level.
2. Go to **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
3. Open `https://YOUR-NAME.github.io/YOUR-REPO/` in the headset's browser or on a PC or phone.

Share a private room with `?room=CODE` at the end of the address.

## Maps, computer and game modes

- **Maps:** you always start in the Forest. Follow the "Beach" sign to the rock tunnel and go all the way in: it loads the Beach and puts you in a lobby there. The Beach has a tunnel back. Spectators can fly through too.
- **Computer:** next to where you start. In VR, poke the keys with your fingers; the key you are about to press glows. Pulling the trigger presses it too. On PC click them, on a phone tap them. It changes your name, colour, game mode and room code.
- **Casual:** no rules, just play.
- **Infection:** needs 2 gorillas. One starts infected and everyone they catch joins them. The last one caught wins.
- **Floor is Lava:** works from 1 gorilla. You get 12 seconds to climb, then lava rises over the ground. Touch it and you are out until the next round, but you can walk on it. Outlast everyone, or last until the time runs out.

Public lobbies match people on the same map and mode, so changing the mode there moves you to another lobby. In a room with a code, only the host can change the mode, and it changes for everyone. The same code works on both maps, but each map is its own room.

`roundBreak`, `lavaCountdown` and `lavaRound` in `js/config.js` set the timings.
Links can choose too: `?map=beach&mode=lava&room=CODE` (modes: `casual`, `infection`, `lava`).

## Controls

| Device | Controls |
|---|---|
| VR | Push off the ground, trees and rocks with your hands. Squeeze a trunk from both sides to climb. Right stick turns, A / X mic, B respawn, Y camera tablet. |
| PC | WASD, mouse, E / Q up and down, Shift faster, wheel speed, F next player, 1-8 camera modes, T camera menu, M mic |
| Mobile | Left thumb moves, right thumb looks, arrows go up and down |

## Camera mod

On a PC or phone, press **Camera** (or T). In VR, press Y for the tablet.

- **Modes:** Free, Eyes, Third person, Selfie, Orbit, Top down, Tripod (stays put and turns to follow), Path. Keys 1 to 8.
- **Film** picks which gorilla to follow. The sliders set zoom, distance, height, side, smoothing and tilt, and are remembered.
- **Path:** fly to a spot, press K, repeat for each point, then choose Path. Set how long it takes with Length.
- **P** saves a photo, **R** starts and stops a video clip (no sound), **H** hides the menu for clean footage.
- **VR tablet:** hold grip near it to move it; let go and it stays there as a tripod. Poke its buttons (or point at one and pull the trigger) to change mode, player, front or back lens, zoom, or take a photo.
- **PC VR:** the browser window on your monitor shows the camera mod's view, so you can record it with OBS. The PC keys and menu work while you play.

## Testing without a headset

Double-clicking `index.html` will not work; the files need a web server. In this folder run `python -m http.server 8000`, then open:

- `http://localhost:8000/?local&sim`: a scripted gorilla runs around. Open it in two windows side by side to see the game modes working. `local` skips Photon.
- `?device=mobile` or `?device=pc` forces a control scheme.

`tools/textures.js` is the source of the images in `assets/`; the game doesn't load it.
