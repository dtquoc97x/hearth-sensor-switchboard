# Publishing the web app to the internet

This walks through serving the dashboard and the IoT backend on the public
internet with a Cloudflare-free setup: the frontend runs as a Node process on
this machine, the backend already runs under systemd, and Tailscale Funnel
publishes both over HTTPS.

Final result:

| What | Public URL | Local process |
|------|------------|---------------|
| Dashboard | `https://<machine>.<tailnet>.ts.net` | `127.0.0.1:8788` |
| API + WebSocket | `https://<machine>.<tailnet>.ts.net:8443` | `127.0.0.1:8001` (or `0.0.0.0:8001`) |

Tailscale Funnel only accepts ports 443, 8443 and 10000, which is why the two
services use different ports.

## 1. Prerequisites

- Ubuntu machine that stays on, with this repository and `../backend` checked
  out.
- PostgreSQL and Mosquitto running, backend `.env` filled in.
- A Tailscale account (free plan is enough).
- `sudo` access for the Tailscale install and funnel setup.

## 2. Backend

The backend has nothing to configure for public access; it already listens on
port 8001 through systemd.

```bash
cd ../backend
systemctl status iot-api iot-worker
curl -s http://localhost:8001/api/health   # {"status":"ok"}
```

If the API is not installed yet:

```bash
./scripts/install.sh
./scripts/setup_db.sh
cp .env.example .env      # edit DATABASE_URL, JWT_SECRET, MQTT_*, ADMIN_*
./scripts/deploy.sh
```

CORS is already `["*"]`, which is what lets the dashboard call the API from a
different origin. WebSocket connections work through the tunnel because the
frontend rewrites `https://` to `wss://`.

## 3. Frontend build

The frontend is a TanStack Start app. Two build targets exist:

- `npm run build` — Cloudflare Worker output, used only for `wrangler deploy`.
- `npm run build:node` — Node server output, used for the tunnel setup.

Build with the public backend URL baked in. Keep it in `.env.production` so a
plain `npm run build:node` picks it up:

```bash
cat .env.production
# NITRO_PRESET=node-server
# VITE_DEFAULT_SERVER_URL=https://<machine>.<tailnet>.ts.net:8443
```

`VITE_DEFAULT_SERVER_URL` is read by `src/lib/server-api.ts` and pre-fills the
"Server address" field on the sign-in page. It is baked at build time, so
rebuild whenever the tunnel hostname changes.

```bash
npm run build:node
python3 -c "import json;print(json.load(open('.output/nitro.json'))['preset'])"   # node-server
```

The preset check matters: if it prints `cloudflare-module`, the Node process in
the next step will fail to start.

## 4. Run the frontend as a service

Do not use `npm run preview` or `wrangler dev` for this. Wrangler watches files
and can wedge itself in `Reloading local server...`, leaving the port open but
silent.

Create `~/.config/systemd/user/hearth-frontend.service`:

```ini
[Unit]
Description=Hearth sensor switchboard frontend
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/home/izana/iotflatform2/hearth-sensor-switchboard/.output
Environment=PORT=8788
Environment=HOST=127.0.0.1
Environment=NODE_ENV=production
Environment=NO_COLOR=1
ExecStart=/usr/bin/env node /home/izana/iotflatform2/hearth-sensor-switchboard/.output/server/index.mjs
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
```

Enable it, and enable lingering so user services start at boot without a login:

```bash
systemctl --user daemon-reload
systemctl --user enable --now hearth-frontend
loginctl enable-linger "$(id -un)"      # Linger=yes in loginctl show-user
```

Check:

```bash
systemctl --user is-active hearth-frontend
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8788/server   # 200
```

Port 8788, not 8787: `caveman-proxy` already holds 8787 on this machine.

## 5. Publish with Tailscale Funnel

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
```

Open the printed URL and authenticate. Then expose both services:

```bash
sudo tailscale funnel --bg 8788                 # dashboard on https://443
sudo tailscale funnel --bg --https=8443 8001    # API on https://8443
tailscale funnel status
```

Enable HTTPS certificates in the Tailscale admin console (DNS page) if the
first funnel command complains. If it complains about a `funnel` attribute, add
this to the tailnet ACL policy:

```json
"nodeAttrs": [{"target": ["*"], "attr": ["funnel"]}]
```

First certificate issuance takes about 30 seconds.

## 6. Verify from outside

Run these on a phone over mobile data, not on this machine, so DNS and firewall
are genuinely exercised:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -L https://<machine>.<tailnet>.ts.net/          # 200
curl -s -o /dev/null -w '%{http_code}\n' https://<machine>.<tailnet>.ts.net:8443/api/health  # 200
```

Then open the dashboard, paste `https://<machine>.<tailnet>.ts.net:8443` into
the Server address field if it is not pre-filled, and sign in. The status line
should read `live`, which means the WebSocket upgrade succeeded.

## 7. Changing the hostname

Machine label (first part of the URL):

```bash
sudo tailscale set --hostname hearth-main
```

Tailnet suffix is renamed in the admin console under DNS → Tailnet name.

After any rename: rebuild with the new `VITE_DEFAULT_SERVER_URL`, restart the
service, and expect a fresh sign-in, because the browser stores the connection
per origin.

## 8. Updating after a code change

```bash
cd /home/izana/iotflatform2/hearth-sensor-switchboard
npm run build:node
systemctl --user restart hearth-frontend
```

Backend changes:

```bash
cd ../backend
sudo systemctl restart iot-api iot-worker
```

The tunnel is unaffected by both; no funnel commands needed.

## 9. Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| Dashboard URL returns 502 | Frontend process down | `systemctl --user status hearth-frontend`, `journalctl --user -u hearth-frontend -n 40` |
| Frontend starts then exits immediately | Build is a Cloudflare Worker | Rebuild with `npm run build:node`, confirm preset `node-server` |
| Page loads, sign-in says "Can't reach the server" | Server address points at `localhost` | Paste the `:8443` URL, or rebuild with `VITE_DEFAULT_SERVER_URL` |
| API returns 422 `Input should be a valid string` | Numeric UID sent as a number | Fixed in `registerDevice`; check build is current |
| API URL works locally, not publicly | Funnel config missing or port wrong | `tailscale funnel status` should show `:8443 → 127.0.0.1:8001` |
| `:8443` unreachable on some networks | Port blocked by corporate/guest Wi-Fi | Put Caddy on 443 and path-route `/api` and `/ws` to `:8001` |
| Sign-in spins forever | Old wrangler server wedged | Do not run wrangler; restart the unit |

## 10. Security notes

- Everything published here is public. Anyone with the URL reaches the sign-in
  page, the WebSocket, and `POST /api/auth/register`.
- The ts.net hostname is not a secret: certificate issuance is logged publicly
  in Certificate Transparency.
- Confirm `ADMIN_PASSWORD` in `../backend/.env` is not `CHANGE_ME`.
- The dashboard exposes a public **Create account** page at `/register`.
  Self-registered accounts get the `operator` role. They can create devices,
  but see and control only devices they own. `admin` sees every device and can
  assign ownership. There is no `viewer` role.
- To take the API offline while keeping the dashboard up:

  ```bash
  sudo tailscale funnel --https=8443 off
  ```

- To take everything offline:

  ```bash
  sudo tailscale funnel reset
  ```
