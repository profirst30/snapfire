import { mkdirSync, writeFileSync } from 'node:fs';
import typegpu from 'unplugin-typegpu/vite';
import { defineConfig, type Plugin } from 'vite';

/** Dev only: POST a data URL to /__shot?name=x and it lands in shots/x.jpg, for checking renders */
function screenshotSink(): Plugin {
  return {
    name: 'snapfire-screenshot-sink',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        const name = new URL(req.url ?? '', 'http://x').searchParams.get('name') ?? 'shot';
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          mkdirSync('shots', { recursive: true });
          const base64 = body.slice(body.indexOf(',') + 1);
          writeFileSync(`shots/${name.replace(/[^\w-]/g, '')}.jpg`, Buffer.from(base64, 'base64'));
          res.end('ok');
        });
      });
    },
  };
}

export default defineConfig({
  // Transpiles 'use gpu' TypeScript functions into WGSL at build time
  plugins: [typegpu({ include: [/\.m?[jt]sx?$/] }), screenshotSink()],
});
