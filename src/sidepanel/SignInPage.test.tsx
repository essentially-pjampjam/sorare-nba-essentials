import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignInPage } from "./SignInPage";

describe("website before signing in", () => {
  it("leads to Sorare's sign-in and marks the picture as an example", () => {
    const html = renderToStaticMarkup(<SignInPage error={null} />);
    expect(html).toContain('href="/auth/login"');
    expect(html).toContain("Example: a suggested Set Solo team");
    expect(html).not.toContain('role="alert"');
  });

  it("says why signing in did not work", () => {
    expect(renderToStaticMarkup(<SignInPage error="Sign-in was cancelled." />)).toMatch(/role="alert"[^>]*>Sign-in was cancelled\./);
  });
});
