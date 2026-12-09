import { Easing } from "remotion";
import { loadFont as loadFunnel } from "@remotion/google-fonts/FunnelDisplay";
import { loadFont as loadGeist } from "@remotion/google-fonts/Geist";
import { loadFont as loadMono } from "@remotion/google-fonts/GeistMono";

// Palet "golden hour", sama dengan src/app/globals.css di web.
export const C = {
  canvas: "#f6f2ec",
  ink: "#1e1b23",
  mist: "#4a4246",
  fog: "#766c68",
  line: "#ebe4da",
  cash: "#0d9e6b",
  gold: "#f5a83a",
  copper: "#9a4f0e",
  flap: "#c2490f",
};

export const display = loadFunnel("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;
export const sans = loadGeist("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;
export const mono = loadMono("normal", { weights: ["400", "500", "600"], subsets: ["latin"] }).fontFamily;

export const ease = Easing.bezier(0.2, 0.8, 0.2, 1);
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
