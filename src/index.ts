import 'dotenv/config';
import express from 'express';
import http from 'http';
import Docker from 'dockerode';
import tar from 'tar-fs';
import url from 'url';
import fs from 'fs';
import path from 'path';

const __filename = url.fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = parseInt(process.env.DEPLOY_PORT || '3000', 10);
const docker = new Docker({ socketPath: '/var/run/docker.sock' });

app.set('view engine', 'ejs');
app.set('views', './views');

app.use(express.urlencoded({ extended: true }));

app.get('/', async (req, res) => {
    try {
        const images = await docker.listImages({});
        const containers = await docker.listContainers({ all: true });
        // Augment containers with discovered hostPort (from Docker API or deployedMap)
        const containersWithHost = containers.map((c) => {
            let hostPort: string | undefined;
            if (Array.isArray(c.Ports)) {
                const p = c.Ports.find(
                    (pp: any) => pp.PrivatePort === 80 || pp.PrivatePort === 80,
                );
                if (p && p.PublicPort) hostPort = String(p.PublicPort);
            }
            // fallback to deployedMap if docker list didn't expose PublicPort
            if (!hostPort) {
                const list = deployedMap[c.Image] || [];
                const found = list.find((e) => e.containerId === c.Id);
                if (found && found.hostPort) hostPort = found.hostPort;
            }
            return Object.assign(Object.create(Object.getPrototypeOf(c)), c, {
                hostPort,
            });
        });
        const labsDir =
            process.env.LABS_PATH || path.join(__dirname, '../labs');
        const labs = fs.readdirSync(labsDir).filter((file) => {
            const labPath = path.join(labsDir, file);
            return (
                fs.statSync(labPath).isDirectory() &&
                fs.existsSync(path.join(labPath, 'Dockerfile'))
            );
        });
        res.render('index', { images, containers: containersWithHost, labs });
    } catch (error: unknown) {
        res.status(500).send((error as Error).message);
    }
});

// In-memory map of deployed containers by image tag -> array of instances
// Each entry: { containerId, hostPort }
const deployedMap: Record<
    string,
    Array<{ containerId: string; hostPort?: string }>
> = {};

// Rebuild deployedMap from currently running containers so links work after restart.
async function rebuildDeployedMapFromRunningContainers() {
    try {
        const running = await docker.listContainers({ all: true });
        for (const c of running) {
            const image = c.Image;
            // find host port for container port 80
            let hostPort: string | undefined;
            if (Array.isArray(c.Ports)) {
                const p = c.Ports.find(
                    (pp: any) => pp.PrivatePort === 80 || pp.PrivatePort === 80,
                );
                if (p && p.PublicPort) hostPort = String(p.PublicPort);
            }
            deployedMap[image] = deployedMap[image] || [];
            // avoid duplicates
            if (!deployedMap[image].some((e) => e.containerId === c.Id)) {
                deployedMap[image].push({ containerId: c.Id, hostPort });
            }
        }
        console.log('Rebuilt deployedMap from running containers');
    } catch (err) {
        console.warn('Failed to rebuild deployed map:', err);
    }
}

app.post('/build', async (req, res) => {
    const { path: labRelativePath, count } = req.body;
    const labPath = path.join(__dirname, '..', labRelativePath);
    const labName = path.basename(labPath);
    const tag = `${labName}-${Date.now()}`.toLowerCase() + ':latest';
    try {
        console.log(`Building image with tag: ${tag}`);
        let imageToUse = tag;

        // Check if image already exists
        const existingImages = await docker.listImages({
            filters: { reference: [labName + ':latest'] },
        });
        if (existingImages.length > 0) {
            console.log(
                `Image ${labName}:latest already exists. Using existing image.`,
            );
            imageToUse = existingImages[0].RepoTags?.[0] || imageToUse;
        } else {
            const tarStream = tar.pack(labPath);
            const stream = await docker.buildImage(tarStream, { t: tag });
            await new Promise((resolve, reject) => {
                docker.modem.followProgress(stream, (err, result) => {
                    if (err) {
                        return reject(err);
                    }
                    console.log('Build result:', result);
                    resolve(result);
                });
            });
        }

        console.log('Image build/pull finished. Creating containers...');
        const ttlSeconds = parseInt(
            process.env.CONTAINER_TTL_SECONDS || '3600',
            10,
        ); // Default to 1 hour
        const createdAt = Date.now().toString();

        for (let i = 0; i < count; i++) {
            try {
                console.log(
                    `Creating container ${i + 1} with image ${imageToUse}`,
                );
                const container = await docker.createContainer({
                    Image: imageToUse,
                    HostConfig: {
                        PortBindings: {
                            '80/tcp': [{ HostPort: '0' }],
                        },
                    },
                    Labels: {
                        'com.example.created_at': createdAt,
                        'com.example.ttl_seconds': ttlSeconds.toString(),
                    },
                });
                await container.start();
                console.log(`Container ${i + 1} started.`);

                // Inspect container to find which host port was assigned for container port 80
                try {
                    const info = await container.inspect();
                    const hostPort =
                        info.NetworkSettings?.Ports?.['80/tcp']?.[0]?.HostPort;
                    const actualImage = info.Config?.Image || imageToUse;
                    deployedMap[actualImage] = deployedMap[actualImage] || [];
                    deployedMap[actualImage].push({
                        containerId: info.Id,
                        hostPort,
                    });
                    console.log(
                        `Mapped ${actualImage} instance ${i + 1} -> host port ${hostPort}`,
                    );
                } catch (err) {
                    console.warn(
                        'Failed to inspect container for host port mapping:',
                        err,
                    );
                }
            } catch (error) {
                console.error(
                    `Error creating or starting container ${i + 1}:`,
                    error,
                );
                throw error; // re-throw to be caught by outer catch
            }
        }

        res.redirect('/');
    } catch (error: unknown) {
        console.error('Error in /build endpoint:', error);
        res.status(500).send((error as Error).message);
    }
});

app.post('/deploy', async (req, res) => {
    const { image } = req.body;
    try {
        const container = await docker.createContainer({
            Image: image,
            HostConfig: {
                PortBindings: {
                    '80/tcp': [{ HostPort: '0' }],
                },
            },
        });
        await container.start();

        // Inspect and add to deployed map
        try {
            const info = await container.inspect();
            const hostPort =
                info.NetworkSettings?.Ports?.['80/tcp']?.[0]?.HostPort;
            const actualImage = info.Config?.Image || image; // image name as Docker reports it
            deployedMap[actualImage] = deployedMap[actualImage] || [];
            deployedMap[actualImage].push({ containerId: info.Id, hostPort });
            console.log(
                `Deployed ${actualImage} instance ${deployedMap[actualImage].length} -> host port ${hostPort}`,
            );
        } catch (err) {
            console.warn(
                'Failed to inspect container for host port mapping after deploy:',
                err,
            );
        }

        res.redirect('/');
    } catch (error: unknown) {
        res.status(500).send((error as Error).message);
    }
});

// Proxy incoming requests for deployed images to their assigned host ports.
// Example: GET /ubuntu:latest/1/path -> proxy to http://localhost:<hostPort>/path
async function proxyHandler(req: any, res: any) {
    const image = req.params.image;
    const index = parseInt(req.params.index, 10);
    const list = deployedMap[image];
    if (!list || list.length < index || index < 1) {
        return res.status(404).send('Deployed instance not found');
    }
    const entry = list[index - 1];
    if (!entry || !entry.hostPort) {
        return res.status(502).send('Instance not available');
    }

    // Compute path to forward (preserve trailing path and query)
    const prefix = `/${req.params.image}/${req.params.index}`;
    const forwardPath = req.originalUrl.startsWith(prefix)
        ? req.originalUrl.slice(prefix.length) || '/'
        : '/';

    const options = {
        hostname: '127.0.0.1',
        port: entry.hostPort,
        path: forwardPath,
        method: req.method,
        headers: req.headers,
    } as http.RequestOptions;

    const proxyReq = http.request(options, (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers as any);
        proxyRes.pipe(res);
    });
    proxyReq.on('error', (err) => {
        console.error('Proxy error:', err);
        try {
            res.status(502).send('Bad gateway');
        } catch (e) {
            // ignore
        }
    });
    req.pipe(proxyReq);
}

// Use a global middleware to catch proxy-style paths and avoid using
// Express parameter patterns that may trigger path-to-regexp issues.
// Matches paths like: /<image>/<index>/... or /<image>/<index>
app.use((req, res, next) => {
    const m = req.path.match(/^\/([^\/]+)\/(\d+)(?:\/(.*))?$/);
    if (!m) return next();
    req.params = req.params || {};
    (req.params as any).image = decodeURIComponent(m[1]);
    (req.params as any).index = m[2];
    // Call proxyHandler directly (it expects req.params.image and req.params.index)
    // Note: proxyHandler may be async; handle its promise result
    Promise.resolve(proxyHandler(req, res)).catch((err) => {
        console.error('Proxy handler error:', err);
        try {
            res.status(500).send('Internal proxy error');
        } catch (e) {
            /* ignore */
        }
    });
});

// Also handle asset requests (absolute paths like /assets/...) that come from
// an HTML page served under the proxy prefix. Many SPA builds use root-absolute
// asset paths (e.g. /assets/index.js). When the browser loads the proxied page
// the subsequent asset requests point to /assets/... on the main server. To
// forward those to the correct container we inspect the Referer header: if it
// contains a proxied prefix (/image/index/) we forward the current request to
// that container as well.
app.use((req, res, next) => {
    const ref = req.get('referer') || req.get('referrer') || '';
    if (!ref) return next();
    try {
        const u = new URL(ref);
        const m = u.pathname.match(/^\/([^\/]+)\/(\d+)(?:\/(.*))?$/);
        if (!m) return next();
        // If this request already has the prefix, let the other middleware handle it
        if (req.path.match(/^\/([^\/]+)\/(\d+)(?:\/(.*))?$/)) return next();
        req.params = req.params || {};
        (req.params as any).image = decodeURIComponent(m[1]);
        (req.params as any).index = m[2];
        return Promise.resolve(proxyHandler(req, res)).catch((err) => {
            console.error('Proxy handler error for asset:', err);
            try {
                res.status(500).send('Internal proxy error');
            } catch (e) {
                /* ignore */
            }
        });
    } catch (e) {
        return next();
    }
});

app.post('/delete/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const container = docker.getContainer(id);
        await container.remove({ force: true });
        // Remove from deployedMap if present
        for (const key of Object.keys(deployedMap)) {
            deployedMap[key] = deployedMap[key].filter(
                (c) => c.containerId !== id,
            );
            if (deployedMap[key].length === 0) {
                delete deployedMap[key];
            }
        }
        res.redirect('/');
    } catch (error: unknown) {
        res.status(500).send((error as Error).message);
    }
});

app.post('/image/delete/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const image = docker.getImage(id);
        await image.remove({ force: true });
        res.redirect('/');
    } catch (error: unknown) {
        res.status(500).send((error as Error).message);
    }
});

// Rebuild mapping then start server
rebuildDeployedMapFromRunningContainers().then(() => {
    app.listen(port, () => {
        console.log(`Server is running on http://localhost:${port}`);
    });
});

// Background process to remove expired containers
setInterval(async () => {
    try {
        const containers = await docker.listContainers({ all: true });
        const now = Date.now();

        for (const containerInfo of containers) {
            const createdAt = parseInt(
                containerInfo.Labels['com.example.created_at'] || '0',
                10,
            );
            const ttlSeconds = parseInt(
                containerInfo.Labels['com.example.ttl_seconds'] || '0',
                10,
            );

            if (createdAt && ttlSeconds) {
                const expirationTime = createdAt + ttlSeconds * 1000;
                if (now > expirationTime) {
                    console.log(
                        `Removing expired container: ${containerInfo.Id}`,
                    );
                    const container = docker.getContainer(containerInfo.Id);
                    await container.remove({ force: true });
                }
            }
        }
    } catch (error) {
        console.error('Error in TTL cleanup process:', error);
    }
}, 60 * 1000); // Run every minute
