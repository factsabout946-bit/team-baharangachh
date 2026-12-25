# TEAM BAHARANGACHH

A responsive creator-community website with a small Python standard-library server and persistent SQLite database. Videos are embedded from their original platforms; no video files or third-party packages are required.

## Run locally

Requires Python 3.10 or newer.

```sh
cd team-baharangachh
TEAM_ADMIN_PASSWORD='replace-with-a-long-unique-password' python3 server.py
```

Open <http://127.0.0.1:8000>. Set `PORT` or `HOST` to change the bind address. The database is created as `team.db` next to `server.py`; set `TEAM_DB_PATH` to store it elsewhere. The admin password is hashed with PBKDF2-HMAC-SHA256 on startup and should be at least 12 characters. Set the same environment variable each time the service starts to rotate the password.

Open <http://127.0.0.1:8000/admin> to sign in. The dashboard lets the owner add, edit and remove videos, events, tournaments, team profiles and announcements; review event and tournament applications; and read contact messages. Registration and contact forms write to SQLite. Applicants can check event and tournament status using their registration phone number.

## Before publishing

- Run behind a trusted HTTPS reverse proxy, use a unique admin password, restrict database/file access, and back up the SQLite database.
- Update the social profile URLs in `public/index.html` and replace the sample video, event and team media/content from the admin dashboard.
- The initial content is illustrative; video records link to external players and thumbnail/banner fields accept image URLs.
- Set `HOST=0.0.0.0` only when you intend to expose the service on your network. The built-in server is intended for a small deployment; use a production-grade WSGI/ASGI server and operational monitoring for higher traffic.

## Deploy to Render

`render.yaml` defines a Python web service, health check, generated admin password and a persistent disk mounted at `/var/data`. Connect the GitHub repository to Render and create a Blueprint from it. The persistent disk requires a paid Render service; without it, SQLite data would be lost on a redeploy. After the first deploy, copy the generated `TEAM_ADMIN_PASSWORD` from the service's environment settings and sign in at `/admin`. Add a custom domain in Render after the service is live.
