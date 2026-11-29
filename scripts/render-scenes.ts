/**
 * Renders the animated backgrounds (assets/scenes/<name>.mp4): one clip per topic,
 * shown above the doctor while she talks about it. Original, non-graphic drawings.
 * Replace with clinically reviewed animation (same names and size) for real use.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { Resvg } from "@resvg/resvg-js";
import { ffmpegPath } from "../lib/ffmpeg";
import { SCENE } from "../lib/video-assembler";

const FPS = 25;
const SECONDS = 8;

const P = "#4b2390";
const PD = "#2c1257";
const L = "#e2d9f4";
const SKIN = "#c98e6b";
const BONE = "#f3e6cf";
const BONE_LINE = "#c9ae7f";
const METAL = "#8f9bb3";
const GREEN = "#2f9e68";
const RED = "#d6455d";
const PINK = "#e9798b";

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** 0 → 1 between `start` and `start + length` seconds, easing out. */
const ease = (t: number, start: number, length: number) => 1 - (1 - clamp((t - start) / length)) ** 3;
const wave = (t: number, period: number) => Math.sin((t / period) * Math.PI * 2);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const at = (x: number, y: number, scale: number, body: string) =>
  `<g transform="translate(${x} ${y}) scale(${scale}) translate(${-x} ${-y})">${body}</g>`;
const line = (d: string, colour = P, width = 14, extra = "") =>
  `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const tick = (x: number, y: number, k: number) =>
  k <= 0 ? "" : at(x, y, 0.4 + 0.6 * k, `<circle cx="${x}" cy="${y}" r="34" fill="${GREEN}"/>${line(`M${x - 15} ${y} l11 12 l21 -23`, "#fff", 9)}`);
const heart = (x: number, y: number, s: number, colour = PINK) =>
  `<path transform="translate(${x} ${y}) scale(${s})" d="M0 40 C-70 -5 -66 -55 -30 -56 C-14 -57 -4 -45 0 -34 C4 -45 14 -57 30 -56 C66 -55 70 -5 0 40z" fill="${colour}"/>`;
const plus = (x: number, y: number, s: number, opacity: number) =>
  `<path transform="translate(${x} ${y}) scale(${s})" opacity="${opacity}" d="M-8 -24h16v16h16v16h-16v16h-16v-16h-16v-16h16z" fill="${P}"/>`;
const floating = (t: number) =>
  [[150, 150, 1], [930, 190, 0.8], [210, 440, 0.7], [880, 430, 1.1]]
    .map(([x, y, s], i) => plus(x, y + wave(t + i, 4) * 16, s, 0.28))
    .join("");
/** A polyline drawn progressively from left to right. */
function drawn(points: [number, number][], k: number, colour: string, width: number): string {
  const lengths = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  let remaining = clamp(k) * lengths.reduce((a, b) => a + b, 0);
  if (remaining <= 0) return "";
  let d = `M${points[0][0]} ${points[0][1]}`;
  for (let i = 0; i < lengths.length && remaining > 0; i++) {
    const part = Math.min(1, remaining / lengths[i]);
    d += ` L${lerp(points[i][0], points[i + 1][0], part)} ${lerp(points[i][1], points[i + 1][1], part)}`;
    remaining -= lengths[i];
  }
  return line(d, colour, width);
}

const SCENES: Record<string, (t: number) => string> = {
  welcome: (t) => {
    const beat = 1 + 0.07 * Math.max(0, wave(t, 1.2)) ** 4;
    const rings = [0, 1, 2]
      .map((i) => {
        const k = ((t + i) % 3) / 3;
        return `<circle cx="540" cy="300" r="${130 + k * 150}" fill="none" stroke="${P}" stroke-width="6" opacity="${(1 - k) * 0.3}"/>`;
      })
      .join("");
    return `${floating(t)}${rings}<circle cx="540" cy="300" r="140" fill="#fff"/>${heart(540, 308, 1.5 * beat)}`;
  },
  preparation: (t) =>
    `${floating(t)}<rect x="350" y="70" width="380" height="490" rx="30" fill="#fff" stroke="${P}" stroke-width="12"/>
     <rect x="455" y="40" width="170" height="68" rx="22" fill="${P}"/>
     ${[200, 320, 440]
       .map((y, i) => {
         const start = 0.5 + i * 0.9;
         return `<rect x="410" y="${y - 28}" width="56" height="56" rx="14" fill="${L}"/>${tick(438, y, ease(t, start, 0.5))}
           ${line(`M500 ${y} h${lerp(1, 180, ease(t, start - 0.25, 0.6))}`, L, 22)}`;
       })
       .join("")}`,
  admission: (t) => {
    const walk = ease(t, 0.3, 3.2);
    const x = lerp(150, 450, walk);
    const step = walk < 1 ? wave(t, 0.6) * 26 : 0;
    return `<rect x="440" y="170" width="520" height="380" rx="22" fill="${L}"/>
      <rect x="560" y="80" width="280" height="470" rx="22" fill="#fff" stroke="${P}" stroke-width="12"/>
      ${at(700, 185, 1 + 0.08 * wave(t, 2), `<path d="M676 130h48v32h32v48h-32v32h-48v-32h-32v-48h32z" fill="${RED}"/>`)}
      <rect x="640" y="360" width="120" height="190" rx="14" fill="${P}"/>
      ${[200, 290, 380].flatMap((y) => [475, 870].map((wx) => `<rect x="${wx}" y="${y}" width="60" height="60" rx="10" fill="#fff"/>`)).join("")}
      <circle cx="${x}" cy="360" r="34" fill="${SKIN}"/>${line(`M${x} 405 V470`, P, 52)}
      ${line(`M${x} 480 L${x - step} 545 M${x} 480 L${x + step} 545`, PD, 24)}
      ${line("M100 556 H990", PD, 10)}${tick(560, 100, ease(t, 3.6, 0.5))}`;
  },
  checks: (t) => {
    const beat: [number, number][] = [[260, 250], [400, 250], [445, 160], [510, 345], [575, 200], [610, 250], [820, 250]];
    return `${floating(t)}<rect x="220" y="80" width="640" height="340" rx="34" fill="${PD}"/>
      ${drawn(beat, (t % 2.4) / 1.8, "#7fe0ae", 14)}
      ${[420, 540, 660].map((x, i) => `<circle cx="${x}" cy="500" r="34" fill="${L}"/>${tick(x, 500, ease(t, 1.2 + i * 0.9, 0.5))}`).join("")}`;
  },
  anaesthesia: (t) => {
    const breathe = (wave(t, 4) + 1) / 2;
    const zs = [0, 1, 2]
      .map((i) => {
        const k = ((t * 0.45 + i / 3) % 1 + 1) % 1;
        const s = 18 + k * 30;
        return line(`M${690 + k * 150} ${240 - k * 170} h${s} l${-s} ${s} h${s}`, P, 10, `opacity="${1 - k}"`);
      })
      .join("");
    return `<circle cx="540" cy="300" r="${185 + breathe * 75}" fill="${L}" opacity="0.55"/>
      <circle cx="540" cy="300" r="${165 + breathe * 35}" fill="#fff"/>
      <circle cx="540" cy="285" r="105" fill="${SKIN}"/>
      ${line("M488 275 q22 20 44 0 M550 275 q22 20 44 0", PD, 9)}${line("M505 335 q35 22 70 0", PD, 9)}
      <path d="M385 470 q155 -110 310 0z" fill="${P}"/>${zs}`;
  },
  knee: (t) => {
    const femur = ease(t, 0.7, 1.1);
    const tibia = ease(t, 1.6, 1.1);
    const spacer = ease(t, 2.5, 0.9);
    const glow = t > 3.6 ? 0.25 + 0.2 * wave(t, 1.8) : 0;
    return `<circle cx="540" cy="310" r="215" fill="#fff"/>
      <circle cx="540" cy="315" r="${150 + 10 * wave(t, 1.8)}" fill="${GREEN}" opacity="${glow}"/>
      <path d="M475 40 h130 v150 q75 18 75 82 q0 38 -42 42 h-196 q-42 -4 -42 -42 q0 -64 75 -82z" fill="${BONE}" stroke="${BONE_LINE}" stroke-width="7"/>
      <path d="M418 377 h244 q4 42 -55 56 l-8 135 h-118 l-8 -135 q-59 -14 -55 -56z" fill="${BONE}" stroke="${BONE_LINE}" stroke-width="7"/>
      <g transform="translate(${(1 - femur) * 420} ${(1 - femur) * -40})" opacity="${clamp(femur * 3)}">
        <path d="M402 272 q8 -16 35 -14 h206 q27 -2 35 14 q6 66 -62 76 q-40 6 -76 -17 q-36 23 -76 17 q-68 -10 -62 -76z" fill="${METAL}" stroke="#66718a" stroke-width="7"/></g>
      <g transform="translate(${(1 - tibia) * -420} ${(1 - tibia) * 30})" opacity="${clamp(tibia * 3)}">
        <rect x="412" y="372" width="256" height="30" rx="11" fill="${METAL}" stroke="#66718a" stroke-width="6"/></g>
      <g transform="translate(${(1 - spacer) * 420} 0)" opacity="${clamp(spacer * 3)}">
        <rect x="420" y="338" width="240" height="32" rx="15" fill="#fff" stroke="${P}" stroke-width="7"/></g>
      ${tick(800, 330, ease(t, 3.6, 0.5))}`;
  },
  recovery: (t) => {
    const beat = 1 + 0.12 * Math.max(0, wave(t, 1.1)) ** 4;
    return `${floating(t)}<rect x="190" y="380" width="700" height="90" rx="28" fill="${P}"/>
      ${line("M210 240 V540 M870 330 V540", PD, 26)}
      <rect x="240" y="300" width="160" height="82" rx="40" fill="${L}"/>
      <circle cx="355" cy="268" r="58" fill="${SKIN}"/>${line("M335 266 q13 11 26 0 M376 266 q10 9 20 0", PD, 7)}
      <path d="M405 382 q20 ${-92 - wave(t, 3.5) * 10} 130 -84 l260 32 q58 14 42 52z" fill="#bda9e6"/>
      ${heart(720, 175, 1.1 * beat)}
      <rect x="320" y="515" width="440" height="30" rx="15" fill="${L}"/>
      <rect x="320" y="515" width="${30 + 410 * ease(t, 0.5, 6)}" height="30" rx="15" fill="${GREEN}"/>`;
  },
  physiotherapy: (t) => {
    const lift = (1 - Math.cos((t / 2.6) * Math.PI * 2)) / 2;
    const knee = [665, lerp(450, 375, lift)];
    const foot = [lerp(690, 815, lift), lerp(545, 355, lift)];
    return `${line("M270 270 H810 M290 270 V550 M790 270 V550", METAL, 18)}
      <circle cx="520" cy="110" r="56" fill="${SKIN}"/>${line("M520 190 V380", P, 64)}
      ${line("M512 225 L390 270 M528 225 L650 270", SKIN, 30)}
      ${line("M505 385 L475 540 L430 545", PD, 40)}
      ${line(`M535 385 L${knee[0]} ${knee[1]} L${foot[0]} ${foot[1]}`, PD, 40)}
      <g opacity="${0.35 + 0.65 * lift}">${line("M880 450 q55 -55 22 -140 m-38 28 l38 -30 l24 42", GREEN, 13)}</g>
      ${line("M180 560 H900", PD, 10)}`;
  },
  wound: (t) => {
    const apply = ease(t, 0.6, 1.4);
    return `${floating(t)}<path d="M440 30 h200 q-24 175 12 280 q32 96 -10 260 h-185 q-44 -170 -18 -280 q32 -110 1 -260z" fill="${SKIN}"/>
      <g transform="translate(${(1 - apply) * -460} 0) rotate(-8 540 330)" opacity="${clamp(apply * 3)}">
        <rect x="380" y="270" width="320" height="130" rx="52" fill="#fff" stroke="${P}" stroke-width="10"/>
        <rect x="478" y="292" width="124" height="86" rx="16" fill="${L}"/></g>
      ${tick(760, 330, ease(t, 2.3, 0.5))}${at(820, 150, 0.5 + 0.5 * ease(t, 2.8, 0.6), plus(820, 150, 2.4, ease(t, 2.8, 0.6)))}`;
  },
  // Simplified, non-graphic schematic seen from the front: the patient's right side
  // (where the gallbladder sits) is on the viewer's left.
  gallbladder: (t) => {
    const show = ease(t, 0.3, 0.8);
    const lift = ease(t, 2.6, 1.4);
    const pulse = 1 + 0.05 * wave(t, 1.6) * (1 - lift);
    return `<circle cx="540" cy="305" r="265" fill="#fff"/>
      <g opacity="${show}"><path d="M300 230 Q330 110 520 125 Q760 140 805 215 Q790 300 650 315 Q560 325 520 355 Q380 420 315 345 Q285 300 300 230z" fill="#b9786b"/></g>
      <path d="M522 366 q26 -12 24 -48" fill="none" stroke="#7a9c78" stroke-width="14" stroke-linecap="round" opacity="${show}"/>
      <ellipse cx="480" cy="425" rx="52" ry="80" transform="rotate(35 480 425)" fill="none" stroke="${P}" stroke-width="6" stroke-dasharray="14 14" opacity="${lift}"/>
      <g transform="translate(${lift * 290} ${lift * 30})" opacity="${show * (1 - 0.35 * lift)}">
        ${at(480, 425, pulse, `<ellipse cx="480" cy="425" rx="46" ry="74" transform="rotate(35 480 425)" fill="${GREEN}" stroke="#1f6e48" stroke-width="7"/>`)}</g>
      ${tick(800, 190, ease(t, 4.2, 0.5))}`;
  },
  movement: (t) => {
    const x = lerp(300, 720, ease(t, 0.4, 6));
    const step = wave(t, 1.3) * 52;
    return `${floating(t)}<circle cx="${x}" cy="130" r="56" fill="${SKIN}"/>${line(`M${x} 212 V375`, P, 70)}
      ${line(`M${x} 240 L${x - step * 0.9} 345 M${x} 240 L${x + step * 0.9} 345`, SKIN, 28)}
      ${line(`M${x} 385 L${x - step} 535 M${x} 385 L${x + step} 535`, PD, 40)}
      ${line("M150 560 H930", PD, 10)}
      ${[0, 1, 2].map((i) => `<ellipse cx="${200 + i * 62}" cy="535" rx="20" ry="9" fill="${L}" opacity="${ease(t, 0.8 + i * 0.5, 0.5)}"/>`).join("")}
      ${tick(900, 200, ease(t, 5.2, 0.5))}`;
  },
  dressing: (t) => {
    const apply = ease(t, 0.6, 1.4);
    return `${floating(t)}<path d="M360 570 V250 Q360 120 465 90 Q540 140 615 90 Q720 120 720 250 V570z" fill="#bda9e6"/>
      <circle cx="540" cy="62" r="46" fill="${SKIN}"/>
      <g transform="translate(${(1 - apply) * -430} ${(1 - apply) * 40})" opacity="${clamp(apply * 3)}">
        <rect x="400" y="330" width="132" height="104" rx="26" fill="#fff" stroke="${P}" stroke-width="9"/>
        <rect x="436" y="356" width="60" height="52" rx="10" fill="${L}"/></g>
      ${tick(810, 380, ease(t, 2.3, 0.5))}`;
  },
  followup: (t) => {
    const cells = [0, 1, 2]
      .flatMap((r) => [0, 1, 2, 3].map((c) => {
        const shown = ease(t, 0.3 + (r * 4 + c) * 0.08, 0.35);
        return `<rect x="${358 + c * 98}" y="${230 + r * 98}" width="66" height="60" rx="12" fill="${L}" opacity="${shown}"/>`;
      }))
      .join("");
    const ring = ease(t, 1.8, 1.0);
    return `${floating(t)}<rect x="300" y="60" width="480" height="490" rx="32" fill="#fff" stroke="${P}" stroke-width="12"/>
      <rect x="300" y="60" width="480" height="112" rx="32" fill="${P}"/>
      ${line("M400 40 V100 M680 40 V100", PD, 22)}${cells}
      <circle cx="587" cy="358" r="58" fill="none" stroke="${GREEN}" stroke-width="12" stroke-dasharray="${ring * 365} 400"/>
      ${tick(587, 358, ease(t, 2.8, 0.5))}`;
  },
};

const frame = (art: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${SCENE.width}" height="${SCENE.height}" viewBox="0 0 1080 600">
   <rect width="1080" height="600" fill="${SCENE.background}"/>${art}</svg>`;

// "npm run assets:scenes -- <name> ..." renders only those scenes.
const only = process.argv.slice(2);
for (const [name, draw] of Object.entries(SCENES).filter(([n]) => !only.length || only.includes(n))) {
  const encoder = spawn(ffmpegPath(), [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${SCENE.width}x${SCENE.height}`, "-r", String(FPS), "-i", "-",
    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    `assets/scenes/${name}.mp4`,
  ], { stdio: ["pipe", "inherit", "inherit"] });
  const closed = once(encoder, "close");
  for (let i = 0; i < FPS * SECONDS; i++) {
    const pixels = new Resvg(frame(draw(i / FPS)), { font: { loadSystemFonts: false } }).render().pixels;
    if (!encoder.stdin.write(pixels)) await once(encoder.stdin, "drain");
  }
  encoder.stdin.end();
  const [code] = await closed;
  if (code !== 0) throw new Error(`Encoding ${name} failed.`);
  console.log(`scene ${name}`);
}
