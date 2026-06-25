import { encodeAbiParameters, parseUnits, type Hex } from "viem";

import { TOKEN_DECIMALS } from "./contracts";

/**
 * Crash multipliers are expressed in basis of 100 on-chain:
 *   100  = 1.00x  (minimum, exclusive lower bound)
 *   200  = 2.00x
 *   10000 = 100.00x (maximum)
 */
export const MIN_MULTIPLIER = 100;
export const MAX_MULTIPLIER = 10_000;

/** Convert a human multiplier (e.g. 2.5) to the on-chain integer (e.g. 250). */
export function toMultiplierInt(multiplier: number): number {
  return Math.round(multiplier * 100);
}

/** Convert the on-chain integer (e.g. 250) back to a human multiplier (e.g. 2.5). */
export function fromMultiplierInt(value: number | bigint): number {
  return Number(value) / 100;
}

/** Parse a human token amount (e.g. "1.5") into base units. */
export function toTokenUnits(amount: string | number): bigint {
  return parseUnits(String(amount), TOKEN_DECIMALS);
}

/**
 * Encode the CrashGame `gameChoice` = abi.encode(uint256 multiplierChoice, uint16 betCount).
 * `multiplierInt` must already be in basis of 100.
 */
export function encodeCrashChoice(multiplierInt: number, betCount: number): Hex {
  return encodeAbiParameters(
    [
      { name: "multiplierChoice", type: "uint256" },
      { name: "betCount", type: "uint16" },
    ],
    [BigInt(multiplierInt), betCount],
  );
}

/** Generate a random uint256 seed for the roll. */
export function randomSeed(): bigint {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let hex = "0x";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return BigInt(hex);
}

/** Generate a random bytes32 play code used to correlate the delegated play. */
export function randomPlayCode(): Hex {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let hex = "0x";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex as Hex;
}
