# karan_marketbreath — public website (Option B)

A shareable Nifty 500 momentum website: stocks and indices outperforming over
**1 week, 1 month, 3 months and 6 months**, ranked Pradeep Bonde (Stockbee)
style by relative strength. Data updates **automatically every weekday evening**
after market close. Nobody has to press anything each day.

> **Not investment advice.** This is a screening and study tool. Past
> performance does not guarantee future results.

---

## 1. How it works (the simple picture)

Think of it as three helpers passing a baton:

1. **GitHub** stores the website files (like a Google Drive folder for code).
   A "repository" (repo) is just that folder. Keep it **private** — only you can see it.
2. **GitHub Actions** is a free robot inside GitHub. Every weekday at
   **7:30 pm IST** it wakes up, downloads the day's official NSE end-of-day
   files, recalculates every ranking, and saves the new data back into the repo.
3. **Vercel** is the free hosting service that shows the website to the world.
   Whenever GitHub saves new data, Vercel automatically republishes the site
   within a minute or two. You get a free link like
   `karan-marketbreath.vercel.app` that you can share with anyone.

No database account, no server to maintain, no passwords/secrets in the code.

### Why this design (and not a database + backend)

- **Simplest reliable option:** the site is static files (HTML/CSS/JS) plus one
  `snapshot.json` data file. Static sites are fast and almost never break.
- **History lives in the repo** as one small file per trading day
  (`data/sessions/YYYY-MM-DD.json`), keeping the last ~269 sessions — enough
  for 6-month returns and 52-week highs. Each day adds one file and deletes
  the oldest, so the repo stays small.
- **Failure-safe:** if NSE is down or a file is missing, the robot stops
  *before* writing anything, so yesterday's good data stays live.
- **Free at this scale:** one short robot run per weekday fits comfortably in
  GitHub's free private-repo allowance, and Vercel's free (Hobby) plan covers
  a personal static site. See "Costs" below.

### What gets calculated

- Returns over 5 / 21 / 63 / 126 **trading sessions** (1W / 1M / 3M / 6M):
  `(latest close ÷ close that many sessions ago − 1) × 100`. Missing exact-day
  price → shown as "—", never estimated.
- **Excess** = stock return − Nifty 500 return (positive = beat the index).
- **RS 1–99** = percentile rank of the return among all Nifty 500 stocks.
- **Score** = average RS across the four periods + 3 points per period the
  stock beat the index (max 111). The Leaders tab ranks by Score.
- Signals: x/4 periods beating the index, above/below 50-day average,
  distance from 52-week high, ADR (average daily range %), average daily
  turnover ₹cr/day (liquidity), ⚡ Burst (up ≥4% in a day on higher volume).

Data source: official NSE archives — Nifty 500 constituent list, equity
bhavcopy (`sec_bhavdata_full`), and index closes (`ind_close_all`).
Prices are **unadjusted** (splits/bonuses can distort returns for a while;
dividends are not included).

---

## 2. Setup, step by step (complete beginner version)

You need about 20–30 minutes once. After that it runs itself.

### Step 1 — Create a GitHub account (skip if you have one)
1. Go to **github.com** → **Sign up**.
2. Use your email, choose a username and password, verify the email code.

### Step 2 — Create a private repository
1. On GitHub, click the **+** (top right) → **New repository**.
2. Repository name: `karan_marketbreath`
3. Choose **Private**.
4. Do **not** tick "Add a README" (this project already has one).
5. Click **Create repository**.

### Step 3 — Upload these files
1. Unzip `karan_marketbreath_public.zip` on your computer/phone.
2. In your new empty repo, click **uploading an existing file**
   (or **Add file → Upload files**).
3. Drag in **everything inside** the unzipped folder — including the hidden
   `.github` folder (it contains the daily robot). If you cannot see
   `.github`, enable "show hidden files" in your file manager, or upload the
   folder contents with GitHub Desktop (free app) instead.
4. Click **Commit changes**. ("Commit" just means "save".)

> ⚠️ The `.github/workflows/update-data.yml` file is the most important file
> for daily updates. If it is missing from the repo, nothing will auto-update.

### Step 4 — Create a Vercel account
1. Go to **vercel.com** → **Sign Up** → **Continue with GitHub**.
2. Approve the connection. This lets Vercel see your repo and republish
   whenever it changes. No card is needed for the free Hobby plan.

### Step 5 — Deploy the website
1. In Vercel, click **Add New… → Project**.
2. Find `karan_marketbreath` in the list → **Import**.
3. Leave every setting as it is (this project includes `vercel.json`, so
   Vercel already knows what to do). Click **Deploy**.
4. After about a minute you get your free link, something like
   `karan-marketbreath.vercel.app`. Open it — you should see the site saying
   **"Waiting for the first data update"**. That is correct for now.

### Step 6 — Run the first data update (one time only)
1. Go back to GitHub → your repo → **Actions** tab.
2. If GitHub asks, click **I understand my workflows, enable them**.
3. Click **Update market data** (left side) → **Run workflow** → **Run workflow**.
4. This first run downloads about a year of history, so it can take several
   minutes. A green tick means success.
5. Wait 1–2 minutes, then refresh your Vercel link. The dashboard should now
   show real rankings with a "Data as of" date.

### Step 7 — Check it worked
- The badge at the top shows the last trading day's date.
- Leaders / 1W / 1M / 3M / 6M tabs switch the rankings.
- Search, sector filter and CSV export work.
- In GitHub → **Actions**, the run is green; in the repo you can see a new
  commit "Update market data …".

### Step 8 — Share it
Send your Vercel link to anyone. Visitors only see the dashboard — your repo
stays private, and each visitor's watchlist stars are stored in their own
browser only.

### From now on (automatic)
Every **Monday–Friday at 7:30 pm IST** the robot fetches the day's NSE data,
recalculates, saves, and Vercel republishes. Weekends and market holidays
simply keep the last trading day. GitHub schedules can occasionally start a
few minutes late when GitHub is busy — that is normal.

### Step 9 (optional, later) — Your own domain
1. Buy a domain (e.g. `karanmarketbreath.in`) from any registrar — this is
   the only part that costs money (roughly a few hundred rupees a year).
2. In Vercel → your project → **Settings → Domains** → add the domain.
3. Vercel shows you 1–2 DNS records to paste at your registrar. Follow its
   on-screen instructions; HTTPS (the padlock) is set up automatically.

---

## 3. Costs

- **GitHub:** free. Private repos include a monthly allowance of Actions
  minutes; one short weekday run uses a tiny fraction of it.
- **Vercel Hobby:** free for personal, non-commercial sites.
- **Domain (optional):** only if you want your own name instead of the free
  `*.vercel.app` link.
- If the site ever becomes commercial (ads, subscriptions, paid tips), both
  Vercel's plan rules and market-data licensing change — see below.

## 4. ⚠️ Market-data licensing — read before going big

Downloading NSE data for personal study is one thing; **publishing it on a
public website is redistribution**. NSE's data policy restricts redistribution
of market data except under an agreement, with commercial licensing handled by
NSE Data & Analytics. Practical guidance:

- Sharing the link with a few friends for study, with source credit and the
  not-investment-advice disclaimer (already on the page), is the low-risk end.
- Before promoting it publicly, adding ads, or charging money, get permission
  or switch to a licensed data provider. Do not sell "tips" from it.

## 5. Troubleshooting

| Problem | Likely cause & fix |
|---|---|
| Site says "Waiting for the first data update" | Step 6 not done yet, or the first run failed. Check GitHub → Actions for a red run and read its log. |
| No Actions tab / no workflow listed | The `.github` folder was not uploaded. Re-upload it (Step 3 warning). |
| Workflow run is red | Open the run log. Common causes: NSE site temporarily down (just re-run later), or NSE changed a file format (the code then needs a small update). Your live site keeps yesterday's data meanwhile. |
| Data date is old | Check the last Actions run. On holidays/weekends the date correctly stays at the last trading day. Also confirm the workflow is still enabled (GitHub can disable schedules in inactive repos — any commit re-enables). |
| Vercel did not update after a green run | Wait 2 minutes and hard-refresh. In Vercel → Deployments, check a new deployment appeared; if the GitHub connection broke, reconnect it in Vercel → Settings → Git. |
| A stock shows "—" for 3M/6M | Its price on that exact boundary day is missing (new listing / index entrant / suspension). This is intentional — no estimated numbers. |
| Returns look wrong after a split/bonus | Prices are unadjusted. The distortion fades once the boundary date passes the corporate action. |

## 6. For developers

```bash
npm test          # formula + NSE parsing tests (fixture data only)
npm run serve     # local preview at http://localhost:4173
npm run update    # fetch NSE data, rebuild public/data/snapshot.json
```

Layout:

```
public/                 the website (index.html, styles.css, app.js, data/snapshot.json)
scripts/update-data.mjs daily updater (backfill / incremental / repair / trim)
scripts/lib/            calculations, NSE fetching+parsing, CSV, index list
data/sessions/          one JSON per trading day (rolling ~269)
data/constituents.json  latest Nifty 500 list
.github/workflows/      weekday 14:00 UTC schedule + manual run
test/                   node:test suites with fixture data
```

Snapshot schema (`public/data/snapshot.json`): `{ schemaVersion, status,
siteName, asOf, generatedAt, source, benchmark, coverage, indices[], stocks[] }`.
Before the first update it is `{ status: "empty", ... }` and the page shows
the waiting message — fixture/test data is never shipped as market data.

No secrets or API keys are required anywhere.
