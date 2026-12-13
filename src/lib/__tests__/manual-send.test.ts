import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { senderFor } from "@/lib/email/manual-send";

describe("senderFor", () => {
  it("puts the user's name on the server's address", () => {
    expect(senderFor("Dana Ray", "BriefReady <agent@briefreadygo.cv>")).toBe('"Dana Ray via BriefReady" <agent@briefreadygo.cv>');
    expect(senderFor("Dana", "agent@briefreadygo.cv")).toBe('"Dana via BriefReady" <agent@briefreadygo.cv>');
  });

  it("can't be used to inject headers or break the address", () => {
    expect(senderFor('Eve"\r\nBcc: x@y.z <a>', "BriefReady <agent@briefreadygo.cv>")).not.toMatch(/[\r\n]/);
    expect(senderFor('Eve"\r\nBcc: x@y.z <a>', "BriefReady <agent@briefreadygo.cv>")).toMatch(/<agent@briefreadygo\.cv>$/);
    expect(senderFor("", "BriefReady <agent@briefreadygo.cv>")).toBe("BriefReady <agent@briefreadygo.cv>");
  });
});
