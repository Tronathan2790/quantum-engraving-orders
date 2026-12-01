import {
  Cinzel,
  Cinzel_Decorative,
  Cormorant_Garamond,
  Dancing_Script,
  Great_Vibes,
  JetBrains_Mono,
  Oswald,
  Outfit,
  Pinyon_Script,
  Rye,
  UnifrakturMaguntia,
} from "next/font/google";

const greatVibes = Great_Vibes({ subsets: ["latin"], weight: "400", variable: "--font-great-vibes", display: "swap" });
const pinyon = Pinyon_Script({ subsets: ["latin"], weight: "400", variable: "--font-pinyon", display: "swap" });
const dancing = Dancing_Script({ subsets: ["latin"], weight: "400", variable: "--font-dancing", display: "swap" });
const cinzelDecorative = Cinzel_Decorative({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-cinzel-decorative",
  display: "swap",
});
const unifraktur = UnifrakturMaguntia({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-unifraktur",
  display: "swap",
});
const cinzel = Cinzel({ subsets: ["latin"], weight: "500", variable: "--font-cinzel", display: "swap" });
const cormorant = Cormorant_Garamond({
  subsets: ["latin"],
  weight: "500",
  variable: "--font-cormorant",
  display: "swap",
});
const rye = Rye({ subsets: ["latin"], weight: "400", variable: "--font-rye", display: "swap" });
const oswald = Oswald({ subsets: ["latin"], weight: "500", variable: "--font-oswald", display: "swap" });
const outfit = Outfit({ subsets: ["latin"], weight: "500", variable: "--font-design-outfit", display: "swap" });
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-jetbrains",
  display: "swap",
});

function primaryFamily(font: { style: { fontFamily: string } }): string {
  return font.style.fontFamily.split(",")[0]?.replaceAll('"', "").trim() || font.style.fontFamily;
}

export const designFontVariables = [
  greatVibes.variable,
  pinyon.variable,
  dancing.variable,
  cinzelDecorative.variable,
  unifraktur.variable,
  cinzel.variable,
  cormorant.variable,
  rye.variable,
  oswald.variable,
  outfit.variable,
  jetbrains.variable,
].join(" ");

/** Canvas font-family names keyed by catalog font id. */
export const CANVAS_FONT_FAMILY: Record<string, string> = {
  "great-vibes": primaryFamily(greatVibes),
  pinyon: primaryFamily(pinyon),
  dancing: primaryFamily(dancing),
  "cinzel-decorative": primaryFamily(cinzelDecorative),
  unifraktur: primaryFamily(unifraktur),
  cinzel: primaryFamily(cinzel),
  cormorant: primaryFamily(cormorant),
  rye: primaryFamily(rye),
  oswald: primaryFamily(oswald),
  outfit: primaryFamily(outfit),
  jetbrains: primaryFamily(jetbrains),
};
