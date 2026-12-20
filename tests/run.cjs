// Runs each test against its own local copy of the app (`wrangler dev`) with
// a fresh, empty database, so tests never touch the real hotel data.
//   npm test                 every test
//   node tests/run.cjs api   one test (tests/api.cjs)
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const wrangler = path.join(root, "node_modules", ".bin", "wrangler");
const env = { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" };
const tests = process.argv.slice(2).length ? process.argv.slice(2) : ["api", "test", "auth"];

async function start(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "icon-hotel-test-"));
  execFileSync(wrangler, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", dir], { cwd: root, env, stdio: "ignore" });
  const server = spawn(wrangler, ["dev", "--local", "--persist-to", dir, "--port", String(port), "--ip", "127.0.0.1", "--show-interactive-dev-session=false"], { cwd: root, env, stdio: "ignore" });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(url + "/api/state")).status === 401) return { server, url, dir };
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  server.kill();
  throw Error("The local server did not start");
}

(async () => {
  let failed = false;
  for (const [i, name] of tests.entries()) {
    const { server, url, dir } = await start(8790 + i);
    try {
      execFileSync(process.execPath, [path.join(__dirname, name + ".cjs")], {
        cwd: root,
        env: { ...process.env, BASE_URL: url },
        stdio: "inherit",
      });
    } catch {
      failed = true;
      console.error(`✗ ${name} failed`);
    } finally {
      server.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  process.exit(failed ? 1 : 0);
})();
