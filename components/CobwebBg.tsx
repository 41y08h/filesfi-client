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

const PARTICLE_COUNT = 100;
const MAX_CONNECT_DIST = 140;
const PROTON_MEASURE = 100; // Matches Proton.MEASURE * Span(0.3, 0.6) -> 30..60 px/s

/**
 * Recreates the original `particles-bg` (`type="cobweb"`) canvas animation
 * (100 varied-radius nodes, 0.2..0.9 node alpha, 140px web lines, and edge wrapping)
 * while supporting live light/dark theme updates without external React 17 deps.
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

    let animationId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let lastTime = performance.now();

    const resize = () => {
      const prevW = width || 1;
      const prevH = height || 1;
      width = window.innerWidth;
      height = window.innerHeight;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Keep nodes distributed proportionally across viewport resizes
      for (const p of particles) {
        p.x = (p.x / prevW) * width;
        p.y = (p.y / prevH) * height;
      }
    };

    const particles: Particle[] = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const speed = (0.3 + Math.random() * 0.3) * PROTON_MEASURE;
      const angle = Math.random() * Math.PI * 2;
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 1 + Math.random() * 3, // Proton.Radius(1, 4)
        alpha: 0.2 + Math.random() * 0.7, // Proton.Alpha(0.2..0.9)
      });
    }

    resize();

    const draw = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      const isDark = themeRef.current === "dark";
      const dotRgb = isDark ? "185, 194, 209" : "51, 51, 51"; // #333 in light mode
      const lineRgb = isDark ? "148, 163, 184" : "3, 3, 3"; // rgba(3, 3, 3, alpha) in light mode
      const maxLineAlpha = isDark ? 0.38 : 0.5;

      // Update positions and wrap at viewport boundaries (Proton CrossZone "cross")
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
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

        ctx.fillStyle = `rgba(${dotRgb}, ${p.alpha})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2, true);
        ctx.closePath();
        ctx.fill();
      }

      // Draw connecting web lines after nodes (matching Proton onProtonUpdateAfter)
      ctx.lineWidth = 1;
      for (let i = 0; i < particles.length; i++) {
        const pA = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const pB = particles[j];
          const dx = pA.x - pB.x;
          const dy = pA.y - pB.y;
          const dist = Math.hypot(dx, dy);

          if (dist < MAX_CONNECT_DIST) {
            const alpha = (1 - dist / MAX_CONNECT_DIST) * maxLineAlpha;
            ctx.strokeStyle = `rgba(${lineRgb}, ${alpha})`;
            ctx.beginPath();
            ctx.moveTo(pA.x, pA.y);
            ctx.lineTo(pB.x, pB.y);
            ctx.closePath();
            ctx.stroke();
          }
        }
      }

      animationId = window.requestAnimationFrame(draw);
    };

    animationId = window.requestAnimationFrame(draw);
    window.addEventListener("resize", resize);

    return () => {
      window.cancelAnimationFrame(animationId);
      window.removeEventListener("resize", resize);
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
