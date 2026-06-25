"use client";

import { useEffect, useRef } from "react";

export type StarfieldMode = "idle" | "playing" | "win" | "loss";

type StarfieldProps = {
  /** Target speed/energy, 0..1. Typically driven by the selected multiplier / game state. */
  intensity: number;
  mode?: StarfieldMode;
};

type Star = {
  x: number;
  y: number;
  len: number;
  speed: number;
  color: string;
};

const MIN_STARS = 16;
const MAX_STARS = 150;

function pickColor(intensity: number, mode: StarfieldMode): string {
  const roll = Math.random();

  if (mode === "win" && roll < 0.5) return "#4ade80";
  if (mode === "loss" && roll < 0.5) return "#f87171";

  if (intensity > 0.8 && roll < 0.35) {
    return ["#4ade80", "#f87171", "#c084fc"][Math.floor(Math.random() * 3)];
  }
  if (intensity > 0.6 && roll < 0.18) {
    return ["#4ade80", "#f87171", "#c084fc"][Math.floor(Math.random() * 3)];
  }

  return roll < 0.5 ? "#ffffff" : "#debc6e";
}

function makeStar(w: number, h: number, intensity: number, mode: StarfieldMode): Star {
  return {
    x: Math.random() * w,
    y: Math.random() * h,
    len: 5 + Math.random() * 12,
    speed: 1 + Math.random() * 3,
    color: pickColor(intensity, mode),
  };
}

export function Starfield({ intensity, mode = "idle" }: StarfieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const starsRef = useRef<Star[]>([]);
  const currentSpeedRef = useRef(0.05);
  const targetRef = useRef(intensity);
  const modeRef = useRef(mode);

  useEffect(() => {
    targetRef.current = intensity;
    modeRef.current = mode;
  }, [intensity, mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let width = canvas.clientWidth;
    let height = canvas.clientHeight;

    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * devicePixelRatio;
      canvas.height = height * devicePixelRatio;
      ctx.scale(devicePixelRatio, devicePixelRatio);
    };
    resize();
    window.addEventListener("resize", resize);

    starsRef.current = Array.from({ length: MIN_STARS }, () =>
      makeStar(width, height, targetRef.current, modeRef.current),
    );

    const tick = () => {
      currentSpeedRef.current +=
        (targetRef.current - currentSpeedRef.current) * 0.04;
      const speed = currentSpeedRef.current;

      // Non-linear ramp: crawling at idle, bursts of speed only once the
      // live multiplier climbs well past the calm range.
      const speedFactor = 0.05 + Math.pow(speed, 1.8) * 4.2;

      // Star count breathes with the overall game state too.
      const desiredCount = Math.round(MIN_STARS + speed * (MAX_STARS - MIN_STARS));
      const stars = starsRef.current;
      while (stars.length < desiredCount) {
        stars.push(makeStar(width, height, speed, modeRef.current));
      }
      if (stars.length > desiredCount) stars.length = desiredCount;

      ctx.fillStyle = "rgba(13, 13, 13, 0.35)";
      ctx.fillRect(0, 0, width, height);

      for (const star of stars) {
        const trailLen = star.len * (0.6 + speed * 1.8);
        const grad = ctx.createLinearGradient(
          star.x,
          star.y,
          star.x + trailLen,
          star.y,
        );
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(1, star.color);

        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(star.x, star.y);
        ctx.lineTo(star.x + trailLen, star.y);
        ctx.stroke();

        star.x -= star.speed * speedFactor;

        if (star.x + trailLen < 0) {
          star.x = width + Math.random() * 40;
          star.y = Math.random() * height;
          star.color = pickColor(speed, modeRef.current);
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
