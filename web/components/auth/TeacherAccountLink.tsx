"use client";

import { useSyncExternalStore } from "react";
import { BookOpen, KeyRound } from "lucide-react";

export const TEACHER_NAME = "知伴-AI私教";

const subscribe = () => () => {};
const managed = () => document.cookie.split(/;\s*/).includes("teacher_ui=1");

// Only affects presentation. The gateway always checks the HttpOnly session.
export function useTeacherUI() {
  return useSyncExternalStore(subscribe, managed, () => false);
}

export function TeacherAccountLink({ collapsed, menu }: { collapsed?: boolean; menu?: boolean }) {
  const visible = useTeacherUI();
  if (!visible) return null;
  return (
    <>
      {[
        { href: "/", title: TEACHER_NAME, Icon: BookOpen },
        { href: "/account", title: "模型与订阅", Icon: KeyRound },
      ].map(({ href, title, Icon }) => (
        <a
          key={href}
          href={href}
          role={menu ? "menuitem" : undefined}
          aria-label={title}
          title={title}
          className={menu ? "dt-menu-item" : "flex items-center gap-2.5 rounded-lg p-2 text-sm hover:bg-[var(--background)]"}
        >
          <Icon size={16} />
          {!collapsed && title}
        </a>
      ))}
    </>
  );
}
