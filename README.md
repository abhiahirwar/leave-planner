# Leave Planner

Internal leave management app for employees to apply for leave, managers to approve/reject requests, and admins to review records.

The app uses:

- React + Vite for the frontend
- Node.js for the local/API server
- SQLite for leave application storage
- CSV for employee data

## Project Structure

```text
.
├── public/employee.csv          # Employee data served by Vite/build output
├── src/App.jsx                  # Main React app
├── src/main.jsx                 # React entrypoint and CSV file shim
├── server.mjs                   # Node server, SQLite API, production static server
├── scripts/aws-ec2-setup.sh     # Ubuntu EC2 setup script
├── teams-app/                   # Microsoft Teams app package files
├── leave-planner.sqlite         # Local SQLite database, ignored by git
└── dist/                        # Build output, ignored by git
```

## Local Development Setup

Install dependencies:

```bash
npm install
```

Start the app:

```bash
npm run dev
```

Open:

```text
http://127.0.0.1:5173
```

Build the app:

```bash
npm run build
```

Run production mode locally:

```bash
npm run build
npm start
```

## Storage

Leave records are stored in SQLite:

```text
leave-planner.sqlite
```

This file is ignored by git because it contains runtime data.

The app API endpoints are:

```text
GET    /api/applications
PUT    /api/applications
DELETE /api/applications/:id
```

## Employee Data

Employee data is loaded from:

```text
public/employee.csv
```

After changing employee data, rebuild before deploying:

```bash
npm run build
```

## Delete Records

Records can be deleted from the Records tab with an admin password.

Local development default password:

```text
admin123
```

For production, set:

```bash
LEAVE_ADMIN_PASSWORD="your-strong-password"
```

Example PM2 start:

```bash
LEAVE_ADMIN_PASSWORD="your-strong-password" PORT=5173 pm2 start npm --name leave-planner -- start
```

## AWS EC2 Setup

Recommended EC2 setup:

- Ubuntu 24.04 LTS
- Free-tier eligible instance type
- Security group inbound rules:
  - SSH `22` from your IP
  - HTTP `80` from `0.0.0.0/0`
  - HTTPS `443` from `0.0.0.0/0`

Upload the project to:

```text
/opt/leave-planner
```

Run the setup script:

```bash
cd /opt/leave-planner
sudo APP_DIR="/opt/leave-planner" DOMAIN="leave.avastar.com.au" bash scripts/aws-ec2-setup.sh
```

The script installs Node.js, Nginx, PM2, installs app dependencies, builds the app, starts it with PM2, configures Nginx, and creates a daily SQLite backup job.

## AWS Manual Start Commands

If you need to start manually:

```bash
cd /opt/leave-planner
npm install
npm run build
LEAVE_ADMIN_PASSWORD="your-strong-password" PORT=5173 pm2 start npm --name leave-planner -- start
pm2 save
```

Check status:

```bash
pm2 status
pm2 logs leave-planner --lines 50
curl http://127.0.0.1:5173
curl http://127.0.0.1
```

## Updating Code On AWS

After uploading or pulling new code:

```bash
cd /opt/leave-planner
npm install
npm run build
pm2 restart leave-planner
```

If environment variables changed, restart with them:

```bash
cd /opt/leave-planner
pm2 delete leave-planner
LEAVE_ADMIN_PASSWORD="your-strong-password" PORT=5173 pm2 start npm --name leave-planner -- start
pm2 save
```

Restart Nginx if its config changed:

```bash
sudo nginx -t
sudo systemctl restart nginx
```

## Domain And HTTPS

Route 53 DNS record:

```text
leave.avastar.com.au  A  YOUR_EC2_ELASTIC_IP
```

Nginx forwards public port `80` to the app on local port `5173`.

Enable HTTPS with Certbot:

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d leave.avastar.com.au
```

Microsoft Teams requires the HTTPS URL:

```text
https://leave.avastar.com.au
```

## SQLite Backup

The AWS setup script creates a daily backup job for:

```text
/opt/leave-planner/leave-planner.sqlite
```

Backups are stored in:

```text
/opt/leave-planner-backups
```

Manual backup:

```bash
sudo /usr/local/bin/leave-planner-backup
```

## Useful Troubleshooting

If the app is not reachable:

```bash
pm2 status
pm2 logs leave-planner --lines 50
sudo systemctl status nginx --no-pager
curl http://127.0.0.1:5173
curl http://127.0.0.1
```

If employees are not loading:

```bash
ls -la public/employee.csv dist/employee.csv
curl http://127.0.0.1:5173/employee.csv
```

If the browser times out from outside AWS, check:

- EC2 instance is running
- Security group allows HTTP/HTTPS
- Nginx is running
- DNS points to the correct Elastic IP
