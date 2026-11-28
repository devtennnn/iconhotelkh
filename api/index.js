// Vercel entrypoint. vercel.json rewrites every request to /api?__p=<original path>,
// so restore the original URL before handing the request to the app.
const handler = require('../server.js');
module.exports = (req, res) => {
  if ((req.headers['x-debug-route'] || '') === '1') { res.setHeader('content-type','application/json'); return res.end(JSON.stringify({ url: req.url, method: req.method, h: Object.fromEntries(Object.entries(req.headers).filter(([k]) => /vercel|forward|matched|path/i.test(k))) })); }
  const u = new URL(req.url, 'http://x');
  const p = u.searchParams.get('__p');
  if (p !== null) {
    u.searchParams.delete('__p');
    const qs = u.searchParams.toString();
    req.url = '/' + p.replace(/^\/+/, '') + (qs ? '?' + qs : '');
  }
  return handler(req, res);
};
