import React from "react";
import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import ClassifiedDialogue from "../ClassifiedDialogue";
import SubtypesDialogue from "../SubtypesDialogue";
import type { Fact } from "@relica/types";

// The Kind context menu's two dialogs list facts' left-hand things by name
// (#1371): a thing whose fact has no name is listed as "Entity N", the words
// FactPanel uses, and sorted with the rest; a name that is there, even an
// empty one, shows as before.
const fact = (uid: number, name: string | null | undefined) =>
  ({
    fact_uid: String(2000000000 + uid),
    lh_object_uid: String(uid),
    lh_object_name: name,
    rel_type_uid: "1146",
    rh_object_uid: "730044",
  }) as unknown as Fact;

const facts = [
  fact(3, "wheel"),
  fact(7, undefined),
  fact(8, null),
  fact(9, ""),
  fact(2, "axle"),
];

const dialogues = [
  [
    "classified",
    () => (
      <ClassifiedDialogue
        uid="730044"
        classified={facts}
        existingSubtypes={["3"]}
        handleClose={jest.fn()}
        handleOk={jest.fn()}
      />
    ),
  ],
  [
    "subtypes",
    () => (
      <SubtypesDialogue
        uid="730044"
        subtypes={facts}
        existingSubtypes={["3"]}
        handleClose={jest.fn()}
        handleOk={jest.fn()}
      />
    ),
  ],
] as const;

describe.each(dialogues)("the %s dialogue", (_name, dialogue) => {
  it("lists a thing with no name as 'Entity N', sorted with the named ones", () => {
    render(dialogue());
    const labels = within(screen.getByRole("dialog"))
      .getAllByRole("checkbox")
      .map((box) => box.closest("label")?.textContent);
    expect(labels).toEqual([
      " (9)",
      "Entity 7 (7)",
      "Entity 8 (8)",
      "axle (2)",
      "wheel (3)",
    ]);
  });

  it("still ticks the things already shown", () => {
    render(dialogue());
    expect(screen.getByLabelText("wheel (3)")).toBeChecked();
    expect(screen.getByLabelText("Entity 7 (7)")).not.toBeChecked();
  });
});
