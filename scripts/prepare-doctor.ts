/** Compiles and runs the macOS cutout tool for the doctor portrait. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const input = process.argv[2] ?? "assets/doctor/reference.png";
const output = process.argv[3] ?? input.replace(/\.[a-z]+$/i, "-green.png");
if (process.platform !== "darwin") {
  throw new Error(`This tool needs macOS 14+. Elsewhere, save the doctor on a solid green background as ${output}.`);
}
if (!existsSync(input)) throw new Error(`Portrait not found: ${input}`);

const work = mkdtempSync(path.join(tmpdir(), "doctor-"));
try {
  const binary = path.join(work, "prepare-doctor");
  execFileSync(
    "clang",
    ["-fobjc-arc", "-Wall", "-mmacosx-version-min=14.0", "-framework", "Foundation", "-framework", "Vision",
      "-framework", "CoreImage", "-framework", "CoreGraphics", "-framework", "CoreVideo",
      "scripts/prepare-doctor.m", "-o", binary],
    { stdio: "inherit" },
  );
  execFileSync(binary, [input, output], { stdio: "inherit" });
} finally {
  rmSync(work, { recursive: true, force: true });
}
