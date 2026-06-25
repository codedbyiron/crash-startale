import "server-only";

import { encodeFunctionData, type Address, type Hex } from "viem";
import { soneium } from "wagmi/chains";

import { addresses, gameRouterAbi } from "@/lib/contracts";
import { getCallerWalletClient } from "./chain";

const DELEGATED_PLAY_GAS_LIMIT = 500_000n;

/**
 * Fire the delegated play tx and return the hash immediately.
 * The client is responsible for waiting on the receipt and parsing events.
 */
export async function playCrashDelegated(params: {
  player: Address;
  gameChoice: Hex;
  amount: bigint;
  seed: bigint;
  playCode: Hex;
}): Promise<Hex> {
  const wallet = getCallerWalletClient();

  console.log("[Service playCrashDelegated] Preparing tx with params:", {
    player: params.player,
    gameChoice: params.gameChoice,
    amount: params.amount.toString(),
    seed: params.seed.toString(),
    playCode: params.playCode,
  });

  const data = encodeFunctionData({
    abi: gameRouterAbi,
    functionName: "playGameDelegated",
    args: [
      addresses.crashGame,
      params.player,
      addresses.token,
      params.amount,
      params.gameChoice,
      params.seed,
      params.playCode,
    ],
  });

  console.log("[Service playCrashDelegated] Sending transaction to GameRouter:", addresses.gameRouter);
  
  const txHash = await wallet.sendTransaction({
    account: wallet.account!,
    chain: soneium,
    to: addresses.gameRouter,
    data,
    gas: DELEGATED_PLAY_GAS_LIMIT,
  });

  console.log("[Service playCrashDelegated] Transaction sent successfully. Hash:", txHash);

  return txHash;
}
