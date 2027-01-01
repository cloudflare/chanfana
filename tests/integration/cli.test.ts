import { spawn } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";

const resolve = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    spawn: vi.fn(() =>
      Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() }),
    ),
  };
});

vi.mock("node:module", () => ({
  createRequire: (from: string) =>
    Object.assign(() => ({ bin: { wrangler: "./bin/wrangler.js" } }), { resolve: (id: string) => resolve(id, from) }),
}));

// src/cli.ts runs when it is imported, and sets a timer that exits after 60 seconds
async function runCli() {
  vi.resetModules();
  vi.useFakeTimers();
  vi.stubGlobal("process", {
    execPath: "/path/to/node",
    argv: ["node", "cli.js", "-o", "out.json", "--var", "NAME:a b"],
    cwd: () => "/worker",
    on: vi.fn(),
    exit: (code: number) => {
      throw new Error(`exit code ${code}`);
    },
  });
  await import("../../src/cli");
  return vi.mocked(spawn).mock.results[0]?.value;
}

function failToResolve(code: string) {
  resolve.mockImplementation(() => {
    throw Object.assign(new Error(code), { code });
  });
}

describe("cli", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("runs the wrangler of the project in the working directory", async () => {
    resolve.mockReturnValue("/node_modules/wrangler/package.json");
    await runCli();

    expect(spawn).toHaveBeenCalledWith(
      "/path/to/node",
      ["/node_modules/wrangler/bin/wrangler.js", "dev", "--var", "NAME:a b"],
      expect.anything(),
    );
    expect(resolve).toHaveBeenCalledWith("wrangler/package.json", "/worker/package.json");
  });

  it("uses npx when the project has no wrangler", async () => {
    failToResolve("MODULE_NOT_FOUND");
    await runCli();

    expect(spawn).toHaveBeenCalledWith("npx", ["wrangler", "dev", "--var", "NAME:a b"], expect.anything());
  });

  it("explains how to install wrangler when npx cannot be started", async () => {
    failToResolve("MODULE_NOT_FOUND");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const childProcess = await runCli();

    expect(() => childProcess.emit("error", new Error("spawn npx ENOENT"))).toThrow("exit code 1");
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("npm install --save-dev wrangler"));
  });

  it("does not hide a broken wrangler installation behind npx", async () => {
    failToResolve("ERR_INVALID_PACKAGE_CONFIG");

    await expect(runCli()).rejects.toThrow("ERR_INVALID_PACKAGE_CONFIG");
    expect(spawn).not.toHaveBeenCalled();
  });
});
