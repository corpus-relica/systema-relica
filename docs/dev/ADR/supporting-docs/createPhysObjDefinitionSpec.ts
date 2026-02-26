/**
 * ARCHIVED from packages/hsm-manager/src/hsm-definitions/createPhysObjDefinitionSpec.ts
 *
 * Physical Object Definition Workflow State Machine
 * --------------------------------------------------
 * This XState v5 machine definition models the multi-step workflow for defining
 * a physical object in the Relica semantic model. It was part of the HSM-based
 * approach that was superseded by the Workflow Engine (ADR-009) and later by
 * the Reflex project (https://github.com/corpus-relica/reflex).
 *
 * Preserved as a reference for the workflow structure, which is implementation-agnostic:
 *
 * Main Flow (PO compound state):
 *   SDQA  -> Select/Define Qualitative Aspects
 *   SDNIA -> Select/Define Non-Intrinsic Aspects
 *   SDVIA -> Select/Define Variable Intrinsic Aspects (Quantities)
 *   SIF   -> Select Intrinsic Features
 *   SC    -> Select Composition (container/contained relationships)
 *   DGO   -> Define Graphical Object (upload images, define picture spec)
 *   DTO   -> Define Textual Object (upload text files, define info spec)
 *   ITM   -> Integrate Textual Material (finalize)
 *   END   -> Final state
 *
 * Branching States (exit from main flow, return via history):
 *   DNQualA   -> Define New Qualitative Aspect
 *   DNIA      -> Define New Intrinsic Aspect
 *   DNQuantA  -> Define New Quantitative Aspect
 *   DNKO      -> Define New Kind of Object
 *   CCRPO     -> Create Container Relationship (Physical Object)
 *   CCDPO     -> Create Contained Definition (Physical Object)
 *   DGO_UCIF  -> Upload Graphical Object Image File
 *   DGO_DPS   -> Define Picture Specification
 *   DTO_UCTF  -> Upload Textual Content File
 *   DTO_DIS   -> Define Information Specification
 *
 * Archived: 2026-02-19 (Issue #483)
 * See also: ADR-009, https://github.com/corpus-relica/reflex
 */

import { createMachine } from "xstate";

const createPhysObjDefinitionSpec = () =>
    createMachine(
        {
            id: "DM",
            initial: "PO",
            states: {
                PO: {
                    initial: "SDQA",
                    states: {
                        SDQA: {
                            on: {
                                NEXT: {
                                    target: "SDNIA",
                                },
                                X: {
                                    target: "#DM.DNQualA",
                                },
                            },
                        },
                        SDNIA: {
                            on: {
                                NEXT: {
                                    target: "SDVIA",
                                },
                                X: {
                                    target: "#DM.DNIA",
                                },
                            },
                        },
                        SDVIA: {
                            on: {
                                NEXT: {
                                    target: "SIF",
                                },
                                X: {
                                    target: "#DM.DNQuantA",
                                },
                            },
                        },
                        SIF: {
                            on: {
                                NEXT: {
                                    target: "SC",
                                },
                                X: {
                                    target: "#DM.DNKO",
                                },
                            },
                        },
                        SC: {
                            on: {
                                NEXT: {
                                    target: "DGO",
                                },
                                CREATE_CONTAINER: {
                                    target: "#DM.CCRPO",
                                },
                                CREATE_CONTAINED: {
                                    target: "#DM.CCDPO",
                                },
                            },
                        },
                        DGO: {
                            on: {
                                NEXT: {
                                    target: "DTO",
                                },
                                UPLOAD: {
                                    target: "#DM.DGO_UCIF",
                                },
                                DEF_PICTURE: {
                                    target: "#DM.DGO_DPS",
                                },
                            },
                        },
                        DTO: {
                            on: {
                                NEXT: {
                                    target: "ITM",
                                },
                                UPLOAD: {
                                    target: "#DM.DTO_UCTF",
                                },
                                DEF_INFO: {
                                    target: "#DM.DTO_DIS",
                                },
                            },
                        },
                        ITM: {
                            on: {
                                FINALIZE: {
                                    target: "#DM.END",
                                },
                                DEF_INFO: {
                                    target: "#DM.DTO_DIS",
                                },
                            },
                        },
                        Hist: {
                            entry: {
                                type: "inline:DM.PO.Hist#entry[0]",
                            },
                            type: "history",
                        },
                    },
                },
                END: {
                    type: "final",
                },
                DNQualA: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                DNIA: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                DNQuantA: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                DNKO: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                CCRPO: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                CCDPO: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                DGO_UCIF: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                DGO_DPS: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                DTO_DIS: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
                DTO_UCTF: {
                    on: {
                        RETURN: {
                            target: "#DM.PO.Hist",
                        },
                    },
                },
            },
        },
        {
            actions: {
                "inline:DM.PO.Hist#entry[0]": ({ context, event }) => {
                    console.log("ACTION, context:", context, "event:", event);
                },
            },
            actors: {},
            guards: {},
            delays: {},
        }
    );

export default createPhysObjDefinitionSpec;
