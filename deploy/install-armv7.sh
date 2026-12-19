#!/bin/sh
# Target-specific initial install. Expects this release and migrated state in a root-only staging directory.
set -eu
umask 077
stage=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
base=/opt/pml-video-matrix
release="$base/releases/9345791-20261203"
runtime="$base/runtime/node-v22.23.5-linux-armv7l"
config=/etc/pml-video-matrix
data=/var/lib/pml-video-matrix

[ "$(id -u)" = 0 ] || { echo 'Root is required for initial installation.' >&2; exit 1; }
[ "$(uname -m)" = armv7l ] || { echo 'This installer is for the inspected armv7l host only.' >&2; exit 1; }
[ -f "$stage/state.json" ] || { echo 'Expected protected migrated state is missing.' >&2; exit 1; }
[ ! -e "$base/current" ] || { echo 'An application install already exists; use the upgrade runbook.' >&2; exit 1; }
[ ! -e "$data/state.json" ] || { echo 'Existing state found; refusing to overwrite.' >&2; exit 1; }
[ ! -e "$release" ] || { echo 'Release path already exists; inspect before retrying.' >&2; exit 1; }

install -d -m 755 "$base" "$base/releases" "$base/runtime"
if [ ! -x "$runtime/bin/node" ]; then
  curl -fsSL --retry 2 https://nodejs.org/dist/v22.23.5/node-v22.23.5-linux-armv7l.tar.xz -o "$stage/node.tar.xz"
  printf '%s  %s\n' 1c3e15d38e4cafbbf74377ac070cd9d7e0418c673e1f6332f38f1d4762a699f9 "$stage/node.tar.xz" | sha256sum -c -
  tar -xJf "$stage/node.tar.xz" -C "$base/runtime"
  chmod -R a+rX "$runtime"
fi
export PATH="$runtime/bin:$PATH"
node --version
cd "$stage"
npm ci --ignore-scripts
npm test

if ! getent passwd pmlvideo >/dev/null; then useradd --system --home-dir "$data" --shell /usr/sbin/nologin pmlvideo; fi
install -d -m 700 -o pmlvideo -g pmlvideo "$data"
install -d -m 755 "$config" "$config/tls"
install -d -m 755 "$release"
for item in server.mjs package.json package-lock.json README.md .gitignore lib public test docs deploy; do
  if [ -e "$stage/$item" ]; then cp -R "$stage/$item" "$release/$item"; fi
done
chmod -R a+rX "$release"
install -m 600 -o pmlvideo -g pmlvideo "$stage/state.json" "$data/state.json"
STATE_FILE="$data/state.json" node --input-type=module -e '
  import {readFile,writeFile} from "node:fs/promises";
  const path=process.env.STATE_FILE, state=JSON.parse(await readFile(path,"utf8"));
  state.controller.mode="simulation"; state.lastSync=null; state.revision++;
  await writeFile(path,JSON.stringify(state,null,2),{mode:0o600});
'
chown pmlvideo:pmlvideo "$data/state.json"
ln -s "$release" "$base/current"
install -m 600 "$stage/deploy/service.env.example" "$config/service.env"
install -m 644 "$stage/deploy/pml-video-matrix.service" /etc/systemd/system/pml-video-matrix.service

if [ ! -f "$config/tls/root-ca.crt" ] && [ ! -f "$config/tls/root-ca.key" ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 -keyout "$config/tls/root-ca.key" -out "$config/tls/root-ca.crt" -subj '/CN=PM Lounge Local Root CA' -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' 2>/dev/null
fi
[ -f "$config/tls/root-ca.key" ] && [ -f "$config/tls/root-ca.crt" ] || { echo 'Incomplete CA files; manual inspection required.' >&2; exit 1; }
openssl req -new -newkey rsa:2048 -nodes -keyout "$config/tls/server.key" -out "$config/tls/server.csr" -subj '/CN=10.10.1.183' 2>/dev/null
openssl x509 -req -sha256 -days 365 -in "$config/tls/server.csr" -CA "$config/tls/root-ca.crt" -CAkey "$config/tls/root-ca.key" -CAcreateserial -out "$config/tls/server.crt" -extfile "$stage/deploy/server-cert.ext" 2>/dev/null
chmod 600 "$config/tls/"*.key
chmod 644 "$config/tls/"*.crt

export DEBIAN_FRONTEND=noninteractive
# The inspected host keeps Ubuntu sources in sources.list and an unrelated Armbian
# source in sources.list.d. Refresh only the required Ubuntu indexes with timeouts.
apt-get -o Dir::Etc::sourcelist=/etc/apt/sources.list -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0 -o Acquire::IndexTargets::deb::Contents-deb::DefaultEnabled=false -o Acquire::IndexTargets::deb::Contents-deb-legacy::DefaultEnabled=false -o Acquire::http::Timeout=15 -o Acquire::Retries=1 update
apt-get -o Acquire::http::Timeout=15 -o Acquire::Retries=1 install -y --no-install-recommends nginx
install -m 644 "$stage/deploy/nginx-10.10.1.183.conf" /etc/nginx/sites-available/pml-video-matrix
if [ -L /etc/nginx/sites-enabled/default ] && [ "$(readlink /etc/nginx/sites-enabled/default)" = /etc/nginx/sites-available/default ]; then unlink /etc/nginx/sites-enabled/default; fi
ln -s /etc/nginx/sites-available/pml-video-matrix /etc/nginx/sites-enabled/pml-video-matrix
nginx -t
systemctl daemon-reload
systemctl enable --now pml-video-matrix.service
systemctl enable nginx.service
systemctl restart nginx.service
curl --fail --silent --show-error --cacert "$config/tls/root-ca.crt" https://10.10.1.183/api/session
printf '\n'
systemctl is-active pml-video-matrix.service nginx.service kiosk.service
openssl x509 -in "$config/tls/root-ca.crt" -noout -fingerprint -sha256
