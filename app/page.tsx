"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  decodeEventLog,
  formatUnits,
  parseUnits,
  maxUint256,
  type Hex,
} from "viem";
import {
  useAccount,
  useConnect,
  useDisconnect,
  usePublicClient,
  useReadContract,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";

import {
  addresses,
  crashGameAbi,
  erc20Abi,
  gameRouterAbi,
  TOKEN_DECIMALS,
} from "@/lib/contracts";
import { Starfield } from "@/components/Starfield";

type BetResult = {
  betId: string;
  payout: string;
  outcomes: string[];
};

type RecentEntry = {
  id: string;
  multiplier: number;
  win: boolean;
};

const BET_AMOUNT_PRESETS = ["1", "5", "10", "50", "100"];
const MULTIPLIER_PRESETS = [1.1, 1.5, 2, 5, 10, 50];

// Preset curve, kept fixed and centered inside the chart viewBox (320x200).
// Only the surrounding axis labels rescale — the path itself never changes.
const CURVE_PATH = "M64,168 C140,162 196,112 256,40";
const CURVE_END = { x: 256, y: 40 };

function Chevron({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" className={className} fill="none">
      <path
        d="M3 4.5l3 3 3-3"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function Home() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending: isConnecting } = useConnect();
  const { disconnect } = useDisconnect();
  const publicClient = usePublicClient();

  const [multiplier, setMultiplier] = useState("5");
  const [betCount] = useState("1");
  const [amount, setAmount] = useState("1");

  const [playing, setPlaying] = useState(false);
  const [playTxHash, setPlayTxHash] = useState<Hex | undefined>();
  const [betResult, setBetResult] = useState<BetResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const [tokenMenuOpen, setTokenMenuOpen] = useState(false);
  const [axisMax, setAxisMax] = useState(5);
  const [tickValue, setTickValue] = useState(1);
  const [showAuthModal, setShowAuthModal] = useState(false);

  // ── On-chain reads (client-side, direct RPC) ───────────────
  const { data: balance, refetch: refetchBalance } = useReadContract({
    address: addresses.token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  const { data: allowance, refetch: refetchAllowance } = useReadContract({
    address: addresses.token,
    abi: erc20Abi,
    functionName: "allowance",
    args: address ? [address, addresses.gameRouter] : undefined,
    query: { enabled: !!address },
  });

  const { data: authorizedPlays, refetch: refetchPlays } = useReadContract({
    address: addresses.gameRouter,
    abi: gameRouterAbi,
    functionName: "authorizedPlays",
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  });

  // ── Player-signed writes (approve / authorizePlays) ────────
  const { writeContract, data: playerTxHash, isPending: isWriting } =
    useWriteContract();
  const { isLoading: isConfirming, isSuccess: isPlayerTxConfirmed } =
    useWaitForTransactionReceipt({ hash: playerTxHash });

  useEffect(() => {
    if (isPlayerTxConfirmed) {
      refetchBalance();
      refetchAllowance();
      refetchPlays();
    }
  }, [isPlayerTxConfirmed, refetchBalance, refetchAllowance, refetchPlays]);

  const approve = useCallback(() => {
    writeContract({
      address: addresses.token,
      abi: erc20Abi,
      functionName: "approve",
      args: [addresses.gameRouter, maxUint256],
    });
  }, [writeContract]);

  const authorize100 = useCallback(() => {
    writeContract({
      address: addresses.gameRouter,
      abi: gameRouterAbi,
      functionName: "authorizePlays",
      args: [100n],
    });
    setWalletMenuOpen(false);
    setShowAuthModal(false);
  }, [writeContract]);

  // ── Wait for the delegated-play tx receipt on the client ───
  const { data: playReceipt, isError: isReceiptError, error: receiptError } = useWaitForTransactionReceipt({
    hash: playTxHash,
  });

  // Read via a ref (not a dependency) so changing the multiplier selector
  // after a round settles can't re-trigger this effect and double-push
  // the same result into `recent`.
  const multiplierRef = useRef(multiplier);
  useEffect(() => {
    multiplierRef.current = multiplier;
  }, [multiplier]);

  useEffect(() => {
    if (isReceiptError) {
      setError(receiptError?.message || "Transaction failed to confirm");
      setPlaying(false);
      return;
    }

    if (!playReceipt) return;

    if (playReceipt.status === "reverted") {
      setError("Transaction reverted on-chain");
      setPlaying(false);
      refetchBalance();
      refetchPlays();
      return;
    }

    let betId = "0";
    let payout = "0";
    const outcomes: string[] = [];

    for (const log of playReceipt.logs) {
      try {
        if (log.address.toLowerCase() === addresses.gameRouter.toLowerCase()) {
          const decoded = decodeEventLog({
            abi: gameRouterAbi,
            data: log.data,
            topics: log.topics,
          });
          if (decoded.eventName === "GamePlayedDelegated") {
            const a = decoded.args as unknown as { betId: bigint; payout: bigint };
            betId = a.betId.toString();
            payout = a.payout.toString();
          }
        }

        if (log.address.toLowerCase() === addresses.crashGame.toLowerCase()) {
          const decoded = decodeEventLog({
            abi: crashGameAbi,
            data: log.data,
            topics: log.topics,
          });
          if (decoded.eventName === "BetSettled") {
            const a = decoded.args as unknown as { outcomes: bigint[] };
            for (const o of a.outcomes) outcomes.push(o.toString());
          }
        }
      } catch {
        // not the event we're looking for
      }
    }

    setBetResult({ betId, payout, outcomes });
    setPlaying(false);
    refetchBalance();
    refetchPlays();

    setRecent((prev) => {
      const win = payout !== "0";
      const entries: RecentEntry[] = outcomes.length
        ? outcomes.map((o, i) => ({
            id: `${betId}-${i}`,
            multiplier: Number(o) / 100,
            win,
          }))
        : [{ id: betId, multiplier: Number(multiplierRef.current), win }];
      return [...entries, ...prev].slice(0, 10);
    });
  }, [playReceipt, isReceiptError, receiptError, refetchBalance, refetchPlays]);

  // ── Fire the delegated play via backend ────────────────────
  const play = useCallback(async () => {
    if (!address) return;

    try {
      const parsedAmount = parseUnits(amount, TOKEN_DECIMALS);
      if (balance !== undefined && parsedAmount > (balance as bigint)) {
        setError("Insufficient balance");
        return;
      }
      if (allowance !== undefined && parsedAmount > (allowance as bigint)) {
        setError("Insufficient allowance. Approve & authorize from the wallet menu.");
        return;
      }
      if (authorizedPlays !== undefined && (authorizedPlays as bigint) === 0n) {
        setShowAuthModal(true);
        return;
      }
    } catch {
      setError("Invalid amount");
      return;
    }

    setPlaying(true);
    setBetResult(null);
    setError(null);
    setPlayTxHash(undefined);

    try {
      const res = await fetch("/api/play", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          player: address,
          multiplier: Number(multiplier),
          betCount: Number(betCount),
          amount,
        }),
      });
      const data = await res.json();

      if (data.error) {
        setError(data.error);
        setPlaying(false);
        return;
      }
      setPlayTxHash(data.txHash as Hex);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
      setPlaying(false);
    }
  }, [address, multiplier, betCount, amount, balance, allowance, authorizedPlays]);

  const fmt = (v: bigint | undefined, fractionDigits = 2) =>
    v === undefined
      ? "—"
      : Number(formatUnits(v, TOKEN_DECIMALS)).toLocaleString(undefined, {
          maximumFractionDigits: fractionDigits,
        });

  const shortAddress = address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";

  const setMax = useCallback(() => {
    if (balance !== undefined) {
      setAmount(formatUnits(balance as bigint, TOKEN_DECIMALS));
    }
  }, [balance]);

  // Below 1, step by 0.1 instead of 1 so the amount doesn't jump straight to 0.
  const decrementAmount = useCallback(() => {
    setAmount((a) => {
      const current = Number(a || "0");
      const step = current <= 1 ? 0.1 : 1;
      const next = Math.round((current - step) * 100) / 100;
      return String(Math.max(0.01, next));
    });
  }, []);

  const win = betResult ? betResult.payout !== "0" : null;
  const payoutAmount = betResult ? fmt(BigInt(betResult.payout)) : null;
  const outcomeMultiplier = betResult
    ? betResult.outcomes[0] !== undefined
      ? Number(betResult.outcomes[0]) / 100
      : Number(multiplier)
    : null;

  const busy = isWriting || isConfirming;

  // The chart only animates once we actually know the outcome — while the
  // tx is in flight we just show a blinking "LAUNCHING…" message, instead of
  // a guessed animation that would otherwise race (and look broken against)
  // however long confirmation actually takes.
  const phase: "idle" | "waiting" | "revealed" = playing
    ? "waiting"
    : betResult
      ? "revealed"
      : "idle";
  const showCurve = phase === "revealed";

  // Reveal animation: counts up from 1x to the real outcome over a fixed,
  // predictable duration once the result is known.
  useEffect(() => {
    if (!betResult || outcomeMultiplier === null) return;
    const target = outcomeMultiplier;
    setTickValue(1);
    const start = performance.now();
    const duration = 1200;
    let raf = 0;
    const loop = () => {
      const t = Math.min(1, (performance.now() - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setTickValue(1 + (target - 1) * eased);
      if (t < 1) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [betResult, outcomeMultiplier]);

  const displayMultiplier = phase === "revealed" ? tickValue : Number(multiplier);
  const glowClass = win === true ? "glow-green" : win === false ? "glow-red" : "glow-gold";

  // Idle/waiting stay calm regardless of the selected multiplier. Intensity
  // only ramps up during the reveal, as the counter climbs toward the
  // outcome (it should feel intense only from ~20x onward).
  const starIntensity =
    phase === "revealed" ? Math.min(1, Math.max(0.05, (tickValue - 1) / 49)) : 0.05;
  const starMode = phase === "revealed" ? (win ? "win" : "loss") : "idle";

  // Axis target: idle/waiting window is 1x–5x. The reveal zooms the axis
  // toward the outcome while the curve itself never changes shape.
  const axisTarget = phase === "revealed" ? Math.max(5, tickValue * 1.15) : 5;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setAxisMax((cur) => {
        const next = cur + (axisTarget - cur) * 0.08;
        return Math.abs(next - axisTarget) < 0.02 ? axisTarget : next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [axisTarget]);

  const axisTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => 1 + (axisMax - 1) * f);

  return (
    <main className="relative z-10 mx-auto flex min-h-screen w-full max-w-md flex-col gap-4 p-4 text-[var(--foreground)]">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <div className="relative">
          <button
            onClick={() => setTokenMenuOpen((v) => !v)}
            className="flex h-8 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs font-medium leading-none"
          >
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent-gold)] text-[8px] font-bold text-black">
              $
            </span>
            <span>USDSC</span>
            <span className="text-[var(--muted)]">{fmt(balance as bigint)}</span>
            <Chevron className="h-3 w-3 text-[var(--muted)]" />
          </button>

          {tokenMenuOpen && (
            <div className="absolute left-0 top-full z-10 mt-2 w-48 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-1.5 shadow-xl">
              <button
                onClick={() => setTokenMenuOpen(false)}
                className="flex w-full items-center justify-between rounded-lg bg-[var(--panel-soft)] px-3 py-2 text-left text-sm font-medium"
              >
                <span className="flex items-center gap-2">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[var(--accent-gold)] text-[8px] font-bold text-black">
                    $
                  </span>
                  USDSC
                </span>
                <span className="text-[var(--accent-gold)]">●</span>
              </button>
              <div className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-[var(--muted-2)]">
                <span>USDC.e</span>
                <span className="text-[10px]">Soon</span>
              </div>
              <div className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-[var(--muted-2)]">
                <span>USDT</span>
                <span className="text-[10px]">Soon</span>
              </div>
            </div>
          )}
        </div>

        <div className="relative">
          {isConnected ? (
            <button
              onClick={() => setWalletMenuOpen((v) => !v)}
              className="flex h-8 items-center gap-1.5 rounded-full border border-[var(--accent-gold)]/40 bg-[var(--panel)] px-2.5 text-xs font-medium leading-none text-[var(--accent-gold)]"
            >
              <span>{shortAddress}</span>
              <Chevron className="h-3 w-3" />
            </button>
          ) : (
            <button
              onClick={() => connect({ connector: connectors[0] })}
              disabled={isConnecting}
              className="flex h-8 items-center rounded-full bg-[var(--accent-gold)] px-3.5 text-xs font-semibold leading-none text-black disabled:opacity-50"
            >
              {isConnecting ? "Connecting…" : "Connect"}
            </button>
          )}

          {walletMenuOpen && isConnected && (
            <div className="absolute right-0 top-full z-10 mt-2 w-56 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2 shadow-xl">
              <div className="px-2 py-1 text-xs text-[var(--muted)]">
                Allowance: {allowance !== undefined && (allowance as bigint) > maxUint256 / 2n ? "∞" : fmt(allowance as bigint)}
                {" · "}
                Plays: {authorizedPlays === undefined ? "—" : (authorizedPlays as bigint).toString()}
              </div>
              <button
                onClick={() => {
                  approve();
                  setWalletMenuOpen(false);
                }}
                disabled={busy}
                className="mt-1 w-full rounded-lg px-3 py-2 text-left text-sm text-[var(--foreground)] hover:bg-[var(--panel-soft)] disabled:opacity-50"
              >
                Approve token
              </button>
              <button
                onClick={authorize100}
                disabled={busy}
                className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-[var(--accent-gold)] hover:bg-[var(--panel-soft)] disabled:opacity-50"
              >
                Authorize 100 plays
              </button>
              <button
                onClick={() => {
                  disconnect();
                  setWalletMenuOpen(false);
                }}
                className="w-full rounded-lg px-3 py-2 text-left text-sm text-[var(--muted)] hover:bg-[var(--panel-soft)]"
              >
                Disconnect
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Recent */}
      {recent.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <span className="shrink-0 text-[10px] font-semibold tracking-wide text-[var(--muted)]">
            RECENT
          </span>
          {recent.map((r) => (
            <span
              key={r.id}
              className={`shrink-0 rounded-md px-2 py-1 text-xs font-semibold ${
                r.win
                  ? "bg-[var(--accent-green)]/15 text-[var(--accent-green)]"
                  : "bg-[var(--panel-soft)] text-[var(--muted)]"
              }`}
            >
              {r.multiplier.toFixed(2)}x
            </span>
          ))}
        </div>
      )}

      {/* Chart */}
      <div className="relative h-72 overflow-hidden rounded-2xl border border-[var(--border-gold)] bg-[var(--panel)]">
        <Starfield intensity={starIntensity} mode={starMode} />
        <svg viewBox="0 0 320 200" className="absolute inset-0 h-full w-full">
          <defs>
            <filter id="neonGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
            </filter>
          </defs>
          {axisTicks.map((v, i) => (
            <g key={i}>
              <line
                x1={36}
                y1={184 - i * 42}
                x2={310}
                y2={184 - i * 42}
                stroke="rgba(255,255,255,0.08)"
                strokeDasharray="3 4"
              />
              <text x={4} y={188 - i * 42} fontSize="10" fontWeight={600} fill="var(--muted)">
                {v.toFixed(1)}x
              </text>
            </g>
          ))}
          <path
            d={CURVE_PATH}
            fill="none"
            stroke="var(--chart-line)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={1000}
            style={{
              opacity: showCurve ? 0.5 : 0,
              strokeDashoffset: showCurve ? 0 : 1000,
              transition: "stroke-dashoffset 1.1s ease-out, opacity 0.4s ease-out",
            }}
            filter="url(#neonGlow)"
          />
          <path
            d={CURVE_PATH}
            fill="none"
            stroke="var(--chart-line)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={1000}
            style={{
              strokeDashoffset: showCurve ? 0 : 1000,
              transition: "stroke-dashoffset 1.1s ease-out",
            }}
          />
          <circle
            cx={CURVE_END.x}
            cy={CURVE_END.y}
            r={7}
            fill="var(--chart-line)"
            opacity={showCurve ? 0.35 : 0}
            style={{ transition: "opacity 0.4s ease-out 0.9s" }}
            filter="url(#neonGlow)"
          />
          <circle
            cx={CURVE_END.x}
            cy={CURVE_END.y}
            r={4}
            fill="var(--chart-line)"
            opacity={showCurve ? 1 : 0}
            style={{ transition: "opacity 0.4s ease-out 0.9s" }}
          />
        </svg>

        {phase === "waiting" && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-gold-metal animate-pulse text-lg font-bold tracking-widest">
              LAUNCHING…
            </span>
          </div>
        )}

        {phase === "revealed" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            <span className={`text-4xl font-extrabold text-white ${glowClass}`}>
              {displayMultiplier.toFixed(2)}x
            </span>
            {win !== null && (
              <>
                <span
                  className={`text-sm font-bold ${
                    win ? "text-[var(--accent-green)]" : "text-[var(--accent-red)]"
                  }`}
                >
                  {win ? "WIN" : "LOSS"}
                </span>
                {win && (
                  <span className="text-xs font-medium text-[var(--accent-green)]">
                    +{payoutAmount} USDSC
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Bet controls */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[var(--border-gold)] bg-[var(--panel)] p-3">
          <p className="text-gold-metal mb-2 text-[10px] font-bold tracking-wide">
            BET AMOUNT
          </p>
          <div className="mb-2 flex h-12 items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3">
            <span className="flex items-center gap-1 text-base font-semibold">
              <span className="text-[var(--accent-gold)]">$</span>
              {amount}
            </span>
            <div className="flex flex-col gap-0.5 text-[var(--muted)]">
              <button
                onClick={() => setAmount((a) => String(Number(a || "0") + 1))}
              >
                <Chevron className="h-3 w-3 rotate-180" />
              </button>
              <button onClick={decrementAmount}>
                <Chevron className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {BET_AMOUNT_PRESETS.map((v) => (
              <button
                key={v}
                onClick={() => setAmount(v)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium ${
                  amount === v
                    ? "border-[var(--accent-gold)] bg-[var(--accent-gold)]/10 text-[var(--accent-gold)]"
                    : "border-[var(--border)] bg-[var(--panel-soft)] text-[var(--foreground)]"
                }`}
              >
                {v}
              </button>
            ))}
            <button
              onClick={setMax}
              className="rounded-lg border border-[var(--border)] bg-[var(--panel-soft)] px-2 py-1.5 text-xs font-medium text-[var(--foreground)]"
            >
              MAX
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-gold)] bg-[var(--panel)] p-3">
          <p className="text-gold-metal mb-2 text-[10px] font-bold tracking-wide">
            MULTIPLIER
          </p>
          <div className="mb-2 flex h-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel-soft)] px-3 text-base font-semibold">
            {Number(multiplier).toFixed(2)}x
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MULTIPLIER_PRESETS.map((v) => (
              <button
                key={v}
                onClick={() => setMultiplier(String(v))}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium ${
                  Number(multiplier) === v
                    ? "border-[var(--accent-gold)] bg-[var(--accent-gold)]/10 text-[var(--accent-gold)]"
                    : "border-[var(--border)] bg-[var(--panel-soft)] text-[var(--foreground)]"
                }`}
              >
                {v.toFixed(2)}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Launch */}
      <button
        onClick={play}
        disabled={!isConnected || playing}
        className="btn-launch flex w-full items-center justify-center rounded-2xl py-4 text-lg font-bold tracking-wide"
      >
        <span className="text-gold-metal">{playing ? "LAUNCHING…" : "LAUNCH"}</span>
      </button>

      {error && (
        <p className="text-center text-sm text-[var(--accent-red)]">{error}</p>
      )}
      {playing && playTxHash && (
        <p className="text-center text-xs text-[var(--muted)]">
          Confirming {playTxHash.slice(0, 10)}…
        </p>
      )}

      {showAuthModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-xs rounded-2xl border border-[var(--border-gold)] bg-[var(--panel)] p-5 text-center shadow-xl">
            <p className="mb-4 text-sm text-[var(--foreground)]">
              No authorized plays. Authorize from the wallet menu.
            </p>
            <button
              onClick={authorize100}
              disabled={busy}
              className="btn-launch w-full rounded-xl py-3 text-sm font-bold disabled:opacity-50"
            >
              <span className="text-gold-metal">
                {busy ? "Approving…" : "Approve 100 tx"}
              </span>
            </button>
            <button
              onClick={() => setShowAuthModal(false)}
              className="mt-3 text-xs text-[var(--muted)]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
