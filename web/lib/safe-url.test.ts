import { describe, expect, it } from "vitest";

import { awsHref, insidePath, outsideHref } from "./safe-url";

describe("outsideHref", () => {
  const hosts = ["aws.amazon.com"];

  it("keeps an https address on a named host or one of its subdomains", () => {
    expect(outsideHref("https://aws.amazon.com/about-aws/whats-new/2026/11/x/", hosts)).toBe("https://aws.amazon.com/about-aws/whats-new/2026/11/x/");
    expect(outsideHref("https://docs.aws.amazon.com/a", hosts)).toBe("https://docs.aws.amazon.com/a");
    expect(outsideHref("https://youtu.be/abc", ["www.youtube.com", "youtu.be"])).toBe("https://youtu.be/abc");
  });

  it("drops other schemes, other hosts and addresses that only look alike", () => {
    expect(outsideHref("javascript:alert(1)", hosts)).toBeNull();
    expect(outsideHref("http://aws.amazon.com/a", hosts)).toBeNull();
    expect(outsideHref("https://evil.example/aws.amazon.com", hosts)).toBeNull();
    expect(outsideHref("https://aws.amazon.com.evil.example/a", hosts)).toBeNull();
    expect(outsideHref("https://notaws.amazon.com.example/a", hosts)).toBeNull();
    expect(outsideHref("https://evilaws.amazon.com", ["aws.amazon.com"])).toBeNull();
    expect(outsideHref("https://user@evil.example/", hosts)).toBeNull();
    expect(outsideHref("//aws.amazon.com/a", hosts)).toBeNull();
    expect(outsideHref("/about", hosts)).toBeNull();
    expect(outsideHref("", hosts)).toBeNull();
  });
});

describe("insidePath", () => {
  it("keeps a plain path under the prefix", () => {
    expect(insidePath("/img/2025/2025-AIM331.jpg", "/img/")).toBe("/img/2025/2025-AIM331.jpg");
    expect(insidePath("/downloads/2025/2025-AIM331.html", "/downloads/")).toBe("/downloads/2025/2025-AIM331.html");
  });

  it("drops other prefixes, climbing, protocol-relative and backslash paths and other characters", () => {
    expect(insidePath("/data/2025/index.ko.json", "/img/")).toBeNull();
    expect(insidePath("/img/../data/x.json", "/img/")).toBeNull();
    expect(insidePath("//evil.example/img/x.jpg", "/img/")).toBeNull();
    expect(insidePath("/\\evil.example/x.jpg", "/img/")).toBeNull();
    expect(insidePath("/img/\\evil.example/x.jpg", "/img/")).toBeNull();
    expect(insidePath("/img/x.jpg?y=1", "/img/")).toBeNull();
    expect(insidePath("/img/x y.jpg", "/img/")).toBeNull();
    expect(insidePath("javascript:alert(1)", "/img/")).toBeNull();
    expect(insidePath("https://www.example.com/img/x.jpg", "/img/")).toBeNull();
    expect(insidePath("", "/img/")).toBeNull();
  });
});

describe("awsHref", () => {
  it("keeps https links to the two AWS hosts", () => {
    expect(awsHref("https://aws.amazon.com/about-aws/whats-new/2026/11/x/")).toBe("https://aws.amazon.com/about-aws/whats-new/2026/11/x/");
    expect(awsHref("https://docs.aws.amazon.com/bedrock/latest/userguide/a.html#b")).toBe("https://docs.aws.amazon.com/bedrock/latest/userguide/a.html#b");
  });

  it("refuses everything else", () => {
    for (const href of [
      "http://aws.amazon.com/a", "https://evil.com/aws.amazon.com", "https://aws.amazon.com.evil.com/", "https://aws.amazon.com@evil.com/",
      "https://aws.amazon.com:8443/a", "https://aws.amazon.com:443@evil.com/", "https://user:pw@aws.amazon.com/", "javascript:alert(1)", "//aws.amazon.com/a",
      "HTTPS://aws.amazon.com/a", "Https://aws.amazon.com/a", "https://console.aws.amazon.com/", "https://evilaws.amazon.com/", "https://sub.docs.aws.amazon.com/",
      "https://aws.amazon.com\\@evil.com/", " https://aws.amazon.com/a", "https://aws.amazon.com/a b", "https://aws.amazon.com/\n", "/ko/x", "aws.amazon.com", "",
    ]) {
      expect(awsHref(href), JSON.stringify(href)).toBeNull();
    }
    expect(awsHref(undefined)).toBeNull();
  });
});
