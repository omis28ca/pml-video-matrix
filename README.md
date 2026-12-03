# PM Lounge Video Control

A local lounge control app with a simple staff interface and a separate administrator area. Requires Node.js 22 or newer; there are no third-party runtime dependencies.

## Run

```powershell
cd W:\src\pml-video-matrix
npm start
```

Open **http://127.0.0.1:3333** on the server computer. Create the first administrator account with a six-digit numeric PIN. Leading zeros are preserved. Setup is only available from localhost. Add staff accounts under Administration → Access. Existing passwords continue to work until replaced with a PIN. The Binary controller retains its separate credentials.

For a forgotten app PIN/password, stop the server, then start it once with `$env:PML_RECOVER_ACCOUNT = 'pmadmin'` followed by `node server.mjs`. On localhost the app offers a one-time PIN reset for that exact existing account. Recovery expires after 15 minutes, disables itself after success, and revokes existing sessions. It preserves device configuration and never changes the controller password. Clear the shell variable after this recovery run with `Remove-Item Env:PML_RECOVER_ACCOUNT` before starting normally again. Recovery is unavailable to non-loopback clients and requests from another origin.

The tablet layout uses bottom navigation, 52-pixel button/input targets, larger checkboxes, numeric PIN keyboards, and scrolling dialogs with large confirmation buttons. Screen selection updates in place without rebuilding the page. A floating selection review bar remains above the bottom navigation while screens are selected. Select all applies to the currently visible screen group. Portrait uses two columns for screens and source previews; landscape uses three. The admin device directory becomes labeled cards instead of a wide table. Desktop layouts remain available above 1366 pixels when no coarse pointer is present. Browser checks covered 768×1024 portrait and 1024×768 landscape; physical tablet/keyboard testing has not been performed.

The initial inventory is a sanitized extraction of the supplied controller export's CORE section: 9 sources, 10 video receivers, 4 audio receivers. No account hashes, service tags, or device MAC addresses from that export are included. Screen illustrations are placeholders. The app starts in **simulation** and sends no controller commands until live mode is explicitly configured.

## Included

- Staff sign-in, screen selection, source selection, and route previews.
- Plain-text routing with exact device names or aliases and named groups. Examples: `Show TX-1 on RX-5`, `Put TX-2 on all screens`, `Route Cable Box 1 to Lobby TV` after those names/aliases are configured, or `Run Opening Setup` after saving that preset.
- Deterministic parsing, not an LLM. Unsupported or ambiguous requests ask for correction instead of guessing. This first version supports one source and one screen/group per request, plus all screens. It does not interpret channel changes, schedules, power commands, or arbitrary conversations.
- Stable controller group IDs preserve references when names or indexes change. Duplicate names, aliases, and indexes are validated. Receiver indexes include audio receivers in the same namespace.
- Administrator device names/indexes/aliases; video screen groups; source-to-screen presets and snapshots of assigned screens; staff/admin accounts; activity log.
- Server-side role enforcement, salted scrypt password hashes, HttpOnly session cookies, origin checks, sign-in rate limiting, serialized writes, expiring single-use routing previews, durable local state, and per-screen success/failure results.
- REST adapter for discovery, routing with readback, and name/index editing with readback. The adapter has been tested against a local mock of the published API; it has **not been tested on the physical controller**.

## Source preview images

The Sources tab shows periodically fetched transmitter images using the documented `GET /api/v1/moip/video_tx/{id}/preview` endpoint. It defaults to a refresh cycle every 10 seconds after the previous cycle completes; choose 5 seconds, 30 seconds, or manual refresh. Tap an available image for a larger view. Fetching pauses while the page is hidden or another app section is open. Offline transmitters are labeled instead of generating simulated images. A failed refresh marks a previous frame stale and keeps its last-success timestamp visible.

This is a snapshot view, not continuous video. The timestamp reports when the app fetched the image; the controller can return a cached frame. A transmitter preview does not verify TV power, HDMI reception, or the TV's actual displayed image. The public API documents image previews, not a browser-ready continuous stream. Image availability depends on endpoint connectivity, source signal, and controller capabilities.

Images travel through the authenticated app server so controller JWTs are never exposed to staff browsers. The server resolves group IDs to video-component IDs, accepts only PNG/JPEG with matching signatures, limits each image to 2 MB, caches/coalesces requests for five seconds, and permits at most two controller preview requests at once. Images and preview cache stay in memory and are not saved to disk. The existing binary format and firmware must still be verified on the physical device.

## Connect the Binary controller

Screenshot-supplied controller: `pm-moip-ctrl`, `10.10.1.117`, firmware `4.7.0`.

Set credentials in the server's process environment before starting it. Do not put real credentials in source files or commit them. The app does not automatically load `.env` files. It accepts:

- `MOIP_USERNAME` and `MOIP_PASSWORD` for controller login, or
- `MOIP_TOKEN` for an existing controller JWT.

In Administration → Controller, configure the URL, save **Live** mode, then **Discover & sync devices**. Live routing requires an initial successful discovery. Discovery uses the controller's current IDs, names and indexes, replacing the imported inventory; aliases are retained for matching IDs. Presets with missing IDs fail validation rather than redirecting to another device. Check groups after hardware replacement. Staff can refresh live status; route readbacks update the app after each successful command. There is no background WebSocket subscription yet, so changes made in another controller UI require Refresh status.

Alternatively, use **Connect to the lounge controller** in Administration → Controller. Enter the existing controller username/password and click **Connect & discover devices**. This authenticates and reads inventory before enabling live mode; it sends no routing or device-setting changes. These credentials are retained only in server memory and are cleared on restart. The form clears the password after submitting. The endpoint requires an app administrator and a localhost connection or direct TLS. A local HTTPS reverse proxy must connect over loopback. Environment credentials remain available for unattended operation.

HTTP connections use Digest login (MD5, supporting both qop=auth and the legacy no-qop challenge observed on the test-room firmware 4.7.0 controller); HTTPS uses the documented POST login. TLS certificate verification remains enabled. For a controller with an untrusted certificate, install its trusted CA and use Node's `NODE_EXTRA_CA_CERTS`. Controller passwords and JWTs stay on the server. A supplied JWT needs replacement when it expires; username/password sessions automatically reauthenticate once on HTTP 401.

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
