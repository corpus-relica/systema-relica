import { FactActions } from "@relica/websocket-contracts";
import { portalWs } from "../../../../socket";
import createMutation from "../validateAndSubmitTemporalEntityMutation";

jest.mock("../../../../socket", () => ({
  portalWs: { sendRequest: jest.fn() },
}));

const sendRequest = portalWs.sendRequest as jest.Mock;

const FACTS = [
  {
    lh_object_uid: "1",
    lh_object_name: "noon",
    rel_type_uid: "1225",
    rh_object_uid: "550023",
    collection_uid: "7",
  },
];

describe("CreateTemporalEntity submission", () => {
  beforeEach(() => {
    sendRequest.mockReset();
    jest.spyOn(console, "log").mockImplementation(() => {});
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  it("resolves with Archivist's answer when the facts are written", async () => {
    sendRequest.mockResolvedValue({ facts: [{ fact_uid: 2000000001 }] });

    await expect(createMutation([]).mutationFn(FACTS)).resolves.toEqual({
      facts: [{ fact_uid: 2000000001 }],
    });
    expect(sendRequest).toHaveBeenCalledWith(FactActions.SUBMIT_BATCH, {
      facts: [expect.objectContaining({ lh_object_uid: 1, rh_object_uid: 550023 })],
    });
  });

  it("fails with the reason when Archivist rejects the batch", async () => {
    sendRequest.mockResolvedValue({
      success: false,
      message: "Batch validation failed: 1 of 1 facts failed validation",
      validationErrors: [
        {
          index: 0,
          lh_object_name: "noon",
          rel_type_name: "is classified as a",
          rh_object_name: "point in time",
          message: "noon cannot play the required role",
        },
      ],
    });

    await expect(createMutation([]).mutationFn(FACTS)).rejects.toThrow(
      "fact 1 (noon / is classified as a / point in time): noon cannot play the required role",
    );
  });

  it("fails when the validator itself failed", async () => {
    sendRequest.mockResolvedValue({
      success: false,
      message: "Batch validation failed: Validation error: timeout",
      validationErrors: [],
    });

    await expect(createMutation([]).mutationFn(FACTS)).rejects.toThrow(
      "Batch validation failed: Validation error: timeout",
    );
  });
});
