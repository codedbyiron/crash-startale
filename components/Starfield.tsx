"use client";

import { useEffect, useRef } from "react";

export type StarfieldMode = "idle" | "playing" | "win" | "loss";

export interface StarfieldProps {
  /** 0.0 (idle/slow) to 1.0 (max speed). Drives both star speed and density. */
  intensity: number;
  /** Biases the color palette toward green (win) or red (loss). */
  mode?: StarfieldMode;
}

type Star = { x: number; y: number; z: number; color: number };

const MAX_STARS = 200;

export function Starfield({ intensity, mode = "idle" }: StarfieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const starsRef = useRef<Star[]>([]);
  const rafRef = useRef<number>(0);
  // Read the latest props via refs so the draw loop (mounted once) always
  // sees up-to-date values without tearing down and restarting every frame.
  const intensityRef = useRef(intensity);
  const modeRef = useRef(mode);

  useEffect(() => {
    intensityRef.current = intensity;
    modeRef.current = mode;
  }, [intensity, mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      canvas.width = canvas.offsetWidth * window.devicePixelRatio;
      canvas.height = canvas.offsetHeight * window.devicePixelRatio;
      ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    if (starsRef.current.length === 0) {
      for (let i = 0; i < MAX_STARS; i++) {
        starsRef.current.push({
          x: Math.random() * canvas.offsetWidth,
          y: Math.random() * canvas.offsetHeight,
          z: Math.random(),
          color: Math.random(),
        });
      }
    }

    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(now - lastTime, 50) / 1000;
      lastTime = now;
      const w = canvas.offsetWidth;
      const h = canvas.offsetHeight;
      const intensity = intensityRef.current;
      const mode = modeRef.current;

      ctx.clearRect(0, 0, w, h);

      const speed = 20 + intensity * 400;
      const count = Math.min(Math.floor(30 + intensity * 170), MAX_STARS);
      const stars = starsRef.current;

      for (let i = 0; i < count; i++) {
        const s = stars[i];

        s.x -= (s.z * 0.5 + 0.5) * speed * dt;

        if (s.x < -4) {
          s.x = w + 4;
          s.y = Math.random() * h;
          s.z = Math.random();
          s.color = Math.random();
        }

        const tailLen = intensity * s.z * 30;
        const size = 0.5 + s.z * 1.8;
        const alpha = 0.15 + s.z * 0.5 + intensity * 0.3;

        let r = 255;
        let g = 255;
        let b = 255;
        if (mode === "win") {
          r = 74;
          g = 222;
          b = 128;
        } else if (mode === "loss") {
          r = 248;
          g = 113;
          b = 113;
        } else if (intensity > 0.3) {
          const ci = s.color;
          if (ci < 0.25) {
            r = 222; g = 188; b = 110; // gold
          } else if (ci < 0.45) {
            r = 140; g = 104; b = 37; // dark gold
          } else if (ci < 0.55 && intensity > 0.6) {
            r = 74; g = 222; b = 128; // green
          } else if (ci < 0.62 && intensity > 0.8) {
            r = 248; g = 113; b = 113; // red
          } else if (ci < 0.68 && intensity > 0.9) {
            r = 147; g = 130; b = 255; // purple
          }
        }

        if (tailLen > 1) {
          const grad = ctx.createLinearGradient(s.x, s.y, s.x + tailLen, s.y);
          grad.addColorStop(0, `rgba(${r},${g},${b},${alpha})`);
          grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
          ctx.fillStyle = grad;
          ctx.fillRect(s.x, s.y - size / 2, tailLen, size);
        }

        ctx.beginPath();
        ctx.arc(s.x, s.y, size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
        ctx.fill();
      }

      rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafRef.current);
      ro.disconnect();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={{ zIndex: 0 }}
    />
  );
}
