# 🚀 Deployment Guide: Student Attendance Management System

This guide provides step-by-step instructions to deploy the Student Attendance Management System to production cloud hosting platforms (such as Render/Railway for the Node.js backend, Vercel/Netlify for the React frontend, and MongoDB Atlas for the cloud database).

---

## 🏗️ Architecture Overview

The application is structured as a decoupled modern MERN stack application:

```
[ Browser / Client ]
        │
        ▼ (HTTPS)
[ Frontend (React 19 + Vite) ]  ─── Hosted on Vercel / Netlify
        │
        ▼ (REST API / JSON / JWT)
[ Backend (Express + Node.js) ]  ─── Hosted on Render / Railway
        │
        ▼ (Mongoose TLS Connection)
[ MongoDB Atlas ]               ─── Cloud Database Cluster
```

- **Frontend**: Vite + React 19 + React Router 7 SPA.
- **Backend**: Node.js + Express 5 with JWT Authentication and CORS.
- **Database**: MongoDB Atlas cloud cluster.

---

## 📋 Pre-Deployment Checklist

Before deploying, ensure you have:
1. Pushed your latest code to a Git repository (**GitHub** or **GitLab**).
2. Checked that `.env` files are **NOT** committed to Git (verified via `.gitignore`).
3. Registered accounts on:
   - [MongoDB Atlas](https://www.mongodb.com/atlas)
   - [Render](https://render.com) (or [Railway](https://railway.app))
   - [Vercel](https://vercel.com) (or [Netlify](https://netlify.com))

---

## 🗄️ Step 1: Prepare MongoDB Atlas

If you have not already configured MongoDB Atlas for cloud access:

1. **Log in to MongoDB Atlas** at [cloud.mongodb.com](https://cloud.mongodb.com).
2. **Network Access (IP Whitelist)**:
   - In the left sidebar, navigate to **Security** → **Network Access**.
   - Click **Add IP Address**.
   - Choose **Allow Access from Anywhere** (`0.0.0.0/0`).
   - *Why?* Cloud hosts like Render, Railway, and Vercel use dynamic outbound IP addresses that change over time.
   - Click **Confirm**.
3. **Database User Credentials**:
   - Navigate to **Security** → **Database Access**.
   - Verify or create a database user (e.g. `attendance_admin`) with **Read and Write to any database** permissions.
   - Note the password. If the password contains special characters (`@`, `:`, `#`, `%`, etc.), they must be URL-encoded (e.g. `@` becomes `%40`).
4. **Obtain Connection String**:
   - In **Deployments** → **Database**, click **Connect**.
   - Select **Drivers** (Node.js).
   - Copy the SRV connection URI:
     ```
     mongodb+srv://<username>:<password>@cluster0.abcde.mongodb.net/attendance_db?retryWrites=true&w=majority
     ```
   - Replace `<username>` and `<password>` with your database user credentials.

---

## ⚙️ Step 2: Deploy the Backend (Render Example)

Render provides free and affordable hosting for Node.js Web Services.

### 1. Create a New Web Service
1. Log in to [dashboard.render.com](https://dashboard.render.com).
2. Click **New +** → **Web Service**.
3. Connect your GitHub repository containing the project.

### 2. Configure Service Settings
- **Name**: `student-attendance-backend` (or your preferred name)
- **Region**: Select the region closest to your users or MongoDB cluster (e.g., Frankfurt, Oregon, Singapore).
- **Branch**: `main` (or your production branch)
- **Root Directory**: `backend` *(Critical: specifies the subfolder for the backend)*
- **Runtime**: `Node`
- **Build Command**: `npm install`
- **Start Command**: `npm start` *(or `node server.js`)*

### 3. Add Environment Variables
Under the **Environment Variables** section, add the following key-value pairs:

| Variable Name | Example Value / Description | Required |
| :--- | :--- | :--- |
| `PORT` | `5000` (Render will automatically assign an active port if omitted) | Optional |
| `MONGO_URI` | `mongodb+srv://user:pass@cluster0.example.mongodb.net/attendance_db?retryWrites=true&w=majority` | **Yes** |
| `JWT_SECRET` | A secure random string (e.g., generated with `openssl rand -hex 32`) | **Yes** |
| `CLIENT_URL` | `*` *(Initially; update to your frontend Vercel URL in Step 4)* | **Yes** |

### 4. Deploy and Test
1. Click **Create Web Service**.
2. Wait for the build and deployment logs to finish. You should see:
   ```
   MongoDB connected successfully
   Server is running on port 5000
   ```
3. Copy your live backend URL (e.g. `https://student-attendance-backend.onrender.com`).
4. Verify the backend health endpoint by opening the URL in your browser:
   - URL: `https://student-attendance-backend.onrender.com/`
   - Expected JSON response:
     ```json
     {
       "status": "ok",
       "message": "Student Attendance Management System API is running",
       "timestamp": "..."
     }
     ```

---

## 🌐 Step 3: Deploy the Frontend (Vercel Example)

Vercel is the recommended platform for Vite React Single Page Applications.

### 1. Import Project to Vercel
1. Log in to [vercel.com](https://vercel.com) and click **Add New...** → **Project**.
2. Connect and select your GitHub repository.

### 2. Configure Build and Output Settings
- **Framework Preset**: `Vite`
- **Root Directory**: Click **Edit** and select `frontend` *(Critical: specifies the frontend subfolder)*
- **Build Command**: `npm run build` (detected automatically)
- **Output Directory**: `dist` (detected automatically)
- **Install Command**: `npm install` (detected automatically)

### 3. Configure Environment Variables
Under **Environment Variables**, add:

| Variable Name | Value |
| :--- | :--- |
| `VITE_API_URL` | Your live backend URL without trailing slash (e.g. `https://student-attendance-backend.onrender.com`) |

### 4. Deploy
1. Click **Deploy**.
2. Vercel will install dependencies, compile the production bundle, and deploy to a global CDN.
3. Once completed, you will receive your live frontend URL (e.g. `https://student-attendance.vercel.app`).

*(Note: SPA client-side routing is already pre-configured via `frontend/vercel.json` and `frontend/public/_redirects` so page refreshes on `/dashboard`, `/students`, etc. will work properly).*

---

## 🔗 Step 4: Connect Frontend and Backend (CORS Finalization)

To ensure secure cross-origin communication between the frontend and backend:

1. Return to your **Backend Service Settings on Render** (or Railway).
2. Go to **Environment** / **Environment Variables**.
3. Update the `CLIENT_URL` variable to your production frontend URL:
   ```
   CLIENT_URL=https://student-attendance.vercel.app
   ```
   *(If you want to allow both local development and production, you can provide comma-separated values: `https://student-attendance.vercel.app,http://localhost:5173`)*
4. Save and trigger a redeploy of the backend so the updated CORS policy takes effect.

---

## 🧪 Step 5: Post-Deployment Verification Checklist

Perform these tests on your live production URL:

- [ ] **Public Health Check**:
  - Open `https://<your-backend-domain>/` and verify `{"status": "ok"}` response.
- [ ] **Registration**:
  - Open `https://<your-frontend-domain>/register`.
  - Register a new administrative user with Name, Email, and Password.
  - Verify redirection to `/` (Login) with success message.
- [ ] **Login & Authentication**:
  - Log in with the registered credentials.
  - Verify redirection to `/dashboard`.
  - Confirm the logged-in user's name is displayed in the dashboard header.
  - Check browser DevTools (`F12` → **Application** → **Local Storage**) to verify `token` and `user` are stored.
- [ ] **Dashboard Statistics**:
  - Verify Total Students, Present Today, Absent Today, and Attendance Percentage load from MongoDB without errors.
- [ ] **Student CRUD Operations**:
  - Navigate to `/students`.
  - Add a student with Name, Roll Number, and Class.
  - Edit the student details.
  - Verify the student appears in the list.
- [ ] **Attendance Marking**:
  - Navigate to `/attendance`.
  - Mark status (Present / Absent) and click **Save Attendance**.
  - Refresh the page and confirm saved state persists.
- [ ] **Reports**:
  - Navigate to `/reports`.
  - Select today's date and verify the attendance summary and breakdown match the saved records.
- [ ] **Logout & Route Protection**:
  - Click **Logout**.
  - Verify redirection to `/` and that `localStorage` is cleared.
  - Try manually navigating to `/dashboard` or `/students` in the URL bar — confirm you are immediately bounced back to the login page.

---

## 🛠️ Troubleshooting Common Production Issues

### 1. CORS Error (`Access-Control-Allow-Origin`)
- **Symptom**: Browser console shows `CORS error` or `No 'Access-Control-Allow-Origin' header is present on the requested resource`.
- **Fix**:
  1. Check backend environment variable `CLIENT_URL`. Ensure it matches the exact origin of your frontend (including `https://` and without a trailing slash).
  2. For rapid testing, temporarily set `CLIENT_URL=*` in Render to confirm if CORS is the only blocker.

### 2. MongoDB Connection Timeout / `MongooseServerSelectionError`
- **Symptom**: Backend logs show `MongoDB connection error: connection timed out` or `Server selection timed out after 30000 ms`.
- **Fix**:
  1. Open MongoDB Atlas → **Network Access**.
  2. Verify that `0.0.0.0/0` (Allow Access from Anywhere) is active.
  3. Ensure your database username and password in `MONGO_URI` are correct and URL-encoded.

### 3. Page Refresh Gives 404 Not Found on Frontend
- **Symptom**: Navigating inside the app works, but pressing `F5` / Refresh on `/dashboard` or `/students` returns a 404 from Vercel or Netlify.
- **Fix**:
  - Vercel uses `frontend/vercel.json` (already created with rewrites to `/index.html`).
  - Netlify uses `frontend/public/_redirects` (already created with `/* /index.html 200`).
  - Ensure the `frontend` folder is set as the Root Directory in your hosting provider settings.

### 4. Backend Free Tier Cold Starts (Render)
- **Symptom**: The first request after a period of inactivity takes 30-50 seconds to respond.
- **Explanation**: Render's free tier spins down idle web services after 15 minutes of inactivity. When a new request arrives, it wakes up automatically. This is expected behavior on free tiers.

---

## 🔒 Security Summary

1. **Secrets Protection**: Never commit `.env` files to source control. Always define secrets securely within your hosting provider's dashboard.
2. **Password Security**: Passwords are saved as bcrypt hashes (`10` salt rounds) and never returned in plaintext.
3. **API Authorization**: All student and attendance endpoints require a valid `Bearer <JWT_TOKEN>` header.
4. **CORS Isolation**: In production, restrict `CLIENT_URL` strictly to your frontend domain.

