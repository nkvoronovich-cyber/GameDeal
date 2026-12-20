/**
 * A tiny forwarding proxy in front of the DISPOSABLE Supabase project, used
 * only by the integration test (audit task L1).
 *
 * Every request is passed on unchanged, except the paths currently set with
 * `fail([...])`, which get a fake "503 Service Unavailable". This lets the
 * test see what the app does when Supabase's logout call (L1) or its user and
 * token endpoints (M1, an outage) fail, without touching the real service.
 * It listens on 127.0.0.1 only and forwards only to `targetUrl`.
 */
import { createServer } from "node:http";

/**
 * @param targetUrl  the disposable project's URL (https://<ref>.supabase.co)
 * @returns { url, fail, close, calls } where fail(paths) sets the paths that
 *          answer 503 from now on (e.g. ["/auth/v1/logout"]; [] = none) and
 *          calls.failed counts the simulated failures
 */
export async function startAuthProxy(targetUrl) {
  const target = new URL(targetUrl);
  const calls = { failed: 0 };
  let failures = [];

  const server = createServer(async (req, res) => {
    const path = req.url ?? "/";
    if (failures.some((prefix) => path.startsWith(prefix))) {
      calls.failed++;
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: 503, message: "Simulated outage (integration test)" }));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = { ...req.headers, host: target.host };
    delete headers["accept-encoding"]; // keep bodies uncompressed, so they can be passed back as they are
    delete headers["content-length"];
    try {
      const upstream = await fetch(new URL(path, target), {
        method: req.method,
        headers,
        body: ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : Buffer.concat(chunks),
        redirect: "manual",
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      const out = {};
      upstream.headers.forEach((value, key) => {
        if (!["content-encoding", "content-length", "transfer-encoding", "connection"].includes(key)) out[key] = value;
      });
      res.writeHead(upstream.status, out);
      res.end(body);
    } catch (error) {
      res.writeHead(502, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: `proxy error: ${error.message}` }));
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    fail: (paths) => {
      failures = [...paths];
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
