/**
 * Static http server for local development of the svg editor.
 *
 * Why it exists: the project is a set of static html pages loading native ESM modules.
 * Browsers refuse to load modules from file:// so pages have to be served over http.
 * GitHub Pages does it in production, this script does the same locally - nothing more.
 * No dependencies, only node builtins.
 *
 * What it does:
 *   1. serves every file of the project root (directory of this file) under the same path
 *   2. a path pointing to a directory serves index.html from it
 *   3. sends "Cache-Control: no-store" so the browser always gets the freshly transpiled *.js
 *   4. refuses paths escaping the project root
 *
 * Usage (normally started by dev.sh which also restarts it when it dies):
 *
 *   node server.ts
 *     serves on http://localhost:4435
 *
 *   PORT=8080 HOST=0.0.0.0 node server.ts
 *     serves on port 8080 on all interfaces
 *
 *   node --watch server.ts --svg_editor_dev_server
 *     any extra argument is ignored by the server, dev.sh uses it as a marker
 *     to find this process later with ps and kill it
 */
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";

// ROOT env var: directory to serve, relative to the current directory or absolute.
// Used in the pipeline to run e2e tests against assembled _site/ (ROOT=_site node server.ts)
const root = process.env.ROOT ? path.resolve(process.env.ROOT) : import.meta.dirname;

const port = Number(process.env.PORT || 4435);

const host = process.env.HOST || "localhost";

const mimeTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

function send(res: http.ServerResponse, status: number, body: string): void {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });

  res.end(body);
}

/**
 * Translates url path to absolute path of a file inside of the project root.
 * Returns null when the path points outside of the root.
 */
function resolveFile(urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath);

  const absolute = path.resolve(root, `.${path.posix.normalize(`/${decoded}`)}`);

  if (absolute === root || absolute.startsWith(`${root}${path.sep}`)) {
    return absolute;
  }

  return null;
}

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  let file = resolveFile(url.pathname);

  if (file === null) {
    send(res, 403, `403 forbidden: ${url.pathname}`);

    return;
  }

  try {
    let stat = await fs.stat(file);

    if (stat.isDirectory()) {
      file = path.join(file, "index.html");

      stat = await fs.stat(file);
    }

    const content = await fs.readFile(file);

    const extension = path.extname(file).toLowerCase();

    res.writeHead(200, {
      "Content-Type": mimeTypes[extension] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": "no-store",
    });

    res.end(content);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;

    if (code === "ENOENT" || code === "ENOTDIR") {
      send(res, 404, `404 not found: ${url.pathname}`);

      console.log(`server.ts: 404 ${url.pathname}`);

      return;
    }

    send(res, 500, `500 server error: ${String(error)}`);

    console.log(`server.ts error: ${url.pathname}: ${String(error)}`);
  }
}

const server = http.createServer((req, res) => {
  handle(req, res);
});

server.on("error", (error) => {
  console.log(`server.ts error: cannot listen on >${host}:${port}<: ${String(error)}`);

  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`
server.ts: serving >${root}<

  http://${host}:${port}/
  http://${host}:${port}/dashboard.html
  http://${host}:${port}/bezier.html
`);
});
