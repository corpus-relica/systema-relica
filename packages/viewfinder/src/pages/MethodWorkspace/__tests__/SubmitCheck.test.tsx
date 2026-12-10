import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MethodResultView, SubmitCheck } from "../MethodResultView";

// #1265: a dry run shows what Submit would say about the facts it would write.
describe("the dry run's Submit check", () => {
  it("says Submit would accept every fact", () => {
    render(
      <SubmitCheck
        validation={{ valid: true, validationErrors: [], checked: 3 }}
      />,
    );
    expect(screen.getByText("passes")).toBeInTheDocument();
    expect(
      screen.getByText("Submit would accept all 3 facts."),
    ).toBeInTheDocument();
  });

  it("lists each refused fact with its reason, as information only", () => {
    render(
      <SubmitCheck
        validation={{
          valid: false,
          message: "Batch validation failed: 1 of 2 facts failed validation",
          checked: 2,
          validationErrors: [
            {
              index: 1,
              fact_uid: "2000000031",
              lh_object_uid: "1000000501",
              lh_object_name: "Trinity",
              rel_type_uid: "5644",
              rel_type_name: "has as participant",
              rh_object_uid: "1000000502",
              rh_object_name: "",
              field: "role2",
              message: "can't play role2 (participant)",
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("would be refused")).toBeInTheDocument();
    expect(
      screen.getByText(/Submit would refuse 1 of 2 facts/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Trinity → has as participant → 1000000502"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/\(role2\): can't play role2 \(participant\)/),
    ).toBeInTheDocument();
  });

  it("shows the check's own failure", () => {
    render(
      <SubmitCheck
        validation={{
          valid: false,
          message: "Validation error: lookup failed",
          validationErrors: [],
          checked: 0,
        }}
      />,
    );
    expect(
      screen.getByText("Validation error: lookup failed"),
    ).toBeInTheDocument();
  });

  it("is left out of a committed result, which has no verdict", () => {
    render(
      <MethodResultView
        createTitle="Created"
        createEmptyText="No facts created"
        facts={[]}
        deleteTitle="Deleted"
      />,
    );
    expect(screen.queryByText("Submit check")).not.toBeInTheDocument();
  });
});
