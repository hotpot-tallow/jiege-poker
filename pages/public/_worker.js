// A service binding keeps both the browser and the launcher off workers.dev.
// Let the browser follow the gateway's 302 so the game and Socket.IO share
// the tunnel origin. The gateway validates credentials and the live instance.
export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url)
    const target = new URL('https://gateway.internal/')
    const headers = new Headers()
    if (pathname === '/' && ['GET', 'HEAD'].includes(request.method)) {
      const room = searchParams.get('room')
      if (room && /^\d{6}$/.test(room)) target.searchParams.set('room', room)
    } else if (pathname === '/_lobby' && request.method === 'PUT') {
      target.pathname = pathname
      for (const name of ['Authorization', 'X-Game-Origin', 'X-Game-Instance']) {
        const value = request.headers.get(name)
        if (value) headers.set(name, value)
      }
    } else {
      return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    }
    return env.GATEWAY.fetch(new Request(target, {
      method: request.method, headers, redirect: 'manual',
    }))
  },
}
