# Tableside: QR table ordering (MERN + Socket.IO)

## Run locally
1. `cd server && cp .env.example .env` (set JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD), then `npm i && npm run seed && npm run dev`
2. `cd client && npm i && npm run dev`
3. Admin: http://localhost:5173/admin. Go to **Tables**, scan or open a table's QR link.
   Docker alternative: `JWT_SECRET=xxx docker compose up --build`, then `docker compose exec api node src/seed.js`.

## RBAC
| Role | Can do |
|---|---|
| customer (table session from QR) | view menu, send orders for own table, see own table's orders, cancel only if admin toggle is ON and status is `placed` |
| staff | live orders: accept / decline / cook / ready / served |
| admin | everything: dashboard, menu CRUD, tables + QR, cancel toggle, staff accounts |

Table number comes from the secret QR token on the server, so customers can't fake another table.

## Going to production
- Frontend: deploy `client/dist` to Vercel/Netlify/Cloudflare; set `VITE_API_URL` and the server's `CLIENT_URL` (this is also the domain printed in QR codes).
- API: run 2+ instances behind a load balancer (WebSockets on, sticky sessions); set `REDIS_URL` so Socket.IO rooms work across instances.
- MongoDB Atlas (replica set). Serve food photos from a CDN (Cloudinary/S3); the admin menu form takes an image URL.
- Always HTTPS, strong JWT_SECRET, change the seeded admin password.
