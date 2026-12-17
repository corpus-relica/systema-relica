import { RelationReader } from "./relation.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";

// 5644 "involvement as participant": role 1 inherited from 4767, role 2
// its own (dev).
describe("RelationReader.retrieveKindOfRelationModel (#1232)", () => {
  const build = () => {
    const archivist = {
      getRequiredRoleKinds: jest.fn().mockResolvedValue({
        role1: { uid: "4546", name: "involved occurrence", definedOn: "4767" },
        role2: { uid: "640118", name: "participant", definedOn: "5644" },
      }),
      getEntityName: jest
        .fn()
        .mockResolvedValue("involvement in an occurrence"),
      getAllRelatedFacts: jest.fn().mockResolvedValue([
        {
          fact_uid: "1",
          lh_object_uid: "5644",
          lh_object_name: "involvement as participant",
          rel_type_uid: "5091",
          rel_type_name: "can be a realization of a",
          rh_object_uid: "4648",
          rh_object_name: "conceptual involvement in an occurrence",
        },
      ]),
    };
    const reader = new RelationReader(
      archivist as unknown as ArchivistService,
      {
        retrieveKindOfEntityModel: jest.fn().mockResolvedValue({
          uid: "5644",
          name: "involvement as participant",
          nature: "kind",
          category: "anything",
          definitions: [],
          supertypes: [{ uid: "4767", name: "kind 4767" }],
        }),
      } as unknown as EntityBaseService,
    );
    return { reader, archivist };
  };

  it("names its required roles with the kind that declares each", async () => {
    const { reader, archivist } = build();

    const model = await reader.retrieveKindOfRelationModel("5644", ["1"]);
    expectReadModel(model);

    expect(model.required_roles).toEqual({
      role1: {
        uid: "4546",
        name: "involved occurrence",
        definedOn: { uid: "4767", name: "involvement in an occurrence" },
      },
      role2: {
        uid: "640118",
        name: "participant",
        definedOn: { uid: "5644", name: "involvement as participant" },
      },
    });
    // its own name needs no lookup
    expect(archivist.getEntityName).toHaveBeenCalledTimes(1);
  });

  it("lists what it can be a realization of", async () => {
    const { reader } = build();

    const model = await reader.retrieveKindOfRelationModel("5644", ["1"]);
    expectReadModel(model);

    expect(model.realization_of).toEqual([
      { uid: "4648", name: "conceptual involvement in an occurrence" },
    ]);
    expect(model.realized_by).toEqual([]);
  });
});
