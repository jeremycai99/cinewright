const ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const CURRENCY: Record<string, string> = { "£": "pounds", $: "dollars", "€": "euros" };

function under100(n: number): string[] {
  if (n < 20) return [ONES[n] as string];
  const t = TENS[Math.floor(n / 10)] as string;
  return n % 10 === 0 ? [t] : [t, ONES[n % 10] as string];
}

function cardinal(n: number): string[] {
  if (n < 100) return under100(n);
  if (n < 1000) {
    const rest = n % 100;
    return [ONES[Math.floor(n / 100)] as string, "hundred", ...(rest ? under100(rest) : [])];
  }
  const rest = n % 1000;
  return [...cardinal(Math.floor(n / 1000)), "thousand", ...(rest ? cardinal(rest) : [])];
}

/** How a number is said: years 1100–1999 and 2010–2099 in pairs ("twenty fourteen"), else a cardinal. */
function spoken(n: number): string[] {
  if ((n >= 1100 && n <= 1999) || (n >= 2010 && n <= 2099)) {
    const hi = Math.floor(n / 100);
    const lo = n % 100;
    if (lo === 0) return [...under100(hi), "hundred"];
    return [...under100(hi), ...(lo < 10 ? ["oh", ONES[lo] as string] : under100(lo))];
  }
  return cardinal(n);
}

/**
 * The words of `text` for matching takes: lower case; punctuation dropped except an apostrophe
 * inside a word; whole numbers up to 9999 spelt out — a bare number in a year range in pairs, a number
 * with thousands commas, a decimal or a currency sign as a cardinal; a leading currency sign
 * becomes its name after the number; decimals as "<int> point <digits>".
 */
export function normWords(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/\s+/)) {
    const m = /^([£$€]?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/.exec(raw.replace(/^[^\w£$€]+/, ""));
    if (m) {
      const digits = m[2] as string;
      const n = Number(digits.replaceAll(",", ""));
      if (n <= 9999) {
        const plain = m[1] === "" && m[3] === undefined && !digits.includes(",");
        out.push(...(plain ? spoken(n) : cardinal(n)));
        if (m[3] !== undefined)
          out.push("point", ...[...m[3]].map((d) => ONES[Number(d)] as string));
        if (m[1]) out.push(CURRENCY[m[1]] as string);
        continue;
      }
    }
    const word = raw.replace(/[^\p{L}\p{N}']+/gu, "").replace(/^'+|'+$/g, "");
    if (word) out.push(word);
  }
  return out;
}
