module.exports = {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "Circular dependencies are not allowed",
      from: {},
      to: {
        circular: true,
      },
    },
    {
      name: "foundation-isolation",
      severity: "error",
      comment:
        "Foundation layer cannot depend on domain or orchestration layers",
      from: {
        path: "^src/foundation",
      },
      to: {
        path: "^src/(orchestration|physical-object|aspect|role|relation|occurrence|temporal|model-retrieval|websocket|validation)",
        pathNot: "^src/types",
      },
    },
    {
      name: "domain-layer-rules",
      severity: "error",
      comment: "Domain modules can only depend on foundation and types",
      from: {
        path: "^src/(physical-object|aspect|role|relation|occurrence|temporal)",
      },
      to: {
        path: "^src/(orchestration|websocket)",
        pathNot: "^src/(foundation|types)",
      },
    },
    {
      name: "orchestration-layer-rules",
      severity: "error",
      comment:
        "Orchestration can depend on domains and foundation but not gateway",
      from: {
        path: "^src/orchestration",
      },
      to: {
        path: "^src/websocket",
        pathNot:
          "^src/(foundation|types|physical-object|aspect|role|relation|occurrence|temporal|validation|model-retrieval)",
      },
    },
  ],
  options: {
    doNotFollow: {
      path: "node_modules",
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: "tsconfig.json",
    },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
    },
    reporterOptions: {
      dot: {
        collapsePattern: "node_modules/(@[^/]+/[^/]+|[^/]+)",
        theme: {
          graph: {
            bgcolor: "transparent",
            color: "#333333",
            fontcolor: "#333333",
            fillcolor: "#eeeeee",
          },
        },
      },
      text: {
        highlightFocused: true,
      },
    },
  },
};
