import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { evaluateD2PanelSession, D2PanelThemeInput } from "../src/lib/fgd-d2-panel";

function makePanel(
  items: Array<[string, string, number | null, string, boolean?]>
): D2PanelThemeInput[] {
  return items.map(([id, aspect, stickers, record, manualCritical = false]) => ({
    id,
    name: `Tema ${id}`,
    aspect,
    stickers,
    record,
    manualCritical,
  }));
}

describe("fgd-d2-panel", () => {
  it("evaluates valid 6-theme panel with RECORDED_ZERO", () => {
    const res = evaluateD2PanelSession({
      id: "T_OK",
      participants: 10,
      countsCheckedTwice: true,
      panel: makePanel([
        ["T01", "P", 9, "RECORDED_VALUE"],
        ["T02", "K", 7, "RECORDED_VALUE"],
        ["T03", "B", 6, "RECORDED_VALUE"],
        ["T04", "L", 5, "RECORDED_VALUE"],
        ["T05", "O", 3, "RECORDED_VALUE"],
        ["T06", "X", 0, "RECORDED_ZERO"],
      ]),
    });
    assert.equal(res.orderStatus, "SIAP");
    assert.equal(res.canConfirmOrder, true);
    assert.deepEqual(res.top3, ["T01", "T02", "T03"]);
    assert.equal(res.stickers.T06, 0);
    assert.equal(res.finalStatus, "BELUM_ADA");
    assert.deepEqual(res.criticalIds, []);
  });

  it("handles null panel as TANPA_PANEL", () => {
    const res = evaluateD2PanelSession({
      id: "T_NULL",
      participants: 10,
      panel: null,
    });
    assert.equal(res.orderStatus, "TANPA_PANEL");
    assert.equal(res.canConfirmOrder, false);
    assert.deepEqual(res.top3, []);
    assert.deepEqual(res.stickers, {});
  });

  it("rejects more than 8 themes in a session panel", () => {
    const panel = makePanel(
      Array.from({ length: 9 }, (_, i) => [
        `T0${i + 1}`,
        "P",
        i < 3 ? 10 : 0,
        i < 3 ? "RECORDED_VALUE" : "RECORDED_ZERO",
      ])
    );
    const res = evaluateD2PanelSession({
      id: "T_9",
      participants: 10,
      countsCheckedTwice: true,
      panel,
    });
    assert.equal(res.orderStatus, "INVALID");
    assert.equal(res.canConfirmOrder, false);
  });

  it("rejects sticker total mismatch and > 2N", () => {
    const under = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: makePanel([
        ["T01", "P", 9, "RECORDED_VALUE"],
        ["T02", "K", 10, "RECORDED_VALUE"],
        ["T03", "B", 10, "RECORDED_VALUE"],
      ]),
    });
    assert.equal(under.orderStatus, "INVALID");

    const over2N = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: makePanel([
        ["T01", "P", 21, "RECORDED_VALUE"],
        ["T02", "K", 5, "RECORDED_VALUE"],
        ["T03", "B", 4, "RECORDED_VALUE"],
      ]),
    });
    assert.equal(over2N.orderStatus, "INVALID");
  });

  it("detects tie independent of row order and resolves via valid runoffs only", () => {
    const base = makePanel([
      ["T01", "P", 9, "RECORDED_VALUE"],
      ["T02", "K", 7, "RECORDED_VALUE"],
      ["T03", "B", 5, "RECORDED_VALUE"],
      ["T04", "L", 5, "RECORDED_VALUE"],
      ["T05", "O", 4, "RECORDED_VALUE"],
    ]);

    const tied = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: base,
      finalVotes: { T01: 3, T02: 2, T03: 5 },
    });
    assert.equal(tied.orderStatus, "SERI");
    assert.equal(tied.canConfirmOrder, false);
    assert.deepEqual(tied.top3, []);
    assert.equal(tied.finalStatus, "INVALID");

    const reversed = [...base].reverse();
    const res1 = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: base,
      runoffs: [{ T03: 6, T04: 4 }],
    });
    const res2 = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: reversed,
      runoffs: [{ T03: 6, T04: 4 }],
    });
    assert.deepEqual(res1.top3, ["T01", "T02", "T03"]);
    assert.deepEqual(res2.top3, ["T01", "T02", "T03"]);

    const wrongRunoff = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: base,
      runoffs: [{ T03: 4, T01: 6 }],
    });
    assert.equal(wrongRunoff.orderStatus, "INVALID");
  });

  it("validates finalVotes strictly within top3 and <= participants without changing top3 order", () => {
    const panel = makePanel([
      ["T01", "P", 9, "RECORDED_VALUE"],
      ["T02", "K", 7, "RECORDED_VALUE"],
      ["T03", "B", 5, "RECORDED_VALUE"],
      ["T04", "L", 5, "RECORDED_VALUE"],
      ["T05", "O", 4, "RECORDED_VALUE"],
    ]);
    const leader = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel,
      runoffs: [{ T03: 6, T04: 4 }],
      finalVotes: { T01: 3, T02: 5, T03: 2 },
    });
    assert.equal(leader.orderStatus, "SIAP");
    assert.deepEqual(leader.top3, ["T01", "T02", "T03"]);
    assert.equal(leader.finalStatus, "TUNGGAL");
    assert.deepEqual(leader.finalLeaders, ["T02"]);

    const outside = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel,
      runoffs: [{ T03: 6, T04: 4 }],
      finalVotes: { T01: 3, T02: 2, T04: 5 },
    });
    assert.equal(outside.orderStatus, "SIAP");
    assert.equal(outside.finalStatus, "INVALID");
    assert.deepEqual(outside.finalLeaders, []);

    const over = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel,
      runoffs: [{ T03: 6, T04: 4 }],
      finalVotes: { T01: 4, T02: 5, T03: 2 },
    });
    assert.equal(over.orderStatus, "SIAP");
    assert.equal(over.finalStatus, "INVALID");
  });

  it("keeps manualCritical independent of stickers and ignores syntheticMentions", () => {
    const res = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: makePanel([
        ["T01", "P", 10, "RECORDED_VALUE"],
        ["T02", "K", 10, "RECORDED_VALUE"],
        ["T03", "B", 10, "RECORDED_VALUE"],
        ["T06", "X", 0, "RECORDED_ZERO", true],
      ]),
      runoffs: [{ T01: 5, T02: 3, T03: 2 }],
      syntheticMentions: { T06: 20 },
    });
    assert.equal(res.orderStatus, "SIAP");
    assert.deepEqual(res.top3, ["T01", "T02", "T03"]);
    assert.deepEqual(res.criticalIds, ["T06"]);
    assert.equal(res.stickers.T06, 0);
  });

  it("enforces Koreksi_D2 rules: strict countsCheckedTwice, min 3 themes, partial finalVotes=PERLU_CEK, and exact sticker record states", () => {
    const base = makePanel([
      ["T01", "P", 9, "RECORDED_VALUE"],
      ["T02", "K", 7, "RECORDED_VALUE"],
      ["T03", "B", 6, "RECORDED_VALUE"],
      ["T04", "L", 5, "RECORDED_VALUE"],
      ["T05", "O", 3, "RECORDED_VALUE"],
      ["T06", "X", 0, "RECORDED_ZERO"],
    ]);

    const missingCheck = evaluateD2PanelSession({ participants: 10, panel: base });
    assert.equal(missingCheck.orderStatus, "PERLU_CEK");
    assert.equal(missingCheck.canConfirmOrder, false);

    const twoThemes = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: makePanel([
        ["T01", "P", 18, "RECORDED_VALUE"],
        ["T02", "K", 12, "RECORDED_VALUE"],
      ]),
    });
    assert.equal(twoThemes.orderStatus, "PERLU_CEK");
    assert.equal(twoThemes.canConfirmOrder, false);

    const partialFinal = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: base,
      finalVotes: { T01: 2, T02: 1, T03: 0 },
    });
    assert.equal(partialFinal.orderStatus, "SIAP");
    assert.equal(partialFinal.finalStatus, "PERLU_CEK");
    assert.deepEqual(partialFinal.finalLeaders, []);
    assert.deepEqual(partialFinal.finalVotes, { T01: 2, T02: 1, T03: 0 });

    const zeroAsValue = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: makePanel([
        ["T01", "P", 10, "RECORDED_VALUE"],
        ["T02", "K", 10, "RECORDED_VALUE"],
        ["T03", "B", 10, "RECORDED_VALUE"],
        ["T04", "L", 0, "RECORDED_VALUE"],
      ]),
    });
    assert.equal(zeroAsValue.orderStatus, "INVALID");

    const nullAsZero = evaluateD2PanelSession({
      participants: 10,
      countsCheckedTwice: true,
      panel: makePanel([
        ["T01", "P", 10, "RECORDED_VALUE"],
        ["T02", "K", 10, "RECORDED_VALUE"],
        ["T03", "B", 10, "RECORDED_VALUE"],
        ["T04", "L", null, "RECORDED_ZERO"],
      ]),
    });
    assert.equal(nullAsZero.orderStatus, "INVALID");
  });
});
