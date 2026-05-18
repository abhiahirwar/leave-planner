#!/usr/bin/env bash
set -euo pipefail

APP_NAME="${APP_NAME:-leave-planner}"
APP_DIR="${APP_DIR:-/opt/$APP_NAME}"
APP_USER="${APP_USER:-ubuntu}"
DOMAIN="${DOMAIN:-_}"
REPO_URL="${REPO_URL:-}"
NODE_MAJOR="${NODE_MAJOR:-22}"
PORT="${PORT:-5173}"

if [[ "$EUID" -ne 0 ]]; then
  echo "Run this script with sudo."
  exit 1
fi

echo "Installing system packages..."
apt-get update
apt-get install -y ca-certificates curl git nginx rsync

echo "Installing Node.js ${NODE_MAJOR}..."
curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
apt-get install -y nodejs

echo "Installing PM2..."
npm install -g pm2

mkdir -p "$APP_DIR"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

if [[ -n "$REPO_URL" ]]; then
  echo "Cloning or updating $REPO_URL into $APP_DIR..."
  if [[ -d "$APP_DIR/.git" ]]; then
    sudo -u "$APP_USER" git -C "$APP_DIR" pull --ff-only
  else
    sudo -u "$APP_USER" git clone "$REPO_URL" "$APP_DIR"
  fi
else
  echo "No REPO_URL supplied."
  echo "Upload your app files into $APP_DIR, then rerun:"
  echo "  sudo APP_DIR=$APP_DIR DOMAIN=$DOMAIN bash scripts/aws-ec2-setup.sh"
fi

if [[ -f "$APP_DIR/package.json" ]]; then
  echo "Installing app dependencies and building..."
  sudo -u "$APP_USER" npm --prefix "$APP_DIR" install
  sudo -u "$APP_USER" npm --prefix "$APP_DIR" run build

  echo "Starting app with PM2..."
  sudo -u "$APP_USER" env PORT="$PORT" pm2 delete "$APP_NAME" >/dev/null 2>&1 || true
  sudo -u "$APP_USER" bash -lc "cd '$APP_DIR' && PORT='$PORT' pm2 start npm --name '$APP_NAME' -- start"
  sudo -u "$APP_USER" pm2 save
  env PATH="$PATH:/usr/bin" pm2 startup systemd -u "$APP_USER" --hp "/home/$APP_USER" >/dev/null
fi

echo "Configuring Nginx..."
cat > "/etc/nginx/sites-available/$APP_NAME" <<NGINX
server {
    listen 80;
    server_name $DOMAIN;

    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX

ln -sf "/etc/nginx/sites-available/$APP_NAME" "/etc/nginx/sites-enabled/$APP_NAME"
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable nginx
systemctl restart nginx

cat > "/usr/local/bin/${APP_NAME}-backup" <<BACKUP
#!/usr/bin/env bash
set -euo pipefail
mkdir -p /opt/${APP_NAME}-backups
if [[ -f "$APP_DIR/leave-planner.sqlite" ]]; then
  cp "$APP_DIR/leave-planner.sqlite" "/opt/${APP_NAME}-backups/leave-planner-\$(date +%F-%H%M%S).sqlite"
fi
find /opt/${APP_NAME}-backups -type f -mtime +30 -delete
BACKUP
chmod +x "/usr/local/bin/${APP_NAME}-backup"

cat > "/etc/cron.d/${APP_NAME}-backup" <<CRON
15 2 * * * root /usr/local/bin/${APP_NAME}-backup
CRON

echo
echo "Done."
echo "App directory: $APP_DIR"
echo "SQLite database: $APP_DIR/leave-planner.sqlite"
echo "Local app port: $PORT"
echo "Nginx domain/IP: $DOMAIN"
echo
echo "If you have a real domain, enable free HTTPS with:"
echo "  sudo apt-get install -y certbot python3-certbot-nginx"
echo "  sudo certbot --nginx -d your-domain.example"
