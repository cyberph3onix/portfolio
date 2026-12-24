/**
 * Falling snow that settles on whatever is on the page: cards, buttons, chips,
 * photos, headings, the dock, the bottom of the window and the cat.
 *
 * Everything is drawn on pointer-transparent canvases layered over the page, so
 * nothing here affects layout or clicks. `startSnow` returns a full clean-up.
 */
import { snowOnCat } from "./snow-cat";

const SNOW = "#ffffff";
const SHADE = "rgba(128, 160, 200, 0.6)";
const START_DEPTH = 0.55; // piles are already this full when you arrive
const GROW_MS = 60_000; // ...and reach full depth after this long

export type Flake = { x: number; y: number; r: number; v: number; phase: number; solid: boolean };

type Pile = {
  el: Element;
  canvas: HTMLCanvasElement;
  kind: "box" | "text" | "photo";
  fixed: boolean;
  seed: number;
  born: number;
  /** extra depth where flakes actually landed, one entry per CSS pixel */
  bumps: Float32Array;
  // last measured box: page coordinates, or window coordinates when fixed
  x: number;
  y: number;
  w: number;
  h: number;
  shown: boolean;
  dirty: boolean;
  drawnDepth: number;
};

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** Smooth lumpy noise, roughly 0..1. */
function lumps(x: number, seed: number) {
  return (
    0.5 +
    0.24 * Math.sin(x * 0.045 + seed) +
    0.16 * Math.sin(x * 0.11 + seed * 2.3) +
    0.1 * Math.sin(x * 0.23 + seed * 4.1)
  );
}

function layer(position: "absolute" | "fixed", z: number) {
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.dataset.snowLayer = position;
  el.style.cssText = `position:${position};top:0;left:0;width:0;height:0;pointer-events:none;z-index:${z}`;
  document.body.appendChild(el);
  return el;
}

/** Visible once the page's fade-in animations have finished around it. */
function settled(el: Element) {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (Number(s.opacity) < 0.95 || s.visibility === "hidden") return false;
  }
  return true;
}

export function startSnow(endsAt: number): () => void {
  const root = document.documentElement;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pageLayer = layer("absolute", 20);
  const windowLayer = layer("fixed", 40);
  root.dataset.snow = "";

  // ---- piles ---------------------------------------------------------------
  const piles = new Map<Element, Pile>();
  const skip = "svg, [data-snow-layer], [aria-hidden=true], .neko, [role=dialog], [role=tooltip]";

  function candidates() {
    const found: [Element, Pile["kind"], boolean][] = [];
    const main = document.querySelector("main") ?? document.querySelector(".max-w-2xl.mx-auto");
    if (main) {
      const taken = new Set<Element>();
      for (const el of main.querySelectorAll("a, button, div, span, img, object, p")) {
        if (el.closest(skip)) continue;
        if (el.closest("#gallery button")) {
          if (el.tagName === "BUTTON") found.push([el, "photo", false]);
          continue;
        }
        const w = (el as HTMLElement).offsetWidth;
        const h = (el as HTMLElement).offsetHeight;
        if (w < 30 || h < 20) continue;
        const s = getComputedStyle(el);
        const solid =
          s.borderTopWidth !== "0px" ||
          el.tagName === "IMG" ||
          !/^(transparent|rgba\(.*, 0\))$/.test(s.backgroundColor);
        if (!solid) continue;
        // only the outermost box catches snow, not the bits inside it
        let inside = false;
        for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
          if (taken.has(p)) { inside = true; break; }
        }
        taken.add(el);
        if (!inside) found.push([el, "box", false]);
      }
      for (const el of main.querySelectorAll("h1, h2, #hero span.inline-block")) {
        if (el.closest(skip)) continue;
        if (parseFloat(getComputedStyle(el).fontSize) >= 28) found.push([el, "text", false]);
      }
    }
    const dock = document.querySelector(".fixed.bottom-4 > div");
    if (dock) found.push([dock, "box", true]);
    return found;
  }

  function scan() {
    const now = performance.now();
    const seen = new Set<Element>();
    for (const [el, kind, fixed] of candidates()) {
      seen.add(el);
      if (piles.has(el)) continue;
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      canvas.style.cssText =
        "position:absolute;top:0;left:0;max-width:none;pointer-events:none;opacity:0;transition:opacity .8s";
      (kind === "photo" ? el : fixed ? windowLayer : pageLayer).appendChild(canvas);
      piles.set(el, {
        el, canvas, kind, fixed, seed: (piles.size * 2.17 + 1) % 50, born: now,
        bumps: new Float32Array(0), x: 0, y: 0, w: 0, h: 0, shown: false, dirty: true, drawnDepth: 0,
      });
    }
    for (const [el, p] of piles) {
      if (!seen.has(el)) {
        p.canvas.remove();
        piles.delete(el);
      }
    }
  }

  /** Keep piles glued to their elements when the layout changes. */
  function measure() {
    const body = document.body.getBoundingClientRect();
    for (const p of piles.values()) {
      const r = p.el.getBoundingClientRect();
      const el = p.el as HTMLElement;
      const x = p.fixed ? r.left : r.left - body.left;
      const y = p.fixed ? r.top : r.top - body.top;
      const w = p.kind === "photo" ? el.offsetWidth : Math.round(r.width);
      const h = p.kind === "photo" ? el.offsetHeight : Math.round(r.height);
      if (w !== p.w || h !== p.h) {
        p.w = w;
        p.h = h;
        p.bumps = new Float32Array(Math.max(0, w));
        p.dirty = true;
      }
      if (p.kind !== "photo" && (x !== p.x || y !== p.y)) {
        p.canvas.style.transform = `translate(${x}px, ${y - PAD}px)`;
      }
      p.x = x;
      p.y = y;
      const show = w > 0 && h > 0 && (p.shown || settled(p.el));
      if (show !== p.shown) {
        p.shown = show;
        p.canvas.style.opacity = show ? "1" : "0";
      }
    }
  }

  const PAD = 18; // room above an element for its pile

  function sizeCanvas(p: Pile, h: number) {
    p.canvas.width = Math.ceil(p.w * dpr);
    p.canvas.height = Math.ceil(h * dpr);
    p.canvas.style.width = `${p.w}px`;
    p.canvas.style.height = `${h}px`;
    const c = p.canvas.getContext("2d")!;
    c.scale(dpr, dpr);
    return c;
  }

  /** Fill between two outlines, with a cool shadow along the underside. */
  function fillSnow(c: CanvasRenderingContext2D, from: number, to: number, top: (x: number) => number, under: (x: number) => number) {
    const trace = (lift: number) => {
      c.beginPath();
      for (let x = from; x <= to; x++) c.lineTo(x, top(x));
      for (let x = to; x >= from; x--) c.lineTo(x, Math.max(top(x), under(x) - lift));
      c.closePath();
      c.fill();
    };
    c.fillStyle = SHADE;
    trace(0);
    c.fillStyle = SNOW;
    trace(1.1);
  }

  function drawPile(p: Pile, depth: number) {
    p.dirty = false;
    p.drawnDepth = depth;
    if (p.w < 2 || p.h < 2) return;
    if (p.kind === "text") return drawText(p, depth);

    const style = getComputedStyle(p.el);
    const r = Math.min(parseFloat(style.borderTopLeftRadius) || 0, p.h / 2, p.w / 2);
    const round = r > 0 && r * 2 >= p.w - 1;
    const full = p.kind === "photo" ? 24 : Math.min(15, 5 + p.w * 0.032 + p.h * 0.03);
    const inset = round ? r * 0.2 : r * 0.15;
    const from = Math.ceil(inset);
    const to = Math.floor(p.w - inset);
    const taper = round ? r * 0.7 : Math.min(26, p.w * 0.25);
    // the element's own top edge, following its rounded corners
    const edge = (x: number) => {
      const d = Math.max(0, r - Math.min(x, p.w - x));
      return r - Math.sqrt(Math.max(0, r * r - d * d));
    };
    const env = (x: number) => ease(clamp01(Math.min(x - from, to - x) / taper));
    const size = (x: number) =>
      env(x) * (full * depth * (0.55 + 0.6 * lumps(x, p.seed)) + (p.bumps[Math.round(x)] || 0));

    if (p.kind === "photo") {
      const c = sizeCanvas(p, 48);
      fillSnow(c, 0, p.w, () => 0, (x) => full * depth * (0.45 + 0.9 * lumps(x, p.seed)));
      return;
    }
    const c = sizeCanvas(p, PAD + Math.max(12, r + 8));
    fillSnow(
      c, from, to,
      (x) => PAD + edge(x) - size(x),
      // it droops a little over the edge
      (x) => PAD + edge(x) + env(x) * (1 + full * 0.42 * depth * lumps(x * 1.7, p.seed + 9))
    );
  }

  /** Snow along the tops of the letters. */
  function drawText(p: Pile, depth: number) {
    const c = sizeCanvas(p, PAD + p.h);
    const style = getComputedStyle(p.el);
    const box = p.el.getBoundingClientRect();
    const ink = document.createElement("canvas");
    ink.width = p.w;
    ink.height = p.h;
    const i = ink.getContext("2d", { willReadFrequently: true })!;
    i.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const m = i.measureText("H");
    const lines = new Set<number>();
    const range = document.createRange();
    const walker = document.createTreeWalker(p.el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent || "";
      for (let k = 0; k < text.length; k++) {
        if (!text[k].trim()) continue;
        range.setStart(n, k);
        range.setEnd(n, k + 1);
        const r = range.getBoundingClientRect();
        const ascent = m.fontBoundingBoxAscent;
        const slack = (r.height - ascent - m.fontBoundingBoxDescent) / 2;
        const base = r.top - box.top + slack + ascent;
        i.fillText(text[k], r.left - box.left, base);
        lines.add(Math.round(base));
      }
    }
    if (!lines.size) return;
    const data = i.getImageData(0, 0, p.w, p.h).data;
    const cap = m.actualBoundingBoxAscent;
    const full = Math.min(8, cap * 0.24);
    for (const base of lines) {
      const y0 = Math.max(0, Math.floor(base - cap * 1.15));
      const y1 = Math.min(p.h, Math.floor(base - cap * 0.4));
      const tops = new Array<number>(p.w).fill(-1);
      for (let x = 0; x < p.w; x++) {
        for (let y = y0; y < y1; y++) {
          if (data[(y * p.w + x) * 4 + 3] > 110) { tops[x] = y; break; }
        }
      }
      // split into runs that sit on one continuous ledge
      for (let a = 0; a < p.w; a++) {
        if (tops[a] < 0) continue;
        let b = a;
        while (b + 1 < p.w && tops[b + 1] >= 0 && Math.abs(tops[b + 1] - tops[b]) <= 2) b++;
        if (b - a >= 2) {
          const env = (x: number) => Math.sqrt(clamp01(Math.min(x - a + 1, b + 1 - x) / Math.min(5, (b - a) / 2 + 1)));
          const top = (x: number) => tops[Math.max(a, Math.min(b, x))];
          fillSnow(
            c, a, b + 1,
            (x) => PAD + top(x) - env(x) * full * depth * (0.6 + 0.7 * lumps(x * 2, p.seed)),
            (x) => PAD + top(x) + 0.6 + env(x) * 0.8 * depth
          );
        }
        a = b;
      }
    }
  }

  // ---- drift along the bottom of the window --------------------------------
  const ground = document.createElement("canvas");
  ground.style.cssText = "position:fixed;left:0;bottom:0;pointer-events:none";
  windowLayer.appendChild(ground);
  const GROUND_H = 34;
  function drawGround(depth: number) {
    const w = root.clientWidth;
    ground.width = Math.ceil(w * dpr);
    ground.height = GROUND_H * dpr;
    ground.style.width = `${w}px`;
    ground.style.height = `${GROUND_H}px`;
    const c = ground.getContext("2d")!;
    c.scale(dpr, dpr);
    for (const [seed, lift, fill] of [[3, 6, "#cfdff1"], [11, 0, SNOW]] as const) {
      c.fillStyle = fill;
      c.beginPath();
      c.moveTo(0, GROUND_H);
      for (let x = 0; x <= w; x += 2) c.lineTo(x, GROUND_H - depth * (7 + lift + 14 * lumps(x * 0.22, seed)));
      c.lineTo(w, GROUND_H);
      c.fill();
    }
  }

  // ---- falling flakes ------------------------------------------------------
  const sky = document.createElement("canvas");
  sky.style.cssText = "position:fixed;top:0;left:0;pointer-events:none";
  windowLayer.appendChild(sky);
  const ctx = sky.getContext("2d")!;
  let W = 0;
  let H = 0;
  let flakes: Flake[] = [];
  const makeFlake = (y: number): Flake => {
    const near = Math.random();
    return {
      x: Math.random() * W, y, r: 1 + near * near * 2.4, v: 26 + near * 44,
      phase: Math.random() * 6.28, solid: Math.random() < 0.45,
    };
  };
  function resize() {
    W = root.clientWidth;
    H = window.innerHeight;
    sky.width = W * dpr;
    sky.height = H * dpr;
    sky.style.width = `${W}px`;
    sky.style.height = `${H}px`;
    const count = still ? 0 : Math.round(Math.min(150, Math.max(45, (W * H) / 9000)));
    flakes = Array.from({ length: count }, () => makeFlake(Math.random() * H));
    drawGround(groundDepth());
  }

  const born = performance.now();
  const depthOf = (p: { born: number }) =>
    START_DEPTH + (1 - START_DEPTH) * ease(clamp01((performance.now() - p.born) / GROW_MS));
  const groundDepth = () => depthOf({ born });

  function land(f: Flake, prevY: number, scroll: number) {
    for (const p of piles.values()) {
      if (!p.shown || p.kind !== "box") continue;
      const x = p.fixed ? f.x : f.x - bodyLeft;
      const top = p.fixed ? p.y : p.y - scroll;
      if (x < p.x + 6 || x > p.x + p.w - 6 || prevY > top || f.y < top) continue;
      const at = Math.round(x - p.x);
      for (let k = -7; k <= 7; k++) {
        const i = at + k;
        if (i >= 0 && i < p.w) p.bumps[i] = Math.min(3, p.bumps[i] + 0.5 * (1 - (k * k) / 56));
      }
      p.dirty = true;
      return true;
    }
    return false;
  }

  const cat = snowOnCat(still);
  let bodyLeft = 0;
  let lastScroll = window.scrollY;
  let last = performance.now();
  let raf = 0;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const scroll = window.scrollY;
    const slid = scroll - lastScroll;
    lastScroll = scroll;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const wind = Math.sin(now / 7000) * 14;
    for (const pass of [0, 1]) {
      // a faint blue rim keeps white flakes readable on the light theme
      ctx.fillStyle = pass ? SNOW : "rgba(140, 170, 208, 0.55)";
      ctx.beginPath();
      for (const f of flakes) {
        if (!pass) {
          const prevY = f.y;
          f.y += f.v * dt;
          f.x += (wind + Math.sin(now / 900 + f.phase) * 12) * dt;
          if (f.solid && (cat.catch(f) || land(f, prevY, scroll))) Object.assign(f, makeFlake(-6));
          if (f.y > H + 6) Object.assign(f, makeFlake(-6));
          f.y -= slid * (f.v / 140); // gentle parallax while scrolling
          if (f.y > H + 6) f.y %= H;
          else if (f.y < -40) f.y = ((f.y % H) + H) % H;
          if (f.x > W + 6) f.x = -6;
          else if (f.x < -6) f.x = W + 6;
        }
        const r = pass ? f.r : f.r + 0.7;
        ctx.moveTo(f.x + r, f.y);
        ctx.arc(f.x, f.y, r, 0, 6.2832);
      }
      ctx.fill();
    }
    cat.frame(ctx, dt);
  }

  // ---- upkeep --------------------------------------------------------------
  let ticks = 0;
  function upkeep() {
    if (Date.now() >= endsAt) return stop();
    if (document.hidden) return;
    if (ticks++ % 5 === 0) scan();
    bodyLeft = document.body.getBoundingClientRect().left;
    measure();
    for (const p of piles.values()) {
      if (!p.shown) continue;
      const top = p.fixed ? p.y : p.y - window.scrollY;
      if (p.kind !== "photo" && (top > H + 300 || top + p.h < -300)) continue; // off screen
      const depth = depthOf(p);
      if (p.dirty || depth - p.drawnDepth > 0.02) drawPile(p, depth);
    }
    if (ticks % 5 === 0 && groundDepth() < 1) drawGround(groundDepth());
  }

  resize();
  upkeep();
  const timer = setInterval(upkeep, 400);
  window.addEventListener("resize", resize);
  // headings are traced from the real font, so redraw once it has loaded
  document.fonts?.ready.then(() => piles.forEach((p) => (p.dirty = true)));
  raf = requestAnimationFrame(frame);

  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", resize);
    piles.forEach((p) => p.canvas.remove());
    piles.clear();
    pageLayer.remove();
    windowLayer.remove();
    cat.stop();
    delete root.dataset.snow;
  }
  return stop;
}
