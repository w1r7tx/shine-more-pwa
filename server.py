#!/usr/bin/env python3
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from http.cookies import SimpleCookie
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.environ.get("SHINE_MORE_DATA_DIR", str(Path.home() / ".shine-more")))
DATA_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
ADMIN_KEY_FILE = DATA_DIR / "admin.key"
DATABASE = DATA_DIR / "licenses.sqlite3"
DB_LOCK = threading.Lock()


def utc_now():
    return datetime.now(timezone.utc)


def timestamp(value):
    return value.isoformat(timespec="seconds")


def digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def get_admin_key():
    if ADMIN_KEY_FILE.exists():
        return ADMIN_KEY_FILE.read_text(encoding="utf-8").strip()
    value = secrets.token_urlsafe(24)
    ADMIN_KEY_FILE.write_text(value + "\n", encoding="utf-8")
    ADMIN_KEY_FILE.chmod(0o600)
    print(f"\nSHINE MORE admin key (save this; file: {ADMIN_KEY_FILE}):\n{value}\n", flush=True)
    return value


ADMIN_KEY = get_admin_key()


def connect_db():
    connection = sqlite3.connect(DATABASE, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("""
        CREATE TABLE IF NOT EXISTS licenses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            key_hash TEXT NOT NULL UNIQUE,
            key_hint TEXT NOT NULL,
            created_at TEXT NOT NULL,
            device_hash TEXT,
            active INTEGER NOT NULL DEFAULT 1,
            last_used_at TEXT
        )
    """)
    return connection


@contextmanager
def database():
    with DB_LOCK:
        db = connect_db()
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_json(self, status, payload, headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None
        if length < 1 or length > 16_384:
            return None
        try:
            value = json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            return None
        return value if isinstance(value, dict) else None

    def admin_authorized(self):
        candidate = self.headers.get("X-Admin-Key", "")
        return secrets.compare_digest(candidate, ADMIN_KEY)

    def valid_session(self):
        cookie = SimpleCookie()
        cookie.load(self.headers.get("Cookie", ""))
        morsel = cookie.get("shine_session")
        if morsel is None:
            return False
        candidate = morsel.value
        with database() as db:
            rows = db.execute(
                "SELECT id, device_hash FROM licenses "
                "WHERE active = 1 AND device_hash IS NOT NULL"
            ).fetchall()
        for row in rows:
            expected = hmac.new(
                ADMIN_KEY.encode("utf-8"),
                f"{row['id']}:{row['device_hash']}".encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()
            if secrets.compare_digest(candidate, expected):
                return True
        return False

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/admin/licenses":
            if not self.admin_authorized():
                self.send_json(401, {"error": "Admin anahtarı geçersiz."})
                return
            with database() as db:
                rows = db.execute(
                    "SELECT id, key_hint, created_at, active, "
                    "CASE WHEN device_hash IS NULL THEN 0 ELSE 1 END AS activated, last_used_at "
                    "FROM licenses ORDER BY id DESC"
                ).fetchall()
            self.send_json(200, {"licenses": [dict(row) for row in rows]})
            return
        if path.startswith("/api/"):
            self.send_json(404, {"error": "API adresi bulunamadı."})
            return
        if path == "/app.js" and not self.valid_session():
            self.send_json(403, {"error": "Uygulamayı açmak için geçerli bir lisans keyi gerekli."})
            return
        if Path(path).name == "server.py":
            self.send_error(404)
            return
        super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        body = self.read_json()
        if body is None:
            self.send_json(400, {"error": "Geçersiz istek gövdesi."})
            return

        if path == "/api/activate":
            license_key = body.get("key")
            device_id = body.get("deviceId")
            if not isinstance(license_key, str) or not isinstance(device_id, str) or not 16 <= len(device_id) <= 128:
                self.send_json(400, {"error": "Key veya cihaz kimliği geçersiz."})
                return
            key_hash = digest(license_key.strip().upper())
            device_hash = digest(device_id)
            with database() as db:
                row = db.execute(
                    "SELECT id, device_hash, active FROM licenses WHERE key_hash = ?",
                    (key_hash,),
                ).fetchone()
                if row is None or not row["active"]:
                    self.send_json(403, {"error": "Key geçersiz veya iptal edilmiş."})
                    return
                if row["device_hash"] and row["device_hash"] != device_hash:
                    self.send_json(403, {"error": "Bu key başka bir cihazda etkinleştirilmiş."})
                    return
                db.execute(
                    "UPDATE licenses SET device_hash = ?, last_used_at = ? WHERE id = ?",
                    (device_hash, timestamp(utc_now()), row["id"]),
                )
            session_token = hmac.new(
                ADMIN_KEY.encode("utf-8"),
                f"{row['id']}:{device_hash}".encode("utf-8"),
                hashlib.sha256,
            ).hexdigest()
            cookie = f"shine_session={session_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000"
            if self.headers.get("X-Forwarded-Proto") == "https":
                cookie += "; Secure"
            self.send_json(200, {"ok": True}, {"Set-Cookie": cookie})
            return

        if path == "/api/admin/licenses":
            if not self.admin_authorized():
                self.send_json(401, {"error": "Admin anahtarı geçersiz."})
                return
            operation = body.get("action")
            if operation == "create":
                license_key = "SM-" + "-".join(secrets.token_hex(3).upper() for _ in range(4))
                with database() as db:
                    cursor = db.execute(
                        "INSERT INTO licenses (key_hash, key_hint, created_at) VALUES (?, ?, ?)",
                        (digest(license_key), license_key[-5:], timestamp(utc_now())),
                    )
                    license_id = cursor.lastrowid
                self.send_json(201, {"id": license_id, "key": license_key})
                return
            if operation == "revoke":
                license_id = body.get("id")
                if not isinstance(license_id, int):
                    self.send_json(400, {"error": "Key kimliği geçersiz."})
                    return
                with database() as db:
                    result = db.execute("UPDATE licenses SET active = 0 WHERE id = ?", (license_id,))
                if result.rowcount == 0:
                    self.send_json(404, {"error": "Key bulunamadı."})
                    return
                self.send_json(200, {"ok": True})
                return
            self.send_json(400, {"error": "Bilinmeyen admin işlemi."})
            return

        self.send_json(404, {"error": "API adresi bulunamadı."})

    def log_message(self, format, *args):
        if self.path.startswith("/api/"):
            return
        super().log_message(format, *args)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "4173"))
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"SHINE MORE listening on http://0.0.0.0:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
