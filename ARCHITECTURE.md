# Prototype architecture and build scope

## Folder structure

```
coal-mine-complaints/
├── public/
│   ├── index.html     # responsive role-based UI
│   └── style.css      # dashboard styling
├── ai.js              # explainable complaint classification and priority rules
├── server.js          # HTTP API and static frontend server
├── data.json          # persistent local prototype database
├── seed.json          # resettable demo data
└── README.md          # run and demo instructions
```

## API endpoints

| Endpoint | What it demonstrates |
|---|---|
| `POST /api/login` | role-based login |
| `POST /api/register` | worker/citizen registration |
| `POST /api/analyze` | AI classification, priority, explanation |
| `POST /api/complaints` | complaint ID generation, evidence and notifications |
| `PATCH /api/complaints/:id` | official assignment, status progression, remarks |
| `GET /api/data` | dashboards, analytics, locations and demo data |

## Demonstration boundary

The system deliberately uses demo locations, teams and local JSON storage. A production version can replace `data.json` with PostgreSQL/MongoDB, use object storage for evidence, add authenticated tokens, and replace keyword rules with a trained NLP service—without changing the workflow or screen model.
