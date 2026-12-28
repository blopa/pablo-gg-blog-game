import { describe, expect, it } from "vitest";
import { nearestTalkable } from "@/lib/interact";

const npc = (name: string, x: number, y: number) => ({ npc: name, feet: { x, y } });

describe("nearestTalkable", () => {
  it("is null when nobody is in range or there is nobody", () => {
    expect(nearestTalkable({ x: 0, y: 0 }, [], 30)).toBeNull();
    expect(nearestTalkable({ x: 0, y: 0 }, [npc("a", 31, 0)], 30)).toBeNull();
  });

  it("finds an NPC inside the range, and one exactly at the edge", () => {
    expect(nearestTalkable({ x: 0, y: 0 }, [npc("a", 20, 0)], 30)?.npc).toBe("a");
    expect(nearestTalkable({ x: 0, y: 0 }, [npc("a", 30, 0)], 30)?.npc).toBe("a");
  });

  it("measures straight, so a diagonal neighbour counts less than its two sides", () => {
    expect(nearestTalkable({ x: 0, y: 0 }, [npc("a", 22, 22)], 30)).toBeNull();
    expect(nearestTalkable({ x: 0, y: 0 }, [npc("a", 20, 20)], 30)?.npc).toBe("a");
  });

  it("picks the nearest of several, and the first on a tie", () => {
    const list = [npc("far", 25, 0), npc("near", 10, 0), npc("alsoNear", -10, 0)];
    expect(nearestTalkable({ x: 0, y: 0 }, list, 30)?.npc).toBe("near");
  });
});
