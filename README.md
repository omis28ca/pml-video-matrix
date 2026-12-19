# PM Lounge Video Control

A local lounge control app with a simple staff interface and a separate administrator area. Requires Node.js 22 or newer; there are no third-party runtime dependencies.

For deployment to the target lounge network and hardware, use the [deployment handoff runbook](docs/DEPLOYMENT-HANDOFF.md). It separates confirmed test-room details from target-site inputs and covers service startup, HTTPS/tablet access, credentials, verification, backups, and rollback.

## Run

```powershell
cd W:\src\pml-video-matrix
npm start
```

Open **http://127.0.0.1:3333** on the server computer. Create the first administrator account with a unique 4–6 digit numeric PIN. Leading zeros are preserved. Setup is only available from localhost. Add named staff accounts and assign each a unique PIN under Administration → Access. Daily sign-in requires only the PIN; account names remain visible to administrators and in the activity log. The Binary controller retains its separate credentials.

For a forgotten app PIN/password, stop the server, then start it once with `$env:PML_RECOVER_ACCOUNT = 'pmadmin'` followed by `node server.mjs`. On localhost the app offers a one-time 4–6 digit PIN reset for that exact existing account. Recovery expires after 15 minutes, disables itself after success, and revokes existing sessions. It preserves device configuration and never changes the controller password. Clear the shell variable after this recovery run with `Remove-Item Env:PML_RECOVER_ACCOUNT` before starting normally again. Recovery is unavailable to non-loopback clients and requests from another origin.

The tablet layout uses bottom navigation, 52-pixel button/input targets, larger checkboxes, and scrolling dialogs with large confirmation buttons. Daily sign-in requires only a unique 4–6 digit staff PIN entered on a large on-screen keypad. Home is the default landing page and presents the local Comcast/Xfinity channel lineup with large channel cards, station logos, text search, an HD filter, and progressive loading. The Screens page keeps all sources on the left and every screen and saved screen group on the right at the tested tablet sizes. Groups have a distinct Group badge and card style. Each source has a staff-friendly icon (TV, laptop, camera, and similar) that an administrator can change. Staff can drag that icon onto one screen or group, or tap the icon and then tap a destination; either action immediately opens the route confirmation. The same icon then appears on assigned screen cards alongside the source name. Administrators create and edit groups from the main Groups tab; staff can view them and use them as routing targets. Tapping a screen thumbnail or eye icon opens the latest snapshot when the live controller provides one. The admin device directory becomes labeled cards instead of a wide table. Desktop layouts remain available above 1366 pixels when no coarse pointer is present. Browser checks covered 768×1024 portrait and 1024×768 landscape; physical tablet/keyboard testing has not been performed.

The initial inventory is a sanitized extraction of the supplied controller export's CORE section: 9 sources, 10 video receivers, 4 audio receivers. No account hashes, service tags, or device MAC addresses from that export are included. Screen illustrations are placeholders. The app starts in **simulation** and sends no controller commands until live mode is explicitly configured.

## Included

- Staff sign-in, screen selection, source selection, and route previews.
- Plain-text routing with exact device names or aliases and named groups. Examples: `Show TX-1 on RX-5`, `Put TX-2 on all screens`, `Route Cable Box 1 to Lobby TV` after those names/aliases are configured, or `Run Opening Setup` after saving that preset.
- Optional OpenAI-powered lounge assistant for natural-language routing. The model produces a strict structured intent containing only current source, screen, and preset IDs; the server validates that intent and always requires the existing route review before execution. Without an API key, the exact-name deterministic parser remains available in Basic mode.
- Stable controller group IDs preserve references when names or indexes change. Duplicate names, aliases, and indexes are validated. Receiver indexes include audio receivers in the same namespace.
- Administrator device names/indexes/aliases; video screen groups; source-to-screen presets and snapshots of assigned screens; staff/admin accounts; activity log.
- Server-side role enforcement, salted scrypt password hashes, HttpOnly session cookies, origin checks, sign-in rate limiting, serialized writes, expiring single-use routing previews, durable local state, and per-screen success/failure results.
- REST adapter for discovery, routing with readback, and name/index editing with readback. Login, discovery, and decoded transmitter previews were verified on the physical firmware 4.7.0 controller. Routing/readback tests also pass against a mock controller; an agent-observed physical single-screen routing acceptance test is still required at deployment.

## Source preview images

The Sources tab shows periodically fetched transmitter images using the documented `GET /api/v1/moip/video_tx/{id}/preview` endpoint. It defaults to a refresh cycle every 10 seconds after the previous cycle completes; choose 5 seconds, 30 seconds, or manual refresh. Tap an available image for a larger view. Fetching pauses while the page is hidden or another app section is open. Offline transmitters are labeled instead of generating simulated images. A failed refresh marks a previous frame stale and keeps its last-success timestamp visible.

This is a snapshot view, not continuous video. The timestamp reports when the app fetched the image; the controller can return a cached frame. A transmitter preview does not verify TV power, HDMI reception, or the TV's actual displayed image. The public API documents image previews, not a browser-ready continuous stream. Image availability depends on endpoint connectivity, source signal, and controller capabilities.

Images travel through the authenticated app server so controller JWTs are never exposed to staff browsers. The server resolves group IDs to video-component IDs, accepts only PNG/JPEG with matching signatures, limits each image to 2 MB, caches/coalesces requests for five seconds, and permits at most two controller preview requests at once. Images and preview cache stay in memory and are not saved to disk. The TX-1 preview was verified on the physical firmware 4.7.0 device and decoded at 480×270; recheck on the deployed hardware.

## Connect the Binary controller

Screenshot-supplied controller: `pm-moip-ctrl`, `10.10.1.117`, firmware `4.7.0`.

Set credentials in the server's process environment before starting it. Do not put real credentials in source files or commit them. The normal `npm start` and `npm run dev` commands load an optional root `.env` file using Node's built-in environment-file support. The real `.env` is ignored by Git; use `.env.example` as a variable-name template. It accepts:

- `MOIP_USERNAME` and `MOIP_PASSWORD` for controller login, or
- `MOIP_TOKEN` for an existing controller JWT.

In Administration → Controller, configure the URL, save **Live** mode, then **Discover & sync devices**. Live routing requires an initial successful discovery. Discovery uses the controller's current IDs, names and indexes, replacing the imported inventory; aliases are retained for matching IDs. Presets with missing IDs fail validation rather than redirecting to another device. Check groups after hardware replacement. Staff can refresh live status; route readbacks update the app after each successful command. There is no background WebSocket subscription yet, so changes made in another controller UI require Refresh status.

Alternatively, use **Connect to the lounge controller** in Administration → Controller. Enter the existing controller username/password and click **Connect & discover devices**. This authenticates and reads inventory before enabling live mode; it sends no routing or device-setting changes. These credentials are retained only in server memory and are cleared on restart. The form clears the password after submitting. The endpoint requires an app administrator and a localhost connection or direct TLS. A local HTTPS reverse proxy must connect over loopback. Environment credentials remain available for unattended operation.

HTTP connections use Digest login (MD5, supporting both qop=auth and the legacy no-qop challenge observed on the test-room firmware 4.7.0 controller); HTTPS uses the documented POST login. TLS certificate verification remains enabled. For a controller with an untrusted certificate, install its trusted CA and use Node's `NODE_EXTRA_CA_CERTS`. Controller passwords and JWTs stay on the server. A supplied JWT needs replacement when it expires; username/password sessions automatically reauthenticate once on HTTP 401.

## Lounge assistant

Set `OPENAI_API_KEY` in the server process environment or the ignored root `.env` file to enable AI mode. `OPENAI_MODEL` is optional and defaults to `gpt-6-luna`, chosen for this frequent, bounded intent-extraction task. The server calls the OpenAI Responses API with Structured Outputs and `store: false`; the API key is never sent to staff browsers or written to app state. Restart the server with `npm start` after changing these variables.

The model receives the staff request plus the current sanitized device/group/preset inventory (names, aliases, app IDs, and source icon labels). It does not receive app PINs, controller credentials, controller tokens, preview images, or audit history. The model cannot execute controller operations. Its output is constrained to route, preset, or clarify; all IDs are validated against current state, and staff must approve the normal expiring preview before execution. If the model service fails, an exact deterministic command can still be parsed as a fallback.

## Comcast/Xfinity channel guide

Set `TVMEDIA_API_KEY` and `TVMEDIA_ZIPCODE` in the ignored root `.env` file, then restart the server. The Home page uses TV Media to find the Comcast/Xfinity lineup for that ZIP code and prefers the provider's digital lineup when more than one is available. The API key and configured ZIP code stay on the server and are never returned to staff browsers.

The Home page requests programming from three hours before the current time through four hours ahead so a long show already in progress is still identified correctly. Each channel card shows what is on now and what is up next; tapping it opens that channel's upcoming schedule. Searches include program and episode names in addition to channel information.

The selected lineup is cached in memory for six hours and programming is cached for 30 minutes. Staff can request a refresh from Home; repeated refreshes within five minutes reuse the current data to protect the API request allowance. Station logos are loaded from TV Media's documented TV Passport CDN. A missing or failed logo falls back to the station abbreviation.

EPGtalk is available as a keyless automatic fallback. Administrators can enable or disable failover and choose the Combined, US, US Local, Sports, Latino, UK, or Free TV public guide under Administration → Guide. Saving tests the selected endpoint before accepting it. If TV Media fails, Home identifies EPGtalk as the active backup provider; the server waits five minutes before retrying the failed primary. EPGtalk data is cached for 30 minutes and its remote logos are restricted to the known image hosts allowed by the app's content security policy. Because EPGtalk is not the local Comcast lineup, backup channel numbers may differ.

## Xfinity IR control and program scheduling

Administration → Remote connects the four-output ESP32 IR Hub and maps each physical IR output to the video-matrix source carrying that Xfinity box. The lounge hub was reached at `http://irhub-4ef5a0.local`; its status endpoint and a live `XF_EXIT` transmission on output 1 were verified. The hub API uses plain HTTP without authentication, so keep it on the trusted lounge network and do not expose it to the internet.

From a channel's schedule on Home, staff can choose **Watch this program** or **Schedule this program**, select one or more screens, and review the exact boxes and routes before approval. For a program that is on now, the app first retunes each mapped Xfinity box already feeding the selected screens. It allocates and routes another available box only when the current box also feeds a screen outside the selection, is reserved for conflicting programming, or the selected screen is not using a mapped Xfinity source. Future programs reserve an available box and the server tunes and routes it at start time. Overlapping reservations cannot use the same box unless they represent the same program.

Automatic tuning sends `XF_EXIT`, the channel digits, and `XF_OK` to the selected isolated output. Only integer channel numbers can be entered automatically. The configured Xfinity presets should still be verified against all four physical boxes; learned hub commands can replace a preset without changing this app. The server must remain running for scheduled programs. Simulation mode updates only app state and intentionally sends no IR or controller commands.

The initial controller URL is HTTP, matching the exported server configuration. A local network connection is required; internet hosting alone cannot reach `10.10.1.117`. To serve staff devices on the lounge network, run behind an HTTPS reverse proxy with access to this server. `HOST` defaults to `127.0.0.1`; `HOST=0.0.0.0` enables LAN binding. Behind HTTPS, set `SECURE_COOKIE=true` and `PUBLIC_ORIGIN` to the exact browser origin (for example `https://video.example.internal`, with no trailing slash). Keep first-run setup on localhost. `PORT` defaults to `3333`.

Local state lives in ignored `.data/state.json` (or the `STATE_DIR` environment directory). Protect and back up that directory: it contains app account hashes, configuration and the latest 500 audit events. Sessions expire after eight hours and on server restart. This starter supports one server process; do not share its state file between instances. Removing staff revokes their existing sessions because every request rechecks the user.

Simulation edits are app-only. They are not automatically pushed to the controller on switching modes. To rename or reindex physical devices, discover in live mode, then edit each device in Administration → Devices. Those live saves explicitly update the controller. Advanced IR/serial/EDID, audio routing and video-wall settings remain in the Binary UI in this first version.

## Verify

```powershell
npm test
```

Tests use temporary state and a mock controller, never the physical installation. They cover authorization, command ambiguity, audio exclusion, stable IDs after index changes, stale/replayed previews, persistence, partial routing failures, and controller readbacks.

## Protocol references

- [Official MoIP REST API v1.3.0](https://help.snapone.com/moip-ig/Content/Binary%20MoIP%20Topics/API%20v1.3.0.html): JWT login, unit/group discovery, `PUT /api/v1/moip/group_rx/{id}` routing, group name/index settings.
- [Legacy ASCII protocol v1.9](https://www.snapav.com/wcsstore/ExtendedSitesCatalogAssetStore/attachments/documents/MediaDistribution/ProtocolsAndDrivers/SnapAV_Binary_MoIP_API_V1.9.pdf): reference only; not used by this app.

The public REST documentation is not a guarantee of every capability on firmware 4.7.0. Confirm live discovery and a single-screen route on site before bulk operation.
