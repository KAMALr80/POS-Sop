import {
  BarChart3,
  Boxes,
  ClipboardCheck,
  ClipboardList,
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
      { href: "/register", label: "Cash register", icon: Wallet },
    ],
  },
  {
    title: "Stock",
    items: [
      { href: "/inventory", label: "Inventory", icon: Boxes },
      { href: "/labels", label: "Barcode labels", icon: ScanBarcode },
      { href: "/stocktake", label: "Stock take", icon: ClipboardCheck, owner: true },
      { href: "/purchases", label: "Purchases", icon: Truck, owner: true },
      { href: "/alerts", label: "Reorder & expiry", icon: TriangleAlert, owner: true },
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
      { href: "/reports", label: "Reports & GST", icon: ClipboardList, owner: true },
      { href: "/analytics", label: "Analytics", icon: BarChart3, owner: true },
      { href: "/daybook", label: "Day book", icon: WalletCards, owner: true },
      { href: "/audit", label: "Audit log", icon: ScrollText, owner: true },
    ],
  },
  {
    title: "Shop",
    items: [
      { href: "/settings", label: "Settings", icon: Settings },
      { href: "/display", label: "Customer screen", icon: MonitorSmartphone, external: true },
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
  "/settings",
  "/display",
]);
