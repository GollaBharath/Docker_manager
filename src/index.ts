import 'dotenv/config';
import express from 'express';
import Docker from 'dockerode';
import tar from 'tar-fs';
import url from 'url';
import fs from 'fs';
import path from 'path';

const __filename = url.fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = 3000;
const docker = new Docker({ socketPath: '/var/run/docker.sock' });

app.set('view engine', 'ejs');
app.set('views', './views');

app.use(express.urlencoded({ extended: true }));

app.get('/', async (req, res) => {
    try {
        const images = await docker.listImages({});
        const containers = await docker.listContainers({ all: true });
        const labsDir = process.env.LABS_PATH || path.join(__dirname, '../labs');
        const labs = fs.readdirSync(labsDir).filter((file) => {
            const labPath = path.join(labsDir, file);
            return (
                fs.statSync(labPath).isDirectory() &&
                fs.existsSync(path.join(labPath, 'Dockerfile'))
            );
        });
        res.render('index', { images, containers, labs });
    } catch (error: unknown) {
        res.status(500).send((error as Error).message);
    }
});

app.post('/build', async (req, res) => {
    const { path: labRelativePath, count } = req.body;
    const labPath = path.join(__dirname, '..', labRelativePath);
    const labName = path.basename(labPath);
    const tag = `${labName}-${Date.now()}`.toLowerCase() + ':latest';
    try {
        console.log(`Building image with tag: ${tag}`);
        let imageToUse = tag;

        // Check if image already exists
        const existingImages = await docker.listImages({ filters: { reference: [labName + ':latest'] } });
        if (existingImages.length > 0) {
            console.log(`Image ${labName}:latest already exists. Using existing image.`);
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
        const ttlSeconds = parseInt(process.env.CONTAINER_TTL_SECONDS || '3600', 10); // Default to 1 hour
        const createdAt = Date.now().toString();

        for (let i = 0; i < count; i++) {
            try {
                console.log(`Creating container ${i + 1} with image ${imageToUse}`);
                const container = await docker.createContainer({
                    Image: imageToUse,
                    HostConfig: {
                        PortBindings: {
                            '80/tcp': [{ HostPort: '0' }]
                        }
                    },
                    Labels: {
                        'com.example.created_at': createdAt,
                        'com.example.ttl_seconds': ttlSeconds.toString()
                    }
                });
                await container.start();
                console.log(`Container ${i + 1} started.`);
            } catch (error) {
                console.error(`Error creating or starting container ${i + 1}:`, error);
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
        const container = await docker.createContainer({ Image: image });
        await container.start();
        res.redirect('/');
    } catch (error: unknown) {
        res.status(500).send((error as Error).message);
    }
});

app.post('/delete/:id', async (req, res) => {
    const { id } = req.params;
    try {
        const container = docker.getContainer(id);
        await container.remove({ force: true });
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

app.listen(port, () => {
    console.log(`Server is running on http://localhost:${port}`);
});

// Background process to remove expired containers
setInterval(async () => {
    try {
        const containers = await docker.listContainers({ all: true });
        const now = Date.now();

        for (const containerInfo of containers) {
            const createdAt = parseInt(containerInfo.Labels['com.example.created_at'] || '0', 10);
            const ttlSeconds = parseInt(containerInfo.Labels['com.example.ttl_seconds'] || '0', 10);

            if (createdAt && ttlSeconds) {
                const expirationTime = createdAt + ttlSeconds * 1000;
                if (now > expirationTime) {
                    console.log(`Removing expired container: ${containerInfo.Id}`);
                    const container = docker.getContainer(containerInfo.Id);
                    await container.remove({ force: true });
                }
            }
        }
    } catch (error) {
        console.error('Error in TTL cleanup process:', error);
    }
}, 60 * 1000); // Run every minute
