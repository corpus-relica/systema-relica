import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import RoleKindDetails from "../Role";

// Mock MUI
jest.mock("@mui/material/Box", () => ({ children }) => <div>{children}</div>);
jest.mock("@mui/material/Typography", () => ({ children, variant, sx }) => (
  <span
    data-testid={`typography-${variant || "default"}`}
    data-sx={JSON.stringify(sx)}
  >
    {children}
  </span>
));

describe("RoleKindDetails", () => {
  const uid = 911680;

  describe("Possible Kinds of Role Players (4714 facts)", () => {
    it("renders role players from 4714 facts where entity is rh_object", () => {
      const facts = [
        {
          fact_uid: 1001,
          lh_object_uid: 730044,
          rh_object_uid: 911680,
          rel_type_uid: 4714,
          lh_object_name: "physical object",
        },
        {
          fact_uid: 1002,
          lh_object_uid: 160171,
          rh_object_uid: 911680,
          rel_type_uid: 4714,
          lh_object_name: "person",
        },
      ];

      render(<RoleKindDetails uid={uid} facts={facts} />);

      expect(
        screen.getByText("Possible Kinds of Role Players"),
      ).toBeInTheDocument();
      expect(screen.getByText("physical object")).toBeInTheDocument();
      expect(screen.getByText("person")).toBeInTheDocument();
    });

    it('shows "None" when no 4714 facts exist', () => {
      render(<RoleKindDetails uid={uid} facts={[]} />);

      expect(
        screen.getByText("Possible Kinds of Role Players"),
      ).toBeInTheDocument();
      expect(screen.getAllByText("None")).toHaveLength(2);
    });

    it("excludes 4714 facts where entity is lh_object (wrong orientation)", () => {
      const facts = [
        {
          fact_uid: 1001,
          lh_object_uid: 911680,
          rh_object_uid: 999,
          rel_type_uid: 4714,
          lh_object_name: "address",
        },
      ];

      render(<RoleKindDetails uid={uid} facts={facts} />);

      expect(screen.queryByText("address")).not.toBeInTheDocument();
    });

    it("deduplicates by fact_uid", () => {
      const facts = [
        {
          fact_uid: 1001,
          lh_object_uid: 730044,
          rh_object_uid: 911680,
          rel_type_uid: 4714,
          lh_object_name: "physical object",
        },
        {
          fact_uid: 1001,
          lh_object_uid: 730044,
          rh_object_uid: 911680,
          rel_type_uid: 4714,
          lh_object_name: "physical object",
        },
      ];

      render(<RoleKindDetails uid={uid} facts={facts} />);

      expect(screen.getAllByText("physical object")).toHaveLength(1);
    });
  });

  describe("Requiring Kinds of Relations (4731 + 4733 facts)", () => {
    it("renders requiring relations from 4733 facts", () => {
      const facts = [
        {
          fact_uid: 2001,
          lh_object_uid: 5138,
          rh_object_uid: 911680,
          rel_type_uid: 4733,
          lh_object_name: "being located in",
        },
      ];

      render(<RoleKindDetails uid={uid} facts={facts} />);

      expect(
        screen.getByText("Requiring Kinds of Relations"),
      ).toBeInTheDocument();
      expect(screen.getByText("being located in")).toBeInTheDocument();
    });

    it("renders requiring relations from 4731 facts", () => {
      const facts = [
        {
          fact_uid: 2002,
          lh_object_uid: 5200,
          rh_object_uid: 911680,
          rel_type_uid: 4731,
          lh_object_name: "ownership relation",
        },
      ];

      render(<RoleKindDetails uid={uid} facts={facts} />);

      expect(screen.getByText("ownership relation")).toBeInTheDocument();
    });

    it("includes both 4731 and 4733 facts together", () => {
      const facts = [
        {
          fact_uid: 2001,
          lh_object_uid: 5138,
          rh_object_uid: 911680,
          rel_type_uid: 4733,
          lh_object_name: "being located in",
        },
        {
          fact_uid: 2002,
          lh_object_uid: 5200,
          rh_object_uid: 911680,
          rel_type_uid: 4731,
          lh_object_name: "ownership relation",
        },
      ];

      render(<RoleKindDetails uid={uid} facts={facts} />);

      expect(screen.getByText("being located in")).toBeInTheDocument();
      expect(screen.getByText("ownership relation")).toBeInTheDocument();
    });

    it("excludes 4731/4733 facts where entity is lh_object (wrong orientation)", () => {
      const facts = [
        {
          fact_uid: 2001,
          lh_object_uid: 911680,
          rh_object_uid: 999,
          rel_type_uid: 4733,
          lh_object_name: "address",
        },
      ];

      render(<RoleKindDetails uid={uid} facts={facts} />);

      expect(screen.queryByText("address")).not.toBeInTheDocument();
    });
  });

  describe("Edge cases", () => {
    it("handles undefined facts gracefully", () => {
      render(<RoleKindDetails uid={uid} facts={undefined} />);

      expect(screen.getAllByText("None")).toHaveLength(2);
    });

    it("does not display unrelated fact types", () => {
      const facts = [
        {
          fact_uid: 3001,
          lh_object_uid: 911680,
          rh_object_uid: 911680,
          rel_type_uid: 1981,
          lh_object_name: "synonym phrase",
        },
        {
          fact_uid: 3002,
          lh_object_uid: 100,
          rh_object_uid: 911680,
          rel_type_uid: 1146,
          lh_object_name: "some kind",
        },
      ];

      render(<RoleKindDetails uid={uid} facts={facts} />);

      expect(screen.queryByText("synonym phrase")).not.toBeInTheDocument();
      expect(screen.queryByText("some kind")).not.toBeInTheDocument();
      expect(screen.getAllByText("None")).toHaveLength(2);
    });
  });
});
