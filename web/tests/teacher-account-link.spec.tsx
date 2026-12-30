// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { TeacherAccountLink } from "@/components/auth/TeacherAccountLink";

afterEach(() => {
  cleanup();
  document.cookie = "teacher_ui=; Max-Age=0";
});

it("leaves standalone installations alone", () => {
  render(<TeacherAccountLink />);
  expect(screen.queryByRole("link")).toBeNull();
});

it("links managed sessions to account settings", () => {
  document.cookie = "teacher_ui=1";
  render(<TeacherAccountLink />);
  expect(screen.getByRole("link", { name: "知伴-AI私教" })).toHaveAttribute("href", "/");
  expect(screen.getByRole("link", { name: "模型与订阅" })).toHaveAttribute("href", "/account");
});
