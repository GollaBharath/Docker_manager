# Dockerode Web Manager

This project is a simple web application for managing Docker images and containers. It was built with Node.js, Express, and `dockerode`.

## Features

- List available Docker images.
- Build new Docker images from Dockerfiles in the `labs` directory.
- Deploy multiple containers from a single image.
- Delete running or stopped containers.
- Delete images.

## Setup

There are two ways to run this application: using Docker or with Node.js directly.

### Docker (Recommended)

To run this application with Docker, follow these steps:

1.  **Build the Docker image:**

    ```bash
    docker build -t dockerode-web-manager .
    ```

2.  **Run the Docker container:**

    ```bash
    docker run -p 3000:3000 -v /var/run/docker.sock:/var/run/docker.sock dockerode-web-manager
    ```

    This command does the following:
    - `-p 3000:3000`: Maps port 3000 on your host machine to port 3000 in the container.
    - `-v /var/run/docker.sock:/var/run/docker.sock`: Mounts the Docker socket from your host into the container. This is necessary for the application to be able to manage Docker containers and images.

3.  **Access the application:**

    Open your browser and navigate to `http://localhost:3000`.

## Environment (.env) configuration

What to put in `.env` (recommended variables):

- `LABS_PATH` — Path to the `labs` directory. Defaults to `./labs` when not set. Useful if you keep labs elsewhere.
- `CONTAINER_TTL_SECONDS` — How long (in seconds) created containers should live before the background cleanup removes them. Default in code: `3600` (1 hour).

Example `.env` file (create this in the project root):

```yaml

# Where to look for lab directories (relative to project root)
LABS_PATH=./labs

# Time-to-live for created containers (seconds)
CONTAINER_TTL_SECONDS=3600

```

Step-by-step setup

1.  Create a `.env` file in the project root (or copy and edit an example):

    ```bash
    cp .env.example .env   # if you keep an example file
    # or create from scratch
    cat > .env <<EOF
    LABS_PATH=./labs
    CONTAINER_TTL_SECONDS=120
    EOF
    ```

2.  For local Node.js runs, the application will pick up `.env` automatically (the code imports `dotenv/config`). Start the app as described above (`npm start`).

3.  For Docker / docker-compose inside a lab folder (for example `labs/XSS_docker`), `docker compose` reads the `.env` file from the directory containing the `docker-compose.yml` by default. If you want to use the project root `.env`, either copy the file into the lab folder or pass a specific env file with:

    ```bash
    docker compose --env-file ../.env up -d   # run from inside a lab folder
    ```

4.  If you run a lab container directly with `docker run`, export the variable first or substitute it in the `-p` argument:

    ```bash
    export HOST_PORT=8080
    docker compose up -d
    # or
    docker run -d -p ${HOST_PORT}:80 ...
    ```

Security and notes

- The project mounts the Docker socket (`/var/run/docker.sock`) when running in Docker mode; that gives the container root access to the Docker daemon on the host. Only run this on trusted hosts and understand the security implications.
- `.env` is listed in `.gitignore` and `.dockerignore` by default — do not commit secrets or sensitive values.
- If a lab's healthcheck uses tools like `wget` or `curl`, ensure the lab image includes them (some `nginx:alpine` base images do not include `wget` by default). See the specific lab's `Dockerfile` for required packages.

### Node.js

1.  **Install dependencies:**

    ```bash
    npm install
    ```

2.  **Build the application:**

    ```bash
    npm run build
    ```

3.  **Run the application:**

    ```bash
    npm start
    ```

4.  **Access the application:**

    Open your browser and navigate to `http://localhost:3000`.

## Labs

The application scans the `labs` directory for subdirectories containing a `Dockerfile`. These directories are then displayed in a dropdown menu, allowing you to easily build images from them. You can also specify the number of containers to deploy from the built image.

## Troubleshooting

During development, we encountered an issue where the web application would display Docker images, but the `docker images` command in the user's terminal would not show any images. This was caused by a mismatch in the Docker context.

The application was connecting to the system's default Docker daemon via `/var/run/docker.sock`, while the user's terminal was configured to use the `desktop-linux` context for Docker Desktop. These are two separate Docker environments.

The solution was to switch the Docker context in the terminal to the default context using the following command:

```
docker context use default
```

After switching contexts, the `docker images` command correctly displayed the same images as the web application.
