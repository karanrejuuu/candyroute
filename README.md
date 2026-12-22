# CandyRoute

A phone app for a small supplier who delivers ginger candy and peanut candy to local shops. It answers the questions that used to live in one person's head: who to phone today, how much to send, which way to drive, and who still owes money.

Built for a real family business. All screenshots show invented shops.

| Today | Log a call | Plan the round | Know the shelf |
|---|---|---|---|
| ![Today](docs/today.png) | ![Call](docs/call.png) | ![Map](docs/map.png) | ![Shop](docs/shop.png) |

## What it does

- **Tells you who to phone.** It estimates each shop's remaining stock and lists shops by urgency. Promised call-backs come first.
- **Fills the form from a note.** Say or type "ginger finished, peanut 4 left, send 20 each on Friday" in English, Hindi or a mix. You check the numbers and save.
- **Plans the round.** Shops on a map, the shortest order to visit them, what to load, and a Directions button per stop.
- **Marks deliveries** with packets handed over, a shelf count and cash or UPI received. This works with no signal and sends itself later.
- **Tracks money and warehouse stock**, and warns when you have promised more than you hold.
- **Answers questions.** An assistant looks things up and prepares orders or reminders. Nothing changes until you tap Approve.

## Run it

Needs Node 24 or newer.

```bash
npm install
npm run demo        # invented shops, http://localhost:3100, PIN 1234
```

For real use:

```bash
npm run build
npm start           # http://localhost:3000, asks you to choose a PIN
```

The AI is optional. Copy `.env.example` to `.env.local` and add an `ANTHROPIC_API_KEY` to turn on the assistant and smarter note reading. Without it, notes go through a built-in reader and everything else works the same.

On a phone, location, the microphone and offline pages need an `https` address, so host it (a `Dockerfile` is included; set `APP_PIN` and mount a disk at `/data`) or use a private tunnel.

## How it works

```
app/            pages (server components) and API routes
components/     the interactive parts
lib/forecast.ts shelf-stock model        lib/routing.ts  route solver
lib/store.ts    every business rule      lib/actions.ts  typed list of allowed changes
lib/ai/         note reader and assistant
evals/          forecast simulation and note-reading test set
```

Next.js, TypeScript, SQLite (built into Node), Zod, Leaflet and the Claude API.

### Forecasting from very little data

Nobody scans sales at these shops. The only evidence is an occasional count and each delivery, so sales are inferred from the gap between counts.

- Each shop has a Poisson sales rate with a Gamma prior centred on the average shop. New shops start sensible and become individual as counts arrive.
- An empty shelf hides demand: the shop may have sold more if it had stock. Those gaps are treated as censored and filled in with expectation maximisation.
- The result is a probability of running out by each date, which sets the "call by" day.

**The first version was worse than ringing everyone on a schedule.** A simulation showed why: under-supplied shops looked slow, so they got small orders and stayed empty. It was also overconfident, with shelves empty on arrival 63% of the time for fast shops when the target was 20%. Handling censored demand and allowing the rate to drift fixed both.

Simulated results (`npm run eval:policy`), 40 shops over 135 days, on demand patterns not used while building the model:

| Policy | Shops take any order size: empty days | Calls per month | Shelf space limits orders: empty days | Calls per month |
|---|---|---|---|---|
| Every 14 days | 1.9% | 2.1 | 24.7% | 2.1 |
| Every 10 days | 0.4% | 3.0 | 14.8% | 3.0 |
| Every 7 days | 0.5% | 4.3 | 8.2% | 4.3 |
| **Forecast (default, 5% risk)** | 0.5% | 2.9 | **0.9%** | 3.9 |

If every shop accepted a full two-week order, a fixed 10-day schedule would do just as well. The forecast earns its place when order sizes differ, as they do in small shops. These are simulated shops, not measured results from the business.

### Route planning

Up to 11 stops are solved exactly with Held-Karp dynamic programming. Bigger rounds use nearest neighbour with 2-opt and or-opt; tests keep it within 5% of optimal on 10-stop rounds. Distances are straight lines times 1.35, not real roads or traffic.

### Keeping the AI in its place

- The assistant has three tools that read and three that *propose*. No tool writes to the database.
- Approval runs the same rules as the normal screens, checked again at that moment.
- Tool inputs are validated, replies that were cut short run nothing, and a failed answer leaves no half-saved state.
- Shop names and notes are treated as data, never as instructions.

Note reading is scored on 28 notes where every field must match (`npm run eval:notes`). The built-in reader gets 16 of 16 everyday notes and 7 of 12 hard ones (corrections, mixed Hindi, "two dozen"). The everyday notes were written alongside the reader, so expect less on real ones. Run it with `-- --ai` to score Claude; that result is not published here because it has not been run yet.

### Things that must not go wrong

- Money is stored as whole paise.
- Marking a delivery updates the shelf, warehouse and payment in one transaction.
- Every delivery and payment carries a request id, so a retry on bad signal counts once.
- One open order per shop is enforced by the database.

## Tests

```bash
npm test            # rules, forecasting, routing, AI safety
npm run build:e2e && npx playwright install chromium && npm run test:e2e
```

The AI tests use the real SDK against a simulated API. They prove the safety rules, not answer quality.

## Limits

- One business and one shared PIN. No separate staff accounts.
- Offline mode covers opened pages and marking deliveries. Logging calls needs a connection.
- Map tiles come from OpenStreetMap. Voice typing uses the browser's service, which for Chrome means Google.
