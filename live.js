import { WebSocketServer, WebSocket } from 'ws';

// Sockets only carry invalidations. Board contents still go through the authenticated API.
export function createLive(sessionToken, sessionUser) {
  const sockets = new WebSocketServer({noServer:true, maxPayload:1024});
  const clients = new Map();

  function valid(socket, client) {
    if (socket.readyState !== WebSocket.OPEN) return false;
    if (sessionUser.get(client.token, Date.now())?.id === client.id) return true;
    socket.close(1008, 'Session ended');
    return false;
  }

  function send(userIds, event) {
    const recipients = new Set(userIds);
    const payload = JSON.stringify(event);
    for (const [socket, client] of clients) {
      if (!recipients.has(client.id) || !valid(socket, client)) continue;
      if (socket.bufferedAmount > 65536) socket.terminate();
      else socket.send(payload);
    }
  }

  function signOut(token) {
    for (const [socket, client] of clients) {
      if (client.token === token) socket.close(1008, 'Session ended');
    }
  }

  function attach(server) {
    server.on('upgrade', (req, socket, head) => {
      function reject(status) {
        socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      }
      socket.on('error', () => socket.destroy());
      if (req.url !== '/live' || req.headers.origin !== 'http://' + req.headers.host) {
        return reject('403 Forbidden');
      }
      const token = sessionToken(req);
      const user = sessionUser.get(token, Date.now());
      if (!user) return reject('401 Unauthorized');
      sockets.handleUpgrade(req, socket, head, ws => {
        const client = {id:user.id, token, alive:true};
        clients.set(ws, client);
        ws.on('close', () => clients.delete(ws));
        ws.on('error', () => ws.terminate());
        ws.on('message', () => ws.close(1008, 'Read-only connection'));
        ws.on('pong', () => { client.alive = true; });
      });
    });
    const heartbeat = setInterval(() => {
      for (const [socket, client] of clients) {
        if (!client.alive) socket.terminate();
        else if (valid(socket, client)) {
          client.alive = false;
          socket.ping();
        }
      }
    }, 30000);
    heartbeat.unref();
    server.on('close', () => {
      clearInterval(heartbeat);
      sockets.close();
    });
  }

  return {send, signOut, attach};
}
