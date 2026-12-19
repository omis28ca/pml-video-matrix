# PM Lounge deployment handoff

Prepared December 3, 2026 for the agent installing this app on the lounge network and target hardware.

## Objective and scope

Deploy the existing application, make it start reliably after a host reboot, and verify it from the actual staff tablet. Preserve the existing Binary MoIP installation. Deployment is not authorization to reset devices, update firmware, change switch/VLAN settings, rename/reindex the whole installation, or route every display.

Start with discovery and previews. The currently authorized physical test is **TX-1 → RX-BAR-RIGHT in the test room only**. Verify those devices by current controller identity before sending a command. Ask the site owner for a different test target or an expanded rollout when needed.

The repository is [omis28ca/pml-video-matrix](https://github.com/omis28ca/pml-video-matrix). The current application baseline is commit `93457911b79bd20e3212a6e1e5a1cd1cd8df0abe` on `main`; this document may be delivered in a subsequent commit. Inspect the actual checkout and record the revision you deploy.

## Confirmed facts versus target-site inputs

| Item | Known from this development session | Deployment action |
| --- | --- | --- |
| Controller | Binary B-900-MOIP-4K-CTRL, named `pm-moip-ctrl` | Confirm the physical controller and site ownership |
| Controller firmware | `4.7.0` | Record the installed version; do not upgrade as a deployment step |
| Controller address | `http://10.10.1.117` on the test network | Verify reachability and correct device identity from the target host |
| Controller login | Export identified username `admin`; owner knows the credentials | Obtain through the approved local UI or secret provisioning channel; no password is in this guide |
| Development host | Windows, checkout `W:\src\pml-video-matrix`, Node `v24.18.1` | This path is not a requirement for the target host |
| App login | Development administrator `pmadmin`, with a user-chosen 4–6 digit PIN | Create production accounts or explicitly arrange a protected state migration |
| Imported inventory | 9 sources, 10 video receivers, 4 audio receivers | Includes disconnected and historical devices; it is not an online-device count |
| Test source | Originally `TX-1`, subsequently renamed `TX-1-CABLE BOX`; aliases include `Cable Box 1` and `Comcast 1` | Discover current name and ID rather than assuming an index |
| Test receiver | `RX-BAR-RIGHT` | Physically identify the test-room display before routing |
| Export group IDs | Source `1005`, receiver `1131`; source video component `1002` | These identify the current controller configuration only; verify after discovery |
| Live behavior verified | Controller login, discovery, and the TX-1 preview image; preview decoded as 480×270 | Recheck on the target installation |
| Routing evidence | Application/mocked-controller tests passed; a physical routing test with an observer was not established by this agent | Verify a single allowed display with an on-site observer |
| Tablet UI evidence | Browser-size checks at 768×1024 and 1024×768 | Actual tablet, OS/browser, Wi-Fi, keyboard, and kiosk behavior still need testing |

Before deployment, obtain the target host OS/architecture, approved install and data paths, service account, management access, staff Wi-Fi/VLAN, controller subnet/routing, app hostname, TLS certificate/trust plan, backup destination, and maintenance window. The host, DNS name, and tablet model have not been specified. Do not invent their values.

## Architecture and network placement

```text
Staff tablet on authorized Wi-Fi
          |
       HTTPS 443
          |
LAN reverse proxy on the application host
          |
     127.0.0.1:3333
          |
Single Node.js application process + persistent STATE_DIR
          |
Controller HTTP(S) REST API and image previews
          |
Binary controller → existing MoIP transmitters/receivers
```

Use an always-on host with wired LAN connectivity, persistent local storage, accurate time, and disabled sleep/hibernation. A small managed Windows/Linux computer or VM is suitable if it can reach both the staff-facing network and the controller through approved routing. Determine capacity from the actual installation; no production sizing benchmark has been performed.

The tablet does not connect directly to the controller and does not receive its credentials. The application sends control requests and fetches small snapshots; it does not transport the HDMI multicast video stream. Do not bridge staff Wi-Fi into the MoIP VLAN or change multicast/IGMP settings to make the app work. Preserve the installer's video-network design. The vendor's [network planning guide](https://help.snapone.com/moip-ig/Content/Networking%20Topics/Network%20planning.htm) covers the MoIP network itself.

| Connection | Required access |
| --- | --- |
| Staff tablet → application hostname | HTTPS TCP 443 on the approved LAN/VPN |
| Reverse proxy → Node process | Loopback TCP 3333, or the explicitly configured `PORT` |
| App host → controller | TCP 80 for the currently configured HTTP API, or 443 if controller HTTPS is configured and trusted |
| Management workstation → host | Only the site's approved administration mechanism |
| Host → GitHub / Node distribution | Needed to retrieve source/runtime; not required for ordinary app operation |

Do not expose this PIN-based application or the controller's ports to the public internet. Restrict access to authorized staff networks. App health does not prove controller connectivity, and the configured `live` label does not prove credentials survived a restart.

## Software and persistent state

- Node.js **22 or newer** is required by `package.json`; Node 24 was used during development. Choose a currently supported LTS patch from the [official Node release list](https://nodejs.org/en/about/previous-releases), verify it on the target OS, and record the exact version.
- Git is required for source checkout. There are no third-party runtime dependencies and no frontend build step. `npm ci` validates the lockfile/install; `npm test` runs the current 15 automated tests using temporary state and mock controllers.
- Run **one application process**. There is no shared database, clustering support, or safe concurrent access to one state file. Do not deploy multiple replicas or use a service manager's cluster mode.
- Prefer an explicit, absolute `STATE_DIR` outside the source checkout. The file `STATE_DIR/state.json` contains app account hashes, names/aliases, controller address/mode, groups, presets, saved routes, and the latest 500 audit events. The directory must be writable by the service account and inaccessible to unrelated users.
- `.data/`, `.env`, and `*.config` are ignored by Git. The original Binary export includes sensitive account information; it is not needed to run the app and must not be committed or served.
- A fresh installation seeds the sanitized development inventory and starts in simulation. It does not import a production configuration automatically. Discovery replaces inventory from the live controller; disconnected historical devices may remain present.
- A state migration is optional and requires the owner's decision. Copying the development state also copies its account hashes and saved configurations. Prefer new production accounts unless preserving that state is explicitly required. Never use a public repository or issue attachment to transport state or secrets.

## Environment variables

The app reads the service process environment. It **does not automatically load `.env` files**.

| Variable | Default / purpose |
| --- | --- |
| `HOST` | `127.0.0.1`. Keep loopback binding behind a same-host reverse proxy |
| `PORT` | `3333` |
| `STATE_DIR` | `<checkout>/.data`; use an approved absolute persistent path for deployment |
| `PUBLIC_ORIGIN` | Exact tablet-facing origin, e.g. `https://video.example.internal`, with no trailing slash. Must match the browser's Origin header |
| `SECURE_COOKIE` | Set to the literal `true` for the HTTPS tablet-facing deployment |
| `MOIP_USERNAME` | Controller username, provisioned securely for unattended operation |
| `MOIP_PASSWORD` | Controller password, provisioned securely for unattended operation |
| `MOIP_TOKEN` | Optional alternative controller JWT; do not set alongside username/password. Must be replaced when it expires |
| `NODE_EXTRA_CA_CERTS` | Optional absolute PEM CA path for a controller certificate that is not otherwise trusted by Node |
| `PML_RECOVER_ACCOUNT` | One-time local app-PIN recovery. **Unset during normal service operation** |

The UI's **Connect & discover devices** keeps controller credentials only in process memory. They are lost on restart. For unattended reboot recovery, provide `MOIP_USERNAME`/`MOIP_PASSWORD` through the service's approved protected secret mechanism. Environment login can reauthenticate after a controller HTTP 401; a fixed `MOIP_TOKEN` cannot refresh itself.

HTTP controller login uses Digest MD5, including the legacy no-qop challenge observed on firmware 4.7.0. Controller HTTPS uses the documented POST login. TLS verification stays enabled; install trust properly instead of disabling verification. These details come from the implementation and the official [MoIP API reference](https://help.snapone.com/moip-ig/Content/Binary%20MoIP%20Topics/API%20v1.3.0.html).

## Deployment procedure

### 1. Inspect and record

1. Identify the actual host, install directory, data directory, running service, and network assignments. Inspect an existing checkout before changing it; preserve unrelated edits and stop if they overlap the deployment.
2. Record the deployed commit, Node version, current controller firmware, and existing source/display routes. Export a controller backup through its normal management interface before any later physical reconfiguration.
3. Obtain the owner's approved test source/display and an on-site observer. This handoff only identifies TX-1 and RX-BAR-RIGHT as the current test pair.
4. If upgrading, back up the application state and service/proxy configuration before changing versions. Never use `git clean -fdx`, broad filesystem deletion, or a forced Git reset as a deployment shortcut.

### 2. Retrieve and test source

For a new host, clone into the approved empty install directory:

```text
git clone https://github.com/omis28ca/pml-video-matrix.git <approved-install-directory>
cd <approved-install-directory>
git rev-parse HEAD
node --version
npm ci
npm test
```

The angle-bracket paths are placeholders, not commands to paste unchanged. On an existing host, fetch and inspect the intended revision first; do not overwrite local work. Keep the previous deployable checkout/release available for rollback.

### 3. Bootstrap locally, before exposing the proxy

Do this before enabling tablet/network access to a new instance. The backend's locality check uses its TCP peer: a same-host reverse proxy also appears local. Consequently, exposing an uninitialized instance through that proxy would expose first-run setup.

Start temporarily on loopback with the chosen `STATE_DIR`, **without** `SECURE_COOKIE=true` or a production `PUBLIC_ORIGIN`, because this bootstrap browser uses plain HTTP localhost. Remove any inherited `PML_RECOVER_ACCOUNT` setting. Have the owner open `http://127.0.0.1:3333` on the host, create the administrator and 4–6 digit PIN, and keep the PIN out of logs and chat. Remote-only installations need an approved interactive local browser/console; do not bypass setup's locality restriction.

Example Windows PowerShell settings, after substituting the approved paths:

```powershell
$env:HOST = '127.0.0.1'
$env:PORT = '3333'
$env:STATE_DIR = 'C:\ProgramData\PM-Lounge\state'
node server.mjs
```

Example Linux settings:

```sh
HOST=127.0.0.1 PORT=3333 STATE_DIR=/var/lib/pml-video-matrix node server.mjs
```

These are foreground bootstrap examples, not an installed persistent service. Create the chosen data directory and its service-account permissions using the target OS's normal administration tools before starting.

### 4. Install persistent service and HTTPS

Stop the foreground bootstrap process before starting the service with the **same `STATE_DIR`**. Do not start a second process against it.

Use the host's existing approved service manager. Required service settings:

| Setting | Required value/behavior |
| --- | --- |
| Executable | Absolute path to the installed Node executable |
| Arguments | Absolute path to `<install-directory>/server.mjs` |
| Working directory | Approved application checkout/release directory |
| Identity | Dedicated least-privilege OS account; write access only to required state/log paths |
| Startup | Start at boot without an interactive user login |
| Restart behavior | Restart on failure with backoff; exactly one process |
| Environment | Explicit `STATE_DIR`, loopback `HOST`, port, `PUBLIC_ORIGIN`, `SECURE_COOKIE=true`, and approved secret provisioning |
| Logs | Collect stdout/stderr with rotation; do not log request bodies or controller Authorization headers |
| Maintenance | Stop/start only this application's service, not every `node.exe` process on the host |

On Linux, a systemd service with `User`, `WorkingDirectory`, `ExecStart`, `Restart=on-failure`, and protected environment/credential provisioning is a suitable pattern. On Windows, use the organization's existing Node-capable service wrapper or managed startup task with an explicit working directory, restart policy, and a noninteractive service account. The repo does not currently include an installed Windows service, systemd unit, Docker image, or reverse-proxy deployment package; create the selected host's configuration during deployment and record it in the handoff. Do not assume `npm start` in an interactive terminal is a completed deployment.

Configure a same-host HTTPS reverse proxy using the site's approved software/certificate approach:

- Route the approved hostname's `/` and `/api/*` paths to `http://127.0.0.1:3333` without rewriting paths.
- Preserve the public Host/Origin relationship. Set `PUBLIC_ORIGIN` explicitly to the exact external origin. The app does not use `X-Forwarded-Proto` to infer it.
- Set `SECURE_COOKIE=true` on the backend and use HTTPS from tablets. Trust the certificate on the actual tablet; internal hostnames need an appropriate internal-CA/managed-trust plan.
- Disable caching for API responses and previews; preserve backend cache/security headers. Do not strip `data:` from the existing `img-src` content-security policy: previews render as decoded data URLs. `blob:` is intentionally not needed.
- Permit enough upstream time for discovery and serial per-receiver route readbacks; the app makes multiple controller requests and uses an eight-second timeout per request. Validate timeouts against the real inventory instead of assuming all requests finish within eight seconds overall.
- Restrict inbound host firewall access to the approved staff/management networks. Keep backend port 3333 private.
- Keep `/api/setup` and `/api/recover-pin` blocked at the staff-facing proxy; allow local-console recovery only. Do not leave recovery enabled on the normal service. Rate limiting currently sees the proxy's peer IP, so failed logins behind one proxy share its 20-attempt/15-minute bucket.

Resolve the hostname from the actual tablet Wi-Fi and confirm HTTPS trust, then sign in through that hostname. Do not use `127.0.0.1` on a tablet: that means the tablet itself.

### 5. Connect and discover the controller

1. Confirm the target host can reach the intended controller. A read-only unauthenticated GET to `http://10.10.1.117/api/v1/base/auth/login` should offer Digest authentication (401 is expected); it is not a login failure. Do not print a token or test guessed/default passwords.
2. In the app, use Administration → Controller. Either enter credentials through **Connect & discover devices**, or configure environment credentials and save the intended URL/live mode followed by **Discover & sync devices**.
3. Verify the returned model is B-900-MOIP-4K-CTRL, check firmware, and inspect current names, group IDs, routes, and connection states. The connection form authenticates/discovers before switching to live and makes no routing changes.
4. Check online hardware rather than expecting exactly two inventory records: the test controller retains disconnected devices. Observed states include `streaming`, `detecting`, `stopped`, and `unconnected`.
5. Verify the intended TX/RX identity and keep all-screen commands out of commissioning. Do not assume a name's numeric suffix equals its matrix index; the original export had conflicting old/new index sections.

### 6. Verify preview and a single route

1. Supply a known HDMI source to TX-1 and confirm the endpoint is streaming. In Sources, confirm the image is visible, not merely marked fetched. Tap it to enlarge; verify periodic refresh and a successful image decode on the tablet.
2. Snapshots default to ten-second cycles; five seconds, thirty seconds, and manual are available. Fetching pauses when the view/document is hidden. The preview is transmitter output, not a camera or confirmation of the TV's displayed picture. A fetch timestamp is not the source frame's capture time.
3. In Screens, select **only RX-BAR-RIGHT** and the verified source. Open Review selection, inspect both names, then apply the one-screen command with the observer watching the intended display.
4. Require both controller readback and physical confirmation. Record failures per screen. A failed readback can leave physical state uncertain; refresh and inspect before retrying. Bulk operations are serial and are not atomic transactions.
5. Check the tablet's orientation, screen selection, bottom review bar, enlarged preview, on-screen keyboard, sign-out/sign-in, and staff-role restrictions. Avoid live admin saves merely to test dialog layout; Cancel leaves hardware settings alone.
6. If rollback of this test is needed, explicitly restore the previously recorded route for that receiver. Restoring an app state file does not restore physical routes.

### 7. Prove restart recovery

Restart the application service during the agreed test window, then reboot the host if permitted. Confirm automatic startup, persistent state, HTTPS access, sign-in, controller authentication, refreshed inventory, and preview after recovery.

Restarting intentionally invalidates browser sessions and pending route previews. UI-entered controller credentials disappear. Reconnect manually or ensure the protected service credentials are actually available. A persisted live-mode flag and old `lastSync` value alone are not a successful restart test. Use Refresh status to obtain a new controller readback.

## Mapping and configuration after deployment

Device identity uses controller group IDs, not display names or indexes. Removing/recreating a device on the controller can produce new IDs. Discovery retains app aliases for matching IDs; groups/presets referencing removed IDs need review. Source images use video-component IDs resolved from each source group, not matrix indexes.

The owner plans to rename/reindex devices after the base app works. Arrange that as a separate, recorded commissioning task. Back up first, identify hardware physically, check source/receiver index uniqueness, and verify each edit. In live mode an admin name/index save writes to the controller; in simulation it only changes app state and is not later bulk-applied. Never bulk-edit `.config` or `state.json` to bypass that distinction.

App groups/presets/aliases live in the app state. Receiver indexes share a namespace with audio receivers. “All screens” excludes audio receivers, but still includes configured disconnected video receivers. IR, serial, EDID, video-wall and audio-routing administration remain in the Binary tools for this version. Plain text uses a deterministic parser with exact names/aliases/groups, not an LLM or a channel-control integration.

## Backups, upgrades and rollback

Back up `STATE_DIR/state.json`, the deployed Git revision, service/proxy configuration, and certificate/trust configuration into the site's protected backup system. Provision controller secrets separately; they are not in app state. Stop the specific app service for a consistent offline copy. Check the resolved source/destination paths and preserve the previous backup rather than overwriting the only copy.

For an upgrade: record revision, stop service, back up state/config, install the selected release without discarding unrelated files, run tests, start service, refresh controller state, and perform the agreed one-screen smoke test. State currently has no formal schema migration/versioning framework; inspect changes before reusing older state with a new release.

For rollback: stop service, select the previous known-good checkout/release, restore its matching state backup if needed, confirm data-directory permissions, and start exactly one process. Reconnect if credentials were entered interactively. Refresh actual controller state after restoration; do not assume the restored route records match hardware. Restore any physical route changes separately using the recorded pre-test mapping.

For a lost app PIN: stop tablet/proxy access, stop the service, and run locally with `PML_RECOVER_ACCOUNT` set to the exact existing account. Use the owner's local browser to choose/confirm a 4–6 digit PIN within fifteen minutes. This capability disables itself after success and revokes sessions. Remove the recovery variable, restore normal HTTPS service settings, and resume access. Because a loopback proxy looks local to the app, never expose the recovery window through it. Controller passwords are separate and are not reset by this operation.

## Troubleshooting

| Symptom | Checks |
| --- | --- |
| App unreachable from tablet | Correct LAN hostname, Wi-Fi/VLAN isolation, DNS, HTTPS certificate trust, firewall, proxy and Node service. Tablet localhost is not the server |
| App works locally but form submissions get 403 | Exact `PUBLIC_ORIGIN`, HTTPS scheme/port, reverse-proxy Host behavior; no trailing slash in the environment value |
| Sign-in loops behind HTTPS | Secure cookie over HTTPS, correct hostname, service restarts, time/session expiry. Do not disable authentication to work around it |
| Login rate-limited | Wait for the fifteen-minute window; all clients may share the proxy peer's limit. Do not keep retrying credentials |
| Live mode but controller calls fail after reboot | Process environment/secret injection or lost interactive credentials; reconnect, then Refresh status |
| Controller login rejected | Correct controller credentials, address, API compatibility and trusted TLS. App `pmadmin` credentials are unrelated |
| Preview says fetched but image is broken | Verify actual image decoding and CSP permits `data:` images; do not revert to blob URLs without a deliberate policy/code change |
| No image / disconnected / detecting | Controller endpoint connectivity and active HDMI signal; do not label a placeholder as a real image |
| Image freezes / stale badge | Last successful fetch, hidden-tab pause, network errors, controller cached frame. There is no continuous video stream in this feature |
| Wrong/missing target or duplicate indexes | Live discovery, stable IDs versus matrix indexes, stale aliases/groups/presets, historical receivers and audio index assignments |
| Some screens changed, others failed | Non-atomic per-screen results; inspect physical state and controller readback before retrying only intended receivers |

## Required deployment report

Leave a report containing the actual host/OS, Node version, Git commit, service name/account and start/stop procedure, install path, protected state path, staff-facing URL, controller identity/firmware, network/firewall decisions, credential provisioning method (not values), backup/restore location, test pair IDs/names, tablet model/browser, pass/fail evidence, and unresolved limitations. Confirm startup after reboot and a physically observed single-screen test, or clearly state the exact step still blocked.

Do not mark deployment complete based only on `npm test`, an HTTP 200 from `/api/session`, a live badge, or a preview fetch timestamp. The completion criteria are the reachable HTTPS tablet UI, protected persistent state, reliable service restart, verified controller discovery and image display, and the agreed physical routing check.
