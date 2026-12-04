#!/usr/bin/env bash
# Install or update the agents backend as a systemd service on the always-on VM.
# Run from anywhere, on the VM, as the user that owns the checkout:
#
#   sudo agents/deploy/install.sh
#
# Needs: uv on that user's PATH, curl, and a filled-in .env at the repo root.
# Safe to run again after every git pull.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
RUN_AS="${SUDO_USER:-}"
UNIT_DIR=/etc/systemd/system

if [ "$(id -u)" -ne 0 ] || [ -z "$RUN_AS" ] || [ "$RUN_AS" = root ]; then
	echo "Run with sudo from your own login: sudo agents/deploy/install.sh" >&2
	exit 1
fi
if [ ! -f "$APP_DIR/.env" ]; then
	echo "$APP_DIR/.env is missing. Copy .env.example to .env and fill it in." >&2
	exit 1
fi
if grep -Eq '^MOCK=(1|true)' "$APP_DIR/.env"; then
	echo "MOCK is switched on in .env: the service would serve fake data. Remove it first." >&2
	exit 1
fi

# The port the backend listens on, for the health check.
PORT="$(sed -n 's/^API_PORT=\([0-9][0-9]*\).*/\1/p' "$APP_DIR/.env" | tail -1)"
PORT="${PORT:-8000}"

chown "$RUN_AS" "$APP_DIR/.env"
chmod 600 "$APP_DIR/.env"

echo "Installing dependencies as $RUN_AS (locked versions, no dev tools)"
sudo -u "$RUN_AS" -H bash -lc "cd '$APP_DIR' && uv sync --frozen --no-dev --project agents"

for unit in degenbot-agents.service degenbot-health.service degenbot-health.timer; do
	sed -e "s|__USER__|$RUN_AS|g" -e "s|__APP_DIR__|$APP_DIR|g" -e "s|__PORT__|$PORT|g" \
		"$APP_DIR/agents/deploy/$unit" >"$UNIT_DIR/$unit"
done

systemctl daemon-reload
systemctl enable degenbot-agents.service degenbot-health.timer
systemctl restart degenbot-agents.service
systemctl restart degenbot-health.timer

# A small VM needs several seconds to start Python: retry for up to a minute.
if curl -fsS -m 10 --retry 12 --retry-delay 5 --retry-connrefused "http://127.0.0.1:$PORT/health"; then
	echo
	echo "degenbot-agents is running on port $PORT."
else
	echo "The service did not answer on port $PORT yet. Look at the logs:" >&2
fi
echo "Logs:   journalctl -u degenbot-agents -f"
echo "Status: systemctl status degenbot-agents degenbot-health.timer"
echo "Costs:  curl -s http://127.0.0.1:$PORT/admin/costs"
