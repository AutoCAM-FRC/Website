import { describe, expect, test } from "vitest";
import { isDxfFileName, validateDraftFile, validatePartFile, validateStepFile } from "./inputValidation";

const STEP = "ISO-10303-21;\nHEADER;\nENDSEC;\n";
const DXF = "  0\r\nSECTION\r\n  2\r\nENTITIES\r\n  0\r\nENDSEC\r\n  0\r\nEOF\r\n";

async function status(promise: Promise<unknown>): Promise<number | "ok"> {
  try {
    await promise;
    return "ok";
  } catch (error) {
    return (error as Response).status;
  }
}

async function message(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "";
  } catch (error) {
    return ((await (error as Response).json()) as { message: string }).message;
  }
}

describe("validatePartFile", () => {
  test("accepts STEP solids and ASCII DXF outlines", async () => {
    expect(await validatePartFile(new File([STEP], "plate.STEP"))).toBe("step");
    expect(await validatePartFile(new File([DXF], "VR26P-1107A_RIGHT.dxf"))).toBe("dxf");
  });

  test("rejects a DXF name whose contents are not DXF", async () => {
    expect(await message(validatePartFile(new File([STEP], "plate.dxf")))).toBe("File contents are not DXF data");
  });

  test("rejects binary DXF with a fix-it message", async () => {
    const binary = new File(["AutoCAD Binary DXF\r\n\u001a\u0000"], "plate.dxf");
    expect(await message(validatePartFile(binary))).toMatch(/ASCII DXF/);
  });

  test("rejects other file types, empty files and missing files", async () => {
    expect(await status(validatePartFile(new File(["%PDF"], "plate.pdf")))).toBe(422);
    expect(await status(validatePartFile(new File([], "plate.dxf")))).toBe(422);
    expect(await status(validatePartFile(null))).toBe(422);
  });
});

describe("validateDraftFile", () => {
  test("box tubes still need STEP", async () => {
    expect(await status(validateDraftFile("box_tube", new File([DXF], "tube.dxf")))).toBe(422);
    expect(await status(validateDraftFile("box_tube", new File([STEP], "tube.step")))).toBe("ok");
  });

  test("parts take DXF", async () => {
    expect(await status(validateDraftFile("part", new File([DXF], "plate.dxf")))).toBe("ok");
  });
});

describe("validateStepFile", () => {
  test("keeps rejecting DXF for STEP-only uploads", async () => {
    expect(await status(validateStepFile(new File([DXF], "plate.dxf")))).toBe(422);
  });
});

test("isDxfFileName matches the extension case-insensitively", () => {
  expect(isDxfFileName("Part 1 (1).DXF")).toBe(true);
  expect(isDxfFileName("part.step")).toBe(false);
  expect(isDxfFileName(null)).toBe(false);
});
