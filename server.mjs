import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 5173);
const isProduction = process.env.NODE_ENV === "production";
const adminPassword = process.env.LEAVE_ADMIN_PASSWORD || (isProduction ? "" : "admin123");
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(rootDir, "dist");
const db = new DatabaseSync("leave-planner.sqlite");

db.exec(`
  CREATE TABLE IF NOT EXISTS leave_applications (
    id TEXT PRIMARY KEY,
    emp_id TEXT NOT NULL,
    type TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    days INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
    submitted_at TEXT NOT NULL
  );
`);

const listApplications = db.prepare(`
  SELECT
    id,
    emp_id AS empId,
    type,
    start_date AS start,
    end_date AS end,
    reason,
    days,
    status,
    submitted_at AS submittedAt
  FROM leave_applications
  ORDER BY submitted_at ASC
`);

const insertApplication = db.prepare(`
  INSERT INTO leave_applications (
    id, emp_id, type, start_date, end_date, reason, days, status, submitted_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const deleteApplication = db.prepare("DELETE FROM leave_applications WHERE id = ?");
const updateApplicationStatus = db.prepare(`
  UPDATE leave_applications
  SET status = ?
  WHERE id = ?
`);

function replaceApplications(applications) {
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM leave_applications").run();
    for (const app of applications) {
      insertApplication.run(
        app.id,
        app.empId,
        app.type,
        app.start,
        app.end,
        app.reason || "",
        app.days,
        app.status,
        app.submittedAt
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function sendNotFound(res) {
  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
}

function contentType(filePath) {
  const ext = path.extname(filePath);
  return {
    ".css": "text/css",
    ".html": "text/html",
    ".js": "text/javascript",
    ".json": "application/json",
    ".png": "image/png",
    ".svg": "image/svg+xml",
  }[ext] || "application/octet-stream";
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname);
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(distDir, requestedPath));

  if (!filePath.startsWith(distDir)) {
    sendNotFound(res);
    return;
  }

  try {
    const file = await stat(filePath);
    if (!file.isFile()) throw new Error("Not a file");
    res.writeHead(200, { "Content-Type": contentType(filePath) });
    createReadStream(filePath).pipe(res);
  } catch {
    const fallback = path.join(distDir, "index.html");
    res.writeHead(200, { "Content-Type": "text/html" });
    createReadStream(fallback).pipe(res);
  }
}

async function readJson(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  return body ? JSON.parse(body) : null;
}

function isDeleteRoute(req) {
  return req.method === "DELETE" && /^\/api\/applications\/[^/]+$/.test(req.url || "");
}

function isStatusRoute(req) {
  return req.method === "PATCH" && /^\/api\/applications\/[^/]+\/status$/.test(req.url || "");
}

const vite = isProduction
  ? null
  : await import("vite").then(({ createServer }) =>
      createServer({ server: { middlewareMode: true }, appType: "spa" })
    );

const server = http.createServer(async (req, res) => {
  try {
    if (req.url === "/api/applications" && req.method === "GET") {
      sendJson(res, 200, listApplications.all());
      return;
    }

    if (req.url === "/api/applications" && req.method === "PUT") {
      const applications = await readJson(req);
      if (!Array.isArray(applications)) {
        sendJson(res, 400, { error: "Expected an array of applications." });
        return;
      }
      replaceApplications(applications);
      sendJson(res, 200, listApplications.all());
      return;
    }

    if (isStatusRoute(req)) {
      const id = decodeURIComponent(req.url.split("/").at(-2));
      const body = await readJson(req);
      const status = body?.status;

      if (!adminPassword) {
        sendJson(res, 403, { error: "Approval password is not configured." });
        return;
      }

      if (!body || body.password !== adminPassword) {
        sendJson(res, 403, { error: "Incorrect approval password." });
        return;
      }

      if (!["approved", "rejected"].includes(status)) {
        sendJson(res, 400, { error: "Status must be approved or rejected." });
        return;
      }

      updateApplicationStatus.run(status, id);
      sendJson(res, 200, listApplications.all());
      return;
    }

    if (isDeleteRoute(req)) {
      const id = decodeURIComponent(req.url.split("/").pop());
      const body = await readJson(req);

      if (!adminPassword) {
        sendJson(res, 403, { error: "Delete password is not configured." });
        return;
      }

      if (!body || body.password !== adminPassword) {
        sendJson(res, 403, { error: "Incorrect delete password." });
        return;
      }

      deleteApplication.run(id);
      sendJson(res, 200, listApplications.all());
      return;
    }

    if (isProduction) {
      await serveStatic(req, res);
    } else {
      vite.middlewares(req, res);
    }
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: "Internal server error." });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Leave Planner running at http://${HOST}:${PORT}/`);
  console.log(`Mode: ${isProduction ? "production" : "development"}`);
  console.log("SQLite database: leave-planner.sqlite");
  if (!adminPassword) console.log("Admin actions are disabled until LEAVE_ADMIN_PASSWORD is set.");
});
