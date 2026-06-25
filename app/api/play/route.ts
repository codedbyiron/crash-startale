import { NextResponse } from "next/server";
import { isAddress, type Address } from "viem";

import {
  encodeCrashChoice,
  MAX_MULTIPLIER,
  MIN_MULTIPLIER,
  randomPlayCode,
  randomSeed,
  toMultiplierInt,
  toTokenUnits,
} from "@/lib/crash";
import { playCrashDelegated } from "@/lib/server/crashService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PlayBody = {
  player?: string;
  multiplier?: number;
  betCount?: number;
  amount?: string | number;
};

export async function POST(request: Request) {
  let body: PlayBody;
  try {
    body = await request.json();
    console.log("[API /play] Received request body:", body);
  } catch {
    console.error("[API /play] Failed to parse JSON body");
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { player, multiplier, betCount = 1, amount } = body;

  if (!player || !isAddress(player)) {
    console.error("[API /play] Validation failed: Invalid player address", player);
    return NextResponse.json({ error: "Invalid player address" }, { status: 400 });
  }
  if (typeof multiplier !== "number" || Number.isNaN(multiplier)) {
    console.error("[API /play] Validation failed: Invalid multiplier", multiplier);
    return NextResponse.json({ error: "Invalid multiplier" }, { status: 400 });
  }
  if (!Number.isInteger(betCount) || betCount < 1 || betCount > 65535) {
    console.error("[API /play] Validation failed: Invalid betCount", betCount);
    return NextResponse.json({ error: "Invalid betCount" }, { status: 400 });
  }
  if (amount === undefined || amount === null || Number(amount) <= 0) {
    console.error("[API /play] Validation failed: Invalid amount", amount);
    return NextResponse.json({ error: "Invalid amount" }, { status: 400 });
  }

  const multiplierInt = toMultiplierInt(multiplier);
  if (multiplierInt <= MIN_MULTIPLIER || multiplierInt > MAX_MULTIPLIER) {
    console.error("[API /play] Validation failed: Multiplier out of range", multiplierInt);
    return NextResponse.json({ error: "Multiplier out of range" }, { status: 400 });
  }

  try {
    console.log("[API /play] Validation passed. Encoding choice and calling crashService...");
    const txHash = await playCrashDelegated({
      player: player as Address,
      gameChoice: encodeCrashChoice(multiplierInt, betCount),
      amount: toTokenUnits(amount),
      seed: randomSeed(),
      playCode: randomPlayCode(),
    });

    console.log("[API /play] Successfully executed playCrashDelegated. txHash:", txHash);
    return NextResponse.json({ txHash });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[API /play] Error executing delegated play:", message, err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
