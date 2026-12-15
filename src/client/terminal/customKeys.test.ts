import { describe, expect, it } from "vitest";
import { mapCustomTerminalKey } from "./customKeys";

function keyEvent(
  overrides: Partial<Pick<KeyboardEvent, "type" | "key" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey">>
) {
  return {
    type: "keydown",
    key: "",
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...overrides
  };
}

describe("mapCustomTerminalKey", () => {
  it("maps Shift+Enter to a newline", () => {
    expect(mapCustomTerminalKey(keyEvent({ key: "Enter", shiftKey: true }))).toBe("\n");
  });

  it("maps Shift+PageUp and Shift+PageDown to xterm S-PPage and S-NPage sequences", () => {
    expect(mapCustomTerminalKey(keyEvent({ key: "PageUp", shiftKey: true }))).toBe("\x1b[5;2~");
    expect(mapCustomTerminalKey(keyEvent({ key: "PageDown", shiftKey: true }))).toBe("\x1b[6;2~");
  });

  it("ignores unmodified keys, extra modifiers, keyup events, and keys xterm already encodes", () => {
    expect(mapCustomTerminalKey(keyEvent({ key: "PageUp" }))).toBeUndefined();
    expect(mapCustomTerminalKey(keyEvent({ key: "PageUp", shiftKey: true, ctrlKey: true }))).toBeUndefined();
    expect(mapCustomTerminalKey(keyEvent({ key: "PageUp", shiftKey: true, altKey: true }))).toBeUndefined();
    expect(mapCustomTerminalKey(keyEvent({ key: "PageUp", shiftKey: true, metaKey: true }))).toBeUndefined();
    expect(mapCustomTerminalKey(keyEvent({ type: "keyup", key: "PageUp", shiftKey: true }))).toBeUndefined();
    expect(mapCustomTerminalKey(keyEvent({ key: "ArrowUp", shiftKey: true }))).toBeUndefined();
    expect(mapCustomTerminalKey(keyEvent({ key: "ArrowDown", shiftKey: true }))).toBeUndefined();
  });
});
