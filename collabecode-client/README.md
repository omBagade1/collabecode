# CollabCode

CollabCode is a browser-based code editor built with React, TypeScript, Vite, and Monaco.

## Client

```sh
npm install
npm run dev
```

The Vite dev server proxies `/api` requests to `http://localhost:3000`. Start the API in a separate terminal:

```sh
cd ../collabecode-server
npm install
npm run dev
```

The current prototype stores workspaces on the API server's disk in `collabecode-server/data/` (or in the directory set by `DATA_DIR`). This data is ignored by Git and persists across server restarts. The unauthenticated prototype API binds to `127.0.0.1`; do not expose it to a network. The hosted Supabase project is not used by this prototype yet.

## Server

The Express API is in `../collabecode-server`. Run its build and tests with:

```sh
npm run build
npm test
```
