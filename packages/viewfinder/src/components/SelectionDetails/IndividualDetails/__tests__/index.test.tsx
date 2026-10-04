import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import IndividualDetails from "../index";

// Mock react-admin
const mockSetSelectedNode = jest.fn();
jest.mock("react-admin", () => ({
  useStore: jest.fn((key, defaultValue) => {
    if (key === "selectedNode") return [123, mockSetSelectedNode];
    return [defaultValue, jest.fn()];
  }),
}));

// Mock CCClient (actual import used by the component)
jest.mock("../../../../CCClient.js", () => ({
  retrieveIndividualModel: jest.fn(),
}));

// Mock hooks
jest.mock("../../hooks/useEntityFacts", () => ({
  useEntityFacts: jest.fn(),
}));

jest.mock("../../hooks/useCollections", () => ({
  useEntityDefinitiveFactCollection: jest.fn(() => ({ data: null })),
}));

// Mock shared components
jest.mock("../../shared", () => ({
  PanelChrome: ({ children, title }) => (
    <div data-testid="panel-chrome">
      {title}
      {children}
    </div>
  ),
  EntityBadge: ({ entity }) => (
    <span data-testid="entity-badge">{entity.name}</span>
  ),
  UIDChip: ({ uid }) => <span data-testid="uid-chip">{uid}</span>,
  DefinitionDisplay: ({ definitions }) => (
    <div data-testid="definition-display">Defs: {definitions?.length}</div>
  ),
  CollectionChips: () => <div data-testid="collection-chips" />,
  ValidationIndicator: ({ message }) => (
    <div data-testid="validation-indicator">{message}</div>
  ),
  MethodDefinitionDisplay: () => (
    <div data-testid="method-definition-display" />
  ),
  MethodsPanel: () => <div data-testid="methods-panel" />,
}));
jest.mock("../../shared/styles", () => ({ panelTabSx: {} }));

// Mock MUI
jest.mock("@mui/material/Tabs", () => ({ children }) => (
  <div data-testid="tabs">{children}</div>
));
jest.mock("@mui/material/Tab", () => ({ label }) => (
  <div data-testid="tab">{label}</div>
));
jest.mock("@mui/material/Box", () => ({ children }) => <div>{children}</div>);
jest.mock("@mui/material/Stack", () => ({ children }) => <div>{children}</div>);
jest.mock("@mui/material/Typography", () => ({ children, variant }) => (
  <span data-testid={`typography-${variant || "default"}`}>{children}</span>
));
jest.mock("@mui/material/Chip", () => ({ label }) => <span>{label}</span>);
jest.mock("@mui/material/IconButton", () => ({ children }) => (
  <button>{children}</button>
));
jest.mock("@mui/icons-material", () => ({ FileCopy: () => <span>copy</span> }));
jest.mock("@mui/material/Table", () => ({ children }) => (
  <table>{children}</table>
));
jest.mock("@mui/material/TableBody", () => ({ children }) => (
  <tbody>{children}</tbody>
));
jest.mock("@mui/material/TableCell", () => ({ children }) => (
  <td>{children}</td>
));
jest.mock("@mui/material/TableContainer", () => ({ children }) => (
  <div>{children}</div>
));
jest.mock("@mui/material/TableHead", () => ({ children }) => (
  <thead>{children}</thead>
));
jest.mock("@mui/material/TableRow", () => ({ children }) => (
  <tr>{children}</tr>
));

// Mock display components
jest.mock("../../display/Classification", () => (props) => (
  <div data-testid="classification">Classifiers: {props.uids?.join(", ")}</div>
));

// Mock category-specific components
jest.mock("../PhysicalObject.js", () => () => (
  <div data-testid="physical-object-details" />
));
jest.mock("../Aspect.js", () => () => <div data-testid="aspect-details" />);
jest.mock("../Relation.js", () => () => <div data-testid="relation-details" />);
jest.mock("../Occurrence.js", () => () => (
  <div data-testid="occurrence-details" />
));

describe("IndividualDetails", () => {
  let queryClient: QueryClient;

  const mockIndividualData = {
    uid: 123,
    name: "Test Individual",
    nature: "individual",
    category: "physical object",
    classifiers: [
      { uid: 456, name: "kind 456" },
      { uid: 789, name: "kind 789" },
    ],
    facts: [],
  };

  const renderComponent = () =>
    render(
      <QueryClientProvider client={queryClient}>
        <IndividualDetails />
      </QueryClientProvider>,
    );

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { retrieveIndividualModel } = require("../../../../CCClient.js");
    retrieveIndividualModel.mockResolvedValue(mockIndividualData);

    const { useEntityFacts } = require("../../hooks/useEntityFacts");
    useEntityFacts.mockReturnValue({ data: [] });
  });

  afterEach(() => {
    jest.clearAllMocks();
    queryClient.clear();
  });

  describe("Synonyms and Inverse Phrases", () => {
    it("renders synonyms from entityFacts (1981 facts) using lh_object_name", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({
        data: [
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "alternate name",
            rh_object_name: "Test Individual",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("Synonyms")).toBeInTheDocument();
        expect(screen.getByText("alternate name")).toBeInTheDocument();
      });
    });

    it("renders inverse phrases from entityFacts (1986 facts)", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({
        data: [
          {
            fact_uid: 2001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1986,
            lh_object_name: "has as located",
            rh_object_name: "Test Individual",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("Inverse Phrases")).toBeInTheDocument();
        expect(screen.getByText("has as located")).toBeInTheDocument();
      });
    });

    it("deduplicates self-referential facts by fact_uid", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({
        data: [
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "duplicate synonym",
            rh_object_name: "Test Individual",
          },
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "duplicate synonym",
            rh_object_name: "Test Individual",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("Synonyms")).toBeInTheDocument();
      });
      expect(screen.getAllByText("duplicate synonym")).toHaveLength(1);
    });

    it("uses lh_object_name for phrase text, not rh_object_name", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({
        data: [
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "the real phrase",
            rh_object_name: "Test Individual",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("the real phrase")).toBeInTheDocument();
      });
    });

    it("does not render synonyms when no 1981 facts exist", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({ data: [] });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId("classification")).toBeInTheDocument();
      });
      expect(screen.queryByText("Synonyms")).not.toBeInTheDocument();
    });

    it("does not render inverse phrases when no 1986 facts exist", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({ data: [] });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId("classification")).toBeInTheDocument();
      });
      expect(screen.queryByText("Inverse Phrases")).not.toBeInTheDocument();
    });

    it("only includes facts where entity is the subject (lh_object_uid)", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({
        data: [
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "valid synonym",
            rh_object_name: "Test Individual",
          },
          {
            fact_uid: 1002,
            lh_object_uid: 999,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "wrong entity",
            rh_object_name: "Test Individual",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("valid synonym")).toBeInTheDocument();
      });
      expect(screen.queryByText("wrong entity")).not.toBeInTheDocument();
    });
  });

  describe("Category-specific rendering", () => {
    it("renders PhysicalObjectDetails for physical object", async () => {
      renderComponent();

      await waitFor(() => {
        expect(
          screen.getByTestId("physical-object-details"),
        ).toBeInTheDocument();
      });
    });

    it("renders RelationDetails for relation category", async () => {
      const { retrieveIndividualModel } = require("../../../../CCClient.js");
      retrieveIndividualModel.mockResolvedValue({
        ...mockIndividualData,
        category: "relation",
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId("relation-details")).toBeInTheDocument();
      });
    });

    it("renders AspectDetails for aspect category", async () => {
      const { retrieveIndividualModel } = require("../../../../CCClient.js");
      retrieveIndividualModel.mockResolvedValue({
        ...mockIndividualData,
        category: "aspect",
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId("aspect-details")).toBeInTheDocument();
      });
    });
  });

  describe("Loading and error states", () => {
    it("shows no entity selected when selectedNode is null", () => {
      const { useStore } = require("react-admin");
      useStore.mockImplementation((key, defaultValue) => {
        if (key === "selectedNode") return [null, mockSetSelectedNode];
        return [defaultValue, jest.fn()];
      });

      renderComponent();

      expect(screen.getByText("No entity selected")).toBeInTheDocument();
    });

    it("shows no data message when model returns null", async () => {
      const { retrieveIndividualModel } = require("../../../../CCClient.js");
      retrieveIndividualModel.mockResolvedValue(null);

      renderComponent();

      await waitFor(() => {
        expect(
          screen.getByText("No data returned for this entity"),
        ).toBeInTheDocument();
      });
    });
  });
});
