# Multi Merchant Frontend

A React storefront and merchant dashboard for independent online shops. Each shop has its own catalog, theme and cart. Merchants manage inventory, orders, customers, billing and integrations from the same application.

[Backend repository](https://github.com/Multi-Merchant-Platform/Multi-Murchant-Backend) · [CI and releases](../../actions/workflows/frontend.yml)

## Run locally

Use Node.js 24 and npm. Start the Spring API and allow the origin `http://localhost:5173` in its CORS configuration.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

On Windows use `Copy-Item .env.example .env.local`. Set the following values in that file before starting Vite. Restart the dev server after changing them.

| Variable | Value |
| --- | --- |
| `VITE_API_BASE_URL` | API origin, typically `http://localhost:8080`. The client supplies the route path. |
| `VITE_CLERK_PUBLISHABLE_KEY` | Public key from the Clerk application trusted by the API |
| `VITE_SUPPORT_EMAIL` | Optional support address displayed to customers |

Vite embeds these values in browser assets. Keep private keys, provider tokens and database credentials out of them.

Open `/sign-in` to access the merchant dashboard. Create a shop at `/onboarding/store`, add a product at `/products`, and preview your design at `/store/preview`. A published shop is available at `/store/<merchantSlug>`.

## Code map

| Path | Responsibility |
| --- | --- |
| `src/main.tsx`, `src/Routes` | Routing, authentication and merchant selection |
| `src/pages`, `src/Components` | Dashboard screens and reusable React components |
| `src/services` | HTTP client, typed requests and integration endpoints |
| `src/storefront` | Theme rendering, inventory, merchant-scoped carts and checkout |
| `src/i18n` | Arabic translations |

## Verify a change

```sh
npm run lint
npm test
npm run build
npm run preview
```

The Node test runner uses Vite to load the app's TypeScript and JSX. Tests render product gallery markup and exercise API handling, cart storage, variant pricing, available stock and phone formatting. They fake HTTP and storage, so no provider accounts are required. The build runs TypeScript before bundling with Vite.

For a checkout change, also open two shops in the same browser, add different variants and refresh. Check that each shop retains its own items. Use a test merchant and sandbox payment provider for checkout.

## Delivery

Pull requests to `main` and pushes to `main` run lint, tests and a production build. Configure the public values above under **Settings → Secrets and variables → Actions → Variables** before releasing. Without them the app can compile for CI but cannot sign in or reach the API.

Push a version tag such as `v1.0.0` on a reviewed commit to publish a GitHub Release. Tag builds require an HTTPS API origin and Clerk publishable key. The release includes the tested archive and SHA-256 manifest. Verify with `sha256sum --check SHA256SUMS`, then extract the archive to the static host's document root. Configure fallback to `index.html` for direct navigation to client routes. To roll back, restore the previous archive. Releases do not change a running website.
