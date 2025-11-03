# Dockerode Web Manager

A small web UI (Node.js + Express) that helps you build images from local lab folders and deploy containers. It uses the host Docker daemon (via `/var/run/docker.sock`) so it can list images, build from Dockerfiles under `labs/`, create containers and remove them.

This README gives concise, opinionated steps for running the app with Docker or locally via npm and includes a `.env.example` with recommended configuration.

## Quick overview

- Build images from subfolders inside `labs/` (each lab must contain a `Dockerfile`).
- Deploy containers from images and open the running service using either direct host port forwarding or a proxy route.
- The UI adds an "Open" button next to each container; when the container has a published host port the button redirects the browser to `http://localhost:<hostPort>/`. If no host port is available the UI falls back to a proxy route of the form `http://localhost:$DEPLOY_PORT/<image-encoded>/<instance>/`.

## Prerequisites

- Docker (daemon must be running on the host you run this from)
- Node.js 18+ and npm (if running with npm)
- Optional: docker-compose (to run labs that include compose files)

## Configuration (.env)

Create a `.env` file in the project root or copy `.env.example` and edit values as needed. The app uses `dotenv` so the Node process will pick it up automatically.

Recommended variables (also see `.env.example`):

- `DEPLOY_PORT` — port where the application's internal proxy listens (default `3000`). Only used when the UI falls back to proxying requests to containers.
- `HOST_PORT` — default host port used by lab docker-compose files (labs may read this variable).
- `LABS_PATH` — path to the labs directory (default `./labs`).
- `CONTAINER_TTL_SECONDS` — how long created containers live before the cleanup process removes them (default `3600`).
- `NODE_ENV` — `production` or `development`.

## Running with Docker (recommended)

1. Build the app image:

    ```bash
    docker build -t dockerode-web-manager .
    ```

2. Run the container (mount Docker socket so the app can control Docker on the host):

    ```bash
    docker run -it --rm \
      -p 3000:3000 \
      -v /var/run/docker.sock:/var/run/docker.sock \
      --env-file .env \
      dockerode-web-manager
    ```

3. Open the UI at `http://localhost:3000`.

Security note: mounting `/var/run/docker.sock` grants the container full control over the Docker daemon on the host. Only run on trusted hosts.

## Running locally with npm

1. Install dependencies:

    ```bash
    npm install
    ```

2. (Optional) Build the TypeScript source to `dist/`:

    ```bash
    npm run build
    ```

3. Start the app (it will read `.env` automatically):

    ```bash
    npm start
    ```

4. Visit `http://localhost:${process.env.DEPLOY_PORT || 3000}` in your browser.

## Using the UI

- Build: choose a lab from the dropdown and specify how many containers to create. The app will build the image from the lab's Dockerfile and create the requested number of containers.
- Deploy: deploy a prebuilt image from the Images table.
- Running Containers table: shows running containers and their published ports (if any). The "Open" button will either redirect your browser to the container's host port (recommended) or fall back to the app's proxy route if no host port is published.

Proxy URL format (fallback):

```
http://localhost:<DEPLOY_PORT>/<encoded-image>/<instance>/
```

Example: `http://localhost:3000/nginxdemos%2Fhello:latest/1/` (note that `/` in image names must be URL encoded as `%2F`). If the container has a host port published (e.g. 32806) the Open button will instead point to `http://localhost:32806/`.

## Labs and docker-compose

- Some labs contain `docker-compose.yml` files and read `HOST_PORT` from `.env` in the lab folder. If you want labs to pick up the project root `.env`, copy it into the lab directory or use `docker compose --env-file ../.env up -d` from inside the lab folder.

## Troubleshooting

- If the Open button loads HTML but assets fail to load, that indicates the container serves assets from absolute paths (e.g. `/assets/...`) and the browser requested them from the wrong place. The app will redirect to the container's host port when available, which avoids this problem. If you need the proxy fallback to work for absolute paths we added referer-based forwarding for asset requests, but the most reliable solution is to publish a host port.
- If containers are marked unhealthy: inspect the image's HEALTHCHECK (in Dockerfile or compose) and make sure any tools it needs (curl/wget) are installed in the final image, or adjust the HEALTHCHECK start_period/retries.
- If you see a path parsing error on startup related to Express/path-to-regexp, ensure you are running a supported Node version (Node 18+ recommended) — the project includes a fix that uses custom matching to avoid problematic route patterns.

## .env.example

See `.env.example` in the project root for a ready-to-copy example.

## Next steps / optional improvements

- Persist deployed container metadata if you need mappings to survive server restarts (currently the app rebuilds mappings from running containers on startup).
- Allocate deterministic host ports for lab containers if you prefer stable URLs instead of random port assignment.

If you'd like, I can create a `.env.example` file with suggested values (I will add it in the repo now).
