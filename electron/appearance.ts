import { castByGender } from "./cast";
import type { Appearance, Gender } from "./types";
export const names: Record<Gender, string[]> = {
  male: [
    "도윤",
    "시우",
    "지호",
    "준서",
    "유준",
    "서준",
    "태오",
    "건우",
    "현우",
    "민준",
    "우진",
    "이준",
  ],
  female: [
    "서연",
    "하윤",
    "지유",
    "서아",
    "수아",
    "유나",
    "채원",
    "지아",
    "예린",
    "소율",
    "다은",
    "예서",
  ],
};
export const castNames = {
  male: castByGender.male.map((c) => c.name),
  female: castByGender.female.map((c) => c.name),
};
export const styleNames = {
  male: castByGender.male.map((c) => c.name),
  female: castByGender.female.map((c) => c.name),
};
export const isAppearance = (a: unknown): a is Appearance =>
  !!a &&
  typeof a === "object" &&
  ["male", "female"].includes((a as Appearance).gender) &&
  Number.isInteger((a as Appearance).style) &&
  (a as Appearance).style >= 0 &&
  (a as Appearance).style < castByGender[(a as Appearance).gender].length;
export function randomAppearance(
  gender: Gender = Math.random() < 0.5 ? "male" : "female",
  except?: number,
): Appearance {
  const styles = castByGender[gender]
    .map((_, i) => i)
    .filter((s) => s !== except);
  return { gender, style: styles[Math.floor(Math.random() * styles.length)] };
}
export function appearanceFor(seed: string | number): Appearance {
  let hash = 0;
  for (const c of String(seed)) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return { gender: hash % 2 ? "female" : "male", style: (hash >>> 1) % 4 };
}
export function suggestedNames(gender: Gender, query = "") {
  return names[gender].filter((n) => !query.trim() || n.includes(query.trim()));
}
