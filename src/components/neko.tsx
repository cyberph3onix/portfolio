"use client";

import { useEffect, useRef } from "react";

/**
 * Pixel cat that chases the cursor. Sprites come from public/cat.png, drawn by
 * scripts/make-cat-sprites.py. The position moves every frame, while the
 * sprite frames advance with distance covered so the paws don't skate.
 */

const CELL_W = 57;
const CELL_H = 36;
const COLUMNS = 12;
const SIZE = 1.15; // rough size; snapped below so art pixels stay crisp

const RUN_SPEED = 300; // px per second
const WALK_SPEED = 48;
const START_DISTANCE = 95;
const STOP_DISTANCE = 56;
const RUN_DISTANCE = 190; // further than this and it gallops

// Seconds without any mouse, touch, scroll or keyboard activity.
const GROOM_AFTER = 4;
const GROOM_FOR = 3.4;
const SLEEP_AFTER = 10;
const STRETCH_FOR = 0.6;

const ROW = { walk: 0, run: 1, front: 2, back: 3, sit: 4, rest: 5 };

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
/** Frame-rate independent easing factor. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export default function Neko() {
  const root = useRef<HTMLDivElement>(null);
  const sprite = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current!;
    const cat = sprite.current!;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Every art pixel must cover a whole number of screen pixels.
    let scale = 1;
    let width = CELL_W;
    let height = CELL_H;
    const measure = () => {
      const px = window.devicePixelRatio || 1;
      scale = Math.max(1, Math.round(SIZE * px)) / px;
      width = CELL_W * scale;
      height = CELL_H * scale;
      for (const node of [el, cat]) {
        node.style.width = `${width}px`;
        node.style.height = `${height}px`;
      }
      cat.style.backgroundSize = `${width * COLUMNS}px ${height * 6}px`;
    };
    measure();

    // Phones have no cursor: park above the dock until a finger moves.
    let x = coarse ? window.innerWidth - 56 : 64;
    let y = window.innerHeight - (coarse ? 120 : 64);
    let vx = 0;
    let vy = 0;
    let targetX = x;
    let targetY = y;
    let chasing = false;
    let running = false;
    let view: "side" | "front" | "back" = "side";
    let flip = coarse;
    let cycle = 0;
    let time = 0;
    let quiet = 0;
    let asleep = false;
    let stretching = 0;
    let nextBlink = 2;
    let last = performance.now();
    let frame = 0;

    const show = (row: number, column: number) => {
      const px = window.devicePixelRatio || 1;
      const snap = (v: number) => Math.round(v * px) / px;
      el.style.transform = `translate3d(${snap(x - width / 2)}px, ${snap(y - height / 2)}px, 0)`;
      cat.style.backgroundPosition = `${-column * width}px ${-row * height}px`;
      cat.style.transform = flip ? "scaleX(-1)" : "";
      el.dataset.flip = String(flip);
      el.dataset.asleep = String(asleep);
    };

    const onActivity = () => {
      quiet = 0;
    };
    const onPointer = (e: PointerEvent) => {
      quiet = 0;
      targetX = e.clientX;
      targetY = e.clientY;
    };

    /** Keep off anything marked data-neko-avoid, such as the embedded resume. */
    const avoid = (dt: number) => {
      for (const node of document.querySelectorAll("[data-neko-avoid]")) {
        const box = node.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const left = box.left - width / 2;
        const right = box.right + width / 2;
        const top = box.top - height / 2;
        const bottom = box.bottom + height / 2;
        if (x <= left || x >= right || y <= top || y >= bottom) continue;
        const exit = [
          { dx: left - x, dy: 0, fits: left > width / 2 },
          { dx: right - x, dy: 0, fits: right < window.innerWidth - width / 2 },
          { dx: 0, dy: top - y, fits: top > height / 2 },
          { dx: 0, dy: bottom - y, fits: bottom < window.innerHeight - height / 2 },
        ]
          .filter((option) => option.fits)
          .sort((a, b) => Math.abs(a.dx + a.dy) - Math.abs(b.dx + b.dy))[0];
        if (!exit) continue;
        x += exit.dx * ease(16, dt);
        y += exit.dy * ease(16, dt);
        if (exit.dx) vx = 0;
        else vy = 0;
      }
    };

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      time += dt;
      quiet += dt;
      stretching = Math.max(0, stretching - dt);

      // Any activity wakes it, and it has a stretch before setting off.
      if (asleep && quiet < 0.2) {
        asleep = false;
        stretching = STRETCH_FOR;
      }

      const dx = targetX - x;
      const dy = targetY - y;
      const distance = Math.hypot(dx, dy);
      if (distance > START_DISTANCE && !asleep) chasing = true;
      else if (distance < STOP_DISTANCE) chasing = false;
      if (!chasing) running = false;
      else if (distance > RUN_DISTANCE) running = true;

      let want = 0;
      if (chasing && !stretching) {
        const left = distance - STOP_DISTANCE + 8;
        want = running
          ? clamp(left * 3, WALK_SPEED, RUN_SPEED)
          : clamp(left * 5, 0, WALK_SPEED);
      }
      const steer = ease(want ? 5.5 : 10, dt);
      vx += ((dx / (distance || 1)) * want - vx) * steer;
      vy += ((dy / (distance || 1)) * want - vy) * steer;
      x += vx * dt;
      y += vy * dt;
      avoid(dt);

      const speed = Math.hypot(vx, vy);
      if (stretching) {
        show(ROW.rest, 2);
      } else if (speed > 14) {
        // Turn towards or away from the viewer on steep paths. The gap between
        // the two ratios stops it flickering between views on a diagonal.
        const steep = Math.abs(vy) / (Math.abs(vx) + 1);
        if (steep > 2.4) view = vy > 0 ? "front" : "back";
        else if (steep < 1.6) view = "side";
        if (Math.abs(vx) > 12) flip = vx < 0;

        const galloping = speed > 95;
        // Cycles per second, from how much ground one stride covers.
        const rate =
          view !== "side"
            ? clamp(speed / 130, 0.9, 2.6)
            : galloping
              ? clamp(speed / (84 * scale), 1.9, 3.4)
              : clamp(speed / (12.9 * scale), 0.8, 3.4);
        cycle = (cycle + rate * dt) % 1;
        const row =
          view === "side" ? (galloping ? ROW.run : ROW.walk) : ROW[view];
        show(row, Math.floor(cycle * (view === "side" ? COLUMNS : 8)));
      } else {
        view = "side";
        if (quiet > SLEEP_AFTER) asleep = true;
        if (time > nextBlink + 0.14) nextBlink = time + 1.8 + Math.random() * 3;

        if (asleep) {
          show(ROW.rest, Math.sin(time * 2) > 0 ? 1 : 0);
        } else if (quiet > GROOM_AFTER && quiet < GROOM_AFTER + GROOM_FOR) {
          show(ROW.sit, 4 + (Math.floor(time * 7) % 4));
        } else if (time > nextBlink) {
          show(ROW.sit, 3);
        } else {
          // Flick the tail now and then rather than constantly.
          const flick = time % 3;
          show(ROW.sit, flick < 0.6 ? [1, 2, 1, 0][Math.floor(flick / 0.15)] : 0);
        }
      }
      frame = requestAnimationFrame(tick);
    };

    show(ROW.sit, 0);
    el.style.opacity = "1";
    if (reduced.matches) return;

    const options = { passive: true };
    window.addEventListener("resize", measure, options);
    window.addEventListener("pointermove", onPointer, options);
    window.addEventListener("pointerdown", onPointer, options);
    window.addEventListener("scroll", onActivity, options);
    window.addEventListener("keydown", onActivity, options);
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("scroll", onActivity);
      window.removeEventListener("keydown", onActivity);
    };
  }, []);

  return (
    <div
      ref={root}
      aria-hidden="true"
      data-neko
      className="neko pointer-events-none fixed left-0 top-0 z-[60] opacity-0 will-change-transform"
    >
      <div
        ref={sprite}
        className="neko-sprite"
        style={{ backgroundImage: "url(/cat.png)", imageRendering: "pixelated" }}
      />
      {[0, 1, 2, 3].map((i) => (
        <svg
          key={i}
          className="neko-z"
          width={8}
          height={8}
          viewBox="0 0 5 5"
          shapeRendering="crispEdges"
          style={{ animationDelay: `${i * 0.8}s` }}
        >
          <path
            d="M0 0H5V1H4V2H3V3H2V4H5V5H0V4H1V3H2V2H3V1H0Z"
            fill="#8b8b99"
          />
        </svg>
      ))}
    </div>
  );
}
