// Coalesce bursts and serialize refreshes. A write or drag in progress takes priority.
export function watchLive({refresh, relevant, signedOut, checkSession}) {
  const status = document.querySelector('#live-status');
  let socket, retry, timer;
  let stopped = false;
  let pending = false;
  let boardPending = true;
  let loading = false;
  let delay = 500;

  function schedule(ms = 90) {
    pending = true;
    if (!stopped && !timer && !loading) timer = setTimeout(flush, ms);
  }

  async function flush() {
    timer = null;
    pending = false;
    loading = true;
    const includeBoard = boardPending;
    boardPending = false;
    let wait = 120;
    try {
      if (!await refresh(includeBoard)) {
        pending = true;
        boardPending ||= includeBoard;
      } else if (socket.readyState === WebSocket.OPEN) status.textContent = '';
    } catch {
      if (!stopped) status.textContent = 'Retrying update…';
      pending = true;
      boardPending ||= includeBoard;
      wait = 2000;
    } finally {
      loading = false;
      if (pending) schedule(wait);
    }
  }

  function connect() {
    if (stopped) return;
    const url = new URL('/live', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(url);
    socket.onopen = () => {
      delay = 500;
      boardPending = true;
      schedule();
    };
    socket.onmessage = message => {
      const event = JSON.parse(message.data);
      boardPending ||= relevant(event);
      schedule();
    };
    socket.onclose = async event => {
      if (stopped) return;
      status.textContent = 'Reconnecting…';
      if (event.code === 1008) return signedOut();
      try {
        const valid = await checkSession();
        if (stopped) return;
        if (!valid) return signedOut();
      } catch {
        // Offline. Retry the session and connection together.
      }
      retry = setTimeout(connect, delay);
      delay = Math.min(15000, delay * 2);
    };
  }

  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    clearTimeout(timer);
    socket.close();
    status.textContent = '';
  };
}
