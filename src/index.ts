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
        const labsDir = path.join(__dirname, '../labs');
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

        console.log('Image build finished. Creating containers...');
        for (let i = 0; i < count; i++) {
            try {
                console.log(`Creating container ${i + 1} with image ${tag}`);
                const container = await docker.createContainer({
                    Image: tag,
                    HostConfig: {
                        PortBindings: {
                            '80/tcp': [{ HostPort: '0' }]
                        }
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
