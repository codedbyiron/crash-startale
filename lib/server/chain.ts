import "server-only";

import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { soneium } from "wagmi/chains";

const rpcUrl = process.env.SONEIUM_RPC_URL ?? "https://rpc.soneium.org/";

let cached: ReturnType<typeof createWalletClient> | undefined;

/**
 * Wallet client backed by the caller private key (PRIVATE_WALLET_KEY_1).
 * Server-only — the key never reaches the browser.
 */
export function getCallerWalletClient() {
  if (cached) return cached;

  const raw = process.env.PRIVATE_WALLET_KEY_1;
  if (!raw) {
    throw new Error("PRIVATE_WALLET_KEY_1 is not set in the environment.");
  }

  const pk = (raw.startsWith("0x") ? raw : `0x${raw}`) as Hex;

  cached = createWalletClient({
    account: privateKeyToAccount(pk),
    chain: soneium,
    transport: http(rpcUrl),
  });

  return cached;
}
