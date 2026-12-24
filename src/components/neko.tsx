"use client";

import { useEffect, useRef } from "react";

/**
 * The cat from the social card, chasing the cursor.
 *
 * Everything is one continuous rig: `run` blends from 0 (curled up, legs
 * tucked) to 1 (galloping), so there are no frame swaps between poses.
 */

const HEAD =
  "M-222 30C-226-40-214-120-192-186Q-184-208-164-196C-134-178-104-154-80-128Q0-152 80-128C104-154 134-178 164-196Q184-208 192-186C214-120 226-40 222 30C216 150 110 210 0 210C-110 210-216 150-222 30Z";
const EYE = "M-142 8C-128-44-62-48-42 14C-62 54-122 52-142 8Z";

const WIDTH = 78;
const HEIGHT = 60;
const MAX_SPEED = 460; // px per second
const START_DISTANCE = 125;
const STOP_DISTANCE = 84;
const SLEEP_AFTER = 7; // seconds

const FUR = "#08080d";
const FAR_FUR = "#1b1c29";

// Far legs are drawn first so the near ones overlap them.
// `trot` and `gallop` are where each leg sits in the stride, from 0 to 1.
const LEGS = [
  { hip: 40, trot: 0.5, gallop: 0.12, far: true },
  { hip: 77, trot: 0, gallop: 0.62, far: true },
  { hip: 34, trot: 0, gallop: 0, far: false },
  { hip: 71, trot: 0.5, gallop: 0.5, far: false },
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
/** Frame-rate independent easing factor. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export default function Neko() {
  const root = useRef<HTMLDivElement>(null);
  const flip = useRef<SVGGElement>(null);
  const body = useRef<SVGEllipseElement>(null);
  const tail = useRef<SVGPathElement>(null);
  const head = useRef<SVGGElement>(null);
  const eyes = useRef<SVGGElement>(null);
  const pupils = useRef<SVGGElement>(null);
  const zzz = useRef<SVGGElement>(null);
  const legs = useRef<(SVGPathElement | null)[]>([]);

  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Phones have no cursor: park above the dock until a finger moves.
    let x = coarse ? window.innerWidth - 56 : 64;
    let y = coarse ? window.innerHeight - 120 : window.innerHeight - 64;
    let vx = 0;
    let vy = 0;
    let targetX = x;
    let targetY = y;
    let chasing = false;
    let run = 0;
    let facing = coarse ? -1 : 1;
    let direction = facing;
    let tilt = 0;
    let stride = 0;
    let idle = 0;
    let sleep = 0;
    let time = 0;
    let nextBlink = 2;
    let last = performance.now();
    let frame = 0;

    const onPointer = (e: PointerEvent) => {
      if (reduced.matches) return;
      targetX = e.clientX;
      targetY = e.clientY;
    };

    const draw = () => {
      const speed = Math.hypot(vx, vy);
      const pace = clamp(speed / MAX_SPEED, 0, 1);
      const cycle = stride * Math.PI * 2;
      const breath = Math.sin(time * mix(2.4, 1.5, sleep)) * (1 - run);
      const bob = Math.sin(cycle * mix(2, 1, pace)) * 2.6 * run;
      const bodyY = mix(75, 60, run) + bob;
      const pitch = Math.cos(cycle) * 5 * run * pace;

      root.current!.style.transform = `translate3d(${x - WIDTH / 2}px, ${y - HEIGHT / 2}px, 0)`;
      // Never let the turn collapse to a paper-thin sliver.
      const turn = Math.sign(facing || 1) * Math.max(0.25, Math.abs(facing));
      flip.current!.setAttribute(
        "transform",
        `translate(65 60) scale(${turn} 1) rotate(${tilt}) translate(-65 -60)`
      );

      body.current!.setAttribute("cy", String(bodyY));
      body.current!.setAttribute("rx", String(mix(30, 32, run)));
      body.current!.setAttribute("ry", String(mix(17, 14, run) + breath * 0.7));
      body.current!.setAttribute("transform", `rotate(${pitch} 55 ${bodyY})`);

      LEGS.forEach((leg, i) => {
        const phase = (stride + mix(leg.trot, leg.gallop, pace)) * Math.PI * 2;
        const reach = mix(9, 19, pace) * run;
        const hipY = bodyY + mix(8, 5, run);
        const footX = leg.hip + Math.cos(phase) * reach + (1 - run) * 4;
        const footY = 90 - Math.max(0, Math.sin(phase)) * 11 * run;
        const bend = (leg.hip < 60 ? -1 : 1) * 5 * run;
        const kneeX = (leg.hip + footX) / 2 + bend;
        const kneeY = (hipY + footY) / 2;
        legs.current[i]?.setAttribute(
          "d",
          `M${leg.hip} ${hipY}Q${kneeX} ${kneeY} ${footX} ${footY}l3 0`
        );
      });

      // Tail trails out while running and curls around the body at rest.
      const sway = Math.sin(time * mix(1.6, 7, run)) * mix(4, 6, run);
      const tailY = bodyY - 2;
      tail.current!.setAttribute(
        "d",
        `M30 ${tailY}C${mix(12, 16, run)} ${tailY + mix(8, -2, run)} ${mix(4, 6, run)} ${mix(74, 48, run) + sway} ${mix(12, -6, run) + sway * 0.4} ${mix(52, 34, run) - sway}`
      );

      const nod = Math.sin(cycle * mix(2, 1, pace) - 0.7) * 1.8 * run;
      const headY = mix(60, 45, run) + nod + sleep * 9 + breath * 0.5;
      head.current!.setAttribute(
        "transform",
        `translate(${mix(84, 92, run)} ${headY}) rotate(${-tilt * 0.5 + sleep * 8}) scale(0.112)`
      );

      const lookX = clamp((targetX - x) / 160, -1, 1) * Math.sign(turn);
      const lookY = clamp((targetY - y) / 160, -1, 1);
      pupils.current!.setAttribute(
        "transform",
        `translate(${lookX * 20} ${lookY * 14})`
      );
      const blink = clamp(Math.abs(time - nextBlink) / 0.09, 0.06, 1);
      const open = Math.min(blink, mix(1, 0.07, sleep));
      eyes.current!.setAttribute(
        "transform",
        `translate(0 ${8 * (1 - open)}) scale(1 ${open})`
      );

      const drift = (time * 0.45) % 1;
      zzz.current!.setAttribute(
        "transform",
        // Undo the mirror so the letter reads correctly either way round.
        `translate(${108 + drift * 8} ${34 - drift * 20}) scale(${Math.sign(turn)} 1)`
      );
      zzz.current!.setAttribute(
        "opacity",
        String(sleep * Math.sin(drift * Math.PI))
      );
    };

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      time += dt;

      const dx = targetX - x;
      const dy = targetY - y;
      const distance = Math.hypot(dx, dy);
      // Separate start and stop distances so it doesn't twitch at the edge.
      if (distance > START_DISTANCE) chasing = true;
      else if (distance < STOP_DISTANCE) chasing = false;

      let wantX = 0;
      let wantY = 0;
      if (chasing) {
        const want = clamp((distance - STOP_DISTANCE + 14) * 3.4, 0, MAX_SPEED);
        wantX = (dx / distance) * want;
        wantY = (dy / distance) * want;
      }
      const steer = ease(chasing ? 5.5 : 9, dt);
      vx += (wantX - vx) * steer;
      vy += (wantY - vy) * steer;
      x += vx * dt;
      y += vy * dt;

      // Stay off anything marked data-neko-avoid, such as the embedded resume.
      for (const el of document.querySelectorAll("[data-neko-avoid]")) {
        const box = el.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const left = box.left - WIDTH / 2;
        const right = box.right + WIDTH / 2;
        const top = box.top - HEIGHT / 2;
        const bottom = box.bottom + HEIGHT / 2;
        if (x <= left || x >= right || y <= top || y >= bottom) continue;
        const exits = [
          { dx: left - x, dy: 0, fits: left > WIDTH / 2 },
          { dx: right - x, dy: 0, fits: right < window.innerWidth - WIDTH / 2 },
          { dx: 0, dy: top - y, fits: top > HEIGHT / 2 },
          { dx: 0, dy: bottom - y, fits: bottom < window.innerHeight - HEIGHT / 2 },
        ]
          .filter((exit) => exit.fits)
          .sort((a, b) => Math.abs(a.dx + a.dy) - Math.abs(b.dx + b.dy));
        const exit = exits[0];
        if (!exit) continue;
        x += exit.dx * ease(16, dt);
        y += exit.dy * ease(16, dt);
        if (exit.dx) vx = 0;
        else vy = 0;
      }

      const speed = Math.hypot(vx, vy);
      run += (clamp(speed / 110, 0, 1) - run) * ease(10, dt);
      stride += dt * run * (1.3 + (speed / MAX_SPEED) * 1.9);

      if (chasing && Math.abs(dx) > 24) direction = Math.sign(dx);
      facing += (direction - facing) * ease(13, dt);
      const slope =
        speed > 30
          ? (Math.atan2(vy, Math.max(Math.abs(vx), 60)) * 180) / Math.PI
          : 0;
      tilt += (clamp(slope, -24, 24) * run - tilt) * ease(8, dt);

      idle = speed > 12 ? 0 : idle + dt;
      sleep += ((idle > SLEEP_AFTER ? 1 : 0) - sleep) * ease(idle ? 2 : 14, dt);
      if (time > nextBlink + 0.2) nextBlink = time + 2 + Math.random() * 3.5;

      draw();
      frame = requestAnimationFrame(tick);
    };

    draw();
    root.current!.style.opacity = "1";
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });
    if (!reduced.matches) frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, []);

  return (
    <div
      ref={root}
      aria-hidden="true"
      data-neko
      className="pointer-events-none fixed left-0 top-0 z-[60] opacity-0 will-change-transform"
      style={{ width: WIDTH, height: HEIGHT }}
    >
      <svg
        width={WIDTH}
        height={HEIGHT}
        viewBox="0 0 130 100"
        overflow="visible"
        style={{
          filter:
            "drop-shadow(0 0 0.6px #dfe5ff) drop-shadow(0 0 4px rgb(127 146 255 / 0.65))",
        }}
      >
        <g ref={flip} strokeLinecap="round" strokeLinejoin="round">
          {LEGS.map((leg, i) =>
            leg.far ? (
              <path
                key={i}
                ref={(el) => {
                  legs.current[i] = el;
                }}
                fill="none"
                stroke={FAR_FUR}
                strokeWidth={8}
              />
            ) : null
          )}
          <path ref={tail} fill="none" stroke={FUR} strokeWidth={7} />
          <ellipse ref={body} cx={55} fill={FUR} />
          {LEGS.map((leg, i) =>
            leg.far ? null : (
              <path
                key={i}
                ref={(el) => {
                  legs.current[i] = el;
                }}
                fill="none"
                stroke={FUR}
                strokeWidth={8.5}
              />
            )
          )}
          <g ref={head}>
            <path d={HEAD} fill={FUR} stroke="#aebcff" strokeWidth={9} />
            <g ref={eyes}>
              <path d={EYE} fill="#d5dcff" />
              <path d={EYE} fill="#d5dcff" transform="scale(-1 1)" />
              <g ref={pupils} fill="#05060c">
                <ellipse cx={-90} cy={4} rx={13} ry={32} />
                <ellipse cx={90} cy={4} rx={13} ry={32} />
              </g>
            </g>
            <path d="M-20 76Q0 66 20 76Q12 98 0 100Q-12 98-20 76Z" fill="#8d99d8" />
            <path
              d="M-150 90L-300 76M-148 116L-292 134M150 90L300 76M148 116L292 134"
              stroke="#aebcff"
              strokeWidth={8}
              opacity={0.7}
            />
          </g>
          <g ref={zzz} opacity={0}>
            <text fontSize={18} fontWeight={700} fill="#8d99d8">
              z
            </text>
          </g>
        </g>
      </svg>
    </div>
  );
}
