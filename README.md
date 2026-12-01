# ALMA

Repository initialized for `mf0287264-ctrl/ALMA`.

## Overview
Project setup and structure for ALMA.

## Backend on Vercel

Deploy the repository root as the backend project, using the Other framework preset. The root `vercel.json` sends requests to `api/index.js`; local `npm start` continues to use `src/index.js`. Node.js 24 is selected in `package.json`.

Use `.env.vercel.example` as the deployment settings checklist. Keep the same Atlas `MONGODB_URI`, `DB_NAME=ALMA`, and independent JWT signing keys as the existing backend. Set `NODE_ENV=production` and change `CORS_ORIGINS` to the exact HTTPS frontend origins, without trailing slashes. Do not import the localhost CORS values from the development `.env`. Add your frontend's Vercel origin when testing a frontend preview. The example signing keys are placeholders and must be replaced.

If a private `.env.vercel.local` has been prepared for your workspace, import it into the backend project's Vercel environment settings. This file is ignored by Git because it contains real credentials.

The Atlas network access list must allow the Vercel deployment to connect. The database user needs access to `ALMA`, including creating the indexes used for accounts, sessions, and rate limits. Database initialization is shared by concurrent requests in each function instance; initialization errors return HTTP 503 with a request ID.

Profile uploads on Vercel accept one verified JPG, PNG, or WebP image of up to 4 MB, process it in memory, and save the bytes in `ALMA.profile_images`. The account's profile URL stays in its existing collection. Images are served at `/uploads/Profiles/<filename>` from Atlas, so they survive redeployment and requests to other function instances. Local development continues to store uploads on disk, creating directories only when a valid upload arrives.

After redeploying, check `https://al-ma-test-if5w.vercel.app/api/v1/health`. Set the active Postman `baseUrl` to `https://al-ma-test-if5w.vercel.app/api/v1`, and the frontend's server-only `BACKEND_API_URL` to the same value. The exported Postman files currently target the older custom-domain backend.

The existing in-process lesson-generation queue is not durable on Vercel. Run generation in a separate durable worker; configure the API with `LESSON_GENERATION_EXTERNAL_WORKER=1` and keep the model key on the worker, rather than enabling the API's in-process generation.
