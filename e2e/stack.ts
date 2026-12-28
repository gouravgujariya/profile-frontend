/**
 * Starts the real system locally: this frontend Worker, the backend Worker from
 * the profile-backend repo, and a fresh D1 database with all its migrations.
 * Only the internet is fake. Nothing here touches Cloudflare or your local data.
 */
import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { experimental_readRawConfig } from "wrangler";
import { startFakeInternet } from "./fake-internet";

const WRANGLER = resolve("node_modules/wrangler/bin/wrangler.js");
const START_TIMEOUT_MS = 90_000;
const env = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" };

export interface Stack {
  url: string;
  aiRequests: string[];
  stop: () => Promise<void>;
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}

export async function startStack(): Promise<Stack> {
  const backend = resolve(process.env.BACKEND_DIR ?? "../profile-backend");
  if (!existsSync(join(backend, "node_modules"))) {
    throw new Error(`Clone profile-backend to ${backend} and run "npm ci" there first.`);
  }
  const dir = await mkdtemp(join(tmpdir(), "profile-e2e-"));
  const internet = await startFakeInternet();

  // The unchanged backend, with its outgoing requests and its hosted browser
  // replaced by the fake internet.
  await writeFile(
    join(dir, "entry.ts"),
    `import backend from ${JSON.stringify(join(backend, "src/index.ts"))};
     const realFetch = globalThis.fetch;
     const internet = "http://127.0.0.1:${String(internet.port)}/";
     globalThis.fetch = (input, init) => {
       const request = new Request(input instanceof URL ? input.href : input, init);
       const headers = new Headers(request.headers);
       headers.set("x-url", request.url);
       return realFetch(internet, {
         method: request.method, headers, body: request.body, redirect: "manual",
       });
     };
     const BROWSER = {
       quickAction: (_action, { url }) =>
         realFetch(internet, { headers: { "x-url": url, "x-browser": "1" } }),
     };
     export default {
       fetch: (request, env, ctx) => backend.fetch(request, { ...env, BROWSER }, ctx),
     };`,
  );
  const { rawConfig } = experimental_readRawConfig({ config: join(backend, "wrangler.jsonc") });
  const config = join(dir, "wrangler.json");
  await writeFile(
    config,
    JSON.stringify({
      ...rawConfig,
      $schema: undefined,
      browser: undefined,
      main: join(dir, "entry.ts"),
      d1_databases: rawConfig.d1_databases?.map((database) => ({
        ...database,
        migrations_dir: join(backend, "migrations"),
      })),
    }),
  );
  await writeFile(join(dir, ".dev.vars"), "ANTHROPIC_API_KEY=not-a-real-key\n");

  const state = ["--persist-to", join(dir, "state")];
  await promisify(execFile)(
    process.execPath,
    [WRANGLER, "d1", "migrations", "apply", "DB", "--local", "-c", config, ...state],
    { env },
  );

  const [port, inspectorPort] = [await freePort(), await freePort()];
  const url = `http://localhost:${String(port)}`;
  const worker = spawn(
    process.execPath,
    [WRANGLER, "dev", "-c", "wrangler.jsonc", "-c", config, ...state].concat([
      "--port",
      String(port),
      "--inspector-port",
      String(inspectorPort),
    ]),
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  worker.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  worker.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));

  const stop = async (): Promise<void> => {
    const exited = new Promise((done) => worker.once("exit", done));
    if (worker.exitCode === null && worker.kill()) await exited;
    internet.close();
    await rm(dir, { recursive: true, force: true });
  };

  const deadline = Date.now() + START_TIMEOUT_MS;
  for (;;) {
    const healthy = await fetch(`${url}/api/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (healthy) return { url, aiRequests: internet.aiRequests, stop };
    if (Date.now() > deadline || worker.exitCode !== null) {
      await stop();
      throw new Error(`The local site did not start:\n${output.slice(-4000)}`);
    }
    await new Promise((done) => setTimeout(done, 500));
  }
}
