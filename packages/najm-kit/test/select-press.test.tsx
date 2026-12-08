import { describe, expect, mock, test } from "bun:test";
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import React from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../src/components/ui/select";

const mouse = { button: 0, ctrlKey: false, pointerType: "mouse" } as const;
/**
 * A mouse event at height `y`: the trigger is pressed at 10, the item released
 * at 60, more than the 10px Radix lets through. happy-dom leaves pageX/pageY,
 * which Radix reads, at 0, so they are set on the event.
 */
function pointer(type: string, target: Element, y: number) {
  const event = new PointerEvent(type, { ...mouse, bubbles: true, cancelable: true, clientX: 20, clientY: y });
  Object.defineProperty(event, "pageX", { value: 20 });
  Object.defineProperty(event, "pageY", { value: y });
  fireEvent(target, event);
}

function Choice({ onValueChange }: { onValueChange: (value: string) => void }) {
  return (
    <Select onValueChange={onValueChange}>
      <SelectTrigger aria-label="Contrôle"><SelectValue placeholder="Choose" /></SelectTrigger>
      <SelectContent>
        <SelectItem value="c1">Contrôle 1</SelectItem>
        <SelectItem value="c2">Contrôle 2</SelectItem>
      </SelectContent>
    </Select>
  );
}

// Radix picks an item on a mouse's pointerup, and lets through the release of
// the press that opened the list once the pointer has moved more than 10px: a
// list opened under a moving pointer picked the item that release fell on.
describe("Select press", () => {
  test("the release of the press that opened the list picks nothing", async () => {
    const onValueChange = mock((_value: string) => {});
    const { getByRole } = render(<Choice onValueChange={onValueChange} />);
    pointer("pointerdown", getByRole("combobox"), 10);
    const item = await waitFor(() => within(document.body).getByRole("option", { name: "Contrôle 2" }));
    pointer("pointermove", item, 60);
    pointer("pointerup", item, 60);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(within(document.body).queryByRole("listbox")).not.toBeNull();
  });

  test("a press and release on an item picks it", async () => {
    const onValueChange = mock((_value: string) => {});
    const { getByRole } = render(<Choice onValueChange={onValueChange} />);
    const trigger = getByRole("combobox");
    pointer("pointerdown", trigger, 10);
    pointer("pointerup", trigger, 10);
    const item = await waitFor(() => within(document.body).getByRole("option", { name: "Contrôle 2" }));
    pointer("pointermove", item, 60);
    pointer("pointerdown", item, 60);
    pointer("pointerup", item, 60);
    expect(onValueChange).toHaveBeenCalledWith("c2");
  });
});
