import React from "react";
import type { BoardColumn, Channel } from "../contract";

export const LANE_META: Record<
  BoardColumn,
  {
    title: string;
    stationName: string;
    subtitle: string;
    color: string;
    badgeBg: string;
    badgeText: string;
    bypassNote?: string;
  }
> = {
  P0_SAFETY: {
    title: "P0 Safety",
    stationName: "Safety Station",
    subtitle: "H1 Hazard",
    color: "#E5484D",
    badgeBg: "bg-[#E5484D]/12 border-[#E5484D]/40",
    badgeText: "text-[#C6282E] dark:text-[#FF7B7F]",
    bypassNote: "Bypasses shared queue – named owner paged",
  },
  P0_LEGAL: {
    title: "P0 Legal",
    stationName: "Legal Vault",
    subtitle: "H2 Notice",
    color: "#8E4EC6",
    badgeBg: "bg-[#8E4EC6]/12 border-[#8E4EC6]/40",
    badgeText: "text-[#6E32A8] dark:text-[#C595F5]",
    bypassNote: "Bypasses shared queue – Legal Counsel only",
  },
  P1: {
    title: "P1 Urgent",
    stationName: "Vigilance & Viral",
    subtitle: "H3 / H4 Fast",
    color: "#F76B15",
    badgeBg: "bg-[#F76B15]/12 border-[#F76B15]/40",
    badgeText: "text-[#C54D06] dark:text-[#FF9E64]",
  },
  P2: {
    title: "P2 Financial",
    stationName: "Refund Register",
    subtitle: "H5 / H4",
    color: "#FFB224",
    badgeBg: "bg-[#FFB224]/18 border-[#FFB224]/50",
    badgeText: "text-[#9A6200] dark:text-[#FFD27D]",
  },
  P3: {
    title: "P3 Fulfilment",
    stationName: "Dispatch Counter",
    subtitle: "H6 Delay",
    color: "#3E63DD",
    badgeBg: "bg-[#3E63DD]/12 border-[#3E63DD]/40",
    badgeText: "text-[#2949B8] dark:text-[#84A1FF]",
  },
  P4: {
    title: "P4 Quick Fix",
    stationName: "Quick-Fix Bench",
    subtitle: "H7 How-To",
    color: "#30A46C",
    badgeBg: "bg-[#30A46C]/12 border-[#30A46C]/40",
    badgeText: "text-[#1E7A4E] dark:text-[#65D09D]",
  },
  HUMAN_TRIAGE: {
    title: "Human Triage",
    stationName: "Abstention Bench",
    subtitle: "Uncertain Score",
    color: "#8B8D98",
    badgeBg: "bg-[#8B8D98]/15 border-[#8B8D98]/40",
    badgeText: "text-[#52545E] dark:text-[#B9BBC6]",
  },
};

export function StationIllustration({
  column,
  size = 32,
}: {
  column: BoardColumn;
  size?: number;
}) {
  switch (column) {
    case "P0_SAFETY":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="st-safety" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FF7A7E" />
              <stop offset="100%" stopColor="#D62F35" />
            </linearGradient>
          </defs>
          <rect x="3" y="3" width="34" height="34" rx="11" fill="url(#st-safety)" stroke="#7F1D1D" strokeWidth="1.5" />
          <path d="M21 9c1.5 4.2 5 6.4 5 11.2a6 6 0 1 1-12 0c0-2.6 1.2-5 3.1-6.9-.1 2.2 1.1 3.3 2.1 3.4-.5-2.7.5-5.3 1.8-7.7z" fill="#FFF4D6" />
          <path d="M20 18.5c1.5 1.8 2.5 3.1 2.5 4.9a2.5 2.5 0 1 1-5 0c0-1.4.9-3 2.5-4.9z" fill="#FFB224" />
          <ellipse cx="13" cy="9" rx="5" ry="2" fill="rgba(255,255,255,0.45)" />
        </svg>
      );
    case "P0_LEGAL":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="st-legal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#B883EB" />
              <stop offset="100%" stopColor="#7232AE" />
            </linearGradient>
          </defs>
          <rect x="3" y="3" width="34" height="34" rx="11" fill="url(#st-legal)" stroke="#4C1D95" strokeWidth="1.5" />
          <path d="M12 27h16v3H12z" fill="#FDE68A" />
          <path d="M16 14l7-4 3 5-7 4z" fill="#FFF8EE" />
          <path d="M21 17l7 8-2.5 2-7-8z" fill="#FCD34D" />
          <ellipse cx="13" cy="9" rx="5" ry="2" fill="rgba(255,255,255,0.4)" />
        </svg>
      );
    case "P1":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="st-p1" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FF9852" />
              <stop offset="100%" stopColor="#E05309" />
            </linearGradient>
          </defs>
          <rect x="3" y="3" width="34" height="34" rx="11" fill="url(#st-p1)" stroke="#7C2D12" strokeWidth="1.5" />
          <path d="M20 9l9 3.5v7.3c0 5.4-3.8 9.6-9 11.2-5.2-1.6-9-5.8-9-11.2v-7.3L20 9z" fill="#FFF8EE" />
          <path d="M20 14v7m0 3.5v1" stroke="#E05309" strokeWidth="2.6" strokeLinecap="round" />
          <ellipse cx="13" cy="9" rx="5" ry="2" fill="rgba(255,255,255,0.45)" />
        </svg>
      );
    case "P2":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="st-p2" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFD262" />
              <stop offset="100%" stopColor="#E59200" />
            </linearGradient>
          </defs>
          <rect x="3" y="3" width="34" height="34" rx="11" fill="url(#st-p2)" stroke="#78350F" strokeWidth="1.5" />
          <text x="20" y="27" textAnchor="middle" fontSize="20" fontWeight="800" fill="#451A03" fontFamily="Baloo 2, sans-serif">₹</text>
          <ellipse cx="13" cy="9" rx="5" ry="2" fill="rgba(255,255,255,0.5)" />
        </svg>
      );
    case "P3":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="st-p3" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#728FF5" />
              <stop offset="100%" stopColor="#2B4AC2" />
            </linearGradient>
          </defs>
          <rect x="3" y="3" width="34" height="34" rx="11" fill="url(#st-p3)" stroke="#1E3A8A" strokeWidth="1.5" />
          <rect x="9" y="14" width="14" height="10" rx="2" fill="#FFF8EE" />
          <path d="M23 17h5l3 3.5V24h-8v-7z" fill="#DBEAFE" />
          <circle cx="14" cy="26" r="2.5" fill="#1E293B" />
          <circle cx="27" cy="26" r="2.5" fill="#1E293B" />
          <ellipse cx="13" cy="9" rx="5" ry="2" fill="rgba(255,255,255,0.45)" />
        </svg>
      );
    case "P4":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="st-p4" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#54CA90" />
              <stop offset="100%" stopColor="#1E8252" />
            </linearGradient>
          </defs>
          <rect x="3" y="3" width="34" height="34" rx="11" fill="url(#st-p4)" stroke="#14532D" strokeWidth="1.5" />
          <path d="M25.5 11.5a4.5 4.5 0 0 0-5.8 5.8l-7.2 7.2a2 2 0 1 0 2.8 2.8l7.2-7.2a4.5 4.5 0 0 0 5.8-5.8l-2.4 2.4-2.8-2.8 2.4-2.4z" fill="#FFF8EE" />
          <ellipse cx="13" cy="9" rx="5" ry="2" fill="rgba(255,255,255,0.45)" />
        </svg>
      );
    case "HUMAN_TRIAGE":
      return (
        <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
          <defs>
            <linearGradient id="st-hum" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#AEB0BC" />
              <stop offset="100%" stopColor="#666873" />
            </linearGradient>
          </defs>
          <rect x="3" y="3" width="34" height="34" rx="11" fill="url(#st-hum)" stroke="#3F3F46" strokeWidth="1.5" />
          <path d="M20 11a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm-7 16c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5v1.5H13V27z" fill="#FFF8EE" />
          <ellipse cx="13" cy="9" rx="5" ry="2" fill="rgba(255,255,255,0.4)" />
        </svg>
      );
  }
}

export function ChannelBadge({
  channel,
  compact = false,
}: {
  channel: Channel;
  compact?: boolean;
}) {
  const cfg: Record<Channel, { label: string; bg: string; icon: React.ReactNode }> = {
    email: {
      label: "Email",
      bg: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700",
      icon: (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="1.5" y="3" width="13" height="10" rx="2" stroke="currentColor" strokeWidth="1.5" />
          <path d="M2 4l6 4.5L14 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      ),
    },
    web_chat: {
      label: "Web Chat",
      bg: "bg-teal-100 text-teal-900 border-teal-300 dark:bg-teal-950/50 dark:text-teal-200 dark:border-teal-700",
      icon: (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 3.5h11a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H6l-3.5 2.5V12h0a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      ),
    },
    instagram: {
      label: "Instagram",
      bg: "bg-pink-100 text-pink-900 border-pink-300 dark:bg-pink-950/50 dark:text-pink-200 dark:border-pink-700",
      icon: (
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect x="2" y="2" width="12" height="12" rx="3.5" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="8" cy="8" r="2.8" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="11.6" cy="4.4" r="0.8" fill="currentColor" />
        </svg>
      ),
    },
    x: {
      label: "X",
      bg: "bg-zinc-200 text-zinc-900 border-zinc-400 dark:bg-zinc-800 dark:text-zinc-100 dark:border-zinc-600",
      icon: (
        <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d="M12.6 2h2.1L9.9 7.5 15.5 14h-4.4L7.7 9.6 3.9 14H1.8l5.1-5.9L1.5 2H6l3.1 4.1L12.6 2z" />
        </svg>
      ),
    },
  };

  const c = cfg[channel];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${c.bg}`}
      title={c.label}
    >
      {c.icon}
      {!compact && <span>{c.label}</span>}
    </span>
  );
}
