import { startaleConnector } from "@startale/app-sdk";
import { http, createConfig } from "wagmi";
import { soneium } from "wagmi/chains";

const rpcUrl =
  process.env.NEXT_PUBLIC_SONEIUM_RPC_URL ?? "https://rpc.soneium.org/";

/**
 * wagmi config wired to the Startale connector.
 *
 * Inside the Startale App the connector routes connections to the user's smart
 * account; outside of it (plain browser) it falls back to the Farcaster wallet
 * provided by the host.
 */
export const config = createConfig({
  chains: [soneium],
  connectors: [startaleConnector()],
  transports: {
    [soneium.id]: http(rpcUrl),
  },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
