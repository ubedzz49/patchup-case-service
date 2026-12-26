# Patch Up case-service

The heart of Patch Up. A family member registers a case for everyone involved (safety screening first: violence, threats, dowry or abuse block the case and show helplines; self-harm shows Tele-MANAS first), picks a psychologist and optionally one scholar, or two when the parties follow different faiths, and adds the others' phone numbers.

When every expert accepts, the plan is built and a 30-day clock starts: each party meets the scholar and the psychologist for 15 minutes each, then three rounds of an unbilled 10-minute panel huddle, a 60-minute joint session, and 15-minute check-ins. The family proposes times, experts pick, the family confirms and every party gets an SMS link. Other parties need no account: their link is an HMAC token (`partyId.mac`), nothing stored.

It also runs the case chat, early close (after the first joint session, or any time when the other party never joins), and a sweeper that completes sittings whose window has passed.

| Route | Who |
|---|---|
| `POST /cases/screening`, `/cases/voice-note-url`, `POST /cases`, `GET /cases`, `GET /cases/:id` | family / experts |
| `/cases/:id/respond`, `/replace-expert`, `/cancel`, `/close` | panel / family |
| `/cases/:id/sittings/:sid/options`, `/picks`, `/confirm`, `/join`, `/end` | scheduling and rooms |
| `GET/POST /cases/:id/messages` | chat |
| `/public/party/:token`, `/public/party/:token/sittings/:sid/join` | other parties |
| `/internal/sittings/:id/quote`, `/paid`, `/complete` | services |

## Run

Part of the local stack (see `local-dev`). On its own:

```
npm ci
npm run build && npm test
DATABASE_URL=... DB_SCHEMA=cases npm start
```

Migrations in `migrations/` run on start.
