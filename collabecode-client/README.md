# CollabCode

CollabCode is a browser-based code editor built with React, TypeScript, Vite, and Monaco.

## Client

```sh
npm install
npm run dev
```

The client uses the Supabase project URL and publishable key from `.env.local`:

```dotenv
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

The publishable key is intended for browser use. Never put a Supabase secret key or database password in the client environment.

## Server

The Express API is in `../collabecode-server`.
