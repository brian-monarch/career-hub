import { NavLink } from "react-router-dom";
import { useNotifications } from "./data";

export function NotificationBell() {
  const { data = [] } = useNotifications();
  const unread = data.filter((n) => !n.read_at).length;
  return (
    <NavLink
      to="/notifications"
      aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
      className={({ isActive }) =>
        `relative grid h-11 w-11 shrink-0 place-items-center rounded-md transition-colors duration-150 ${
          isActive ? "bg-navy-800 text-stone-100" : "text-stone-400 hover:bg-navy-800/60 hover:text-stone-200"
        }`
      }
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9" />
        <path d="M10 20a2.2 2.2 0 0 0 4 0" />
      </svg>
      {unread > 0 && (
        <span className="absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-terracotta-400 px-1 font-mono text-[10px] font-semibold text-navy-950">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </NavLink>
  );
}
