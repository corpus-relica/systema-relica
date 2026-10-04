import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import KindDetails from "../index";

// Mock react-admin
const mockSetSelectedNode = jest.fn();
const mockSetRequestedTab = jest.fn();
jest.mock("react-admin", () => ({
  useStore: jest.fn((key, defaultValue) => {
    if (key === "selectedNode") return [123, mockSetSelectedNode];
    if (key === "kindDetails.requestedTab") return [null, mockSetRequestedTab];
    return [defaultValue, jest.fn()];
  }),
}));

// Mock CCClient (actual import used by the component)
jest.mock("../../../../CCClient.js", () => ({
  retrieveKindModel: jest.fn(),
}));

// Mock socket module
jest.mock("../../../../socket.js", () => ({
  sockSendCC: jest.fn(),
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
jest.mock("@mui/icons-material", () => ({ CopyAll: () => <span>copy</span> }));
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
jest.mock("@mui/material/Paper", () => ({ children }) => <div>{children}</div>);

// Mock display components
jest.mock("../../display/Specialization.js", () => (props) => (
  <div data-testid="specialization">Supertypes: {props.uids?.join(", ")}</div>
));
jest.mock("../../display/Definition.js", () => () => (
  <div data-testid="definition" />
));
jest.mock("../../display/PossibleRole.js", () => (props) => (
  <div data-testid="possible-role">Role {props.uid}</div>
));
jest.mock(
  "../../../../pages/Modelling/session/DraftFactsVisualizer",
  () => () => <div />,
);

// Mock category-specific components
jest.mock("../PhysicalObject.js", () => () => (
  <div data-testid="physical-object-kind-details" />
));
jest.mock("../Aspect.js", () => () => (
  <div data-testid="aspect-kind-details" />
));
jest.mock("../Role.js", () => () => <div data-testid="role-kind-details" />);
jest.mock("../Relation.js", () => () => (
  <div data-testid="relation-kind-details" />
));
jest.mock("../Occurrence.js", () => () => (
  <div data-testid="occurrence-kind-details" />
));
jest.mock("../RelationUsages", () => () => (
  <div data-testid="relation-usages" />
));

describe("KindDetails", () => {
  let queryClient: QueryClient;

  const mockKindModel = {
    uid: 123,
    name: "Test Kind",
    nature: "kind",
    category: "physical object",
    supertypes: [
      { uid: 456, name: "kind 456" },
      { uid: 789, name: "kind 789" },
    ],
    definitions: ["A test definition"],
    facts: [],
    possRoles: [],
    reqRole1: [],
    reqRole2: [],
  };

  const renderComponent = () =>
    render(
      <QueryClientProvider client={queryClient}>
        <KindDetails />
      </QueryClientProvider>,
    );

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { retrieveKindModel } = require("../../../../CCClient.js");
    retrieveKindModel.mockResolvedValue({ model: mockKindModel });

    const { useEntityFacts } = require("../../hooks/useEntityFacts");
    useEntityFacts.mockReturnValue({ data: [] });
  });

  afterEach(() => {
    jest.clearAllMocks();
    queryClient.clear();
  });

  describe("Synonyms and Inverse Phrases", () => {
    it("renders synonyms from entityFacts (1981 facts)", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({
        data: [
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "is located in",
            rh_object_name: "Test Kind",
            rel_type_name: "is a synonym of",
          },
          {
            fact_uid: 1002,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "located at",
            rh_object_name: "Test Kind",
            rel_type_name: "is a synonym of",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("Synonyms")).toBeInTheDocument();
        expect(screen.getByText("is located in")).toBeInTheDocument();
        expect(screen.getByText("located at")).toBeInTheDocument();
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
            rh_object_name: "Test Kind",
            rel_type_name: "is an inverse of",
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
      // Same fact_uid appearing twice (lh + rh query both match self-referential)
      useEntityFacts.mockReturnValue({
        data: [
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "is located in",
            rh_object_name: "Test Kind",
          },
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "is located in",
            rh_object_name: "Test Kind",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("Synonyms")).toBeInTheDocument();
      });
      // Should only render once despite duplicate fact
      const synonymTexts = screen.getAllByText("is located in");
      expect(synonymTexts).toHaveLength(1);
    });

    it("uses lh_object_name for the phrase text (not rh_object_name)", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({
        data: [
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "the synonym phrase",
            rh_object_name: "Test Kind",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("the synonym phrase")).toBeInTheDocument();
      });
      // rh_object_name (entity's own name) should NOT be used as the synonym display
      expect(screen.queryByText("Test Kind")).not.toBeInTheDocument();
    });

    it("does not render synonyms section when no 1981 facts exist", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({ data: [] });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId("specialization")).toBeInTheDocument();
      });
      expect(screen.queryByText("Synonyms")).not.toBeInTheDocument();
    });

    it("does not render inverse phrases section when no 1986 facts exist", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({ data: [] });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId("specialization")).toBeInTheDocument();
      });
      expect(screen.queryByText("Inverse Phrases")).not.toBeInTheDocument();
    });

    it("only includes facts where entity is the subject (lh_object_uid)", async () => {
      const { useEntityFacts } = require("../../hooks/useEntityFacts");
      useEntityFacts.mockReturnValue({
        data: [
          // This entity as subject — should be included
          {
            fact_uid: 1001,
            lh_object_uid: 123,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "valid synonym",
            rh_object_name: "Test Kind",
          },
          // Different entity as subject — should be excluded
          {
            fact_uid: 1002,
            lh_object_uid: 999,
            rh_object_uid: 123,
            rel_type_uid: 1981,
            lh_object_name: "wrong entity synonym",
            rh_object_name: "Test Kind",
          },
        ],
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByText("valid synonym")).toBeInTheDocument();
      });
      expect(
        screen.queryByText("wrong entity synonym"),
      ).not.toBeInTheDocument();
    });
  });

  describe("Category-specific rendering", () => {
    it("renders PhysicalObjectKindDetails for physical object", async () => {
      renderComponent();

      await waitFor(() => {
        expect(
          screen.getByTestId("physical-object-kind-details"),
        ).toBeInTheDocument();
      });
    });

    it("renders RelationKindDetails for relation category", async () => {
      const { retrieveKindModel } = require("../../../../CCClient.js");
      retrieveKindModel.mockResolvedValue({
        model: { ...mockKindModel, category: "relation" },
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId("relation-kind-details")).toBeInTheDocument();
      });
    });

    it("renders AspectKindDetails for aspect category", async () => {
      const { retrieveKindModel } = require("../../../../CCClient.js");
      retrieveKindModel.mockResolvedValue({
        model: { ...mockKindModel, category: "aspect" },
      });

      renderComponent();

      await waitFor(() => {
        expect(screen.getByTestId("aspect-kind-details")).toBeInTheDocument();
      });
    });
  });

  describe("Loading and error states", () => {
    it("shows no entity selected when selectedNode is null", () => {
      const { useStore } = require("react-admin");
      useStore.mockImplementation((key, defaultValue) => {
        if (key === "selectedNode") return [null, mockSetSelectedNode];
        if (key === "kindDetails.requestedTab")
          return [null, mockSetRequestedTab];
        return [defaultValue, jest.fn()];
      });

      renderComponent();

      expect(screen.getByText("No entity selected")).toBeInTheDocument();
    });
  });
});
