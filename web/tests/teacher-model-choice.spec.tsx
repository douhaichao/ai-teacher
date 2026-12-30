// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LockedFeatureNotice } from "@/components/access/RequireCapability";
import ModelSelector from "@/components/chat/home/ModelSelector";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.cookie = "teacher_ui=; Max-Age=0; Path=/";
});

function setup(account: object) {
  document.cookie = "teacher_ui=1; Path=/";
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => account });
  vi.stubGlobal("fetch", fetch);
  render(<LockedFeatureNotice capability="llm" />);
  return fetch;
}

it("preserves the default lock outside the managed gateway", () => {
  render(<LockedFeatureNotice capability="llm" />);
  expect(screen.getByText("Feature locked")).toBeInTheDocument();
  expect(screen.queryByRole("link")).toBeNull();
});

it("offers live prices and a direct alternative without starting checkout", async () => {
  const calls = setup({
    official: true,
    offers: [{ plan: "month", amount: 990 }, { plan: "year", amount: 9900 }],
  });
  expect(await screen.findByText(/月卡 ¥9.90.*年卡 ¥99.00/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "查看订阅方案" })).toHaveAttribute("href", "/account#official");
  expect(screen.getByRole("link", { name: "配置个人 Key" })).toHaveAttribute("href", "/account#personal");
  expect(calls).toHaveBeenCalledTimes(1);
  expect(calls).toHaveBeenCalledWith("/v1/state", expect.objectContaining({ method: "POST" }));
});

it("keeps pending payments visible without encouraging a duplicate order", async () => {
  setup({ official: true, orders: [{ status: "pending" }] });
  expect(await screen.findByText("查看订单")).toBeInTheDocument();
});

it("requires an explicit choice and checks membership again on activation", async () => {
  const calls = setup({ official: true, period: { ends: Date.now() + 30000 }, stamp: "test-stamp" });
  const button = await screen.findByRole("button", { name: "使用官方豆包" });
  expect(calls).toHaveBeenCalledTimes(1);
  calls.mockResolvedValueOnce({ ok: false, status: 403 });
  fireEvent.click(button);
  expect(await screen.findByRole("alert")).toHaveTextContent("检查订阅状态");
  expect(calls).toHaveBeenLastCalledWith("/account/model", expect.objectContaining({
    headers: expect.objectContaining({ "X-Session-Stamp": "test-stamp" }),
    body: JSON.stringify({ provider: "official", confirmed: true }),
  }));
});

it("uses the actual session label and exposes both choices in the composer", () => {
  document.cookie = "teacher_ui=1; Path=/";
  const current = { profile_id: "teacher-session", model_id: "teacher-model" };
  render(<ModelSelector
    options={[{ ...current, provider: "openai", model: "ai-teacher", profile_name: "官方豆包",
      model_name: "官方豆包", is_active_default: true }]}
    value={null} activeDefault={current} loading={false} error={false} onChange={vi.fn()}
  />);
  fireEvent.click(screen.getByRole("button", { name: "Select model" }));
  expect(screen.queryByText("ai-teacher")).toBeNull();
  expect(screen.getByText("当前模型 · 官方豆包")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "配置个人模型" })).toHaveAttribute("href", "/account#personal");
  expect(screen.getByRole("link", { name: "官方豆包与订阅" })).toHaveAttribute("href", "/account#official");
});
