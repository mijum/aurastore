# Deploying Aura Store to the VPS

Server: Ubuntu 24.04 VPS. Its address and SSH port are kept out of this repo; set them once per PowerShell window:

```powershell
$VPS = "your-server.example.com"   # your VPS hostname or IP
$SSHPORT = 22                       # the SSH port your provider gave you
```

On the server, wherever you see `SSH_PORT` below, use that same port number.

App: one Node.js process (Express API + the built React storefront) on port 3000, PostgreSQL on the same machine.

```
Browser ──HTTPS 443──▶ nginx (TLS from Let's Encrypt, gzip, upload size limit)
                         │ proxy_pass
                         ▼
                 Node / Express :3000  (systemd service "aurastore", user "deploy")
                   ├─ serves dist/ (storefront) and /api/*
                   ├─ /uploads → /var/www/aurastore/uploads
                   └─ PostgreSQL 16 on 127.0.0.1:5432 (database "aurastore")
Firewall (ufw): SSH, 80, 443 open; 3000 and 5432 closed to the outside.
```

Everything below `# on the server` runs on the VPS. `# on your PC` runs in PowerShell.
Replace `example.com` and `you@example.com` with your domain and email wherever they appear.

---

## Phase 0: Check what kind of VPS this is (2 minutes)

SSH on a non-standard port often means a **NAT VPS**: the public IP is shared and only some ports are forwarded to you.
A website needs ports 80 and 443 to reach your server, so check this first.

```bash
# on the server (log in as root with your password)
ss -tlnp | grep -i ssh          # which port sshd really listens on inside the VPS
curl -4 -s ifconfig.me; echo    # the server's public IPv4
getent hosts your-server.example.com   # the address you use for SSH
free -h; df -h /
```

- If the public IP is a **dedicated** IP for your VPS, carry on.
- If it is **shared** (same IP as other customers, SSH reachable only through a special port), ask your provider
  whether ports 80 and 443 on an IP are routed to your VPS. Without that, the site and HTTPS can't work on
  normal URLs; tell me and we'll pick another route (provider port forwarding, IPv6, or a tunnel).

---

## Phase 1: Server hardening

### 1.1 Update and create the `deploy` user

```bash
# on the server, as root
apt update && apt -y upgrade
adduser deploy                 # set a password; you'll need it for sudo
usermod -aG sudo deploy
```

### 1.2 Give `deploy` your SSH key

This is the key already on your PC (`.ssh\aura_vps` in your user folder).

```bash
# on the server, as root
mkdir -p /home/deploy/.ssh
printf '%s\n' 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOwW7GyZT+U3ZeLv9eNuIuJZzPvaUNyKEMU87QjMTL9N aurastore-deploy' > /home/deploy/.ssh/authorized_keys
chmod 700 /home/deploy/.ssh
chmod 600 /home/deploy/.ssh/authorized_keys
chown -R deploy:deploy /home/deploy/.ssh
```

Test it from a **new** PowerShell window, keeping the root session open:

```powershell
ssh -i "$env:USERPROFILE\.ssh\aura_vps" -p $SSHPORT deploy@$VPS
```

Then, in that new session, check sudo works: `sudo -v` (asks for the deploy password).

> ⚠️ **Stop here if the key login fails.** Don't do 1.4 until `deploy` can log in with the key *and* use sudo,
> or you'll lock yourself out.

### 1.3 Firewall

> ⚠️ **Lock-out risk.** Both SSH ports are allowed below on purpose: the provider may forward your SSH port to port 22
> inside the VPS. If Phase 0 showed sshd on a different port, allow that one too before `ufw enable`.

```bash
# on the server
sudo ufw allow 22/tcp
sudo ufw allow SSH_PORT/tcp        # your provider's SSH port
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status verbose
```

Open one more new SSH session to prove you still get in before going on.
(On some container VPSs ufw can't run and prints an iptables error; the provider's own firewall applies then.)

### 1.4 Turn off root and password logins

> ⚠️ **Lock-out risk.** Do this only after 1.2 worked. Keep your current session open until a fresh
> key login as `deploy` succeeds afterwards.

```bash
# on the server
sudo tee /etc/ssh/sshd_config.d/01-hardening.conf >/dev/null <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
EOF
sudo sshd -t && sudo systemctl reload ssh
```

The file is named `01-…` because sshd uses the first value it reads, and Ubuntu's cloud image ships
`50-cloud-init.conf` with `PasswordAuthentication yes`.

Also change the root password, since it was shared in chat: `sudo passwd root`.

---

## Phase 2: Runtimes, database server and nginx

```bash
# on the server
sudo apt -y install curl ca-certificates gnupg nginx postgresql
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt -y install nodejs
node -v      # must print v22.x (Prisma 7 needs Node 20.19+ or 22.12+)
psql --version
```

If `free -h` showed less than 2 GB of RAM, add swap so the build doesn't run out of memory
(skip if it errors; some container VPSs don't allow swap):

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

---

## Phase 3: Code, `.env` and build

### 3.1 Upload the code

The newest work (showcase sections, menu fix) is committed only on your PC, not on GitHub,
so upload the bundle instead of cloning. It's `Pictures\Aura\aurastore-deploy.tar.gz` in your user folder
(made with `git archive` from the latest commit; no `.env`, no `node_modules`).

```powershell
# on your PC
scp -i "$env:USERPROFILE\.ssh\aura_vps" -P $SSHPORT "$env:USERPROFILE\Pictures\Aura\aurastore-deploy.tar.gz" "deploy@${VPS}:/tmp/"
```

```bash
# on the server, as deploy
sudo mkdir -p /var/www/aurastore/app /var/www/aurastore/uploads
sudo chown -R deploy:deploy /var/www/aurastore
tar -xzf /tmp/aurastore-deploy.tar.gz -C /var/www/aurastore/app
cd /var/www/aurastore/app
```

### 3.2 Database and `.env` (fresh secrets, generated on the server)

Set the first two lines, then paste the whole block:

```bash
# on the server, in /var/www/aurastore/app
DOMAIN=example.com
ADMIN_EMAIL=you@example.com

DB_PASS=$(openssl rand -hex 24)
ADMIN_PASS=$(openssl rand -hex 12)
sudo -u postgres psql -v ON_ERROR_STOP=1 \
  -c "CREATE ROLE aurastore LOGIN PASSWORD '$DB_PASS';" \
  -c "CREATE DATABASE aurastore OWNER aurastore;"
cat > .env <<EOF
DATABASE_URL="postgresql://aurastore:${DB_PASS}@127.0.0.1:5432/aurastore"
JWT_ACCESS_SECRET="$(openssl rand -hex 32)"
JWT_REFRESH_SECRET="$(openssl rand -hex 32)"
CLIENT_URL="https://${DOMAIN}"
VITE_API_URL=""
PORT=3000
SERVER_ENV="production"
UPLOAD_DIR="/var/www/aurastore/uploads"
ADMIN_EMAIL="${ADMIN_EMAIL}"
ADMIN_PASSWORD="${ADMIN_PASS}"
ADMIN_NAME="Aura Admin"
STORAGE_PROVIDER="local"
EOF
chmod 600 .env
echo "Store admin login: ${ADMIN_EMAIL} / ${ADMIN_PASS}"
```

Save the admin login in your password manager. (A "could not change directory" warning from psql is harmless.)

Notes:
- `CLIENT_URL` must be the exact address people use, with `https://`. It controls CORS and the page's security policy.
- In production the login cookies are `Secure`, so **signing in only works over HTTPS** (after Phase 6).
  The shop pages work over plain HTTP before that.
- `VITE_API_URL` stays empty: the storefront calls the API on the same domain.

### 3.3 Install, build, migrate, seed

```bash
# on the server, in /var/www/aurastore/app
npm ci
npm run build          # Prisma client + server TypeScript + storefront bundle (dist/)
npm run db:deploy      # apply the database migrations
npm run db:seed        # categories, products, coupons, admin (safe to re-run)
```

---

## Phase 4: Keep it running (systemd)

```bash
# on the server
sudo tee /etc/systemd/system/aurastore.service >/dev/null <<'EOF'
[Unit]
Description=Aura Store (Express API + storefront)
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=deploy
WorkingDirectory=/var/www/aurastore/app
Environment=NODE_ENV=production
ExecStart=/usr/bin/node server-dist/server/src/server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now aurastore
systemctl status aurastore --no-pager
curl -s http://127.0.0.1:3000/api/health; echo
```

The health check should say the database is connected. `WorkingDirectory` matters: the server reads `.env`
and serves `dist/` relative to it.

---

## Phase 5: nginx

```bash
# on the server
sudo tee /etc/nginx/sites-available/aurastore >/dev/null <<'EOF'
server {
    listen 80;
    listen [::]:80;
    server_name example.com www.example.com;

    # admin product uploads: up to 8 files of 5 MB
    client_max_body_size 48m;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
EOF
sudo sed -i 's/example\.com/YOUR-DOMAIN.com/g' /etc/nginx/sites-available/aurastore   # put your domain here
sudo ln -sf /etc/nginx/sites-available/aurastore /etc/nginx/sites-enabled/aurastore
sudo rm -f /etc/nginx/sites-enabled/default    # removes only the link to nginx's welcome page
sudo nginx -t && sudo systemctl reload nginx
```

Express already has `trust proxy` set, so it sees the real visitor IP and HTTPS from these headers.

---

## Phase 6: DNS and HTTPS

### 6.1 DNS

At your domain registrar (or DNS host), create:

| Type | Name | Value |
|---|---|---|
| A | `@` | the server's public IPv4 from Phase 0 |
| A | `www` | the same IPv4 |

Remove any other A/AAAA records for `@` and `www` (for example a parking page). Then check:

```powershell
# on your PC
Resolve-DnsName example.com -Type A
Resolve-DnsName www.example.com -Type A
```

> ✋ **Before 6.2:** both must return your server's IP. Send me the output and the IP and I'll confirm.
> Let's Encrypt fails, and rate-limits you, if DNS doesn't point at the server yet.

### 6.2 Certificate

```bash
# on the server
sudo apt -y install certbot python3-certbot-nginx
sudo certbot --nginx -d example.com -d www.example.com --redirect
sudo certbot renew --dry-run
```

Certbot asks for an email and for you to accept its terms, edits the nginx file to add HTTPS, and sets up
automatic renewal. `--redirect` sends all HTTP visits to HTTPS.

---

## Verify

```bash
# on the server
systemctl is-active aurastore nginx postgresql        # three lines of "active"
journalctl -u aurastore -n 50 --no-pager               # app log, no errors
curl -sI https://example.com | head -1                 # HTTP/2 200
curl -s https://example.com/api/health; echo           # database connected
sudo ufw status                                        # 22, SSH_PORT, 80, 443 only
sudo ss -tlnp | grep -E ':3000|:5432'                  # app and DB are not exposed (firewall blocks them)
sudo certbot certificates                              # expiry date
```

In a browser: open the site, check the homepage sections and images, open a product, add to bag,
and sign in at the admin page with the login from 3.2.

---

## Deploying updates later

```powershell
# on your PC: bundle the latest commit and upload it
git -C "$env:USERPROFILE\Pictures\Aura\aurastore" archive --format=tar.gz -o "$env:USERPROFILE\Pictures\Aura\aurastore-deploy.tar.gz" HEAD
scp -i "$env:USERPROFILE\.ssh\aura_vps" -P $SSHPORT "$env:USERPROFILE\Pictures\Aura\aurastore-deploy.tar.gz" "deploy@${VPS}:/tmp/"
```

```bash
# on the server
cd /var/www/aurastore/app
tar -xzf /tmp/aurastore-deploy.tar.gz -C .
npm ci && npm run build && npm run db:deploy && sudo systemctl restart aurastore
curl -s http://127.0.0.1:3000/api/health; echo
```

`.env` and uploaded images are untouched by this (`.env` isn't in the bundle; uploads live outside the app folder).

If you later push the branch to GitHub, the server can use git instead:
`git clone -b feature/editorial-showcase https://github.com/mijum/aurastore.git` once, then `git pull` in place of
the upload and `tar` steps.

## Backups (recommended)

```bash
# on the server: nightly database dump, kept 14 days
sudo install -d -o postgres -g postgres -m 700 /var/backups/aurastore
echo '15 3 * * * postgres pg_dump -Fc aurastore > /var/backups/aurastore/aurastore-$(date +\%F).dump && find /var/backups/aurastore -mtime +14 -delete' | sudo tee /etc/cron.d/aurastore-backup
```

Copy `/var/backups/aurastore` and `/var/www/aurastore/uploads` off the server from time to time.
