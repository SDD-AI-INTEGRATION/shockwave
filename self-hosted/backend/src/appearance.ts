import { z } from "zod";

export const themes = [["system", "Sistem"], ["light", "Terang"], ["dark", "Gelap"]] as const;
export const accents = [
  ["shockwave", "Biru", "#1e31ae"], ["violet", "Ungu", "#6b4ce6"], ["teal", "Toska", "#138e82"],
  ["green", "Hijau", "#16915f"], ["orange", "Oranye", "#be6218"], ["red", "Merah", "#bf4444"],
  ["graphite", "Grafit", "#545e78"],
] as const;
export const appearanceSchema = z.object({
  theme: z.enum(themes.map(([id]) => id)),
  accent: z.enum(accents.map(([id]) => id)),
}).strict();
export type Appearance = z.infer<typeof appearanceSchema>;
export const defaultAppearance: Appearance = { theme: "system", accent: "shockwave" };

export type BrandingScope = "global" | "assignments" | "risks" | "mom" | "operations" | "bast";
