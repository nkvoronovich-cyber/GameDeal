/**
 * Starts a private copy of the app for the integration test and stops it again.
 * (Audit task M9: the app and the backend must BOTH be the disposable target.)
 *
 * - Runs `next dev` on a free port with NODE_ENV=test. In test mode Next.js
 *   does not load `.env.local` (see Next's environment-variables guide), so
 *   the live project's keys cannot leak into this app by accident.
 * - Every setting the app needs is passed explicitly: the disposable Supabase
 *   project (or empty values = Supabase switched off) and the local CheapShark
 *   fixture server.
 * - Next.js allows one `next dev` per project folder. If yours is running,
 *   this fails with a clear message; stop it and run the test again.
 */
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";

const NEXT_BIN = "node_modules/next/dist/bin/next";
const SUPABASE_VARS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * @param {{ supabase: { url: string, publishableKey: string, secretKey: string } | null, cheapSharkBase: string }} config
 * @returns {Promise<{ url: string, output: () => string, stop: () => void }>}
 */
export async function startApp({ supabase, cheapSharkBase }) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;

  // Start from the current environment (PATH etc.) but drop anything that
  // could point the app at another project, then set our own values.
  const env = { ...process.env };
  for (const name of [...SUPABASE_VARS, "APP_URL", "SITE_URL", "CHEAPSHARK_API_BASE"]) delete env[name];
  Object.assign(env, {
    NODE_ENV: "test",
    NEXT_TELEMETRY_DISABLED: "1",
    CHEAPSHARK_API_BASE: cheapSharkBase,
    SITE_URL: url,
    NEXT_PUBLIC_SUPABASE_URL: supabase?.url ?? "",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabase?.publishableKey ?? "",
    SUPABASE_SECRET_KEY: supabase?.secretKey ?? "",
  });

  const child = spawn(process.execPath, [NEXT_BIN, "dev", "--hostname", "127.0.0.1", "--port", String(port)], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (chunk) => (log += chunk));
  child.stderr.on("data", (chunk) => (log += chunk));

  const stop = () => {
    if (child.exitCode !== null) return;
    // next dev starts worker processes; on Windows kill the whole tree.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  };

  // Bounded wait: the first compile can take a while, but never forever.
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`the test app exited during start-up (is your own \`next dev\` running? Next allows one per project).\n${log.slice(-1500)}`);
    }
    try {
      const response = await fetch(`${url}/`, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
      await response.text();
      if (response.status < 500) return { url, output: () => log, stop };
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  stop();
  throw new Error("the test app did not answer within 180 s");
}
