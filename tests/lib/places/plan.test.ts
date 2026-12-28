// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createRng } from "@/lib/mapgen/random";
import { MAX_SECTIONS, outlinePost } from "@/lib/places/outline";
import { type Plan, planPlace, starsFor } from "@/lib/places/plan";
import { makeSection } from "./fixtures";

const makeSections = (count: number, wordsPerSection = 200) =>
  Array.from({ length: count }, (_, index) => makeSection(index, { words: wordsPerSection }));

function reachable(plan: Plan, skipLink: number | null = null): Set<number> {
  const adj = Array.from({ length: plan.rooms.length }, () => [] as number[]);
  plan.links.forEach((link, index) => {
    if (index === skipLink) return;
    adj[link.from].push(link.to);
    adj[link.to].push(link.from);
  });
  const seen = new Set<number>([0]);
  const queue = [0];
  while (queue.length > 0) {
    const at = queue.pop()!;
    for (const next of adj[at]) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

function overlaps(a: Plan["rooms"][number]["area"], b: Plan["rooms"][number]["area"]): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

describe("planPlace", () => {
  it("keeps every room reachable, has one entry and one end room, and keeps rooms disjoint inside the map", () => {
    for (const count of [0, 1, 2, 3, 4, 6]) {
      for (const words of [40, 220, 600]) {
        for (let seed = 0; seed < 4; seed++) {
          const plan = planPlace(makeSections(count, words), createRng(`layout-${count}-${words}-${seed}`));
          expect(reachable(plan).size).toBe(plan.rooms.length);

          const entries = plan.rooms.filter((room) => room.kind === "entry");
          const ends = plan.rooms.filter((room) => room.kind === "champion" || room.kind === "shrine");
          expect(entries).toHaveLength(1);
          expect(entries[0].id).toBe(0);
          expect(ends).toHaveLength(1);

          for (const room of plan.rooms) {
            expect(room.area.x).toBeGreaterThanOrEqual(0);
            expect(room.area.y).toBeGreaterThanOrEqual(0);
            expect(room.area.x + room.area.width).toBeLessThanOrEqual(plan.width);
            expect(room.area.y + room.area.height).toBeLessThanOrEqual(plan.height);
          }

          for (let i = 0; i < plan.rooms.length; i++) {
            for (let j = i + 1; j < plan.rooms.length; j++) {
              expect(overlaps(plan.rooms[i].area, plan.rooms[j].area)).toBe(false);
            }
          }
        }
      }
    }
  });

  it("can turn a very short single-section post into a shrine or a champion room", () => {
    const short = makeSections(1, 50);
    const ends = new Set(
      Array.from({ length: 20 }, (_, i) => {
        const plan = planPlace(short, createRng(`short-${i}`));
        return plan.rooms.find((room) => room.kind === "champion" || room.kind === "shrine")?.kind;
      }),
    );
    expect(ends).toEqual(new Set(["shrine", "champion"]));
  });

  it("gives more rooms for more sections up to the outline cap", () => {
    const markdownWith = (headings: number) =>
      Array.from({ length: headings }, (_, i) => `## Part ${i + 1}\n\nAlpha bravo cedar delta ember frost glade haven ivory.`).join("\n\n");

    const sectionRoomsOf = (headings: number) => {
      const sections = outlinePost(markdownWith(headings), null);
      const plan = planPlace(sections, createRng("cap-seed"));
      return plan.rooms.filter((room) => room.kind === "section").length;
    };

    expect(sectionRoomsOf(2)).toBe(2);
    expect(sectionRoomsOf(4)).toBe(4);
    expect(sectionRoomsOf(6)).toBe(MAX_SECTIONS);
    expect(sectionRoomsOf(12)).toBe(MAX_SECTIONS);
  });

  it("grows stars with post length and keeps them between 1 and 5", () => {
    const lengths = [0, 50, 130, 700, 1500, 2600, 10000];
    const ratings = lengths.map((words) => starsFor(words, 4));
    for (let i = 0; i < ratings.length; i++) {
      expect(ratings[i]).toBeGreaterThanOrEqual(1);
      expect(ratings[i]).toBeLessThanOrEqual(5);
      if (i > 0) expect(ratings[i]).toBeGreaterThanOrEqual(ratings[i - 1]);
    }
    expect(ratings[0]).toBe(1);
    expect(ratings[ratings.length - 1]).toBe(5);

    // Single-section posts cap at 2 stars even with many words.
    expect(starsFor(5000, 1)).toBe(2);

    const shortPlan = planPlace(makeSections(2, 40), createRng("stars"));
    const longPlan = planPlace(makeSections(5, 600), createRng("stars"));
    expect(longPlan.stars).toBeGreaterThan(shortPlan.stars);
    expect(longPlan.stars).toBeLessThanOrEqual(5);
  });

  it("never places the key behind its own locked door", () => {
    let lockedCount = 0;
    for (let seed = 0; seed < 30; seed++) {
      const plan = planPlace(makeSections(5, 400), createRng(`key-seed-${seed}`));
      if (plan.locked === null) continue;
      lockedCount++;
      const keyRooms = plan.rooms.filter((room) => room.key);
      expect(keyRooms).toHaveLength(1);
      const beforeLock = reachable(plan, plan.locked);
      expect(beforeLock.has(keyRooms[0].id)).toBe(true);
      expect(beforeLock.has(plan.links[plan.locked].to)).toBe(false);
    }
    expect(lockedCount).toBeGreaterThan(0);
  });

  it("is deterministic for a given seed and varies with another seed", () => {
    const sections = makeSections(5, 300);
    const a = planPlace(sections, createRng("same-seed"));
    const b = planPlace(sections, createRng("same-seed"));
    const c = planPlace(sections, createRng("other-seed"));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });
});
