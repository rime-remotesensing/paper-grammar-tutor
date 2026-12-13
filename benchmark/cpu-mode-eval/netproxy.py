"""HTTP proxy for a browser check of a second stack (e.g. a CPU-mode stack run beside the product).

The app calls its services on fixed local ports (web/src/config/settings.ts). Run inside the second
stack's compose network and give Chrome --proxy-server=127.0.0.1:<published port> with
--proxy-bypass-list=<-loopback>: each request to 127.0.0.1 / localhost:<port> goes to the service that
PGT_PROXY_MAP names for that port, in that network.

  docker run -d --name pgt-cputest-proxy --network pgt-cputest_default -p 127.0.0.1:18888:18888 \
    -e PGT_PROXY_MAP="5173=web:80,8008=paddle-ocr:8008,8009=pymupdf-layout:8009,8010=stanza-syntax:8010,11434=ollama:11434,11436=ollama-translate:11434" \
    -v <this dir>:/proxy:ro --entrypoint python <any image with Python 3> /proxy/netproxy.py

One request per connection (Connection: close), so a reused browser connection never mixes services.
Only the Python standard library is used.
"""

import asyncio
import os

LISTEN_PORT = int(os.environ.get("PGT_PROXY_PORT", "18888"))
TARGETS = {
    int(port): (host.rsplit(":", 1)[0], int(host.rsplit(":", 1)[1]))
    for port, host in (pair.split("=", 1) for pair in os.environ["PGT_PROXY_MAP"].split(",") if pair)
}


async def pipe(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
    except (ConnectionError, asyncio.CancelledError):
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


async def handle(client_reader: asyncio.StreamReader, client_writer: asyncio.StreamWriter) -> None:
    try:
        head = await client_reader.readuntil(b"\r\n\r\n")
    except (asyncio.IncompleteReadError, asyncio.LimitOverrunError, ConnectionError):
        client_writer.close()
        return
    lines = head.decode("latin-1").split("\r\n")
    method, target, version = lines[0].split(" ", 2)
    if method == "CONNECT" or not target.startswith("http://"):
        client_writer.write(b"HTTP/1.1 405 Method Not Allowed\r\nConnection: close\r\n\r\n")
        await client_writer.drain()
        client_writer.close()
        return
    hostport, _, path = target[len("http://"):].partition("/")
    host, _, port = hostport.partition(":")
    mapped = TARGETS.get(int(port or 80)) if host in ("127.0.0.1", "localhost") else None
    if mapped is None:
        client_writer.write(b"HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
        await client_writer.drain()
        client_writer.close()
        return
    headers = [h for h in lines[1:] if h and not h.lower().startswith(("proxy-connection:", "connection:", "keep-alive:"))]
    request = f"{method} /{path} {version}\r\n" + "".join(f"{h}\r\n" for h in headers) + "Connection: close\r\n\r\n"
    try:
        upstream_reader, upstream_writer = await asyncio.open_connection(*mapped)
    except OSError:
        client_writer.write(b"HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
        await client_writer.drain()
        client_writer.close()
        return
    upstream_writer.write(request.encode("latin-1"))
    await upstream_writer.drain()
    await asyncio.gather(pipe(client_reader, upstream_writer), pipe(upstream_reader, client_writer))


async def main() -> None:
    server = await asyncio.start_server(handle, "0.0.0.0", LISTEN_PORT)
    print(f"proxy on :{LISTEN_PORT} -> {TARGETS}", flush=True)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    asyncio.run(main())
