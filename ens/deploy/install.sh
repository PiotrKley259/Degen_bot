#!/usr/bin/env bash
# Install the DegenBot ENS service as a systemd unit on the VM.
#   sudo ens/deploy/install.sh [user]
# Run it before agents/deploy/install.sh. The user defaults to the owner of the
# repository folder. Needs Node 20.12 or newer and the repo-root .env.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUN_AS="${1:-$(stat -c '%U' "$APP_DIR")}"
UNIT=degenbot-ens.service

if [ "$(id -u)" -ne 0 ]; then
	echo "Run as root: sudo $0" >&2
	exit 1
fi
if [ ! -f "$APP_DIR/.env" ]; then
	echo "Missing $APP_DIR/.env (copy .env.example and fill it in)" >&2
	exit 1
fi

NODE="$(sudo -u "$RUN_AS" bash -lc 'command -v node' || true)"
if [ -z "$NODE" ]; then
	echo "Node is not installed for $RUN_AS; install Node 20.12 or newer" >&2
	exit 1
fi
if ! sudo -u "$RUN_AS" bash -lc 'node -e "const [a,b]=process.versions.node.split(\".\").map(Number); process.exit(a>20||(a===20&&b>=12)?0:1)"'; then
	echo "Node $(sudo -u "$RUN_AS" bash -lc 'node --version') is too old; the ENS service needs 20.12 or newer" >&2
	exit 1
fi

echo "Installing dependencies in $APP_DIR/ens as $RUN_AS"
sudo -u "$RUN_AS" bash -lc "cd '$APP_DIR/ens' && npm ci --no-audit --no-fund"

# systemd has no login shell: point ExecStart at the same node the user has.
NODE_DIR="$(dirname "$NODE")"
sed -e "s|__USER__|$RUN_AS|g" -e "s|__APP_DIR__|$APP_DIR|g" \
	-e "s|^Environment=NODE_ENV=production|Environment=NODE_ENV=production\nEnvironment=PATH=$NODE_DIR:/usr/local/bin:/usr/bin:/bin|" \
	"$APP_DIR/ens/deploy/$UNIT" >"/etc/systemd/system/$UNIT"

systemctl daemon-reload
systemctl enable "$UNIT"
systemctl restart "$UNIT"
sleep 3
systemctl --no-pager --lines=5 status "$UNIT" || true
echo "Logs: journalctl -u degenbot-ens -f"
