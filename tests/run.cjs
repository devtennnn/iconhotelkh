// Runs each test against its own local copy of the app (`wrangler dev`) with
// a fresh, empty database, so tests never touch the real hotel data. Telegram
// is replaced by a stand-in on port 8899 (see tests/attendance.cjs).
//   npm test                 every test
//   node tests/run.cjs api   one test (tests/api.cjs)
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const wrangler = path.join(root, "node_modules", ".bin", "wrangler");
const env = { ...process.env, WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false" };
const tests = process.argv.slice(2).length ? process.argv.slice(2) : ["api", "test", "auth", "attendance"];

async function start(port) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "icon-hotel-test-"));
  execFileSync(wrangler, ["d1", "migrations", "apply", "DB", "--local", "--persist-to", dir], { cwd: root, env, stdio: "ignore" });
  const server = spawn(wrangler, ["dev", "--local", "--persist-to", dir, "--port", String(port), "--ip", "127.0.0.1", "--show-interactive-dev-session=false", "--var", "TELEGRAM_BOT_TOKEN:test-token", "--var", "TELEGRAM_API:http://127.0.0.1:8899"], { cwd: root, env, stdio: "ignore" });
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
  const results = await Promise.all(
    tests.map(async (name, i) => {
      const { server, url, dir } = await start(8790 + i);
      try {
        return await new Promise((done) =>
          spawn(process.execPath, [path.join(__dirname, name + ".cjs")], {
            cwd: root,
            env: { ...process.env, BASE_URL: url },
            stdio: "inherit",
          }).on("exit", (code) => {
            if (code !== 0) console.error(`✗ ${name} failed`);
            done(code === 0);
          }),
        );
      } finally {
        server.kill();
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }),
  );
  process.exit(results.every(Boolean) ? 0 : 1);
})();
