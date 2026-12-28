import { describe, expect, it } from "vitest";
import { WHITE, brightness, parseColor } from "@/lib/color";
import { Report } from "@/lib/schema";
import { type SkyRules, ambientLight, checkSky, daylight, glowIn, hourOf, isNight, minutesUntil, skyMinutes, weatherAt } from "@/lib/sky";

const rules: SkyRules = {
  dayMinutes: 24,
  startHour: 9,
  night: { from: 20, to: 6 },
  light: [
    { hour: 0, color: "#202040" },
    { hour: 6, color: "#404040" },
    { hour: 8, color: "#ffffff" },
    { hour: 18, color: "#ffffff" },
    { hour: 20, color: "#606060" },
  ],
  lamp: "#ffe9c0",
  lantern: 40,
  seed: 5,
  weatherHours: 3,
  weather: { rain: { chance: 0.3, shade: "#808080", drops: 100, speed: 300, slant: 0.2 } },
};
const at = (hour: number, day = 0) => (day * 24 + hour) * 60;

describe("the clock", () => {
  it("starts at startHour and goes round once every dayMinutes of play", () => {
    expect(hourOf(skyMinutes(rules, 0))).toBe(9);
    expect(hourOf(skyMinutes(rules, 60_000))).toBe(10);
    expect(hourOf(skyMinutes(rules, 15 * 60_000))).toBe(0);
    expect(hourOf(skyMinutes(rules, 24 * 60_000))).toBe(9);
    expect(hourOf(skyMinutes({ ...rules, dayMinutes: 12 }, 60_000))).toBe(11);
  });

  it("adds the minutes that were slept away", () => {
    expect(hourOf(skyMinutes(rules, 60_000, 120))).toBe(12);
  });

  it("knows how long it is until an hour, tomorrow's when today's is gone, and never 0", () => {
    expect(minutesUntil(at(9), 12)).toBe(180);
    expect(minutesUntil(at(22), 7)).toBe(9 * 60);
    expect(minutesUntil(at(7), 7)).toBe(24 * 60);
    expect(minutesUntil(at(22, 5), 0)).toBe(120);
  });

  it("is night from one hour to the other, across midnight or not", () => {
    for (const hour of [20, 23.9, 0, 5.9]) expect(isNight(rules, at(hour)), String(hour)).toBe(true);
    for (const hour of [6, 12, 19.9]) expect(isNight(rules, at(hour)), String(hour)).toBe(false);
    const early = { ...rules, night: { from: 1, to: 4 } };
    expect([0.5, 1, 3.9, 4].map((hour) => isNight(early, at(hour)))).toEqual([false, true, true, false]);
  });
});

describe("the light", () => {
  it("is the colour of each hour, and between two of them it changes little by little", () => {
    expect(daylight(rules, at(0))).toEqual(parseColor("#202040"));
    expect(daylight(rules, at(6))).toEqual(parseColor("#404040"));
    expect(daylight(rules, at(12))).toEqual(WHITE);
    const steps = [6, 6.5, 7, 7.5, 8].map((hour) => brightness(daylight(rules, at(hour))));
    for (let index = 1; index < steps.length; index++) expect(steps[index]).toBeGreaterThan(steps[index - 1]);
  });

  it("goes on from the last hour to the first, round midnight, without a jump", () => {
    expect(daylight(rules, at(22))).toEqual([64, 64, 80]);
    let before = daylight(rules, at(0));
    for (let minute = 1; minute <= 24 * 60; minute++) {
      const now = daylight(rules, minute);
      for (const index of [0, 1, 2]) expect(Math.abs(now[index] - before[index]), `minute ${minute}`).toBeLessThanOrEqual(3);
      before = now;
    }
  });

  it("works when the first hour is not midnight, and with one colour all day", () => {
    const late = { ...rules, light: [{ hour: 6, color: "#000000" }, { hour: 18, color: "#ffffff" }] };
    expect(daylight(late, at(0))).toEqual([128, 128, 128]);
    expect(daylight({ ...rules, light: [{ hour: 5, color: "#123456" }] }, at(3))).toEqual(parseColor("#123456"));
  });

  it("shows the lamps in the dark and not by day", () => {
    expect(glowIn(WHITE)).toBe(0);
    expect(glowIn(parseColor("#202040"))).toBe(1);
    const dusk = glowIn(parseColor("#a8a8a8"));
    expect(dusk).toBeGreaterThan(0);
    expect(dusk).toBeLessThan(1);
  });
});

describe("the weather", () => {
  const slots = (seed: number, count = 2000) => Array.from({ length: count }, (_, slot) => weatherAt({ ...rules, seed }, slot * 180 + 90) !== null);

  it("is the same forecast every time, and another seed is another one", () => {
    expect(slots(5)).toEqual(slots(5));
    expect(slots(5, 50)).not.toEqual(slots(6, 50));
  });

  it("comes about as often as its chance says", () => {
    const share = slots(5).filter(Boolean).length / 2000;
    expect(share).toBeGreaterThan(0.26);
    expect(share).toBeLessThan(0.34);
    expect(weatherAt({ ...rules, weather: { rain: { ...rules.weather!.rain!, chance: 0 } } }, 90)).toBeNull();
    expect(weatherAt({ ...rules, weather: undefined }, 90)).toBeNull();
    expect(weatherAt({ ...rules, weather: { rain: { ...rules.weather!.rain!, chance: 1 } } }, 90)).toEqual({ name: "rain", level: 1 });
  });

  it("comes and goes little by little, and does not stop between two wet stretches", () => {
    let before = weatherAt(rules, 0)?.level ?? 0;
    let full = false;
    for (let minute = 1; minute < 180 * 200; minute++) {
      const now = weatherAt(rules, minute)?.level ?? 0;
      expect(Math.abs(now - before), `minute ${minute}`).toBeLessThan(0.05);
      if (now === 1) full = true;
      before = now;
    }
    expect(full).toBe(true);
    const all = slots(5, 200);
    const pair = all.findIndex((wet, slot) => wet && all[slot + 1]);
    expect(weatherAt(rules, (pair + 1) * 180)?.level).toBe(1);
  });

  it("lays its shade over the light of the hour, as much as there is of it", () => {
    const wet = { ...rules, weather: { rain: { ...rules.weather!.rain!, chance: 1 } } };
    expect(ambientLight(wet, at(12))).toEqual(parseColor("#808080"));
    expect(ambientLight(wet, at(0))).toEqual([16, 16, 32]);
    expect(ambientLight({ ...rules, weather: undefined }, at(12))).toEqual(WHITE);
  });
});

describe("checkSky", () => {
  const check = (raw: unknown) => {
    const report = new Report("game.json");
    checkSky(raw, report);
    return report.errors;
  };

  it("takes a good one, with or without the parts that can be left out", () => {
    expect(check(rules)).toEqual([]);
    expect(check({ ...rules, window: { glass: "#262b44", lit: "#fee761" } })).toEqual([]);
    expect(check({ ...rules, weather: undefined })).toEqual([]);
  });

  it("names every wrong field", () => {
    expect(check(5)).toEqual([expect.stringMatching(/^game.json: sky: must be an object/)]);
    expect(check({ ...rules, dayMinutes: 0 })).toEqual(["game.json: sky: dayMinutes must be a number above 0 (got 0)"]);
    expect(check({ ...rules, night: { from: 25, to: 6 } })).toEqual(["game.json: sky: night.from must be at most 24 (got 25)"]);
    expect(check({ ...rules, lamp: "yellow" })).toEqual(['game.json: sky: lamp must be a colour like "#7283c4" (got "yellow")']);
    expect(check({ ...rules, moon: true })).toEqual([expect.stringMatching(/sky: moon is not a field the game knows/)]);
    expect(check({ ...rules, window: { glass: "#262b44" } })).toEqual(['game.json: sky.window: lit must be a colour like "#7283c4" (got nothing)']);
    expect(check({ ...rules, window: "blue" })).toEqual([expect.stringMatching(/sky.window: must be/)]);
  });

  it("wants the hours of the light in order", () => {
    expect(check({ ...rules, light: [] })).toEqual([expect.stringMatching(/sky: light must be a list/)]);
    expect(check({ ...rules, light: ["dark"] })).toEqual([expect.stringMatching(/sky.light\[0\]: must be/)]);
    expect(check({ ...rules, light: [{ hour: 8, color: "#ffffff" }, { hour: 6, color: "#000000" }] })).toEqual(["game.json: sky.light[1]: hour must be later than the one before it (got 6 after 8)"]);
    expect(check({ ...rules, light: [{ hour: 24, color: "white" }] })).toEqual([expect.stringMatching(/hour must be at most 23.99/), expect.stringMatching(/color must be a colour/)]);
  });

  it("refuses a weather it cannot draw, a wrong number in one, and more chance than there is", () => {
    const rain = rules.weather!.rain!;
    expect(check({ ...rules, weather: { snow: rain } })).toEqual(["game.json: sky.weather: snow is not a weather the game can draw (it draws rain)"]);
    expect(check({ ...rules, weather: { rain: { ...rain, drops: 1.5 } } })).toEqual(["game.json: sky.weather.rain: drops must be a whole number (got 1.5)"]);
    expect(check({ ...rules, weather: { rain: 3 } })).toEqual([expect.stringMatching(/sky.weather.rain: must be an object/)]);
    expect(check({ ...rules, weather: [] })).toEqual([expect.stringMatching(/sky.weather: must be an object/)]);
    expect(check({ ...rules, weather: { rain: { ...rain, chance: 1.5 } } }).join("\n")).toMatch(/chance must be at most 1[\s\S]*add up to 1.5/);
  });
});
