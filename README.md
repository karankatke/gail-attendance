# Attendance Register

A phone-first attendance register for laborers working across multiple sites, with two kinds of users:

- **Owner** (you) - sees everything: headcount, workers, sites, wages, reports and **Billing**. The bottom bar has
  tabs **Home, Reports, Billing, Meters, More**. Workers, sites, roles and access live inside
  **More → People / Sites / Admin** as collapsed sections, so the page stays short.
- **Supervisor** — marks attendance and enters **bata** (site cash) from their own phone. They never see
  rates, wages, or other supervisors' data (enforced in the database with Row Level Security).

No app to install — it's just a website; add it to the home screen if you like.

## Features
- **Billing (owner only)** — SOR catalogue extracted from the printed RA-01 LMC and PE bills (percentage stages, UOM, base rate and payable rate preserved). Bills cover 15-day measurement periods (1st–15th, 16th–end, IST), but a draft **stays open past its period end until the owner finishes and submits it** — date rollover never auto-closes a draft or creates the next RA. Each bill starts with no sites: the owner adds the sites for that RA. The site card then shows all app-recorded work for that site (flat/meter info, GI/MLC lengths, sign-offs) and the owner taps the work items or individual flats to select them for the AOP — nothing is auto-added. Ready bills stay editable (sites, work, claims) until finalised. Manual Quick Add remains available per site + SOR item + percentage(s). Pending stage claims let later stages (e.g. final 5% closure) be claimed without re-entering work. A single **Pending claims — contract end** register collects all unclaimed stages, held-back retention (last %) and deferred items (e.g. PE survey `1.1`, which is claimable only at contract end) for each contract so nothing is forgotten. PE RA-01 baseline follows the printed v3 workbook (GI sleeve `3.2.2` excluded because it is covered in LMC as TF guard; survey `1.1` deferred). RA-01 stays viewable/downloadable as the baseline (v3 PE printed copy), and every bill has an accordion **Site-wise claims** card after the Abstract showing per-site item totals and per-flat GI/MLC/meter details. Required documents (meter job card + GAIL form per flat, PE pipeline drawing, GI commissioning drawing, HDD graph + depth charts, editable per item) block finalising until attached. Finalising generates the Excel workbook, combined annexure PDF and documents ZIP. The Excel workbook is built on the contract's printed template so the top logos, layout, print areas and measurement-sheet format stay the same, with RA number, measurement period, submission date, claim rows and totals updated dynamically; it also includes a `Sahaj_Tracker` sheet for flats in that bill. Every bill has a **Sahaj Upload ZIP** button that bundles `Meter_Photos/` and `Scan_Forms/` (GAIL form/JMR scans) for the flats claimed in that RA bill, named by BP number + flat + consumer, with each file kept under 1.5 MB and an `INDEX.csv` listing missing files. The owner-only **Sahaj tracker** page imports the Sahaj BP assignment Excel, marks matching BP numbers assigned, shows RA-01 pending BP numbers and tracks each flat through meter details, meter photo, GI ready, RFC mail, RFC approval and JMR upload. Original printed bills are never modified.
- Supervisors mark **Full / Half / Absent** for any worker at any site (including themselves).
- One entry per worker per day: once marked, a worker leaves the "to mark" list and can't be
  re-tagged at another site. The day's entries show **who marked them**; only that person can undo
  their own entry. Supervisors never mark each other.
- Supervisors can **add a worker** (name + role only) when someone new shows up on site; the owner is
  prompted to set that worker's rate, and the worker shows **who added them**.
- Day-rate **and** month-rate workers. Each worker uses their **role's base rate** (Plumber ₹1,000/day,
  Mason ₹1,200/day, etc.) unless a custom rate is set for that person; changing a role rate updates
  everyone without a custom rate. Reports and Today all use the same effective rate.
- **Bata**: owner gives cash to a supervisor from Home; the supervisor records the breakdown (lunch,
  travel/tempo, material, other), and Reports shows bata given per supervisor with their spending
  breakdown.
- **Reports**: live current week, a week list with tap-to-view summaries, and a monthly view that
  includes monthly-salaried workers. A **Today's summary** popup shows today's total wages, the
  headcount by site, and a per-worker breakdown. **Workers** is a collapsible searchable list; tap one
  to open a bottom sheet with a **week strip and month calendar** of attendance, wages for the selected
  range, and the last six months at a glance. **Trends** is a collapsed section showing a single bar per
  week for total money spent (wages + bata); tap a bar for that week's wages, bata and total. **Bata
  given** shows the cash given to each supervisor for the selected week or month, with their spending
  breakdown. Payments, cost by site and past weeks are collapsible sections, and a **legend** explains
  every number. Advances / deductions / bonuses are editable from a list.
- Owner home shows the **on-site count**, **cash out today** (workers + bata given), the **bata
  unaccounted** (given today but not yet recorded as spent), and a card for every active supervisor
  with **bata given today**, **spent today** and the lunch/travel/material/other split. Each
  supervisor card has **Give bata**, so cash can be recorded from Home without opening Reports.
  Below that, only the sites marked for the day are listed, with each worker and who marked them.
- **Meter details**: supervisors record each flat through a **step-by-step wizard** — Meter,
  Make &amp; side, Piping, Meter photo, Stove photo, GAIL form, Review, **Lock**. Each step is one screen with
  large controls, and the record is **saved as a draft as steps advance**, so partial information is
  never lost; reopening resumes at the first incomplete step. The final **Lock** step fixes the
  finished record: it can be viewed but not edited until someone unlocks it. Locking, unlocking and
  every edit are kept in a visible history with the person, time and the exact fields changed, so
  the original recorder and the editor are both clear. Meter number is free text, exactly as
  printed. Flats a supervisor adds by hand can be **edited or deleted**, as long as no meter record
  exists. The owner meter list marks partial records **Incomplete** and lists the **pending fields**,
  and the owner can **edit or complete any meter record**. The owner's site view groups flats by
  **tower**: only the tower headers show at first, and tapping a tower opens just that tower's
  flats. Each flat card shows the flat, consumer, BP and **meter number** on the left, and **what is
  still missing** on the right; the percentage badge is gone and the colour bar stays. Tapping the
  card opens the full record with the meter photo in a **full-screen, pinch/zoom viewer**, all
  readings, who recorded/edited it, the pending list and the PDF actions. The legacy-sheet site
  (**Arvind Sporcia**) keeps its original always-expanded layout and percentage so the imported
  sheet stays separate. Every record shows **Recorded by** and, after a change, **Last
  edited by** with the date and time. The filled GAIL paper form is captured with a full-screen
  **document scanner** that always shows a **four-corner check** with full-page guidance, large
  adjustable corners, magnifier and nudge controls before straightening; detection pre-fills the
  corners, and the page can be adjusted or retaken.
  - **Pipe drawing &amp; job card** — the meter is drawn with two small top ports at its edges
    (**GI** on the left, **MLC** on the right). The drawing stays **frozen at the top** of the
    screen (with the GI/MLC totals and tabs) while the fittings, direction pad and Flow list scroll
    underneath, so adding a turn never moves the picture. Tap the six
    isometric directions (**UP/DH**, **LEFT/R**, **IN/OUT**) for every GI turn and enter that turn's
    length. **GI is measured turn by turn.** The MLC is a flexible pipe: tap its directions only,
    each tap moves the red line one constant step, and enter the **single final MLC length** at the
    end. Both runs are drawn on the **same isometric graph**; the MLC is labelled schematic. The
    drawing is schematic, not a scale drawing: very short GI turns get a minimum visual length,
    long runs are compressed, and the meter is placed on whichever side keeps the pipe clear, so the
    turns, lengths, fittings and meter never overlap. A regulator placed at the start sits on a
    short lead from the port and the measured run begins at the regulator, not the bare port. The
    measurement is written on every turn; the light isometric grid is only a visual guide. A
    tappable fittings row adds a **regulator, service regulator (SR), isolation valve, appliance
    valve, union, wall or stove** at the end, and every joint in the **Flow** list has an **Add
    fitting** button so a missed fitting can be inserted between any two turns. The drawing is
    stored as structured data, reopens for edits, auto-scales to fit the job card, draws its **own
    isometric grid** (not the sheet's grid), and its GI/MLC totals sync into the meter record. Each
    flat can then produce a printable **job card PDF** (the GAIL form background with the drawing,
    totals and bill of material filled) and the original **Excel job card** with its grid, logos and
    layout preserved.
  - **For GAIL upload** — two separate per-flat PDFs, available as soon as the photo exists. The
    **meter photo PDF** is the **photo alone, full page, under 1 MB** (no headings or details). The
    **GAIL form PDF** is the scanned form. GI, MLC and **total piping = GI + MLC** stay visible in the
    app on the flat row and the flat viewer.
  - **Internal record** — an owner-only **site status PDF** with every flat on its own page,
    including flats with no record. It lists what is missing, prints the status date, and is
    available at any completeness. **Tower PDFs** appear only when a tower has more than 10 flats.
  - **Legacy sheet status** — where an older colour-coded status sheet was imported (for example
    Arvind Sporcia), the owner site page keeps the sheet's own flags: anomaly, pending, missing,
    not allotted, review and no-flags counts, the most common gaps, and each flat's full sheet
    checklist inside its popup. This is separate from the app's own completion percentage.
  - Every download action has a **download icon**, and the meter photo has a **Share** action for
    WhatsApp and other apps. The back button closes the open form or site one step at a time instead
    of leaving the app. Deleting a record asks for confirmation and lists what will be removed.
  Photos are downscaled on the phone before upload.
- Live sync across all phones via Supabase Realtime.

Stack: React + Vite + TypeScript + Tailwind, Supabase (Postgres + Auth + RLS + Realtime + Edge Functions),
deployed to GitHub Pages.

---

## How access works
1. The **owner** account is created up front (see setup below).
2. Each **supervisor** has an unclaimed profile. On the login screen they tap their name → **Request access**.
3. The owner opens **More → Supervisors & access** and taps **Approve**.
4. The supervisor returns to the login screen, taps their name → **Create my login** and chooses a PIN.

PINs are short (people type 4 digits). Supabase requires passwords of at least 6 characters, so short PINs
are left-padded with zeros (`2711` → `002711`); this is handled by the app and the `enroll` Edge Function.

---

## One-time setup

### 1. Create the Supabase project
Create a free project at <https://supabase.com> and wait for provisioning.

### 2. Create the schema
Apply the schema SQL in the Supabase **SQL Editor** (tables, RLS policies, and the report/helper
functions). The schema includes: `locations`, `roles`, `workers`, `attendance`, `advances`,
`pay_overrides`, `profiles`, `bata_grants`, `bata_expenses`, the RLS policies and the report/helper
functions. (`supabase/schema.sql` is the original v1 reference; the v2 objects were applied as
migrations.)

### 3. Create the owner login
Create the owner auth user (via the dashboard or SQL). Note the account's `user_id`, then add a row in
`profiles`:
```sql
insert into public.profiles (user_id, display_name, role, login_email, status, approved_at)
values ('<owner-user-id>', 'Owner', 'owner', 'family@gail-attendance.app', 'active', now());
```

### 4. Create unclaimed supervisor profiles
```sql
insert into public.profiles (display_name, role, login_email, worker_id, status)
values
  ('Avijit', 'supervisor', 'avijit@gail-attendance.app',
   (select id from workers where name = 'Avijit'), 'unclaimed'),
  ('Hanumantha', 'supervisor', 'hanumantha@gail-attendance.app',
   (select id from workers where name = 'Hanumantha'), 'unclaimed');
```

### 5. Deploy the `enroll` Edge Function
The function lives in `supabase/functions/enroll/index.ts`. It creates the supervisor's auth user on
first login. Deploy it with `verify_jwt = false` (it is called before the user has a session). The
Supabase runtime provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` automatically.

### 6. Configure the app environment
Copy `.env.example` to `.env.local` and fill in:
```
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
```

### 7. Run it locally
```bash
npm install
npm run dev
```

---

## Deploying (GitHub Pages)
Pushing to `main` triggers `.github/workflows/deploy.yml`, which builds with `VITE_BASE` set to the repo
name and publishes to GitHub Pages. Set the repository variables `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` (Settings → Secrets and variables → Actions → Variables).

---

## How pay is calculated

| Setting | Rule |
|---|---|
| Worker rate basis = **Per day** | Full = day rate; Half = 50%; Absent = 0 |
| Worker rate basis = **Per month** | Paid via the monthly report (daily entries don't accrue day pay) |
| Per-worker override | Used instead of the role rate when set |

Advances, deductions and bonuses are entered per worker and applied in the report. Bata is tracked
separately and shown as a "misc" line.

## Data model
Table | Purpose
---|---
`locations` | Sites
`roles` | Work types with day and month base rates
`workers` | People, their role, rate basis and overrides
`attendance` | One row per worker per day (status, hours, marked_by)
`advances` | Advances / deductions / bonuses
`pay_overrides` | Per-worker-per-day pay overrides
`profiles` | Owner and supervisor accounts
`bata_grants` | Cash given to a supervisor
`bata_expenses` | What a supervisor spent
`site_flats` | Master flat list per site (BP number, consumer, tower/floor)
`meter_records` | One meter record per flat (text meter number, readings, make, photos, form scan, status, recorded-by and last-edited-by)

Report functions: `report_range(from,to,include_monthly)`, `report_by_location(from,to)`,
`report_bata(from,to)`, `worker_monthly_accrual(worker,from,to)`. Access helpers: `login_directory()`,
`request_access`, `approve_access`, `reject_access`, `public_workers()`, `is_owner()`,
`current_profile_id()`.

### Wage calculations
`supabase/report_functions.sql` is the source of truth.

- **Rate**: a worker uses their own rate when set, otherwise their role's base rate.
- **Day**: present = rate, half day = 50%, absent = 0. A `pay_overrides` row for that worker/date
  replaces the calculated day amount.
- **Month**: the salary is spread across the days of the month, capped at today (IST), and only for
  months where the worker has attendance. A single day is therefore `month_rate / days_in_month`, not
  the whole salary. The `include_monthly` flag is kept for compatibility but is ignored.
- **Gross** = day pay + monthly accrual. **Net** = gross − advances − deductions + bonuses.
- **Bata** is separate from wages; the budget uses **spent**, not granted.

### Meter photos
Private Supabase Storage bucket `meter-photos`, paths `{location}/{flat}/meter.jpg`, `.../valve.jpg`
(the stove photo) and `.../form.jpg`. Images are resized on the device (max 1600px, JPEG) before upload;
the form scan goes through the scanner cleanup first. The app reads them back through short-lived signed
URLs. The scanner is `scanic` (MIT, ~43 KB gzipped) and is lazy-loaded only when a supervisor opens it.

Supervisors can edit or delete only **manual** flats (never imported rows), and only while the flat has
no meter record. The policy is applied; `supabase/manual_flat_policies.sql` documents it.

## Security notes
- Row Level Security is on for every table. Supervisors can read locations and attendance and write
  attendance, and can only see their own profile, bata grants and bata expenses. Workers, roles, wages
  and advances are owner-only.
- The `enroll` Edge Function only claims a profile that is already **approved** and not yet linked.
- The anon key in the frontend is public by design; the PIN login is what protects the data.
- Recommendation: enable **Leaked password protection** in the Supabase Auth settings.

## Project scripts
```bash
npm run dev        # local dev server
npm run build      # type-check + production build to dist/
npm run preview    # preview the production build
npm run typecheck  # TypeScript only
```
