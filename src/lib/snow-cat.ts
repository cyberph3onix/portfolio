/**
 * Snow on the cat. It builds up while the cat sits or sleeps; once the cat is
 * covered (or has to get up) it wakes, shakes itself clean and carries on.
 *
 * The cat's engine (public/neko.js) is untouched: its tick is wrapped on the
 * running instance and handed back on clean-up.
 */
import type { NekoInstance } from "@/components/neko";
import type { Flake } from "./snow";

const SIZE = 32;
const HEAD = 12; // room above the sprite for the pile
const SLEEP = 4;
const AWAKE = 5;
const FIRST_MOVE = 6;
const LAST_MOVE = 13;
const FILL_ASLEEP_S = 14;
const FILL_AWAKE_S = 45;
const SIT_FRAME = 28;
const WAKE_FRAME = 0;
const WAKE_TICKS = 3; // 200ms each
const SHAKE_TICKS = 6;

type Bit = { x: number; y: number; vx: number; vy: number; r: number; life: number };

/** Top row of the cat's body in every column, ignoring loose lines around it. */
function bodyTops(img: HTMLImageElement) {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, SIZE, SIZE);
  const px = g.getImageData(0, 0, SIZE, SIZE).data;
  const seen = new Uint8Array(SIZE * SIZE);
  let body: number[] = [];
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] || !px[s * 4 + 3]) continue;
    const part = [s];
    seen[s] = 1;
    for (let i = 0; i < part.length; i++) {
      const x = part[i] % SIZE;
      const y = (part[i] / SIZE) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const n = ny * SIZE + nx;
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE || seen[n] || !px[n * 4 + 3]) continue;
        seen[n] = 1;
        part.push(n);
      }
    }
    if (part.length > body.length) body = part;
  }
  const tops = new Array<number>(SIZE).fill(-1);
  for (const n of body) {
    const x = n % SIZE;
    const y = (n / SIZE) | 0;
    if (tops[x] < 0 || y < tops[x]) tops[x] = y;
  }
  return tops;
}

export function snowOnCat(still: boolean) {
  let neko: NekoInstance | undefined;
  let canvas: HTMLCanvasElement | undefined;
  let amount = 0; // 0 bare .. 1 covered
  let shake = 0; // ticks into the wake-and-shake, 0 when not shaking
  let wakeTicks = 0;
  let hurried = false;
  let wobble: Animation | undefined;
  let bits: Bit[] = [];
  let drawn = "";
  const tops = new Map<string, number[]>();

  function attach(n: NekoInstance) {
    detach();
    neko = n;
    canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE + HEAD;
    canvas.dataset.catSnow = "";
    canvas.style.cssText = `position:absolute;left:0;top:${-HEAD}px;width:${SIZE}px;height:${SIZE + HEAD}px;max-width:none;image-rendering:pixelated;pointer-events:none`;
    n.element.appendChild(canvas);
    drawn = "";
    for (const src of n.spriteImages) {
      if (tops.has(src)) continue;
      const img = new Image();
      img.onload = () => tops.set(src, bodyTops(img));
      img.src = src;
    }
    const tick = n.processOriginalTick; // from the prototype
    n.processOriginalTick = function () {
      if (shake) return shakeTick();
      const before = n.state;
      tick.call(n);
      const gotUp = n.state === AWAKE && before !== AWAKE;
      if (!still && ((n.state === SLEEP && amount >= 1) || (gotUp && amount > 0.3))) {
        // covered: a sleepy wake-up. In a hurry (cursor moved): a quick one.
        hurried = gotUp;
        wakeTicks = gotUp ? 1 : WAKE_TICKS;
        shake = 1;
        pose(WAKE_FRAME);
      }
    };
  }

  function detach() {
    wobble?.cancel();
    canvas?.remove();
    if (neko) delete (neko as Partial<NekoInstance>).processOriginalTick;
    neko = undefined;
    shake = 0;
    amount = 0;
  }

  function pose(frame: number) {
    const img = neko?.element.querySelector("img");
    if (img && neko) img.src = neko.spriteImages[frame];
  }

  function shakeTick() {
    if (!neko) return;
    shake++;
    if (shake === wakeTicks + 1) {
      pose(SIT_FRAME);
      wobble = neko.element.animate(
        [
          { transform: "translateX(0) rotate(0deg)" },
          { transform: "translateX(-2px) rotate(-7deg)" },
          { transform: "translateX(2px) rotate(7deg)" },
          { transform: "translateX(0) rotate(0deg)" },
        ],
        { duration: 130, iterations: Math.round((SHAKE_TICKS * 200) / 130) }
      );
    } else if (shake > wakeTicks + SHAKE_TICKS) {
      shake = 0;
      wobble?.cancel();
      // back to the cat's own routine: off to the cursor if that is what woke
      // it, otherwise sit, wash and doze off again
      neko.setState(hurried ? AWAKE : 0);
    }
  }

  const shaking = () => shake > wakeTicks;

  function burst(count: number) {
    if (!neko) return;
    for (let i = 0; i < count; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      bits.push({
        x: neko.x + 16 + side * Math.random() * 11,
        y: neko.y + 4 + Math.random() * 14,
        vx: side * (30 + Math.random() * 95),
        vy: -40 - Math.random() * 90,
        r: Math.random() < 0.4 ? 3 : 2,
        life: 0.6 + Math.random() * 0.4,
      });
    }
  }

  function draw() {
    if (!neko || !canvas) return;
    const src = neko.element.querySelector("img")?.src || "";
    const t = tops.get(src);
    const level = Math.round(amount * 12);
    const key = `${src.length}:${src.slice(-60)}:${level}`;
    if (!t || key === drawn) return;
    drawn = key;
    const g = canvas.getContext("2d")!;
    g.clearRect(0, 0, SIZE, SIZE + HEAD);
    if (!level) return;
    const near = (x: number, d: number) => {
      const v = t[x + d];
      return v === undefined || v < 0 ? SIZE : v;
    };
    for (let x = 0; x < SIZE; x++) {
      if (t[x] < 0) continue;
      // thin at the edges, deeper on the flat of the back and between the ears
      let room = 0;
      for (const d of [-3, -2, -1, 1, 2, 3]) if (near(x, d) <= t[x] + 2) room++;
      const depth = Math.round((level / 12) * (1 + room * 0.55 + (Math.sin(x * 1.3) > 0.4 ? 1 : 0)));
      if (depth < 1) continue;
      const y = HEAD + t[x];
      g.fillStyle = "#ffffff";
      g.fillRect(x, y - depth + 1, 1, depth + 1);
      g.fillStyle = "#b9cee8";
      g.fillRect(x, y + 1, 1, 1);
    }
  }

  return {
    /** Does this flake land on the cat? */
    catch(f: Flake) {
      if (!neko || shake || (neko.state >= FIRST_MOVE && neko.state <= LAST_MOVE)) return false;
      const x = f.x - neko.x;
      const y = f.y - neko.y;
      if (x < 5 || x > 27 || y < 8 || y > 18) return false;
      amount = Math.min(1, amount + 0.03);
      return true;
    },
    frame(ctx: CanvasRenderingContext2D, dt: number) {
      const current = window.neko;
      if (current !== neko) {
        if (current) attach(current);
        else detach();
      }
      if (!neko) return;
      if (shaking()) {
        if (amount > 0) burst(Math.random() < dt * 60 ? 2 : 0);
        amount = Math.max(0, amount - dt * 1.1);
      } else if (!shake) {
        const s = neko.state;
        if (s >= FIRST_MOVE && s <= LAST_MOVE) {
          if (amount > 0.1) burst(Math.random() < dt * 14 ? 1 : 0);
          amount = Math.max(0, amount - dt * 1.2);
        } else {
          amount = Math.min(1, amount + dt / (s === SLEEP ? FILL_ASLEEP_S : FILL_AWAKE_S));
        }
      }
      draw();
      for (const b of bits) {
        b.life -= dt;
        b.vy += 320 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      bits = bits.filter((b) => b.life > 0);
      for (const b of bits) {
        ctx.fillStyle = "rgba(140, 170, 208, 0.8)";
        ctx.fillRect(Math.round(b.x), Math.round(b.y) + 1, b.r, b.r);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(Math.round(b.x), Math.round(b.y), b.r, b.r);
      }
    },
    stop: detach,
  };
}
