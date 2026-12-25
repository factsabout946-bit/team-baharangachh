#!/usr/bin/env python3
"""SQLite-backed TEAM BAHARANGACHH website. Python standard library only."""

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
DB_PATH = Path(os.environ.get("TEAM_DB_PATH", ROOT / "team.db"))
COOKIE_NAME = "tbg_session"
SESSION_SECONDS = 60 * 60 * 12
MAX_BODY = 1024 * 1024

COLLECTIONS = {
    "videos": ("title", "category", "platform", "url", "thumbnail", "featured"),
    "events": ("title", "date", "location", "description", "banner", "status"),
    "tournaments": ("title", "game", "date", "location", "description", "rules", "prize", "status"),
    "team": ("name", "role", "photo", "bio", "sort_order"),
    "announcements": ("title", "body", "active"),
}


def database():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def password_hash(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 310_000)
    return salt.hex(), digest.hex()


def initialize():
    password = os.environ.get("TEAM_ADMIN_PASSWORD", "")
    if len(password) < 12:
        raise SystemExit("Set TEAM_ADMIN_PASSWORD to a value at least 12 characters long.")
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with database() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS admin_credentials (
                id INTEGER PRIMARY KEY CHECK(id = 1), salt TEXT NOT NULL, password_hash TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS videos (
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
                platform TEXT NOT NULL, url TEXT NOT NULL, thumbnail TEXT NOT NULL DEFAULT '',
                featured INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, date TEXT NOT NULL,
                location TEXT NOT NULL, description TEXT NOT NULL, banner TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'upcoming'
            );
            CREATE TABLE IF NOT EXISTS tournaments (
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, game TEXT NOT NULL,
                date TEXT NOT NULL, location TEXT NOT NULL, description TEXT NOT NULL,
                rules TEXT NOT NULL DEFAULT '', prize TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'upcoming'
            );
            CREATE TABLE IF NOT EXISTS team (
                id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL,
                photo TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS announcements (
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS applications (
                id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL,
                age INTEGER NOT NULL, event_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS registrations (
                id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL,
                age INTEGER NOT NULL, tournament_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
            );
            CREATE TABLE IF NOT EXISTS contacts (
                id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL,
                message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
        """)
        salt, digest = password_hash(password)
        db.execute(
            "INSERT INTO admin_credentials(id, salt, password_hash) VALUES(1, ?, ?) "
            "ON CONFLICT(id) DO UPDATE SET salt=excluded.salt, password_hash=excluded.password_hash",
            (salt, digest),
        )
        if db.execute("SELECT COUNT(*) FROM videos").fetchone()[0] == 0:
            db.executemany(
                "INSERT INTO videos(title,category,platform,url,thumbnail,featured) VALUES(?,?,?,?,?,?)",
                [
                    ("The village match that went sideways", "Funny Videos", "YouTube", "https://www.youtube.com/watch?v=jfKfPfyJRdk", "/assets/gathering.svg", 1),
                    ("A day with the Baharangachh crew", "Vlogs", "YouTube", "https://www.youtube.com/watch?v=jfKfPfyJRdk", "/assets/hero-scene.svg", 0),
                    ("Free Fire squad highlights", "Gaming", "YouTube", "https://www.youtube.com/watch?v=jfKfPfyJRdk", "/assets/gaming-arena.svg", 0),
                ],
            )
        if db.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0:
            db.executemany(
                "INSERT INTO events(title,date,location,description,banner,status) VALUES(?,?,?,?,?,?)",
                [
                    ("Baharangachh Creator Meet", "2027-01-24", "Baharangachh, West Bengal", "An afternoon of creators, stories, games and good energy. Come meet the team and be part of what we build next.", "/assets/event-night.svg", "upcoming"),
                    ("Red Zone Gaming Night", "2027-02-14", "Baharangachh Community Hall", "Bring your squad for an evening tournament, live commentary and prizes.", "/assets/gaming-arena.svg", "upcoming"),
                ],
            )
        if db.execute("SELECT COUNT(*) FROM tournaments").fetchone()[0] == 0:
            db.execute(
                "INSERT INTO tournaments(title,game,date,location,description,rules,prize,status) VALUES(?,?,?,?,?,?,?,?)",
                ("Free Fire: Red Zone Clash", "Free Fire", "2027-02-14", "Online + Baharangachh", "Drop in, play smart and represent your squad in our community tournament.", "Squads of four · Fair play only · Check-in 30 minutes before match time.", "₹5,000 prize pool", "upcoming"),
            )
        if db.execute("SELECT COUNT(*) FROM team").fetchone()[0] == 0:
            db.executemany(
                "INSERT INTO team(name,role,photo,bio,sort_order) VALUES(?,?,?,?,?)",
                [
                    ("MD ARIF", "Founder & Creator", "/assets/crew-portrait.svg", "Building a place where local talent can create, entertain and compete.", 0),
                    ("The Crew", "Creators & Performers", "/assets/gathering.svg", "The people behind every video, event and unforgettable moment.", 1),
                ],
            )


def clean_text(value, limit=2000):
    if not isinstance(value, (str, int, float)):
        return ""
    return str(value).strip()[:limit]


def valid_url(value):
    return value.startswith(("https://", "http://")) or value.startswith("/")


class Handler(BaseHTTPRequestHandler):
    server_version = "TeamBaharangachh/1.0"

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args))

    def send_json(self, data, status=200, headers=None):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def body_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length < 1 or length > MAX_BODY:
            raise ValueError("Request body is empty or too large.")
        if not self.headers.get("Content-Type", "").startswith("application/json"):
            raise ValueError("Expected JSON request.")
        return json.loads(self.rfile.read(length))

    def origin_ok(self):
        origin = self.headers.get("Origin")
        scheme = self.headers.get("X-Forwarded-Proto", "http").split(",", 1)[0].strip()
        return scheme in ("http", "https") and origin == f"{scheme}://{self.headers.get('Host')}"

    def require_origin(self):
        if not self.origin_ok():
            self.send_json({"error": "Request origin was not accepted."}, 403)
            return False
        return True

    def admin_session(self):
        token = self.cookies().get(COOKIE_NAME)
        if not token:
            return False
        token_hash = hashlib.sha256(token.encode()).hexdigest()
        with database() as db:
            row = db.execute("SELECT expires_at FROM sessions WHERE token_hash=?", (token_hash,)).fetchone()
            return bool(row and row["expires_at"] > int(time.time()))

    def cookies(self):
        from http.cookies import SimpleCookie
        cookie = SimpleCookie()
        cookie.load(self.headers.get("Cookie", ""))
        return {key: morsel.value for key, morsel in cookie.items()}

    def admin_required(self):
        if not self.admin_session():
            self.send_json({"error": "Admin login required."}, 401)
            return False
        return True

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/site":
            with database() as db:
                result = {
                    key: [dict(row) for row in db.execute(f"SELECT * FROM {key}").fetchall()]
                    for key in ("videos", "events", "tournaments", "team", "announcements")
                }
            self.send_json(result)
        elif path == "/api/status":
            params = parse_qs(urlparse(self.path).query)
            phone = clean_text(params.get("phone", [""])[0], 30)
            if len(phone) < 7:
                self.send_json({"error": "Enter the phone number used to register."}, 400)
                return
            with database() as db:
                applications = db.execute(
                    "SELECT a.id, a.status, a.created_at, e.title AS selection FROM applications a "
                    "JOIN events e ON e.id=a.event_id WHERE a.phone=? ORDER BY a.id DESC LIMIT 10", (phone,),
                ).fetchall()
                registrations = db.execute(
                    "SELECT r.id, r.status, r.created_at, t.title AS selection FROM registrations r "
                    "JOIN tournaments t ON t.id=r.tournament_id WHERE r.phone=? ORDER BY r.id DESC LIMIT 10", (phone,),
                ).fetchall()
            self.send_json({"applications": [dict(row) for row in applications], "registrations": [dict(row) for row in registrations]})
        elif path == "/api/admin/session":
            self.send_json({"authenticated": self.admin_session()})
        elif path == "/api/admin/data":
            if not self.admin_required():
                return
            with database() as db:
                result = {
                    key: [dict(row) for row in db.execute(f"SELECT * FROM {key} ORDER BY id DESC").fetchall()]
                    for key in (*COLLECTIONS.keys(), "applications", "registrations", "contacts")
                }
            self.send_json(result)
        elif path.startswith("/api/"):
            self.send_json({"error": "Not found."}, 404)
        else:
            self.serve_static(path)

    def serve_static(self, path):
        if path in ("/", "/admin"):
            target = PUBLIC / "index.html"
        else:
            target = (PUBLIC / unquote(path.lstrip("/"))).resolve()
            if PUBLIC.resolve() not in target.parents:
                self.send_error(404)
                return
        if not target.is_file():
            self.send_error(404)
            return
        content_type = {
            ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
            ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml",
        }.get(target.suffix, "application/octet-stream")
        body = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Content-Security-Policy", "default-src 'self' https: data:; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://www.facebook.com https://www.instagram.com; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https: data:; script-src 'self'; connect-src 'self'")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        path = urlparse(self.path).path
        if not self.require_origin():
            return
        try:
            data = self.body_json()
        except (ValueError, json.JSONDecodeError) as exc:
            self.send_json({"error": str(exc) or "Invalid JSON."}, 400)
            return
        if path == "/api/admin/login":
            self.login(data)
        elif path == "/api/applications":
            self.submit_registration(data, "applications", "event_id")
        elif path == "/api/registrations":
            self.submit_registration(data, "registrations", "tournament_id")
        elif path == "/api/contact":
            name, email, message = (clean_text(data.get(k), limit) for k, limit in (("name", 100), ("email", 200), ("message", 1500)))
            if not name or "@" not in email or len(message) < 5:
                self.send_json({"error": "Add your name, a valid email and a message."}, 400)
                return
            with database() as db:
                db.execute("INSERT INTO contacts(name,email,message) VALUES(?,?,?)", (name, email, message))
            self.send_json({"ok": True}, 201)
        elif path == "/api/admin/logout":
            if not self.admin_required():
                return
            token = self.cookies().get(COOKIE_NAME, "")
            with database() as db:
                db.execute("DELETE FROM sessions WHERE token_hash=?", (hashlib.sha256(token.encode()).hexdigest(),))
            self.send_json({"ok": True}, headers={"Set-Cookie": self.cookie_header("", 0)})
        elif path.startswith("/api/admin/") and path.count("/") == 3:
            if not self.admin_required():
                return
            collection = path.rsplit("/", 1)[1]
            self.create_record(collection, data)
        else:
            self.send_json({"error": "Not found."}, 404)

    def login(self, data):
        remote = self.client_address[0]
        now = time.time()
        attempts, until = getattr(self.server, "login_attempts", {}).get(remote, (0, 0))
        if until > now:
            self.send_json({"error": "Too many attempts. Try again in a minute."}, 429)
            return
        supplied = clean_text(data.get("password"), 200)
        with database() as db:
            row = db.execute("SELECT salt,password_hash FROM admin_credentials WHERE id=1").fetchone()
            candidate = password_hash(supplied, bytes.fromhex(row["salt"]))[1] if row else ""
        if not row or not hmac.compare_digest(candidate, row["password_hash"]):
            attempts += 1
            if not hasattr(self.server, "login_attempts"):
                self.server.login_attempts = {}
            self.server.login_attempts[remote] = (attempts, now + 60 if attempts >= 5 else 0)
            self.send_json({"error": "That password did not match."}, 401)
            return
        self.server.login_attempts.pop(remote, None)
        token = secrets.token_urlsafe(32)
        with database() as db:
            db.execute("DELETE FROM sessions WHERE expires_at <= ?", (int(now),))
            db.execute("INSERT INTO sessions(token_hash,expires_at) VALUES(?,?)",
                       (hashlib.sha256(token.encode()).hexdigest(), int(now) + SESSION_SECONDS))
        self.send_json({"ok": True}, headers={"Set-Cookie": self.cookie_header(token, SESSION_SECONDS)})

    def cookie_header(self, token, max_age):
        secure = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
        return f"{COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age}{secure}"

    def submit_registration(self, data, table, foreign_key):
        name, phone = clean_text(data.get("name"), 100), clean_text(data.get("phone"), 30)
        try:
            age = int(data.get("age", 0))
            selection = int(data.get(foreign_key, 0))
        except (TypeError, ValueError):
            age, selection = 0, 0
        if not name or len(phone) < 7 or age < 10 or age > 100 or selection < 1:
            self.send_json({"error": "Check your name, phone number, age and selection."}, 400)
            return
        with database() as db:
            if not db.execute(f"SELECT 1 FROM {'events' if table == 'applications' else 'tournaments'} WHERE id=?", (selection,)).fetchone():
                self.send_json({"error": "That event or tournament is no longer available."}, 400)
                return
            db.execute(f"INSERT INTO {table}(name,phone,age,{foreign_key}) VALUES(?,?,?,?)",
                       (name, phone, age, selection))
        self.send_json({"ok": True, "message": "Your application is in. We will be in touch soon."}, 201)

    def create_record(self, collection, data):
        if collection not in COLLECTIONS:
            self.send_json({"error": "Unknown content type."}, 404)
            return
        fields = COLLECTIONS[collection]
        values = self.record_values(collection, data, fields)
        if values is None:
            return
        with database() as db:
            cursor = db.execute(
                f"INSERT INTO {collection}({','.join(fields)}) VALUES({','.join('?' for _ in fields)})",
                tuple(values[field] for field in fields),
            )
            record = dict(db.execute(f"SELECT * FROM {collection} WHERE id=?", (cursor.lastrowid,)).fetchone())
        self.send_json(record, 201)

    def record_values(self, collection, data, fields):
        values = {}
        for field in fields:
            raw = data.get(field, "")
            if field in ("url", "thumbnail", "banner", "photo") and raw and not valid_url(str(raw)):
                self.send_json({"error": f"{field} must be an http(s) URL."}, 400)
                return None
            if field in ("featured", "active", "sort_order"):
                try:
                    values[field] = int(raw in (True, 1, "1", "true", "on")) if field in ("featured", "active") else int(raw or 0)
                except (TypeError, ValueError):
                    values[field] = 0
            else:
                values[field] = clean_text(raw, 3000 if field in ("description", "rules", "body", "bio") else 300)
        required = {
            "videos": ("title", "category", "platform", "url"),
            "events": ("title", "date", "location", "description"),
            "tournaments": ("title", "game", "date", "location", "description"),
            "team": ("name", "role"),
            "announcements": ("title", "body"),
        }[collection]
        if any(not values[field] for field in required):
            self.send_json({"error": "Fill in all required fields."}, 400)
            return None
        for field in ("url", "date"):
            if field in values and values[field] and field == "date" and len(values[field]) < 8:
                self.send_json({"error": "Enter a valid date."}, 400)
                return None
        if collection == "videos" and not valid_url(values["url"]):
            self.send_json({"error": "Video URL must be an http(s) link."}, 400)
            return None
        return values

    def do_PATCH(self):
        if not self.require_origin() or not self.admin_required():
            return
        path = urlparse(self.path).path
        parts = path.split("/")
        try:
            data = self.body_json()
        except (ValueError, json.JSONDecodeError) as exc:
            self.send_json({"error": str(exc)}, 400)
            return
        if len(parts) != 5 or parts[1:3] != ["api", "admin"]:
            self.send_json({"error": "Not found."}, 404)
            return
        collection, record_id = parts[3], parts[4]
        if collection in ("applications", "registrations"):
            status = clean_text(data.get("status"), 20).lower()
            if status not in ("approved", "rejected", "pending"):
                self.send_json({"error": "Invalid application status."}, 400)
                return
            with database() as db:
                cursor = db.execute(f"UPDATE {collection} SET status=? WHERE id=?", (status, record_id))
            self.send_json({"ok": cursor.rowcount == 1})
            return
        if collection not in COLLECTIONS:
            self.send_json({"error": "Unknown content type."}, 404)
            return
        values = self.record_values(collection, data, COLLECTIONS[collection])
        if values is None:
            return
        assignments = ",".join(f"{key}=?" for key in values)
        with database() as db:
            cursor = db.execute(f"UPDATE {collection} SET {assignments} WHERE id=?",
                                (*values.values(), record_id))
        self.send_json({"ok": cursor.rowcount == 1})

    def do_DELETE(self):
        if not self.require_origin() or not self.admin_required():
            return
        parts = urlparse(self.path).path.split("/")
        if len(parts) != 5 or parts[1:3] != ["api", "admin"] or parts[3] not in COLLECTIONS:
            self.send_json({"error": "Not found."}, 404)
            return
        with database() as db:
            cursor = db.execute(f"DELETE FROM {parts[3]} WHERE id=?", (parts[4],))
        self.send_json({"ok": cursor.rowcount == 1})


if __name__ == "__main__":
    initialize()
    address = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    print(f"TEAM BAHARANGACHH listening on http://{address}:{port}")
    server = ThreadingHTTPServer((address, port), Handler)
    server.login_attempts = {}
    server.serve_forever()
