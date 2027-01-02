// Keeps a test browser context on the disposable local server.
// The pages ask Google for web fonts. Any context.route() turns the browser cache off, so the fonts are
// fetched again on every page load, and one unanswered font request keeps "networkidle" waiting until it times out.
// Inter comes from the repository's own copy instead. The fallback font is narrower, so with it the layout checks
// could pass text that does not fit.
const inter = base => [400, 500, 600, 700].map(weight =>
  `@font-face{font-family:Inter;font-weight:${weight};font-display:swap;src:url(${base}/zenithstatic/fonts/inter/inter-${weight}.ttf)}`).join('');
module.exports = async function localOnly(context, base) {
  await context.route(url => /^https?:$/.test(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname), route =>
    route.request().url().includes('family=Inter') ? route.fulfill({contentType: 'text/css', body: inter(base)}) : route.abort());
  context.on('page', page => {
    const open = new Set();
    page.on('request', request => open.add(request));
    for (const event of ['requestfinished', 'requestfailed']) page.on(event, request => open.delete(request));
    for (const name of ['goto', 'reload', 'waitForLoadState', 'waitForNavigation']) {
      const original = page[name].bind(page);
      page[name] = (...args) => original(...args).catch(error => {
        if (error.name === 'TimeoutError') console.error(`${name} timed out. Still open: ${[...open].map(request => request.url().split('?')[0]).join(', ') || 'none'}`);
        throw error;
      });
    }
  });
  return context;
};
