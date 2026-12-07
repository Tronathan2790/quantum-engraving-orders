import { describe, expect, it } from "vitest";

import {
  blankSelectionKey,
  createBlankImageSession,
  displayedBlank,
} from "@/lib/blank-image";

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("blank image selection", () => {
  it("keeps piece B when piece A's image resolves last", async () => {
    const session = createBlankImageSession<string>();
    const board = deferred<string>();
    const glass = deferred<string>();
    const fetches: string[] = [];

    const tokenA = session.begin("QE-BB-L");
    const loadA = session.load(tokenA, "QE-BB-L", "/blanks/board.png", (src) => {
      fetches.push(src);
      return board.promise;
    });
    const tokenB = session.begin("QE-WG-1");
    const loadB = session.load(tokenB, "QE-WG-1", "/blanks/glass.png", (src) => {
      fetches.push(src);
      return glass.promise;
    });

    glass.resolve("glass-pixels");
    const shownB = await loadB;
    expect(shownB.applied).toBe(true);
    expect(shownB.image?.image).toBe("glass-pixels");
    expect(session.selectedKey).toBe("QE-WG-1");

    board.resolve("board-pixels");
    const shownA = await loadA;
    expect(shownA.applied).toBe(false);
    expect(session.selectedKey).toBe("QE-WG-1");
    expect(fetches).toEqual(["/blanks/board.png", "/blanks/glass.png"]);

    const frame = shownA.applied && shownA.image
      ? { key: "QE-BB-L", image: shownA.image.image }
      : { key: "QE-WG-1", image: "glass-pixels" };
    expect(displayedBlank(session, "QE-WG-1", frame)).toBe("glass-pixels");
    expect(displayedBlank(session, "QE-WG-1", { key: "QE-BB-L", image: "board-pixels" })).toBe("glass-pixels");
  });

  it("does not paint an earlier tray line when a later line is selected", async () => {
    const session = createBlankImageSession<string>();
    const first = deferred<string>();
    const second = deferred<string>();
    const line1 = blankSelectionKey("line_1", "QE-BB-L");
    const line2 = blankSelectionKey("line_2", "QE-WG-1");

    const token1 = session.begin(line1);
    const load1 = session.load(token1, line1, "/blanks/board.png", () => first.promise);
    const token2 = session.begin(line2);
    const load2 = session.load(token2, line2, "/blanks/glass.png", () => second.promise);

    expect(displayedBlank(session, line2, { key: line1, image: "board-pixels" })).toBeNull();

    second.resolve("glass-pixels");
    first.resolve("board-pixels");
    expect((await load1).applied).toBe(false);
    expect((await load2).applied).toBe(true);
    expect((await load2).image?.key).toBe(line2);
    expect(displayedBlank(session, line2, { key: line1, image: "board-pixels" })).toBe("glass-pixels");
    expect(session.peek(line1)?.image).toBe("board-pixels");
  });

  it("reuses the decoded image for a key instead of fetching it again", async () => {
    const session = createBlankImageSession<string>();
    let calls = 0;
    const fetchBoard = async () => {
      calls += 1;
      return "board-pixels";
    };

    const firstToken = session.begin("QE-BB-L");
    const first = await session.load(firstToken, "QE-BB-L", "/blanks/board.png", fetchBoard);
    expect(first.applied).toBe(true);

    const away = session.begin("QE-WG-1");
    await session.load(away, "QE-WG-1", "/blanks/glass.png", async () => "glass-pixels");

    const back = session.begin("QE-BB-L");
    const second = await session.load(back, "QE-BB-L", "/blanks/board.png", fetchBoard);
    expect(calls).toBe(1);
    expect(second.applied).toBe(true);
    expect(second.image?.image).toBe("board-pixels");
    expect(displayedBlank(session, "QE-BB-L", { key: "QE-WG-1", image: "glass-pixels" })).toBe("board-pixels");
  });

  it("decodes one shared file for two tray lines and only applies the current line", async () => {
    const session = createBlankImageSession<string>();
    const slow = deferred<string>();
    let calls = 0;
    const line1 = blankSelectionKey("line_1", "QE-BB-L");
    const line2 = blankSelectionKey("line_2", "QE-BB-L");
    const fetchBoard = () => {
      calls += 1;
      return slow.promise;
    };

    const token1 = session.begin(line1);
    const load1 = session.load(token1, line1, "/blanks/board.png", fetchBoard);
    const token2 = session.begin(line2);
    const load2 = session.load(token2, line2, "/blanks/board.png", fetchBoard);
    slow.resolve("board-pixels");

    const [shown1, shown2] = await Promise.all([load1, load2]);
    expect(calls).toBe(1);
    expect(shown1.applied).toBe(false);
    expect(shown2.applied).toBe(true);
    expect(shown2.image?.image).toBe("board-pixels");
    expect(displayedBlank(session, line2, { key: line1, image: "stale" })).toBe("board-pixels");
  });

  it("retries a blank twice, then reports the failure for the current piece", async () => {
    const session = createBlankImageSession<string>();
    let calls = 0;
    const token = session.begin("QE-BB-L");
    const loaded = await session.load(
      token,
      "QE-BB-L",
      "/blanks/board.png",
      async () => {
        calls += 1;
        if (calls < 3) throw new Error("network");
        return "board-pixels";
      },
      { delayMs: 0 },
    );
    expect(calls).toBe(3);
    expect(loaded.applied).toBe(true);
    expect(loaded.failed).toBe(false);

    const failing = createBlankImageSession<string>();
    let failures = 0;
    const failToken = failing.begin("QE-BB-L");
    const pending = failing.load(
      failToken,
      "QE-BB-L",
      "/blanks/missing.png",
      async () => {
        failures += 1;
        throw new Error("network");
      },
      { delayMs: 0 },
    );
    failing.begin("QE-WG-1");
    const stale = await pending;
    expect(failures).toBe(3);
    expect(stale.applied).toBe(false);
    expect(stale.failed).toBe(false);

    const current = createBlankImageSession<string>();
    const currentToken = current.begin("QE-BB-L");
    const missed = await current.load(
      currentToken,
      "QE-BB-L",
      "/blanks/missing.png",
      async () => {
        throw new Error("network");
      },
      { delayMs: 0 },
    );
    expect(missed.failed).toBe(true);
    expect(missed.image).toBeNull();
  });
});
