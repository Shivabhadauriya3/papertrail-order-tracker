# PaperTrail order tracker

A small operations dashboard for tracking document orders, surfacing service-target risk, recording stage changes, and showing customers a safe status update.

## Run locally

Requires Node.js 20 or newer.

```sh
npm install
npm run dev
npm test
```

Open the Vite URL shown by `npm run dev` (normally `http://localhost:5173`). The API runs on port 3001. To run the built app with the API from one process, use `npm run build` and then `npm start`.

The sample orders are loaded from `data/orders.json` into `data/orders.db` on first start. The database is intentionally ignored by Git. To reset the demo after stopping the server, remove only `data/orders.db` and restart.

## Deploy on Render

1. In the Render dashboard, create a **Web Service** from `Shivabhadauriya3/papertrail-order-tracker`, using the `main` branch and Node runtime.
2. Set the build command to `npm ci --include=dev && npm run build` and the start command to `npm start`.
3. Attach a persistent disk mounted at `/var/data`, then set `DATABASE_PATH` to `/var/data/orders.db`. `AS_OF_DATE` is optional; it defaults to `2027-01-11`.
4. Deploy. Render supplies `PORT`; the app serves the built frontend and API from the same service.

Render's filesystem is otherwise ephemeral, and persistent disks require a paid web service. Without a disk, SQLite data can disappear on a restart or redeploy. Keep this as a single service instance; use PostgreSQL instead if you need multiple instances or a free-tier persistent database.

## Product and data decisions

- The comparison date defaults to **Monday, 11 January 2027** in `server/config.ts`. Set `AS_OF_DATE` to a valid `YYYY-MM-DD` value to change it for all risk calculations.
- The first working day after receipt is Day 1. Weekends are skipped; public holidays are not modeled because no holiday calendar was supplied.
- An order is late after its target date if it is not delivered. It is at risk when due today or within the next two working days.
- Putting an order on hold requires an operator name and reason; resuming restores the exact stage it left. A hold does not pause the target-date clock, since that rule was not specified.
- Existing held sample orders are kept as provided, including the missing hold reason on PT-1009. New holds require a reason.
- Email matching trims whitespace and ignores case. The customer page requires both reference and email and never returns internal hold reasons.
- The two matching Priya Nair orders remain separate because their references differ.
- Imported sample orders start with an empty audit history. Changes made in the app record the operator name, timestamp, stages, and reason/note.

## Part 2: recommended queue

The queue excludes delivered orders. It ranks late orders first (earliest target date first), then held orders that need unblocking, then orders due within two working days, and finally other open orders. Within each group it sorts by target date, customer-needed-by date, received date, and reference for a stable result. Each row shows why it was ranked there.

This is a decision aid, not an automatic assignment. It can rank badly if the team’s available work, effort estimates, external-agency status, or the reason a case is blocked is missing. For example, an overdue order blocked for weeks may appear ahead of an order that can be completed quickly today. Before adding more automation, I would ask what work is actually available, whether holds should pause the SLA clock, and how customer-needed-by dates should compare with service targets.

## Tests

`npm test` runs focused domain and API tests for working-day calculations, risk boundaries, invalid stage transitions, hold/resume behavior, audit history, and customer-data privacy. `npm run build` type-checks both the browser app and server before producing the production bundle.

## Submission notes to personalize

- **New tool reflection (review for accuracy):** Vitest was new to me. I learned it by applying it to the order rules and API tests in this project rather than following a toy example. The part that took the most effort to understand was exercising Express routes without launching a separate server or letting test orders leak between cases. I learned to create the Express app separately from its `listen` call, use Supertest to issue requests against the app, and give each test a fresh in-memory SQLite database. That made the hold/resume workflow repeatable and helped me test behavior at both the domain and API layers. Keep this wording only if it matches what you learned while reviewing and running the project.
- **AI use:** AI assistance was used to scaffold and implement the application, tests, and this README. Review the code, run the checks, and be ready to explain the workflow rules. During implementation, the resume endpoint’s SQL parameter list needed correction; the hold/resume test covers the fixed behavior. Edit this note to reflect the tools and checks you personally used.
- **Video:** Record a 3–5 minute walkthrough showing the order list and filters, one valid stage change, hold/resume and its history, the customer lookup, and the priority queue. Explain one part of the code you are proud of. The recording should reflect your own understanding.
