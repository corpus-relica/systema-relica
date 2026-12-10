import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import type { MethodDefinitionRecord } from "@relica/websocket-contracts";
import { MethodList } from "../MethodList";

// #1326: only admins may define, update or remove methods, so the list
// offers New and Delete to admins only. Everyone may still select a method.
describe("the method list's author actions", () => {
  const methods: MethodDefinitionRecord[] = [
    {
      entityUid: "9",
      name: "drives",
      kindUid: "990157",
      kindName: "social entity",
      wiringType: "instance",
      params: [],
      dsl: "return $self",
      isSystem: false,
    },
  ];
  const renderList = (canAuthor: boolean) =>
    render(
      <MethodList
        methods={methods}
        selectedUid={null}
        onSelect={jest.fn()}
        onCreate={jest.fn()}
        onDelete={jest.fn()}
        canAuthor={canAuthor}
      />,
    );

  it("offers New and Delete to an admin", () => {
    renderList(true);
    expect(screen.getByTitle("New method")).toBeInTheDocument();
    expect(screen.getByTestId("DeleteIcon")).toBeInTheDocument();
  });

  it("offers neither to anyone else, but still lists the methods", () => {
    renderList(false);
    expect(screen.queryByTitle("New method")).not.toBeInTheDocument();
    expect(screen.queryByTestId("DeleteIcon")).not.toBeInTheDocument();
    expect(screen.getByText("drives")).toBeInTheDocument();
  });
});
