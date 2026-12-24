import type { FeatureKey } from "@/lib/types";
import {
  BarChart3,
  Boxes,
  ClipboardCheck,
  ClipboardList,
  Crown,
  LayoutDashboard,
  type LucideIcon,
  MonitorSmartphone,
  Receipt,
  ScanBarcode,
  ScrollText,
  Settings,
  ShoppingCart,
  TriangleAlert,
  Truck,
  Users,
  Wallet,
  WalletCards,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  owner?: boolean;
  /** the plan must include this; the server checks it too */
  feature?: FeatureKey;
  /** shortcut shown in the menu */
  hint?: string;
  external?: boolean;
}

export const NAV: { title: string; items: NavItem[] }[] = [
  {
    title: "Sell",
    items: [
      { href: "/billing", label: "Billing", icon: ShoppingCart },
      { href: "/bills", label: "Bills", icon: Receipt },
      { href: "/register", label: "Cash register", icon: Wallet, feature: "register" },
    ],
  },
  {
    title: "Stock",
    items: [
      { href: "/inventory", label: "Inventory", icon: Boxes },
      { href: "/labels", label: "Barcode labels", icon: ScanBarcode },
      { href: "/stocktake", label: "Stock take", icon: ClipboardCheck, owner: true, feature: "stocktake" },
      { href: "/purchases", label: "Purchases", icon: Truck, owner: true, feature: "purchase" },
      { href: "/alerts", label: "Reorder & expiry", icon: TriangleAlert, owner: true, feature: "reorder" },
    ],
  },
  {
    title: "People",
    items: [{ href: "/customers", label: "Customers", icon: Users }],
  },
  {
    title: "Insights",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, owner: true },
      { href: "/reports", label: "Reports & GST", icon: ClipboardList, owner: true, feature: "reports" },
      { href: "/analytics", label: "Analytics", icon: BarChart3, owner: true, feature: "analytics" },
      { href: "/daybook", label: "Day book", icon: WalletCards, owner: true, feature: "analytics" },
      { href: "/audit", label: "Audit log", icon: ScrollText, owner: true, feature: "audit" },
    ],
  },
  {
    title: "Shop",
    items: [
      { href: "/subscription", label: "Subscription", icon: Crown, owner: true },
      { href: "/settings", label: "Settings", icon: Settings },
      { href: "/display", label: "Customer screen", icon: MonitorSmartphone, external: true, feature: "display" },
    ],
  },
];

/** Pages that exist so far; the menu shows only these. */
export const BUILT = new Set([
  "/billing",
  "/bills",
  "/register",
  "/inventory",
  "/labels",
  "/stocktake",
  "/purchases",
  "/alerts",
  "/customers",
  "/dashboard",
  "/reports",
  "/analytics",
  "/daybook",
  "/audit",
  "/subscription",
  "/settings",
  "/display",
]);
