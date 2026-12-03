# Repository Guidelines

## Project Structure & Module Organization

- `src/` contains the React and TypeScript frontend, with `main.tsx` as the entry point and CSS alongside feature modules.
- `server/` contains the Fastify routes and persistence code. `shared/` holds Zod schemas and helpers used by the frontend and server.
- `test/` contains Node tests and fixtures. `browser-tests/` contains Playwright specs. The Windows reminder helper lives in `scripts/reminders/`, with checks in `test/reminders/`.
- `public/generated/` holds generated AWS icons and Excalifont assets. Keep README screenshots in `docs/images/`.

## Build, Test, and Development Commands

Use Node.js 24 and pnpm 11.25.0 from the repository root.

- `pnpm install` installs dependencies. `pnpm assets` downloads and prepares the static assets.
- `pnpm build` runs strict TypeScript checks and builds the frontend into `dist/`.
- `pnpm start` serves the built frontend and API at `http://127.0.0.1:8080`. For hot reload, keep it running and use `pnpm dev` in a second terminal. Vite proxies API requests to port 8080.
- `docker compose up --build` builds and starts the containerized app on port 8080.

## Coding Style & Naming Conventions

Follow the surrounding code. Use two-space indentation, single quotes, and semicolons in TypeScript and JavaScript. Use kebab-case module names, PascalCase React components, and camelCase functions. Use `.tsx` for JSX and `.mjs` for Node and shared ES modules. `pnpm build` checks types. The repository defines no lint or formatting script.

## Testing Guidelines

Run `pnpm test` for Node unit and integration tests (`test/*.test.mjs`). After building, run `pnpm test:browser` for Playwright specs (`browser-tests/*.spec.mjs`) with Chrome and Edge installed. Use descriptive test names and cover changed behavior. The project sets no numeric coverage threshold. For reminder changes, use the .NET 10 SDK and run `dotnet run --project test/reminders/SystemNotebook.Reminders.Checks.csproj`.

## Commit & Pull Request Guidelines

Follow the recent Git history with short, imperative subjects such as `feat: add bookmark page previews`, `test: verify renamed tool banners`, or `docs: refresh product screenshots`. In the pull request, summarize the change, list the checks run, link related issues when available, and include screenshots for visible UI changes.
