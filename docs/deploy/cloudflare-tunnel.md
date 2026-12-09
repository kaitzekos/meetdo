# Public HTTPS with Cloudflare Tunnel

Some chat connectors, such as the Zoom and Teams webhooks, need meetdo to be reachable on a public HTTPS address. If meetdo runs on a laptop or a server without a public IP, Cloudflare Tunnel gives it one. `cloudflared` makes an outbound connection to Cloudflare, so you do not need to open ports or set up certificates.

The easiest way needs no setup at all: on the computer meetdo runs on, in the dashboard, open **Links and settings** and press **Share publicly**. meetdo starts a quick tunnel for you (it downloads `cloudflared` the first time, and the Docker image already has it) and switches every join link and QR code to the new address. Like any quick tunnel, the address changes each time you share.

To run a tunnel yourself, there are two ways.

## Quick tunnel (testing only)

No Cloudflare account needed. With meetdo running on port 3000:

```sh
docker run --rm --network host cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://localhost:3000
```

Or, with `cloudflared` installed on the machine:

```sh
cloudflared tunnel --url http://localhost:3000
```

It prints an address like `https://random-words.trycloudflare.com`. That address changes every time you restart the tunnel, so you have to update `PUBLIC_URL` and every webhook URL you registered with Zoom or Teams. Use a named tunnel for real events.

`--network host` only works on Linux. On Docker Desktop, use `--url http://host.docker.internal:3000` instead.

## Named tunnel with Docker Compose

You need a Cloudflare account and a domain whose DNS is on Cloudflare.

1. In the Cloudflare dashboard, open Zero Trust, then Networks, then Tunnels. Create a tunnel of type Cloudflared.
2. When it asks how to run the connector, pick Docker and copy the token from the command it shows (the long value after `--token`).
3. Add a public hostname, for example `meetdo.example.org`. Set the service type to `HTTP` and the URL to `meetdo:3000`. `meetdo` is the Compose service name, so `cloudflared` reaches it over the Compose network.
4. Put these in `.env`:

   ```sh
   TUNNEL_TOKEN=the-token-you-copied
   PUBLIC_URL=https://meetdo.example.org
   TRUST_PROXY=1
   MEETDO_PORT=127.0.0.1:3000
   ```

   `MEETDO_PORT=127.0.0.1:3000` keeps port 3000 open on the machine itself but not on the network. Everyone else comes in through the tunnel. See the next section for why that matters with `TRUST_PROXY`.

5. Start both services:

   ```sh
   docker compose --profile tunnel up -d
   ```

Open `https://meetdo.example.org`. The webhook URLs that meetdo shows in an event's connector settings now start with your public address.

If `cloudflared` runs outside Compose (installed on the host), point the public hostname at `localhost:3000` instead of `meetdo:3000`.

## TRUST_PROXY

meetdo uses the client's address to rate limit audience actions such as nominations. Behind a proxy or tunnel, every request arrives from the proxy, so meetdo has to read the real address from the `X-Forwarded-For` header. `TRUST_PROXY` tells it when that header can be believed.

| Value                                          | Meaning                                                                                              | Use it when                                                                                                                                                                  |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| unset (or `false`)                             | Ignore `X-Forwarded-For`. Use the address of the connection.                                         | Clients connect to meetdo directly. This is the default.                                                                                                                     |
| `true`                                         | Trust every hop. The client address is the first entry in `X-Forwarded-For`.                         | Only when every request goes through a proxy you control and that proxy replaces any `X-Forwarded-For` header the client sent. Otherwise clients can pick their own address. |
| a number, such as `1`                          | Trust that many proxies in front of meetdo. With `1`, the address the nearest proxy reports is used. | You know how many proxies sit in front. One tunnel or one reverse proxy is `1`. A CDN in front of a reverse proxy is `2`.                                                    |
| a comma list, such as `10.0.0.5,172.16.0.0/12` | Trust only proxies at these IP addresses or CIDR ranges.                                             | Your proxies have fixed addresses. This is the strictest option.                                                                                                             |

With Cloudflare Tunnel, use `TRUST_PROXY=1`. Cloudflare puts the visitor's address in `X-Forwarded-For` and `cloudflared` is the one hop in front of meetdo.

Any trust setting means meetdo believes the header from whoever connects. If people can also reach port 3000 directly, they can send a fake `X-Forwarded-For` and pick their own address. So when you trust a proxy, make sure the proxy is the only way in. With Compose, `MEETDO_PORT=127.0.0.1:3000` does that.

An invalid entry in the list (not an IP address or CIDR range) stops the server on start with an error that names the entry.
