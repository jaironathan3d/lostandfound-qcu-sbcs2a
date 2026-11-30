# Deploy the Lost & Found app to Railway

This deploys **two Railway services** from this one repository:

| Service | Image | Public port | Purpose |
|---|---|---|---|
| `backend` | `deploy/backend.Dockerfile` | `4000` | Express API + Prisma migrations |
| `frontend` | `deploy/frontend.Dockerfile` | `8080` | nginx serving the Vite build |

The database lives on **Neon** (free plan, permanent) so it survives when the Railway trial ends. Uploaded item media and claim documents live on a **Railway volume mounted at `/data`**.

Files used by this setup:

- `deploy/backend.Dockerfile`
- `deploy/frontend.Dockerfile`
- `deploy/nginx.conf`
- `.dockerignore`
- `deploy/railway.env.example` (reference only, never commit real secrets)

> Railway's Trial gives $5 of usage for 30 days, no card required. The Trial volume limit is 0.5 GB and the Free plan after the Trial sleeps idle services.

---

## 0. Prerequisites

1. The repository is pushed to GitHub (`main` branch) with these deployment files.
2. A Railway account: <https://railway.com> (sign in with GitHub).
3. A Neon account: <https://neon.com> (free plan, no card).
4. Your GitHub repo visible to the Railway GitHub app (grant access if prompted).

If you just created the files locally:

```powershell
git add .dockerignore deploy
git commit -m "Add Railway deployment files"
git push origin main
```

---

## 1. Create the free PostgreSQL database on Neon

1. Sign in to Neon and click **New Project**.
2. Name: `lostfound-qcu`. Region: **AWS ap-southeast-1 (Singapore)** (closest to the Philippines).
3. Open the project, click **Connect**, and copy the **direct** connection string.
   - Turn **Connection pooling off** if the dashboard shows the toggle.
   - It looks like:
     `postgresql://USER:PASSWORD@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`
4. Save the password. You will paste the whole string into Railway as `DATABASE_URL`.

Notes:

- Do not use the `-pooler` host for this app; migrations work best on the direct connection.
- Neon free: 1 GB storage, 100 compute-hours/month, scales to zero after 5 minutes idle (first request after idle is slightly slower).
- Make up your own password if Neon generated one you cannot copy.

---

## 2. Create the Railway project and backend service

1. In Railway, click **New Project → Deploy from GitHub repo** and pick this repository.
2. Rename the created service to `backend`.
3. Open **Settings → Source**:
   - Root Directory: **leave empty** (repository root).
   - Branch: `main`.
4. Open **Variables → Raw Editor** and paste (replace the placeholders):

```env
NODE_ENV=production
PORT=4000
DATABASE_URL=postgresql://USER:PASSWORD@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
JWT_SECRET=REPLACE_WITH_64_RANDOM_HEX_CHARACTERS
FRONTEND_URL=http://localhost:5173
ITEM_MEDIA_DIRECTORY=/data/item-media
CLAIM_DOCUMENT_DIRECTORY=/data/claim-documents
RAILWAY_DOCKERFILE_PATH=deploy/backend.Dockerfile
```

Generate the JWT secret in PowerShell:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

5. Confirm the builder uses the Dockerfile:
   - **Settings → Build** → Builder: **Dockerfile**
   - Dockerfile Path: `deploy/backend.Dockerfile`
   - If the build log says `Railpack` instead of `Using detected Dockerfile!`, set these two fields manually.

6. Attach the volume:
   - Right-click the `backend` service (or open its menu) → **Attach Volume**.
   - Mount path: `/data`
   - Size: the trial default (0.5 GB).

7. Expose it:
   - **Settings → Networking → Public Networking → Generate Domain**.
   - Target port: `4000`.
   - Copy the generated URL, e.g. `https://backend-production-abcd.up.railway.app`.

8. Optional but recommended:
   - **Settings → Deploy → Healthcheck Path**: `/api/health`
   - Healthcheck Timeout: `300` seconds (first boot runs migrations).

9. Click **Deploy** (or **Redeploy**). Watch the logs for:

```text
Loaded Prisma config from prisma.config.ts.
... migrations applied ...
Backend server listening on http://localhost:4000
```

10. Test the API:

```text
https://YOUR-BACKEND.up.railway.app/api/health
```

Expected: `{"status":"ok"}`

If the deploy fails before you set variables, that is normal for the first attempt. Set the variables, attach the volume, then redeploy.

---

## 3. Create the frontend service

1. In the same Railway project, click **New → GitHub Repo** and choose the same repository again.
2. Rename the service to `frontend`.
3. **Settings → Source**: Root Directory empty, Branch `main`.
4. **Variables → Raw Editor**:

```env
VITE_BACKEND_URL=https://YOUR-BACKEND.up.railway.app/api
RAILWAY_DOCKERFILE_PATH=deploy/frontend.Dockerfile
```

The value **must** end in `/api`. Vite bakes it into the bundle at build time.

5. **Settings → Build** → Builder: **Dockerfile**, Dockerfile Path: `deploy/frontend.Dockerfile`.
6. **Settings → Networking → Public Networking → Generate Domain**. Target port: `8080`.
7. Deploy and open the generated frontend URL.

Changing `VITE_BACKEND_URL` later requires a **redeploy** (the value is compiled into the image at build time).

---

## 4. Allow the frontend origin in the API (CORS)

The backend only accepts requests from `FRONTEND_URL`.

1. Copy the frontend Railway domain, e.g. `https://frontend-production-wxyz.up.railway.app`.
2. In the `backend` service, set:

```env
FRONTEND_URL=https://frontend-production-wxyz.up.railway.app
```

- No trailing slash.
- No `/api` suffix.
- If you later add a custom domain, update this value (or add the domain to the allow-list in `backend/src/app.ts`).

3. Redeploy the backend.

---

## 5. Create the first administrator

Registration always creates a `STUDENT` account. Elevated roles must be assigned directly in the database for the first admin.

1. Open the frontend and register an account at `/register`.
   - Student ID format: `##-####` (for example `25-0001`).
   - Use a real email you can log in with later.
2. In the Neon dashboard, open **SQL Editor** and run (replace the email):

```sql
UPDATE "User"
SET "role" = 'SUPER_ADMIN'::"UserRole",
    "updatedAt" = NOW()
WHERE "email" = 'admin@example.com';

SELECT "email", "role" FROM "User" WHERE "email" = 'admin@example.com';
```

3. Sign out and sign in again on the frontend so the new role is loaded.
4. Open `/admin-dashboard/categories` and add the categories you want, for example:
   `tumblers`, `cellphones`, `IDs`, `wallets`, `bags`, `keys`, `others`.

Do **not** run `npm run prisma:seed` against this database. The seed creates fictional test accounts and is blocked in production anyway.

---

## 6. Smoke test before inviting users

- [ ] `GET /api/health` returns `{"status":"ok"}`.
- [ ] The frontend loads over HTTPS with no browser console CORS errors.
- [ ] Register a student, log in, and report a found item with an image.
- [ ] Log in as the admin, approve the report at `/admin-dashboard/reports`.
- [ ] The item image renders from `https://YOUR-BACKEND.up.railway.app/api/items/...`.
- [ ] Open `/admin-dashboard` directly (deep link) — nginx should serve the SPA, not a 404.
- [ ] Redeploy the backend, then reload the item image: it should still load (proves the `/data` volume works).
- [ ] Submit a claim and verify the admin can open its proof document.

---

## 7. Resource limits and cost control

Default Trial credit: **$5 for 30 days**. To make it last:

1. Backend service → **Settings → Resources**: ~`0.5 vCPU` / `512 MB`.
2. Frontend service → **Settings → Resources**: ~`0.25 vCPU` / `256 MB`.
3. Do not add replicas (volumes cannot be shared by replicas anyway).
4. The 0.5 GB volume fits roughly 30–50 uploads at the current 10 MB image / 25 MB video limits.
   - Lower `ITEM_IMAGE_MAX_BYTES` / `VITE_ITEM_IMAGE_MAX_BYTES` if testers upload large photos.

When the Trial ends:

- Deployments stop. The Neon database keeps its data.
- You can downgrade the Railway project to the **Free plan** ($1/month of usage, services sleep when idle, 0.5 GB volume, 1 project).
- Or delete the Railway project; delete Neon only after exporting anything you need.

---

## 8. Backups and teardown

The database and the volume must be backed up together.

Database (run where `pg_dump` is installed):

```powershell
$env:DATABASE_URL = 'postgresql://USER:PASSWORD@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require'
pg_dump $env:DATABASE_URL --format=custom --file="lostfound-$(Get-Date -Format yyyyMMdd-HHmmss).dump"
```

Volume:

- Railway dashboard → `backend` service → volume → download/browse files, or use the Railway CLI (`railway login`, `railway link`, `railway volume browse`).
- Copy the whole `/data` tree (`item-media/` and `claim-documents/`).

Teardown checklist:

1. Export the Neon database and copy the volume.
2. Delete the Railway project (stops all usage).
3. Delete the Neon project only after the backup is verified.
4. Remove or rotate test accounts; never load real student data into a trial environment.

---

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| Build log says `Railpack` and fails | Settings → Build → Builder = **Dockerfile**, path `deploy/backend.Dockerfile` (or `deploy/frontend.Dockerfile`). |
| `Railway: Dockerfile not found` | Keep Root Directory empty; the paths are relative to the repo root. |
| `P1001: Can't reach database server` | `DATABASE_URL` is wrong, uses the `-pooler` host, or is missing `?sslmode=require`. |
| `P3005: database schema is not empty` | The database already has tables from another tool. Use a fresh Neon branch/database; never run `migrate reset` on data you need. |
| Frontend calls `localhost:4000` | `VITE_BACKEND_URL` was missing at build time. Set it, then **redeploy** the frontend. |
| CORS error in the browser | Backend `FRONTEND_URL` must exactly match the frontend origin (https, no trailing slash); redeploy backend. |
| Image uploads return 413 | Increase the matching `ITEM_*_MAX_BYTES` / `VITE_ITEM_*_MAX_BYTES` values and redeploy both services. |
| `EACCES` when writing to `/data` | Set `RAILWAY_RUN_UID=0` on the backend service (the image runs as root by default, so this is only needed after customizing the Dockerfile). |
| Uploads disappear after redeploy | The volume is not mounted at `/data`, or the `ITEM_MEDIA_DIRECTORY` / `CLAIM_DOCUMENT_DIRECTORY` paths do not point inside it. |
| Healthcheck times out on first deploy | Raise the healthcheck timeout to `300`; migrations run before the server starts. |
| Login works but admin pages 403 | Promote the account with the SQL in step 5, then sign out/in. |
