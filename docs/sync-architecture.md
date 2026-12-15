# Sync, Archive & Watch Connectors Architecture

> Verify against the source files before editing; this doc is a map, not the source of truth.

## Storage Model

| Layer | Where it lives | What it holds |
| --- | --- | --- |
| **Backend DB** | Per-user SQLite (`backend/src/db/user.js`) | `activities`, `activity_laps`, `activity_detail` tables. All activities live here — both imported zip history and live watch syncs. |
| **Backend files** | Disk next to SQLite (`profilePath`, `credentialsPath`) | Profile document (`GET/PUT /api/me/profile`) and connector credentials/cursors (`GET /api/me/credentials`, `PUT /api/me/credentials/(garmin|coros)`). |
| **Frontend cache** | Browser IndexedDB (`src/lib/activities.tsx`, `src/lib/store.ts`) | Local copy of activities + `activitiesWatermark` cursor + connector state (`newestDay`, `oldestDay`, `historyComplete`). |

### What "Archive" Means

There is **no archive file** stored on the backend.

- **On the server:** "archive" is a query filter (`ARCHIVE_WHERE` in `backend/src/db/user.js`) matching rows in `activities` that are **not** live watch rows (`source` not in `'garmin'`, `'coros'`). Imported Strava zips and Garmin exports (`source: 'garmin-export'`) count as archive rows.
- **On the frontend:** `encodeArchive()` / `readArchive()` in `src/lib/drive/appArchive.ts` build/parse a gzipped JSON bundle only when uploading a local zip import via `POST /api/me/import/archive`. Live watch syncs do **not** modify archive rows; they upsert rows alongside them via `PUT /api/me/activities`.

---

## Sequence: Login → New Run Sync → Page Reload

Example: imported zip covers `≤ 09/11` on the server; today is `12/01`; frontend IndexedDB starts empty.

```mermaid
sequenceDiagram
    autonumber
    participant FE as Frontend<br/>(Browser + IndexedDB)
    participant BE as Backend<br/>(API + Connector Proxy)
    participant DB as SQLite DB<br/>(activities table)
    participant WATCH as COROS MCP / Garmin<br/>(via /connectors/*)

    Note over DB: Zip already imported on server:<br/>archive rows (dates ≤ 09/11)<br/>Frontend IndexedDB is empty

    rect rgb(235, 245, 255)
    Note over FE,DB: 1. User logs in (12/01)
    FE->>BE: GET /api/me/meta
    BE->>DB: SELECT COUNT(*), MAX(updated_at) FROM activities
    DB-->>BE: activitiesCount, archiveCount > 0, watermark
    BE-->>FE: meta

    FE->>BE: GET /api/me/activities?full=1 (batches of 25)
    BE->>DB: SELECT * FROM activities (archive rows ≤ 09/11)
    DB-->>BE: archive runs (≤ 09/11)
    BE-->>FE: archive runs (≤ 09/11)
    FE->>FE: Save runs (≤ 09/11) to IndexedDB<br/>Save activitiesWatermark

    FE->>BE: GET /api/me/credentials
    BE-->>FE: Connector tokens + state (newestDay = null)
    end

    rect rgb(235, 252, 240)
    Note over FE,WATCH: 2. Watch sync fetches new run (12/01)
    FE->>FE: Seed newestDay = 09/11 from archive zipDays
    FE->>BE: /connectors/(coros|garmin)/* (list runs since 09/11)
    BE->>WATCH: Proxy list request
    WATCH-->>BE: Run list (includes new run on 12/01)
    BE-->>FE: Run list

    FE->>BE: /connectors/(coros|garmin)/* (download run detail / FIT)
    BE->>WATCH: Proxy detail/FIT download
    WATCH-->>BE: Run data (12/01)
    BE-->>FE: Run data (12/01)

    FE->>FE: Save run (12/01, source='coros'|'garmin', updatedAt=12/01) in IndexedDB<br/>Update newestDay = 12/01
    FE->>BE: PUT /api/me/credentials/(coros|garmin) (newestDay = 12/01)
    FE->>BE: PUT /api/me/activities (run 12/01)
    BE->>DB: UPSERT into activities (date=12/01)<br/>Archive rows (≤ 09/11) untouched
    DB-->>BE: new watermark (12/01)
    BE-->>FE: written: 1, watermark
    FE->>FE: Save new activitiesWatermark
    end

    rect rgb(252, 245, 235)
    Note over FE,WATCH: 3. User reloads the page (12/01)
    FE->>FE: Load IndexedDB (archive ≤ 09/11 + run 12/01)<br/>Load activitiesWatermark
    FE->>BE: GET /api/me/activities?updatedSince=watermark
    BE->>DB: SELECT * FROM activities WHERE updated_at > watermark
    DB-->>BE: [] (0 rows)
    BE-->>FE: [] (0 pulled, 0 pushed)

    FE->>BE: GET /api/me/credentials
    BE-->>FE: state (newestDay = 12/01)

    FE->>BE: /connectors/(coros|garmin)/* (list recent runs back to 12/01)
    BE->>WATCH: Proxy list request
    WATCH-->>BE: Run list (includes run on 12/01)
    BE-->>FE: Run list
    FE->>FE: Run 12/01 already in known<br/>Skipped → 0 detail/FIT downloads, 0 DB writes
    end
```

---

## Connectors (Browser-Driven, Backend-Proxied)

Both connectors run in the **browser** (`src/lib/activities.tsx`), triggered on login/mount when connected and on manual Sync. The backend (`backend/src/server.js`) only proxies `/connectors/coros/*` and `/connectors/garmin/*`.

### COROS (`src/lib/coros.ts`)
- **Transport:** Official COROS MCP (`mcp.coros.com` / regional host) via `/connectors/coros/mcp` and `/connectors/coros/_download`.
- **Windowing:** Walks 14-day windows (`WINDOW_DAYS = 14`, `limit: 50` per window) backwards from today until `cursorEnd < newestDay` (minimum 2 windows, max 24).
- **Rate limit:** Official COROS MCP caps `.fit` downloads at **50 files per fixed 24-hour window** per user (shared between direct downloads and URL queries). `syncCoros` enforces `FIT_DAY_CAP = 50` and throws `CorosStop`, keeping already-flushed batches.
- **Skip rule:** Skips days in `zipDays` (non-live archive days) and IDs in `known`.

### Garmin (`src/lib/garmin.ts`)
- **Transport:** Garmin Connect endpoints via `/connectors/garmin/*`.
- **Windowing:** Tracks one processed region `[oldestDay, newestDay]` + `historyComplete`.
  - With an archive (`zipDays` non-empty): seeds `newestDay` / `oldestDay` from the archive, walks `startDate: newestDay` in `catch-up` mode, and sets `historyComplete = true`.
  - Without an archive: walks `startDate: newestDay` (`catch-up`), then `endDate: oldestDay` (`full`).
- **Merge precedence:** In `mergeActivities()` (`src/lib/drive/appArchive.ts`), a live Garmin row (`source: 'garmin'`) replaces a `garmin-export` row with the same ID, never the reverse.
- **Skip rule:** Skips days in `zipDays` and IDs in `known` (all `source === 'garmin'` rows).

---

## Known Gotchas

1. **COROS streamless runs re-download:** In `src/lib/activities.tsx`, COROS `known` filters by `activity.source === 'coros' && (activity.stream?.length ?? 0) > 0`. Any COROS activity with no stream samples is not marked known and will re-consume FIT quota on every sync. (Garmin `known` does not have this filter.)
2. **COROS 50-record window cap:** `querySportRecords` requests `limit: 50` per 14-day window without pagination.
3. **Google Drive references:** `src/lib/drive/` and some i18n strings still mention Google Drive, but there is no Google Drive upload/sync code in this repo — all sync targets the backend server.
