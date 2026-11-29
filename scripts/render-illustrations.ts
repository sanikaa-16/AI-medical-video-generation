/**
 * Renders the supporting visuals and the demo presenter from simple SVG drawings.
 * They are original, non-graphic placeholders; replace them with clinically
 * reviewed artwork (same file names, 1080x1920) for real use.
 */
import { writeFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";

const P = "#4b2390";
const PD = "#2c1257";
const L = "#e2d9f4";
const SKIN = "#c98e6b";
const BONE = "#f3e6cf";
const BONE_LINE = "#c9ae7f";
const METAL = "#8f9bb3";
const GREEN = "#2f9e68";

const render = (file: string, svg: string) =>
  writeFileSync(file, new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng());

const svg = (width: number, height: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;

/** Full-frame card: the title is drawn above and captions below by the assembler. */
const card = (art: string) =>
  svg(
    1080,
    1920,
    `<rect width="1080" height="1920" fill="#f4f1fb"/>
     <circle cx="990" cy="1780" r="300" fill="#ece6f8"/><circle cx="40" cy="1500" r="180" fill="#ece6f8"/>
     <rect x="70" y="310" width="940" height="830" rx="48" fill="#ffffff" stroke="${L}" stroke-width="4"/>
     ${art}`,
  );

const line = (d: string, color = P, width = 20) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const tick = (x: number, y: number) =>
  `<circle cx="${x}" cy="${y}" r="38" fill="${GREEN}"/>${line(`M${x - 17} ${y} l12 13 l24 -26`, "#fff", 10)}`;
const person = (x: number, y: number, shirt: string) =>
  `<circle cx="${x}" cy="${y}" r="62" fill="${SKIN}"/><path d="M${x - 105} ${y + 270} v-80 a105 105 0 0 1 210 0 v80z" fill="${shirt}"/>`;
const calendar = (x: number, y: number) =>
  `<rect x="${x}" y="${y}" width="520" height="460" rx="32" fill="#fff" stroke="${P}" stroke-width="14"/>
   <rect x="${x}" y="${y}" width="520" height="110" rx="32" fill="${P}"/>
   ${[0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => `<rect x="${x + 55 + c * 112}" y="${y + 165 + r * 92}" width="72" height="56" rx="12" fill="${L}"/>`)).join("")}`;

const visuals: Record<string, string> = {
  preparation: `<rect x="290" y="420" width="500" height="620" rx="36" fill="#fff" stroke="${P}" stroke-width="16"/>
    <rect x="430" y="385" width="220" height="90" rx="28" fill="${P}"/>
    ${[590, 730, 870].map((y) => `${tick(385, y)}${line(`M465 ${y} H700`, L, 28)}`).join("")}`,
  admission: `<rect x="250" y="520" width="580" height="500" rx="24" fill="${L}"/>
    <rect x="410" y="420" width="260" height="600" rx="24" fill="#fff" stroke="${P}" stroke-width="14"/>
    <path d="M510 480 h60 v50 h50 v60 h-50 v50 h-60 v-50 h-50 v-60 h50z" fill="#d6455d"/>
    <rect x="475" y="850" width="130" height="170" rx="16" fill="${P}"/>
    ${[600, 730, 860].flatMap((y) => [295, 710].map((x) => `<rect x="${x}" y="${y}" width="75" height="75" rx="12" fill="#fff"/>`)).join("")}
    ${line("M180 1030 H900", PD, 14)}`,
  checks: `<rect x="190" y="430" width="700" height="420" rx="36" fill="${PD}"/>
    ${line("M240 650 h150 l50 -120 l75 230 l65 -160 l35 50 h225", "#7fe0ae", 18)}
    ${tick(420, 975)}${tick(540, 975)}${tick(660, 975)}`,
  anaesthesia: `${person(540, 560, P)}
    <path d="M540 880 c-150 -95 -150 -210 -62 -215 c35 -2 55 22 62 42 c7 -20 27 -44 62 -42 c88 5 88 120 -62 215z" fill="#e9798b" transform="translate(0 105)"/>
    ${line("M505 550 q15 14 30 0 M575 550 q15 14 30 0 M515 590 q40 25 70 0", PD, 8)}
    ${line("M690 470 h70 l-70 75 h70", P, 14)}${line("M790 390 h50 l-50 52 h50", P, 10)}`,
  // Simplified schematic: femur, implant surfaces, spacer and tibia.
  knee: `<path d="M455 380 h170 v210 q95 25 95 110 q0 50 -55 55 h-250 q-55 -5 -55 -55 q0 -85 95 -110z" fill="${BONE}" stroke="${BONE_LINE}" stroke-width="8"/>
    <path d="M362 690 q10 -20 45 -18 h266 q35 -2 45 18 q8 85 -80 98 q-52 8 -98 -22 q-46 30 -98 22 q-88 -13 -80 -98z" fill="${METAL}" stroke="#66718a" stroke-width="8"/>
    <rect x="385" y="798" width="310" height="42" rx="20" fill="#ffffff" stroke="${P}" stroke-width="8"/>
    <rect x="375" y="846" width="330" height="40" rx="14" fill="${METAL}" stroke="#66718a" stroke-width="6"/>
    <path d="M385 888 h310 q5 55 -70 75 l-10 127 h-150 l-10 -127 q-75 -20 -70 -75z" fill="${BONE}" stroke="${BONE_LINE}" stroke-width="8"/>
    ${line("M830 730 L735 752", P, 10)}${line("M830 818 L720 819", P, 10)}${line("M830 910 L725 868", P, 10)}
    <circle cx="850" cy="727" r="18" fill="${P}"/><circle cx="850" cy="818" r="18" fill="${P}"/><circle cx="850" cy="915" r="18" fill="${P}"/>`,
  recovery: `<rect x="170" y="760" width="740" height="110" rx="30" fill="${P}"/>
    ${line("M190 600 V970 M890 720 V970", PD, 28)}
    <rect x="220" y="660" width="180" height="100" rx="45" fill="${L}"/>
    <circle cx="340" cy="625" r="66" fill="${SKIN}"/>
    <path d="M395 760 q20 -110 140 -100 l290 35 q60 15 45 65z" fill="#bda9e6"/>
    ${line("M320 625 q14 12 28 0 M365 625 q10 10 22 0", PD, 7)}
    <path d="M730 520 c-95 -60 -95 -135 -38 -138 c22 -1 34 14 38 26 c4 -12 16 -27 38 -26 c57 3 57 78 -38 138z" fill="#e9798b"/>`,
  physiotherapy: `${line("M240 640 H850 M270 640 V1010 M820 640 V1010", METAL, 24)}
    <circle cx="500" cy="465" r="68" fill="${SKIN}"/>
    ${line("M500 560 V780", P, 76)}${line("M495 600 L360 640 M505 600 L650 640", SKIN, 36)}
    ${line("M495 790 L455 990 L400 995", PD, 48)}${line("M515 790 L640 850 L740 830", PD, 48)}
    ${line("M730 940 q70 -35 70 -100 m-34 22 l34 -28 l22 40", GREEN, 16)}
    ${line("M180 1040 H900", PD, 14)}`,
  wound: `<path d="M430 390 h220 q-25 200 15 320 q35 110 -10 370 h-205 q-50 -250 -20 -370 q35 -120 0 -320z" fill="${SKIN}"/>
    <g transform="rotate(-8 540 720)"><rect x="350" y="650" width="380" height="150" rx="60" fill="#ffffff" stroke="${P}" stroke-width="12"/>
    <rect x="470" y="675" width="140" height="100" rx="18" fill="${L}"/></g>
    <circle cx="810" cy="500" r="90" fill="${L}"/><path d="M780 475 h25 v-30 h30 v30 h30 v30 h-30 v30 h-30 v-30 h-25z" fill="${P}" transform="translate(-10 0)"/>`,
  gallbladder: `<path d="M300 610 Q335 460 545 480 Q790 495 840 580 Q825 680 665 695 Q570 705 530 740 Q390 820 320 725 Q285 680 300 610z" fill="#b9786b"/>
    ${line("M547 760 q30 -14 28 -56", "#7a9c78", 18)}
    <ellipse cx="495" cy="832" rx="56" ry="90" transform="rotate(35 495 832)" fill="${GREEN}" stroke="#1f6e48" stroke-width="9"/>`,
  movement: `<circle cx="540" cy="480" r="66" fill="${SKIN}"/>${line("M540 580 V780", P, 80)}
    ${line("M540 610 L450 740 M540 610 L630 740", SKIN, 34)}${line("M540 795 L460 995 M540 795 L630 995", PD, 48)}
    ${line("M200 1030 H880", PD, 14)}`,
  dressing: `<path d="M350 1060 V660 Q350 520 465 485 Q540 540 615 485 Q730 520 730 660 V1060z" fill="#bda9e6"/>
    <circle cx="540" cy="440" r="55" fill="${SKIN}"/>
    <rect x="385" y="760" width="150" height="118" rx="28" fill="#fff" stroke="${P}" stroke-width="10"/>
    <rect x="427" y="790" width="66" height="58" rx="12" fill="${L}"/>`,
  followup: `${calendar(280, 460)}${tick(729, 899)}<circle cx="729" cy="899" r="70" fill="none" stroke="${GREEN}" stroke-width="12"/>`,
};

for (const [name, art] of Object.entries(visuals)) render(`assets/visuals/${name}.png`, card(art));

// Circle mask and ring for the doctor shown alongside a visual.
render("assets/visuals/pip-mask.png", svg(360, 360, `<rect width="360" height="360" fill="#000"/><circle cx="180" cy="180" r="178" fill="#fff"/>`));
render("assets/visuals/pip-ring.png", svg(380, 380, `<circle cx="190" cy="190" r="180" fill="none" stroke="#ffffff" stroke-width="12"/><circle cx="190" cy="190" r="187" fill="none" stroke="${P}" stroke-width="4"/>`));

/** Illustrated placeholder presenter. It is a drawing, not an AI avatar. */
const doctor = (mouthOpen: boolean) =>
  svg(
    1080,
    1920,
    // Solid chroma green, like the prepared portrait, so animations show behind.
    `<rect width="1080" height="1920" fill="#00b140"/>
     <path d="M120 1920 v-560 q0 -300 330 -350 h180 q330 50 330 350 v560z" fill="#ffffff"/>
     <path d="M440 1010 l100 250 l100 -250z" fill="${P}"/>
     ${line("M440 1010 L540 1270 L640 1010", "#d7d3e3", 14)}
     <rect x="478" y="840" width="124" height="190" rx="55" fill="#b77f5e"/>
     <path d="M308 650 q-25 -325 232 -325 q257 0 232 325 q40 190 -40 260 h-385 q-79 -70 -39 -260z" fill="#2b1d1a"/>
     <ellipse cx="540" cy="672" rx="188" ry="228" fill="${SKIN}"/>
     <path d="M352 625 q10 -235 200 -225 q165 5 180 215 q-100 -25 -140 -125 q-70 110 -240 135z" fill="#2b1d1a"/>
     <ellipse cx="465" cy="655" rx="20" ry="24" fill="#1d1a26"/><ellipse cx="615" cy="655" rx="20" ry="24" fill="#1d1a26"/>
     ${line("M425 598 q40 -22 78 -2 M577 596 q40 -20 78 2", "#2b1d1a", 12)}
     ${line("M540 675 q-12 55 -4 68 q12 12 30 2", "#a96f50", 9)}
     ${mouthOpen
       ? `<path d="M478 790 q62 -12 124 0 q-12 62 -62 62 q-50 0 -62 -62z" fill="#6e2c33"/><path d="M490 793 q50 -7 100 0 l-8 12 h-84z" fill="#fff"/>`
       : line("M478 795 q62 45 124 0", "#8d3e44", 13)}
     ${line("M385 1055 q-45 250 40 330 q70 60 110 -20", "#3b3f52", 22)}${line("M690 1060 q35 160 -5 260", "#3b3f52", 22)}
     <circle cx="540" cy="1360" r="40" fill="#8f9bb3" stroke="#3b3f52" stroke-width="12"/>
     <rect x="690" y="1330" width="170" height="100" rx="14" fill="${L}"/>
     <path d="M760 1348 h30 v18 h18 v30 h-18 v18 h-30 v-18 h-18 v-30 h18z" fill="${P}"/>`,
  );
render("assets/doctor/demo-closed.png", doctor(false));
render("assets/doctor/demo-open.png", doctor(true));
console.log("Rendered visuals and the demo presenter.");
