# ایران درایو — IRAN DRIVE

A 3D open-world driving game for modern browsers and Android phones, built with Next.js, Three.js and TypeScript. This package is a **web/PWA project**, not a native APK. It can be installed from a supported Android browser after it is deployed to an HTTPS address.

## Included game systems

- 6 km × 6 km world with city, countryside, hidden areas and the spiral tower route.
- 21 Iranian and international vehicles with free customization.
- Third-person and cockpit cameras, touch controls, driving physics and light vehicle damage.
- Follow Each Other and Hide & Seek multiplayer room modes.
- Small local minimap; the full world map is not exposed.

## Offline and hotspot multiplayer

- **Single-player:** the driving world is client-side and can run offline after the app shell and static game files have been loaded and cached once. Local profile, garage, settings, discovered locations, mission progress and coins are saved in browser storage on the device.
- **Hotspot multiplayer:** uses a direct, local-only WebRTC DataChannel connection between the host phone and each guest. The app does not use a room server, internet signalling, STUN or TURN for this mode. ICE gathering is given a larger candidate window and uses a bundled transport/candidate pool to improve pairing on mobile Wi-Fi. The game state is hosted by the phone that created the room.
- **Pairing is manual:** all phones first join the same phone hotspot or Wi-Fi. The host shares an invite text; a guest pastes it into the game and sends the generated answer back; the host pastes and accepts that answer. The host creates a new invite for each additional phone. Once paired, driving data moves over the local network.
- **No automatic LAN discovery:** a browser/PWA cannot scan the local network or listen on a phone's TCP port like a native Android app. The one-time invite/answer exchange is therefore required in this web build.
- **Secure-origin requirement:** open the PWA from its HTTPS address on every phone at least once before offline use; browsers restrict WebRTC on ordinary non-secure HTTP pages.
- **Link resilience:** both sides exchange lightweight heartbeats and measure round-trip time. Brief ICE disconnects get a recovery grace period; stale links are cleaned up instead of leaving ghost players. Sync timeouts are tolerated briefly, and a bounded send queue prevents a slow link from accumulating a long backlog of obsolete driving states.
- **Device caveat:** the hotspot/router must allow connected clients to communicate with one another, and the browser must support WebRTC. Some hotspot implementations isolate clients; some browsers also restrict or obfuscate local host candidates. The browser build cannot bypass client isolation or force Android to expose a LAN address. Real phone-to-phone testing is still required.
- The service worker caches the app navigation and Next.js static assets after a successful HTTPS load. The first launch and first cache fill require internet.

## Requirements

- Node.js 22 or newer for development and deployment.
- No database or internet connection is required for offline single-player after the PWA has been loaded and cached.

## Run locally

1. Install Node.js 22 or newer.
2. Extract this ZIP and open a terminal in the extracted folder.
3. Run `npm install`.
4. Run `npm run dev` and open `http://localhost:3000`.

No database setup is needed for single-player or direct hotspot multiplayer. Local profile, car customization, discoveries, mission progress and coins are stored on each device. Hotspot multiplayer requires both devices to have loaded the PWA once and to remain on the same local Wi-Fi/hotspot.

For a production build, run `npm run build`, then `npm start`.

## Deploy for free (test/hobby use)

For a first installation from a public link, publish the project as a Render **Web Service** connected to a GitHub repository. The included `render.yaml` contains the Node build and start commands. Hosting is only needed for the initial download/cache fill; after the app has loaded successfully and its files are cached, offline single-player can reopen without internet. Free hosts may sleep, so the first online visit after inactivity can take time.

## Install on an Android phone without an APK

After the site is deployed to HTTPS:

1. Open the public HTTPS game link in Chrome on Android.
2. Open Chrome's three-dot menu.
3. Tap **Install app** or **Add to Home screen**.
4. Confirm. The app icon appears on the phone and opens in standalone display.

This method is free, but it installs the PWA from the browser; it does not create an APK file.

## Create an APK package

After the HTTPS PWA is live:

1. Open [PWABuilder](https://www.pwabuilder.com/).
2. Enter the deployed HTTPS address.
3. Let PWABuilder inspect the manifest and service worker.
4. Choose **Package for stores** → **Android** → **Other Android**.
5. Generate and download the Android package. Follow the generated package's instructions for signing and `assetlinks.json` before distribution.

A Google Play developer account is required to publish an app on Google Play; it is not required merely to install the PWA from Chrome. PWABuilder's Android TWA packaging requires the PWA to be publicly hosted over HTTPS first.

## PWA files added

- `src/app/manifest.ts`: install name, icon, display mode and orientation.
- `public/sw.js`: service worker; it does not cache API responses.
- `public/offline.html`: offline information page.
- `public/icons/`: 192 px and 512 px app icons.

The installed PWA can reopen the cached game after its first successful load. The first load and initial cache fill require internet. Direct hotspot multiplayer works only after the initial app cache is present and the phones complete the manual offer/answer pairing while on the same local network.


## Fixes in this revision

- Lobby sync is serialized so slow requests cannot overlap and start a round twice.
- Follow mode now starts in the lobby; it no longer enters the game before the host presses Start.
- Both follow and hide-and-seek require at least two players before a round can start.
- Follow-mode players receive deterministic spread-out spawn positions to avoid spawning on top of one another.
- Direct hotspot networking uses local-only WebRTC DataChannels with no online signalling service, bounded transport buffering, peer heartbeats, RTT measurement and a temporary-disconnect grace period.
- Each hotspot guest is paired with a one-use invite/answer, bounded by a three-minute pending-invite timeout; up to eight players are supported per room.
- Stale or duplicate guest identities are rejected, and movement packets with an older sequence number are ignored.
- Repeated car-collision events are rate-limited to reduce multiple impacts while cars remain in contact.
- Remote vehicle colors and vehicle models refresh when a player changes their appearance.
- Remote vehicle geometries, materials and textures are disposed when they leave.
- A hider's car is held stationary after the server marks that player as found.
- Road, dirt, terrain, concrete, facade and licence-plate texture backing resolutions are doubled. High graphics now rebuilds the terrain with a denser mesh; switching presets releases the previous terrain geometry.
- The service worker now caches same-origin scripts, styles, fonts and images as they load, while continuing to bypass API responses.
- Vehicle customization rebuilds now reattach the replacement car model to the scene.
- Keyboard, touch and tilt inputs are cleared on blur, pause, showroom return and drive exit to prevent stuck controls.
- Late multiplayer responses from a previous drive session are ignored; create/join/start actions are guarded against duplicates and stale UI state.
- Per-connection session tokens prevent delayed sync or leave requests from an older connection taking control of a rejoined player.
- Newly joined players start at the current event cursor, so old round notifications are not replayed to them.
- A timed-out host is handed over safely; an empty room can accept a new host; room-code generation checks uniqueness.
- Hiders marked as found are frozen by the room service as well as by local driving controls.
- Room creation and action responses no longer wait for best-effort database metadata writes; single-player remains usable without `DATABASE_URL`.
- Multiplayer requests have bounded timeouts, and malformed JSON / missing session data return client errors instead of failing deeper in the handler.

These are source-level corrections. A production build and real-device performance test still need to be run in an environment with the project's dependencies installed.
