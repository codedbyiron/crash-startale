import type { Abi, Address } from "viem";
import { soneium } from "wagmi/chains";

import deployed from "@/public/deployed_addresses.json";
import gameRouterArtifact from "@/public/ABIS/GameRouter.json";
import crashGameArtifact from "@/public/ABIS/CrashGame.json";
import treasuryArtifact from "@/public/ABIS/Treasury.json";

/** Soneium mainnet. Chain ID 1868. */
export const chain = soneium;

export const addresses = {
  treasury: deployed.Treasury as Address,
  crashGame: deployed.CrashGame as Address,
  gameRouter: deployed.GameRouter as Address,
  /** Token used for betting (USDSC). */
  token: deployed.USDSC as Address,
} as const;

export const gameRouterAbi = gameRouterArtifact.abi as Abi;
export const crashGameAbi = crashGameArtifact.abi as Abi;
export const treasuryAbi = treasuryArtifact.abi as Abi;

/** USDSC uses 6 decimals. */
export const TOKEN_DECIMALS = 6;

/** Minimal ERC-20 ABI for approve / allowance / balance / decimals. */
export const erc20Abi = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const satisfies Abi;
