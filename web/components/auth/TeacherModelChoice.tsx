"use client";

import { useEffect, useState } from "react";
import { ArrowRight, KeyRound, Sparkles } from "lucide-react";

interface Membership {
  period?: { ends: number };
  official: boolean;
  offers: { plan: string; amount: number }[];
  orders: { status: string }[];
  stamp: string;
}

export function TeacherModelChoice() {
  const [account, setAccount] = useState<Membership>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    fetch("/v1/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: abort.signal,
      cache: "no-store",
    }).then(async (r) => {
      if (!r.ok) throw Error();
      const { period, official, offers, orders, stamp } = await r.json();
      if (!abort.signal.aborted) setAccount({ period, official, offers, orders, stamp });
    }).catch(() => {
      if (!abort.signal.aborted) setError("暂时无法读取订阅状态，请到账号页查看。");
    });
    return () => abort.abort();
  }, []);

  const loading = !account && !error;
  const active = account?.period && account.official;
  const pending = account?.orders?.some((o) => o.status === "pending" || o.status === "paid");
  const prices = account?.offers?.filter(({ plan }) => plan === "month" || plan === "year")
    .map(({ plan, amount }) => (plan === "month" ? "月卡" : "年卡") + " ¥" + (amount / 100).toFixed(2))
    .join("　");

  async function activate() {
    if (busy || !account) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/account/model", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Session-Stamp": account.stamp },
        body: JSON.stringify({ provider: "official", confirmed: true }),
      });
      if (!response.ok) throw Error();
      try {
        localStorage.setItem("deeptutor.authBoundary", crypto.randomUUID());
        localStorage.setItem("teacher.modelChanged", crypto.randomUUID());
      } catch { /* The current page still reloads when storage is disabled. */ }
      location.reload();
    } catch {
      setError("未能启用官方豆包，请检查订阅状态或重新登录。");
      setBusy(false);
    }
  }

  return (
    <div className="teacher-choice">
      <section aria-labelledby="model-heading">
        <h1 id="model-heading">选择学习模型</h1>
        <p>学习桌和工作台共用这次选择，随时可以切换。</p>
        <div className="teacher-options">
          <article>
            <Sparkles size={24} aria-hidden="true" />
            <h2>官方豆包</h2>
            <p>{loading ? "正在核对订阅权益…" : active ? "已有有效权益，无需再次购买。" : account?.official === false
              ? "此站点暂未提供官方模型，可以使用自己的 Key。"
              : pending ? "已有订单，请先查看进度，避免重复付款。"
              : "订阅后直接提问，无需配置 Key，按次购买，不自动续费。"}</p>
            {prices && !active && account?.official && !pending && <strong>{prices}</strong>}
            {loading ? <button type="button" disabled>正在读取…</button> : active ? (
              <button type="button" disabled={busy} onClick={activate}>
                {busy ? "启用中…" : "使用官方豆包"} <ArrowRight size={16} />
              </button>
            ) : (
              <a href="/account#official">{pending ? "查看订单" : "查看订阅方案"} <ArrowRight size={16} /></a>
            )}
          </article>
          <article>
            <KeyRound size={24} aria-hidden="true" />
            <h2>自己的模型</h2>
            <p>无需订阅。使用豆包、通义千问、DeepSeek 或 OpenAI，由服务商计费。</p>
            <strong>提供火山方舟配置指引</strong>
            <a href="/account#personal">配置个人 Key <ArrowRight size={16} /></a>
          </article>
        </div>
        {error && <p role="alert">{error} <a href="/account">查看账号</a></p>}
        <a href="/">返回学习桌</a>
      </section>
    </div>
  );
}
