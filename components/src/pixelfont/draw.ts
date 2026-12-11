import { GLYPHS } from "./glyphs.js";

const SVG = "http://www.w3.org/2000/svg";

/**
 * Pixel text as SVG (M8.4d): one `<g>` per character, each ink cell a `scale`-sized square, so
 * text stays crisp at any size and a caller can reveal it character by character.
 */
export function pixelText(
  lines: readonly string[],
  color: string,
  scale: number,
  lineGap: number,
): { svg: SVGSVGElement; chars: SVGGElement[] } {
  const svg = document.createElementNS(SVG, "svg");
  const width = Math.max(1, ...lines.map((l) => l.length * 6)) * scale;
  const height = Math.max(1, (lines.length - 1) * lineGap + 7 * scale);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.style.position = "absolute";
  svg.style.overflow = "visible";
  const chars: SVGGElement[] = [];
  lines.forEach((line, row) => {
    [...line.toUpperCase()].forEach((ch, col) => {
      const g = document.createElementNS(SVG, "g");
      g.setAttribute("fill", color);
      const glyph = GLYPHS[ch] ?? (GLYPHS["?"] as string);
      for (let cell = 0; cell < 35; cell += 1) {
        if (glyph[cell] !== "#") continue;
        const r = document.createElementNS(SVG, "rect");
        r.setAttribute("x", String((col * 6 + (cell % 5)) * scale));
        r.setAttribute("y", String(row * lineGap + Math.floor(cell / 5) * scale));
        r.setAttribute("width", String(scale));
        r.setAttribute("height", String(scale));
        g.append(r);
      }
      svg.append(g);
      chars.push(g);
    });
  });
  return { svg, chars };
}
