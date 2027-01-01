# CoalCare AI

**AI-based smart complaint monitoring system for coal-mine communities**, built for Smart India Hackathon 2026 by **Team Sanji**.

Workers and citizens in coal-mining areas can report safety, infrastructure, welfare, and environmental issues. An AI layer automatically classifies each complaint's category and priority, so critical issues surface immediately instead of waiting in a manual queue. Mine officials, department officers, and administrators track and resolve complaints through a role-based dashboard with live map monitoring and analytics.

## Problem it solves

Grievances in remote mining regions are often handled manually and slowly, which means urgent safety issues can sit unnoticed in a backlog. CoalCare AI auto-detects and flags critical complaints (e.g. gas leaks, structural hazards) so they get attention first, and gives officials full visibility into every complaint's status, location, and history.

## Features

- **Role-based access** — four roles: Worker/Citizen, Mine Official, Department Officer, Administrator
- **AI complaint classification** — Google Gemini API auto-assigns category and priority with a written explanation; falls back to a deterministic rule-based classifier if no API key is available, so the app always works
- **Complaint lifecycle tracking** — Submitted → Under Review → Assigned → In Progress → Resolved, with a full history log and remarks
- **Priority-first dashboard** — complaints are sorted with open/active issues first (by priority, then recency); resolved complaints don't crowd out what still needs action
- **Live map monitoring** — real SCCL mine locations across Telangana and Andhra Pradesh (Ramagundam, Kothagudem, Yellandu, Srirampur, Bellampalli, Sathupalli, Bhupalpalli, Mandamarri, Chintalapudi, Somavaram, Raghavapuram), rendered with Leaflet + OpenStreetMap
- **Analytics dashboard** — real computed average response/resolution times and category breakdowns via Chart.js (not hardcoded figures)
- **Filtering & search** — filter complaints by status, priority, category, or free-text search
- **Evidence uploads** — optional photo/video evidence per complaint, with server-side type and size validation
- **Notifications** — role-relevant alerts on new/updated complaints, with persisted read state
- **Secure auth** — passwords hashed with bcrypt; complaint-modifying actions are restricted server-side by role

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Node.js (native `http` module, no framework) |
| Frontend | Vanilla HTML / CSS / JavaScript |
| AI | Google Gemini API (`@google/generative-ai`), with rule-based fallback |
| Maps | Leaflet.js + OpenStreetMap tiles |
| Charts | Chart.js |
| Auth | bcrypt password hashing |
| Data store | JSON file (prototype-scale; see [Roadmap](#roadmap)) |

## Architecture

```
Browser UI (public/) → Node HTTP API (server.js) → JSON data store (data.json)
                                    ↓
                          AI classification (ai.js)
                        [Gemini API, with local fallback]
```

## Getting started

### Prerequisites

- Node.js 18 or later
- (Optional) A [Google Gemini API key](https://aistudio.google.com/) for live AI classification — the app works without one, using the rule-based fallback

### Setup

```bash
git clone https://github.com/vamshichandrajogu-prog/CoalcareAI.git
cd CoalcareAI
npm ci
npm test
```

Create a `.env` file in the project root (**never commit this file** — see [Security notes](#security-notes)):

```
GEMINI_API_KEY=your_key_here
```

If you skip this step, the app automatically falls back to rule-based classification — no crash, no missing functionality, just a simpler classifier.

### Run

```bash
npm start
```

Open **http://127.0.0.1:3000**. The demo listens on loopback only. Use fictional reports and evidence. The sample passwords are public, including the administrator password. When Gemini is enabled, descriptions are sent to Google for classification.

Tests use temporary copies of the seed data and the local classifier. Run a single server process per data file. The JSON store is intended for small demos.

## Demo accounts

| Role | Email | Password |
|---|---|---|
| Worker / Citizen | worker@coalcare.demo | demo123 |
| Mine Official | official@coalcare.demo | demo123 |
| Department Officer | officer@coalcare.demo | demo123 |
| Administrator | admin@coalcare.demo | demo123 |

Suggested demo flow: log in as **Worker**, submit a complaint (try a safety-related description to see AI priority detection in action), then log out and log in as **Mine Official** to see it appear, get classified, and be tracked through to resolution.

Data persists in `data.json` as you use the app. Back up the file before a reset. An administrator can call `POST /api/reset` to replace it with the demo dataset and end all sessions.

## API reference

Login and registration return `{ user, token }`. Send `Authorization: Bearer <token>` on all other API requests. Sessions expire after eight hours or on server restart. The browser stores the token in session storage. Registration requires a name, email and password of at least eight characters (maximum 72 bytes).

Submit `title`, `description`, `location` and optional `evidence` (JPEG, PNG, WebP, GIF, MP4 or WebM data URL, up to 5 MiB). The server uses the signed-in reporter and reuses the last analysis preview only if the submitted description matches.

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/login` | Authenticate a user |
| POST | `/api/register` | Register a new Worker/Citizen account |
| POST | `/api/logout` | End the current session |
| POST | `/api/analyze` | Run AI classification on complaint text |
| POST | `/api/complaints` | Submit a new complaint |
| PATCH | `/api/complaints/:id` | Update a complaint (officials/officers/admins only) |
| PATCH | `/api/notifications/read` | Mark notifications as read |
| GET | `/api/data` | Fetch your notifications and reports. Staff see all reports. Only admins see the user directory. |
| POST | `/api/reset` | Reset data to the seed dataset (admin only) |

## Security notes

- `.env` can hold an optional API key and is excluded via `.gitignore` — **never commit it**. If a key is ever exposed, rotate it immediately in [Google AI Studio](https://aistudio.google.com/).
- Passwords are hashed with bcrypt; plaintext seed passwords are migrated automatically on first run.
- Complaint status/assignment changes are rejected server-side for the Worker/Citizen role, not just hidden in the UI.

## Roadmap

- PostgreSQL (or similar) in place of the JSON file store for production use
- Offline/SMS-based submission for low-connectivity mine areas
- AI analysis of uploaded evidence images, not just text descriptions
- Full CRUD admin panel for managing users, categories, and locations

## Team

**Team Sanji** — Smart India Hackathon 2026
