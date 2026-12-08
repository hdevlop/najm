import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import React from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../src/components/ui/select";

/**
 * A mouse press at (x, y) on `target`. While a list is open the page takes no
 * pointer events, so a press beside it lands on the page itself (<html>).
 * happy-dom leaves pageX/pageY, which Radix reads, at 0, so they are set.
 */
function pointer(type: string, target: EventTarget, x: number, y: number) {
  const event = new PointerEvent(type, { button: 0, ctrlKey: false, pointerType: "mouse", bubbles: true, cancelable: true, clientX: x, clientY: y });
  Object.defineProperty(event, "pageX", { value: x });
  Object.defineProperty(event, "pageY", { value: y });
  fireEvent(target as Element, event);
}

function Page({ onSave, onPointerDownOutside }: { onSave: () => void; onPointerDownOutside?: (event: Event) => void }) {
  return (
    <>
      <Select>
        <SelectTrigger aria-label="Contrôle"><SelectValue placeholder="Choose" /></SelectTrigger>
        <SelectContent onPointerDownOutside={onPointerDownOutside}>
          <SelectItem value="c1">Contrôle 1</SelectItem>
        </SelectContent>
      </Select>
      <button type="button" onClick={onSave}>Save</button>
    </>
  );
}

/** Opens the list, waits for Radix to listen for a press outside it, and puts `under` beneath the pointer. */
async function openList(getByRole: (role: string, options?: { name: string }) => HTMLElement, under: () => Element) {
  const trigger = getByRole("combobox");
  pointer("pointerdown", trigger, 5, 5);
  pointer("pointerup", trigger, 5, 5);
  await waitFor(() => within(document.body).getByRole("listbox"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  document.elementFromPoint = () => under();
}

const originalElementFromPoint = document.elementFromPoint;
afterEach(() => {
  document.elementFromPoint = originalElementFromPoint;
  cleanup();
});

// The press that closed an open list used to be lost: it landed on the page,
// and so did the click it ended in, so a button beside the list took two clicks.
describe("Select outside press", () => {
  test("the press that closes the list clicks what it was on", async () => {
    const onSave = mock(() => {});
    const { getByRole } = render(<Page onSave={onSave} />);
    await openList(getByRole, () => getByRole("button", { name: "Save" }));
    pointer("pointerdown", document.documentElement, 200, 100);
    await waitFor(() => expect(within(document.body).queryByRole("listbox")).toBeNull());
    pointer("pointerup", document.documentElement, 200, 100);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  test("a press on another select opens it at once", async () => {
    const { getByRole } = render(
      <>
        <Page onSave={() => {}} />
        <Select>
          <SelectTrigger aria-label="Matière"><SelectValue placeholder="Choose" /></SelectTrigger>
          <SelectContent><SelectItem value="m1">Maths</SelectItem></SelectContent>
        </Select>
      </>,
    );
    const second = getByRole("combobox", { name: "Matière" });
    const first = getByRole("combobox", { name: "Contrôle" });
    pointer("pointerdown", first, 5, 5);
    pointer("pointerup", first, 5, 5);
    await waitFor(() => within(document.body).getByRole("listbox"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    document.elementFromPoint = () => second;
    pointer("pointerdown", document.documentElement, 200, 100);
    await waitFor(() => expect(within(document.body).queryByRole("listbox")).toBeNull());
    pointer("pointerup", document.documentElement, 200, 100);
    await waitFor(() => expect(within(document.body).getByRole("option", { name: "Maths" })).not.toBeNull());
  });

  test("a drag that closes the list clicks nothing", async () => {
    const onSave = mock(() => {});
    const { getByRole } = render(<Page onSave={onSave} />);
    await openList(getByRole, () => getByRole("button", { name: "Save" }));
    pointer("pointerdown", document.documentElement, 200, 100);
    await waitFor(() => expect(within(document.body).queryByRole("listbox")).toBeNull());
    pointer("pointerup", document.documentElement, 260, 100);
    expect(onSave).not.toHaveBeenCalled();
  });

  test("a press the page's own handler stops is not played again", async () => {
    const onSave = mock(() => {});
    const { getByRole } = render(<Page onSave={onSave} onPointerDownOutside={(event) => event.preventDefault()} />);
    await openList(getByRole, () => getByRole("button", { name: "Save" }));
    pointer("pointerdown", document.documentElement, 200, 100);
    pointer("pointerup", document.documentElement, 200, 100);
    expect(onSave).not.toHaveBeenCalled();
  });
});
