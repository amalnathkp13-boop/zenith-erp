// Keeps a test browser context on the disposable local server.
// The pages ask Google for web fonts. Any context.route() turns the browser cache off, so the fonts are
// fetched again on every page load, and one unanswered font request keeps "networkidle" waiting until it times out.
module.exports = async function localOnly(context) {
  await context.route(url => /^https?:$/.test(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort());
  context.on('page', page => {
    const open = new Set();
    page.on('request', request => open.add(request));
    for (const event of ['requestfinished', 'requestfailed']) page.on(event, request => open.delete(request));
    for (const name of ['goto', 'reload', 'waitForLoadState']) {
      const original = page[name].bind(page);
      page[name] = (...args) => original(...args).catch(error => {
        if (error.name === 'TimeoutError') console.error(`${name} timed out. Still open: ${[...open].map(request => request.url().split('?')[0]).join(', ') || 'none'}`);
        throw error;
      });
    }
  });
  return context;
};
