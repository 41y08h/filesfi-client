import React, { FC, useEffect, useRef } from "react";
import { useTheme } from "../providers/ThemeProvider";

interface Particle {
  x: number;
  y: number;
  vx: number; // px per second
  vy: number; // px per second
  radius: number;
  alpha: number;
}

const MIN_PARTICLES = 10;
const MAX_PARTICLES = 36;
const AREA_PER_NODE = 52_000;
const FRAME_INTERVAL_MS = 1000 / 30; // Cap ambient canvas at ~30fps to avoid constant backdrop re-compositing
const PROTON_MEASURE = 100;

function computeParticleCount(width: number, height: number): number {
  const area = Math.max(1, width * height);
  return Math.max(
    MIN_PARTICLES,
    Math.min(MAX_PARTICLES, Math.round(area / AREA_PER_NODE))
  );
}

function createParticle(width: number, height: number): Particle {
  const speed = (0.22 + Math.random() * 0.24) * PROTON_MEASURE;
  const angle = Math.random() * Math.PI * 2;
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: 1 + Math.random() * 2.2,
    alpha: 0.18 + Math.random() * 0.5,
  };
}

/**
 * Ambient low-density cobweb network canvas that scales node count by viewport
 * area and caps frame rate (~30fps) so mobile/laptop GPUs stay smooth.
 */
const CobwebBg: FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { theme } = useTheme();
  const themeRef = useRef(theme);

  useEffect(() => {
    themeRef.current = theme;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let animationId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let lastDrawAt = performance.now();
    const particles: Particle[] = [];

    const syncParticlesToViewport = () => {
      const targetCount = computeParticleCount(width, height);
      while (particles.length < targetCount) {
        particles.push(createParticle(width, height));
      }
      if (particles.length > targetCount) {
        particles.length = targetCount;
      }
    };

    const resize = () => {
      const prevW = width || 1;
      const prevH = height || 1;
      width = window.innerWidth;
      height = window.innerHeight;

      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      for (const p of particles) {
        p.x = (p.x / prevW) * width;
        p.y = (p.y / prevH) * height;
      }
      syncParticlesToViewport();
    };

    syncParticlesToViewport();
    resize();

    const drawFrame = (now: number, animate: boolean) => {
      const dt = animate ? Math.min((now - lastDrawAt) / 1000, 0.08) : 0;
      lastDrawAt = now;

      ctx.clearRect(0, 0, width, height);

      const isDark = themeRef.current === "dark";
      const dotRgb = isDark ? "185, 194, 209" : "51, 51, 51";
      const lineRgb = isDark ? "148, 163, 184" : "15, 23, 42";
      const maxLineAlpha = isDark ? 0.24 : 0.28;
      const maxConnectDist = Math.min(
        130,
        Math.max(90, Math.min(width, height) * 0.23)
      );
      const maxDistSq = maxConnectDist * maxConnectDist;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (animate) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;

          if (p.x + p.radius < 0 && p.vx <= 0) {
            p.x = width + p.radius;
          } else if (p.x - p.radius > width && p.vx >= 0) {
            p.x = -p.radius;
          }

          if (p.y + p.radius < 0 && p.vy <= 0) {
            p.y = height + p.radius;
          } else if (p.y - p.radius > height && p.vy >= 0) {
            p.y = -p.radius;
          }
        }

        ctx.fillStyle = `rgba(${dotRgb}, ${p.alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2, true);
        ctx.fill();
      }

      ctx.lineWidth = 1;
      for (let i = 0; i < particles.length; i++) {
        const pA = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const pB = particles[j];
          const dx = pA.x - pB.x;
          const dy = pA.y - pB.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < maxDistSq) {
            const dist = Math.sqrt(distSq);
            const alpha = (1 - dist / maxConnectDist) * maxLineAlpha;
            ctx.strokeStyle = `rgba(${lineRgb}, ${alpha})`;
            ctx.beginPath();
            ctx.moveTo(pA.x, pA.y);
            ctx.lineTo(pB.x, pB.y);
            ctx.stroke();
          }
        }
      }
    };

    const loop = (now: number) => {
      animationId = window.requestAnimationFrame(loop);
      if (document.hidden) return;
      if (now - lastDrawAt < FRAME_INTERVAL_MS) return;
      drawFrame(now, true);
    };

    if (prefersReducedMotion) {
      drawFrame(lastDrawAt, false);
    } else {
      animationId = window.requestAnimationFrame(loop);
    }

    const handleVisibility = () => {
      if (!document.hidden) {
        lastDrawAt = performance.now();
      }
    };

    const handleResize = () => {
      resize();
      if (prefersReducedMotion) {
        drawFrame(lastDrawAt, false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("resize", handleResize);

    return () => {
      if (animationId) window.cancelAnimationFrame(animationId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-0"
    />
  );
};

export default CobwebBg;
