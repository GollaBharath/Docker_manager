# Dockerode Web Manager

This project is a simple web application for managing Docker images and containers. It was built with Node.js, Express, and `dockerode`.

## Features

*   List available Docker images.
*   Build new Docker images from Dockerfiles in the `labs` directory.
*   Deploy multiple containers from a single image.
*   Delete running or stopped containers.
*   Delete images.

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
    *   `-p 3000:3000`: Maps port 3000 on your host machine to port 3000 in the container.
    *   `-v /var/run/docker.sock:/var/run/docker.sock`: Mounts the Docker socket from your host into the container. This is necessary for the application to be able to manage Docker containers and images.

3.  **Access the application:**

    Open your browser and navigate to `http://localhost:3000`.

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
