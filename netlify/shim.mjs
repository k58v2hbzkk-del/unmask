// Lets the same request handler run as a Netlify Function (wakes on demand, nothing kept running).
export const toFetch = (handler) => async (request) => {
  const url = new URL(request.url), body = ['GET', 'HEAD'].includes(request.method) ? null : Buffer.from(await request.arrayBuffer())
  return new Promise((done) => {
    let status = 200, headers = {}, ended = false
    const on = {}
    const req = {
      method: request.method, url: url.pathname + url.search, headers: Object.fromEntries(request.headers), socket: { remoteAddress: '' }, destroy() {},
      on(name, fn) { on[name] = fn; if (name === 'end') queueMicrotask(() => { if (body?.length) on.data?.(body); fn() }); return req },
      async *[Symbol.asyncIterator]() { if (body?.length) yield body },
    }
    const res = {
      writeHead(s, h = {}) { status = s; headers = { ...headers, ...h }; return res },
      setHeader(k, v) { headers[k] = v },
      end(b) { if (ended) return; ended = true; done(new Response(status === 204 ? null : b ?? null, { status, headers })) },
    }
    Promise.resolve(handler(req, res)).catch((e) => res.writeHead(500, { 'content-type': 'application/json' }) && res.end(JSON.stringify({ error: 'Something failed.' })))
  })
}
