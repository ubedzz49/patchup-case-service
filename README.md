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

## Trust and safety (v2)

- **Rating cards**: after a case closes the family rates each expert separately. Two stars or fewer needs a "what went wrong" that opens a report.
- **Reports**: the family about an expert, an expert about the family, one open report per person per case. An expert can stop a live sitting for safety, which ends the room and opens a report.
- **Conduct closure**: when an admin confirms a report against the family, the case closes as `violation`. Paid sittings are settled to the panel instead of refunded, every party gets an SMS link to the chat transcript (`/t/<token>`, 30 days), and the close doesn't count against the experts' success rate.
- **Recordings**: the panel and admins can always listen. The family and the other parties only can if the family chose to share. Recordings are deleted 72 hours (`RECORDING_RETENTION_HOURS`) after the last meeting of a closed case, unless a report is open.
- Party links stop working 3 days after the case closes.

| Route | Who |
|---|---|
| `POST/GET /cases/:id/ratings`, `POST /cases/:id/reports`, `POST /cases/:id/sittings/:sid/stop` | family / panel |
| `GET /cases/:id/recordings`, `GET /public/party/:token/recordings`, `GET /public/transcript/:token` | listeners |
| `GET /admin/reports`, `GET /admin/reports/:id`, `POST /admin/reports/:id/resolve` | admin |
| `POST /internal/retention/run` | the sweep, tests |

## Run

Part of the local stack (see `local-dev`). On its own:

```
npm ci
npm run build && npm test
DATABASE_URL=... DB_SCHEMA=cases npm start
```

Migrations in `migrations/` run on start.
