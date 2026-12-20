const { chromium } = require("playwright");
(async () => {
  let browser = await chromium.launch({ channel: "chrome" });
  try {
    let p = await browser.newPage();
    p.on("pageerror", console.error);
    await p.goto(
      "file://" + process.cwd() + "/" + (process.env.ENTRY || "public/index.html"),
    );
    // A new browser profile starts with first-time admin setup.
    await p.fill(".loginCard [name=name]", "Preview Admin");
    await p.fill(".loginCard [name=username]", "admin");
    await p.fill(".loginCard [name=password]", "preview-pass-1");
    await p.fill(".loginCard [name=confirm]", "preview-pass-1");
    await p.locator(".loginCard .primary").click();
    await p.locator("main").waitFor();
    for (const width of [1366, 390, 1024, 768, 375]) {
      await p.setViewportSize({ width, height: 850 });
      await p.evaluate(() => document.fonts.ready);
      console.log(width, await p.evaluate(() => document.body.scrollWidth));
      if ([1366, 390].includes(width))
        await p.screenshot({
          path:
            "/private/tmp/icon-" +
            (process.env.ENTRY || "public/index.html").replace(/\W+/g, "-") +
            width +
            ".png",
        });
    }
  } finally {
    await browser.close();
  }
})();
