# Deployment record: 10.10.1.183

Deployed December 3, 2026 (America/Los_Angeles). Application baseline: Git commit `93457911b79bd20e3212a6e1e5a1cd1cd8df0abe`. Runtime source was transferred over SSH from the local checkout; the target release is not a Git working tree. Deployment templates and this record were added locally during deployment and are not yet committed/pushed.

## Access

- Application: **https://10.10.1.183/**
- HTTP redirects to HTTPS.
- Existing app account `pmadmin` and its PIN were migrated without resetting the PIN. Other app configuration, aliases, groups and presets were preserved.
- The deployed instance deliberately starts in **simulation**, with `lastSync` cleared. The owner unplugged the Binary controller during installation; no live routes were changed by this deployment.
- The HTTPS certificate is signed by a newly generated local CA, not a public CA. The owner/device administrator must explicitly install/trust the public CA on each intended tablet/browser using its approved certificate workflow. Do not disable certificate verification or automatically bypass browser warnings.
- Public CA certificate local artifact: `deployment-artifacts/10.10.1.183/pml-lounge-root-ca.crt` (ignored by Git).
- The same public certificate is served at `https://10.10.1.183/pml-lounge-root-ca.crt` once a trusted connection is established.
- CA SHA-256 certificate fingerprint: `DF:52:F2:66:23:C7:D7:A4:25:69:17:44:0D:45:B4:C9:C2:98:3E:76:08:26:40:10:74:60:C3:62:20:C1:76:5C`.
- Private CA/server keys remain on the target under root-only permissions. Do not copy private keys into the repository or tablet.

## Host and installed software

| Item | Actual value |
| --- | --- |
| Hostname | `kiosk-d3cc54` |
| Hardware / architecture | Armbian XT Q8L V10, `armv7l`, 32-bit ARM |
| OS | Armbian 26.11.1, Ubuntu 22.04.5 LTS (Jammy) |
| Kernel observed | `6.18.44-current-rockchip` |
| Network | `wlan0`, `10.10.1.183/24`, gateway `10.10.1.1`; Ethernet was down |
| App-specific Node runtime | `v22.23.5`, official Linux armv7l binary |
| Runtime archive SHA-256 | `1c3e15d38e4cafbbf74377ac070cd9d7e0418c673e1f6332f38f1d4762a699f9` |
| nginx package | Ubuntu `1.18.0-6ubuntu14.24` |
| Existing kiosk | `kiosk.service`, left running and unchanged |
| Existing global Node | `/usr/local/bin/node`, `v20.18.1`, not replaced |

The app was given its own Node installation so the existing kiosk's runtime was unaffected. APT originally had stale nginx indexes; the Ubuntu indexes were refreshed without changing OS repository files. The unrelated Armbian source and optional Contents indexes were excluded from that refresh operation. No full OS upgrade was performed.

## Paths and service

| Purpose | Target path |
| --- | --- |
| Current release symlink | `/opt/pml-video-matrix/current` |
| Initial release | `/opt/pml-video-matrix/releases/9345791-20261203` |
| Node executable | `/opt/pml-video-matrix/runtime/node-v22.23.5-linux-armv7l/bin/node` |
| systemd unit | `/etc/systemd/system/pml-video-matrix.service` |
| Protected service environment | `/etc/pml-video-matrix/service.env` |
| Persistent app state | `/var/lib/pml-video-matrix/state.json` |
| Initial protected state backup | `/var/backups/pml-video-matrix/state.initial-20261203.json` |
| nginx site configuration | `/etc/nginx/sites-available/pml-video-matrix` |
| nginx enabled site | `/etc/nginx/sites-enabled/pml-video-matrix` |
| TLS files | `/etc/pml-video-matrix/tls/` |

The service runs as dedicated user/group `pmlvideo`, not root. The state directory is mode `700`; state is mode `600`, owned by `pmlvideo`. The service environment and private keys are mode `600`, owned by root. systemd applies a read-only system filesystem, a writable app data directory, no-new-privileges, private temporary storage, a 256 MB memory limit, and restart-on-failure.

Configured environment:

```text
HOST=127.0.0.1
PORT=3333
STATE_DIR=/var/lib/pml-video-matrix
PUBLIC_ORIGIN=https://10.10.1.183
SECURE_COOKIE=true
```

No controller password/token or recovery flag is installed in the service environment. The provided host SSH password was not saved in deployment files. The owner's planned SSH-password rotation does not change the app service or app PIN.

nginx listens on `10.10.1.183:443` and `:80`; Node listens only on `127.0.0.1:3333`. nginx restricts access to `10.10.1.0/24` and loopback. Confirm the tablet Wi-Fi actually uses an allowed source subnet before changing the allowlist. `/api/setup` and `/api/recover-pin` are blocked at the proxy. The newly installed nginx default site was disabled; there was no pre-existing nginx installation/site.

## Operations

From an authorized SSH session:

```sh
systemctl status pml-video-matrix.service --no-pager
journalctl -u pml-video-matrix.service -n 100 --no-pager
systemctl restart pml-video-matrix.service
nginx -t
systemctl reload nginx.service
```

Restart only the named app service; do not kill every Node process or stop `kiosk.service`. The application and nginx are enabled at boot. An application-service restart was performed and HTTPS recovered successfully. A full host reboot was not performed, to avoid interrupting the existing kiosk.

Use a protected backup of `/var/lib/pml-video-matrix/state.json` before upgrades. Stop the app service for a consistent offline copy. Restore the matching release/state according to [the deployment runbook](DEPLOYMENT-HANDOFF.md); restoring app state does not restore physical controller routes. The initial backup is root-readable only. Temporary migration bundles containing account hashes were removed after installation; the active state, initial backup, and original development state remain available.

`deploy/install-armv7.sh` is a target-specific **initial-install** template. It refuses to overwrite an existing release/state. Do not rerun it as an upgrade procedure. The live installation was completed in stages after the package-index problem; consult the recorded paths rather than assuming a fresh installer run is safe.

## Verification completed

- All **15 automated tests passed on this ARM host** under Node 22.23.5, using temporary state/mock controllers.
- `pml-video-matrix.service`, `nginx.service`, and the original `kiosk.service` all reported active.
- App and nginx reported enabled at boot.
- HTTPS verification with the generated CA passed both from the host and from the development computer; certificate hostname/IP validation was not disabled.
- `/` and `/api/session` returned 200 over HTTPS.
- Session response confirmed setup is already complete and recovery is not enabled.
- Anonymous `/api/state` returned 401.
- Proxy `/api/setup` and `/api/recover-pin` returned 403.
- The public CA download returned 200 and matched the saved public certificate exactly.
- HTTP returned 301 to `https://10.10.1.183/`.
- An app-service restart completed, HTTPS recovered, and the migrated `pmadmin` account and 23 configured devices persisted.
- Port bindings, service identity, data permissions, and private-key permissions were checked.

## Remaining owner/site steps

1. Trust the public CA on the actual staff tablet/browser, then open the app URL and sign in as `pmadmin` using the existing app PIN. Authenticated browser use on this host still requires that owner step.
2. Plug the Binary controller back in. From this host verify `10.10.1.117` is reachable; it was intentionally unplugged during deployment.
3. In Administration → Controller, use **Connect & discover devices** with the Binary controller's own credentials. This is separate from `pmadmin` and the host SSH account.
4. If automatic controller reconnection after app/host restart is required, arrange protected `MOIP_USERNAME`/`MOIP_PASSWORD` provisioning in the service environment, then restart the app and verify. UI-entered controller credentials are memory-only and disappear on restart.
5. Verify a real source snapshot, tablet portrait/landscape behavior, and the approved single physical route **TX-1 / TX-1-CABLE BOX → RX-BAR-RIGHT** with an observer. No all-screen routing is authorized by this deployment record.
6. Confirm DHCP reservation/static-address management for this host: both the URL/certificate and nginx binding currently depend on `10.10.1.183`. It was observed as a DHCP Wi-Fi address; router/DHCP configuration was not changed.
7. Place state/TLS/service configuration into the site's ongoing protected backup system. Schedule the server certificate's renewal before its one-year expiry; the current generated server certificate is not automatically renewed.

The host deployment is operational. End-to-end physical video verification and actual tablet certificate trust remain pending the owner steps above.
