import { describe, expect, test } from "bun:test";

import { shortCommand } from "../../../apps/web/app/domain/short-command";

describe("a command in one short line", () => {
  test("leaves out the leading change of folder and the trailing cutting of the output", () => {
    expect(shortCommand("cd /srv/work/tree && runner run -- bun test a.test.ts b.test.ts 2>&1 | tail -30 | cut -c1-250")).toBe(
      "runner run -- bun test a.test.ts b.test.ts"
    );
    expect(shortCommand("cd /srv/work; bun test 2>&1 | head -5")).toBe("bun test");
    expect(shortCommand("cd /srv && cd tree && bun test 2>&1")).toBe("bun test");
    expect(shortCommand("cd /srv/work\nbun test | tail -3")).toBe("bun test");
  });

  test("leaves out the wrapper that only places the run, with the variables it sets", () => {
    expect(shortCommand("cd /srv && bmo-testbed run -- bun test a.test.ts 2>&1 | tail -3")).toBe("bun test a.test.ts");
    expect(shortCommand("/opt/bin/bmo-testbed run --adapter node -- env A=1 B='x y' bun test")).toBe("bun test");
    expect(shortCommand("bmo-testbed run -- env -u A bun test")).toBe("env -u A bun test");
    expect(shortCommand("bmo-testbed run -- env A=1")).toBe("bmo-testbed run -- env A=1");
    expect(shortCommand("bmo-testbed cargo test -- --nocapture")).toBe("bmo-testbed cargo test -- --nocapture");
    expect(shortCommand("echo bmo-testbed run -- bun test")).toBe("echo bmo-testbed run -- bun test");
  });

  test("keeps a pipe inside quotes, a cutter that reads for itself and a stage that does more than cut", () => {
    expect(shortCommand("grep -E 'a | tail' notes | head -3")).toBe("grep -E 'a | tail' notes");
    expect(shortCommand('echo "| head -1"')).toBe('echo "| head -1"');
    expect(shortCommand("tail -f app.log")).toBe("tail -f app.log");
    expect(shortCommand("bun test | tail -3 > out.txt")).toBe("bun test | tail -3 > out.txt");
    expect(shortCommand("bun test 2>&1 | grep fail")).toBe("bun test 2>&1 | grep fail");
    expect(shortCommand("cd /srv || exit 1")).toBe("cd /srv || exit 1");
  });

  test("takes the joining of errors off a group as off a command", () => {
    expect(shortCommand("(bun test; bun run build) 2>&1 | tail -3")).toBe("(bun test; bun run build)");
    expect(shortCommand("{ bun test; } 2>&1")).toBe("{ bun test; }");
  });

  test("answers the command itself where nothing else would be left of it", () => {
    expect(shortCommand("cd /srv/work")).toBe("cd /srv/work");
    expect(shortCommand("cd /srv && cd work")).toBe("cd /srv && cd work");
    expect(shortCommand("cd /srv && cd work\nbun test")).toBe("bun test");
  });

  test("puts a command of several lines on one", () => {
    expect(shortCommand("cd /srv\nbun run build &&\n  bun test \\\n  --bail")).toBe("bun run build && bun test --bail");
  });

  test("leaves a command the shell grammar cannot read as it stands", () => {
    expect(shortCommand("cd /srv && echo 'open | tail -3")).toBe("cd /srv && echo 'open | tail -3");
  });
});
