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
  useWatchContractEvent,
  useWriteContract,
} from "wagmi";
import { ChevronDown, ChevronUp, CircleDollarSign, Rocket } from "lucide-react";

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
};

const BET_AMOUNT_PRESETS = ["1", "5", "10", "50", "100"];
const MULTIPLIER_PRESETS = [1.1, 1.5, 2, 5, 10, 50];

// Curve geometry, expressed as fractions of the chart's actual pixel size
// (measured live) instead of a fixed viewBox — this keeps grid text and dots
// perfectly round/undistorted no matter how tall or wide the panel is.
const CURVE_START_X_FRAC = 0.18;
const CURVE_END_X_FRAC = 0.85;

// Maps a multiplier value to its vertical position on the current axis
// scale (1x..axisMax), using the same mapping as the gridlines below — this
// is what makes the curve's resting point actually reflect the real
// outcome instead of a fixed decorative spot.
function valueToYFrac(value: number, axisMax: number): number {
  if (axisMax <= 1) return 0.92;
  const t = Math.min(1, Math.max(0, (value - 1) / (axisMax - 1)));
  return 0.92 - t * 0.84;
}

// 10x and 50x read cleaner without trailing zeros; everything else keeps 2 decimals.
function formatMultiplier(v: number): string {
  return v >= 10 ? v.toFixed(0) : v.toFixed(2);
}

const CHIP_SELECTED = "bg-select-gradient border-transparent text-white";
const CHIP_UNSELECTED = "border-[var(--border-gold)] bg-[var(--panel-soft)]";

// Every settled bet from every player, used to feed the permanent "Recent" strip.
function logsToEntries(
  logs: readonly {
    transactionHash: Hex | null;
    logIndex: number | null;
    args?: unknown;
  }[],
): RecentEntry[] {
  return logs.flatMap((log) => {
    const { outcomes } = (log.args ?? {}) as { outcomes?: readonly bigint[] };
    return (outcomes ?? []).map((o, i) => ({
      id: `${log.transactionHash}-${log.logIndex}-${i}`,
      multiplier: Number(o) / 100,
    }));
  });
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
  const [errorVisible, setErrorVisible] = useState(false);
  const [recentFeed, setRecentFeed] = useState<RecentEntry[]>([]);
  const [walletMenuOpen, setWalletMenuOpen] = useState(false);
  const [tokenMenuOpen, setTokenMenuOpen] = useState(false);
  const [axisMax, setAxisMax] = useState(2);
  const [tickValue, setTickValue] = useState(1);
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Real pixel size of the chart panel — grid/curve geometry is computed
  // from this instead of a fixed viewBox, so nothing ever looks stretched.
  const chartRef = useRef<HTMLDivElement>(null);
  const [chartSize, setChartSize] = useState({ width: 320, height: 200 });

  useEffect(() => {
    const el = chartRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setChartSize({ width, height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Error toast: pop in, hold for 1.5s, fade out over 0.5s, then unmount —
  // it must never linger and block the UI underneath it.
  useEffect(() => {
    if (!error) {
      setErrorVisible(false);
      return;
    }
    setErrorVisible(true);
    const fadeTimer = setTimeout(() => setErrorVisible(false), 1500);
    const clearTimer = setTimeout(() => setError(null), 2000);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(clearTimer);
    };
  }, [error]);

  // ── Global "Recent" feed: every settled bet, from every player ─────
  const addRecentEntries = useCallback((entries: RecentEntry[]) => {
    if (entries.length === 0) return;
    setRecentFeed((prev) => {
      const seen = new Set(prev.map((e) => e.id));
      const fresh = entries.filter((e) => !seen.has(e.id));
      if (fresh.length === 0) return prev;
      return [...fresh, ...prev].slice(0, 20);
    });
  }, []);

  useEffect(() => {
    if (!publicClient) return;
    let cancelled = false;
    (async () => {
      try {
        const latest = await publicClient.getBlockNumber();
        const fromBlock = latest > 20_000n ? latest - 20_000n : 0n;
        const logs = await publicClient.getContractEvents({
          address: addresses.crashGame,
          abi: crashGameAbi,
          eventName: "BetSettled",
          fromBlock,
          toBlock: latest,
        });
        if (cancelled) return;
        addRecentEntries(logsToEntries(logs).reverse());
      } catch {
        // Best-effort history seed; the live watcher below keeps it going either way.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [publicClient, addRecentEntries]);

  useWatchContractEvent({
    address: addresses.crashGame,
    abi: crashGameAbi,
    eventName: "BetSettled",
    onLogs: (logs) => addRecentEntries(logsToEntries(logs)),
  });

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
    let approveAmount: bigint;
    try {
      approveAmount = parseUnits(amount, TOKEN_DECIMALS) * 10n;
    } catch {
      setError("Invalid amount");
      return;
    }
    writeContract({
      address: addresses.token,
      abi: erc20Abi,
      functionName: "approve",
      args: [addresses.gameRouter, approveAmount],
    });
  }, [writeContract, amount]);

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

  const incrementAmount = useCallback(() => {
    setAmount((a) => {
      const current = Number(a || "0");
      const step = current < 1 ? 0.1 : 1;
      return String(Math.round((current + step) * 100) / 100);
    });
  }, []);

  // Below 1, step by 0.1 instead of 1 so the amount doesn't jump straight to 0.
  const decrementAmount = useCallback(() => {
    setAmount((a) => {
      const current = Number(a || "0");
      const step = current <= 1 ? 0.1 : 1;
      const next = Math.round((current - step) * 100) / 100;
      return String(Math.max(0.01, next));
    });
  }, []);

  const incrementMultiplier = useCallback(() => {
    setMultiplier((m) => {
      const current = Number(m || "1");
      const step = current < 10 ? 0.1 : 1;
      return String(Math.min(100, Math.round((current + step) * 100) / 100));
    });
  }, []);

  // Multiplier must stay above 1.00x (exclusive lower bound on-chain).
  const decrementMultiplier = useCallback(() => {
    setMultiplier((m) => {
      const current = Number(m || "1");
      const step = current <= 10 ? 0.1 : 1;
      const next = Math.round((current - step) * 100) / 100;
      return String(Math.max(1.01, next));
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
    const duration = 2200;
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
    phase === "revealed" ? Math.min(1, Math.max(0.15, (tickValue - 1) / 49)) : 0.15;
  const starMode = phase === "revealed" ? (win ? "win" : "loss") : "idle";

  // Axis target: idle/waiting window is 1x–2x. The reveal zooms the axis
  // toward the outcome while the curve itself never changes shape.
  const axisTarget = phase === "revealed" ? Math.max(2, tickValue * 1.15) : 2;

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
    <main className="relative z-10 mx-auto flex h-dvh w-full max-w-[424px] flex-col gap-3 overflow-hidden p-4 text-[var(--foreground)]">
      {/* Shared gold gradient, referenced by icon strokes via url(#goldIconGrad) */}
      <svg width="0" height="0" className="absolute">
        <defs>
          <linearGradient id="goldIconGrad" x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" style={{ stopColor: "var(--gold-light)" }} />
            <stop offset="100%" style={{ stopColor: "var(--gold-dark)" }} />
          </linearGradient>
        </defs>
      </svg>

      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-2">
        <div className="relative">
          <button
            onClick={() => setTokenMenuOpen((v) => !v)}
            className="card-gold-border flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium leading-none"
          >
            <CircleDollarSign className="h-4 w-4" stroke="url(#goldIconGrad)" strokeWidth={2} />
            <span>USDSC</span>
            <span className="text-[var(--muted)]">{fmt(balance as bigint)}</span>
            <ChevronDown className="h-3 w-3 text-[var(--muted)]" />
          </button>

          {tokenMenuOpen && (
            <div className="card-gold-border absolute left-0 top-full z-10 mt-2 w-48 rounded-xl p-1.5 shadow-xl">
              <button
                onClick={() => setTokenMenuOpen(false)}
                className="flex w-full items-center justify-between rounded-lg bg-[var(--panel-soft)] px-3 py-2 text-left text-sm font-medium"
              >
                <span className="flex items-center gap-2">
                  <CircleDollarSign className="h-4 w-4" stroke="url(#goldIconGrad)" strokeWidth={2} />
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
              className="card-gold-border flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium leading-none text-[var(--accent-gold)]"
            >
              <span className="text-white">{shortAddress}</span>
              <ChevronDown className="h-3 w-3" />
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
            <div className="card-gold-border absolute right-0 top-full z-10 mt-2 w-56 rounded-xl p-2 shadow-xl">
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

      {/* Recent — permanent, real-time feed of every player's settled bets */}
      <div className="flex shrink-0 items-center gap-2 overflow-hidden">
        <span className="shrink-0 text-[10px] font-semibold tracking-wide text-[var(--muted)]">
          RECENT
        </span>
        {recentFeed.slice(0, 8).map((r) => (
          <span
            key={r.id}
            className="shrink-0 rounded-md border border-[var(--border-gold)] bg-black px-2 py-1 text-xs font-bold"
          >
            <span className={r.multiplier >= 2 ? "text-[var(--accent-green)]" : "text-gold-metal"}>
              {r.multiplier.toFixed(2)}x
            </span>
          </span>
        ))}
      </div>

      {/* Chart */}
      <div ref={chartRef} className="card-gold-border relative min-h-0 flex-1 overflow-hidden rounded-2xl">
        <Starfield intensity={starIntensity} mode={starMode} />
        <svg
          viewBox={`0 0 ${chartSize.width} ${chartSize.height}`}
          className="absolute inset-0 h-full w-full"
        >
          <defs>
            <filter id="neonGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
            </filter>
          </defs>
          {axisTicks.map((v, i) => {
            const y = chartSize.height * (0.92 - i * 0.21);
            return (
              <g key={i}>
                <line
                  x1={chartSize.width * 0.155}
                  y1={y}
                  x2={chartSize.width * 0.96875}
                  y2={y}
                  stroke="rgba(255,255,255,0.08)"
                  strokeDasharray="3 4"
                />
                <text
                  x={chartSize.width * 0.035}
                  y={y + chartSize.height * 0.02}
                  fontSize={Math.max(8, chartSize.height * 0.04)}
                  fontWeight={600}
                  fill="var(--muted)"
                >
                  {v.toFixed(1)}x
                </text>
              </g>
            );
          })}
          {(() => {
            const { width: w, height: h } = chartSize;
            // The end point tracks the real value (live tick while
            // revealing, then the settled outcome) on the *current* axis
            // scale, so the curve never visually overshoots or undershoots
            // what actually happened.
            const endValue = phase === "revealed" ? tickValue : 1;
            const startFrac = { x: CURVE_START_X_FRAC, y: 0.92 };
            const endFrac = { x: CURVE_END_X_FRAC, y: valueToYFrac(endValue, axisMax) };
            // Flat for longer, then a sharp rise near the end — exponential feel.
            const c1Frac = {
              x: startFrac.x + (endFrac.x - startFrac.x) * 0.6,
              y: startFrac.y,
            };
            const c2Frac = {
              x: startFrac.x + (endFrac.x - startFrac.x) * 0.85,
              y: endFrac.y + (startFrac.y - endFrac.y) * 0.3,
            };
            const p0 = { x: startFrac.x * w, y: startFrac.y * h };
            const c1 = { x: c1Frac.x * w, y: c1Frac.y * h };
            const c2 = { x: c2Frac.x * w, y: c2Frac.y * h };
            const end = { x: endFrac.x * w, y: endFrac.y * h };
            const curvePath = `M${p0.x},${p0.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${end.x},${end.y}`;
            return (
              <>
                <path
                  d={curvePath}
                  fill="none"
                  stroke="var(--chart-line)"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={3000}
                  style={{
                    opacity: showCurve ? 0.5 : 0,
                    strokeDashoffset: showCurve ? 0 : 3000,
                    transition: "stroke-dashoffset 2.2s ease-out, opacity 0.4s ease-out",
                  }}
                  filter="url(#neonGlow)"
                />
                <path
                  d={curvePath}
                  fill="none"
                  stroke="var(--chart-line)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={3000}
                  style={{
                    strokeDashoffset: showCurve ? 0 : 3000,
                    transition: "stroke-dashoffset 2.2s ease-out",
                  }}
                />
                <circle
                  cx={end.x}
                  cy={end.y}
                  r={9}
                  fill="var(--chart-line)"
                  opacity={showCurve ? 0.35 : 0}
                  style={{ transition: "opacity 0.4s ease-out 1.8s" }}
                  filter="url(#neonGlow)"
                />
                <circle
                  cx={end.x}
                  cy={end.y}
                  r={4}
                  fill="var(--chart-line)"
                  opacity={showCurve ? 1 : 0}
                  style={{ transition: "opacity 0.4s ease-out 1.8s" }}
                />
              </>
            );
          })()}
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
            <span className={`text-6xl font-extrabold text-white ${glowClass}`}>
              {displayMultiplier.toFixed(2)}x
            </span>
            {win !== null && (
              <>
                <span
                  className={`text-2xl font-bold ${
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
      <div className="grid shrink-0 grid-cols-2 gap-3">
        <div className="card-gold-border rounded-2xl p-3">
          <p className="text-gold-metal mb-2 text-[10px] font-bold tracking-wide">
            BET AMOUNT
          </p>
          <div className="mb-2 flex h-auto p-2 items-center justify-between rounded-xl border border-[var(--border-gold)] bg-[var(--input-bg)] pl-3 pr-2">
            <span className="flex items-center gap-1.5 text-base font-semibold">
              <CircleDollarSign className="h-5 w-5" stroke="url(#goldIconGrad)" strokeWidth={2} />
              {amount}
            </span>
            <div className="flex flex-col gap-1">
              <button
                onClick={incrementAmount}
                className="bg-select-gradient flex h-4 w-6 items-center justify-center rounded-[4px] border border-[var(--border-gold)]"
              >
                <ChevronUp className="h-3 w-3 text-white" strokeWidth={3} />
              </button>
              <button
                onClick={decrementAmount}
                className="bg-select-gradient flex h-4 w-6 items-center justify-center rounded-[4px] border border-[var(--border-gold)]"
              >
                <ChevronDown className="h-3 w-3 text-white" strokeWidth={3} />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {BET_AMOUNT_PRESETS.map((v) => (
              <button
                key={v}
                onClick={() => setAmount(v)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium ${
                  amount === v ? CHIP_SELECTED : CHIP_UNSELECTED
                }`}
              >
                <span className={amount === v ? "" : "text-gold-metal"}>{v}</span>
              </button>
            ))}
            <button
              onClick={setMax}
              className={`rounded-lg border px-2 py-1.5 text-xs font-medium ${CHIP_UNSELECTED}`}
            >
              <span className="text-gold-metal">MAX</span>
            </button>
          </div>
        </div>

        <div className="card-gold-border rounded-2xl p-3">
          <p className="text-gold-metal mb-2 text-[10px] font-bold tracking-wide">
            MULTIPLIER
          </p>
          <div className="mb-2 flex h-auto p-2 items-center justify-between rounded-xl border border-[var(--border-gold)] bg-[var(--input-bg)] pl-3 pr-2">
            <span className="flex items-center gap-1.5 text-base font-semibold">
              <Rocket className="h-5 w-5" stroke="url(#goldIconGrad)" strokeWidth={2} />
              {formatMultiplier(Number(multiplier))}x
            </span>
            <div className="flex flex-col gap-1">
              <button
                onClick={incrementMultiplier}
                className="bg-select-gradient flex h-4 w-6 items-center justify-center rounded-[4px] border border-[var(--border-gold)]"
              >
                <ChevronUp className="h-3 w-3 text-white" strokeWidth={3} />
              </button>
              <button
                onClick={decrementMultiplier}
                className="bg-select-gradient flex h-4 w-6 items-center justify-center rounded-[4px] border border-[var(--border-gold)]"
              >
                <ChevronDown className="h-3 w-3 text-white" strokeWidth={3} />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {MULTIPLIER_PRESETS.map((v) => (
              <button
                key={v}
                onClick={() => setMultiplier(String(v))}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium ${
                  Number(multiplier) === v ? CHIP_SELECTED : CHIP_UNSELECTED
                }`}
              >
                <span className={Number(multiplier) === v ? "" : "text-gold-metal"}>
                  {formatMultiplier(v)}x
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Launch */}
      <button
        onClick={play}
        disabled={!isConnected || playing}
        className="launch-btn shrink-0 min-w-[100%] border-4 border-[#39ff14] shadow-[0_0_10px_2px_rgba(57,255,20,0.55)]"
      >
        <div className="launch-content">
          <Rocket className="launch-icon" strokeWidth={1.85} />
          <span className="launch-text">{playing ? "LAUNCHING…" : "LAUNCH"}</span>
        </div>
      </button>

      {error && (
        <div
          className={`pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4 transition-opacity duration-500 ${
            errorVisible ? "opacity-100" : "opacity-0"
          }`}
        >
          <div className="max-w-[380px] rounded-xl border border-[var(--accent-red)]/40 bg-[var(--panel)] px-4 py-2 text-center text-sm text-[var(--accent-red)] shadow-lg">
            {error}
          </div>
        </div>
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
