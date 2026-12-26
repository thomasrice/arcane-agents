export interface TerminalInput {
  send: (data: string) => void;
  /** Sends text that isn't ready yet. Anything typed meanwhile waits, so Enter can't overtake it. */
  sendWhenReady: (data: Promise<string>) => void;
}

/** Input for one terminal connection, delivered in the order it was given. */
export function createTerminalInput(socket: WebSocket): TerminalInput {
  let waiting: Promise<void> | undefined;

  const deliver = (data: string): void => {
    if (data.length > 0 && socket.readyState === WebSocket.OPEN) {
      socket.send(data);
    }
  };

  const queue = (data: string | Promise<string>): void => {
    const current = Promise.all([data, waiting]).then(([text]) => {
      deliver(text);
      if (waiting === current) {
        waiting = undefined;
      }
    });
    waiting = current;
  };

  return {
    send: (data) => (waiting ? queue(data) : deliver(data)),
    sendWhenReady: queue
  };
}
