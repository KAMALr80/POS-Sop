/** Shapes returned by the Laravel API. Money is paise, quantity is milli. */

export type Role = "owner" | "cashier";

export interface User {
  id: number;
  name: string;
  role: Role;
}

export interface Session {
  token: string;
  user: User;
}

export interface Settings {
  shop_name: string;
  address: string;
  phone: string;
  gstin: string;
  state: string;
  scheme: "regular" | "composition" | "unregistered";
  upi_id: string;
  paper: "58" | "80" | "A4";
  loyalty_per100: string;
  point_value: string;
  footer: string;
  block_negative_stock: "0" | "1";
}

export interface Item {
  id: number;
  name: string;
  barcode: string | null;
  unit: string;
  hsn: string;
  gst_rate: number;
  mrp: number;
  price: number;
  cost?: number;
  stock: number;
  min_stock: number;
  category: string;
  brand: string;
  offer_price: number;
  offer_from: string | null;
  offer_to: string | null;
  bulk_qty: number;
  bulk_price: number;
  active: boolean;
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  gstin: string;
  address: string;
  credit_limit: number;
  balance: number;
  last: string | null;
}

export interface Supplier {
  id: number;
  name: string;
  phone: string;
  gstin: string;
  address: string;
  balance: number;
}

export interface SaleLine {
  id: number;
  item_id: number;
  name: string;
  hsn: string;
  unit: string;
  qty: number;
  price: number;
  mrp: number;
  amount: number;
  gst_rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  returned: number;
}

export interface Sale {
  id: number;
  invoice_no: string;
  ts: string;
  user_id: number;
  cashier: string;
  counter: string;
  scheme: Settings["scheme"];
  customer_id: number | null;
  cust_name: string;
  cust_gstin: string;
  subtotal: number;
  discount: number;
  roundoff: number;
  total: number;
  taxable: number;
  cgst: number;
  sgst: number;
  cash: number;
  upi: number;
  card: number;
  credit: number;
  points_earned: number;
  points_redeemed: number;
  pay_ref: string;
  lines: SaleLine[];
  returns: { id: number; note_no: string; ts: string; total: number; reason: string }[];
  shop: Settings;
  customer_points: number;
  customer_balance: number;
}

export interface SaleRow {
  id: number;
  invoice_no: string;
  ts: string;
  total: number;
  cust_name: string;
  customer_id: number | null;
  counter: string;
  cashier: string;
  cash: number;
  upi: number;
  card: number;
  credit: number;
  returned: number;
}

export interface ReturnResult {
  note_no: string;
  total: number;
  cash: number;
  upi: number;
  credit: number;
}

/** A bill being built at the counter (also the format of held bills). */
export interface CartLine {
  item_id: number;
  name: string;
  unit: string;
  mrp: number;
  price: number; // paise
  qty: number; // milli
  manual?: boolean; // rate typed by hand: offers no longer change it
}

export interface Cart {
  lines: CartLine[];
  discount: number; // paise
  customer_id: number | null;
  redeem: number; // points
  rid: string; // idempotency key for POST /sales
}

export interface HeldBill {
  id: number;
  ts: string;
  label: string;
}

export interface Shift {
  id: number;
  user_id: number;
  opened: string;
  opening: number;
  closed: string | null;
  expected: number | null;
  counted: number | null;
  note: string;
  user?: string;
  cash?: { opening: number; sales: number; udhaar: number; returns: number; supplier: number; expenses: number; expected: number };
}

export interface Expense {
  id: number;
  ts: string;
  category: string;
  amount: number;
  mode: string;
  note: string;
  user: string;
}

export interface StockMove {
  ts: string;
  qty: number;
  reason: string;
  ref: string;
  user: string;
}

/** A row of a customer's or supplier's account. Positive amount = they owe more (customer) / we owe more (supplier). */
export interface LedgerRow {
  id: number;
  ts: string;
  kind: string;
  amount: number;
  mode: string;
  note: string;
  user: string;
}

export interface PurchaseLine {
  purchase_id: number;
  name: string;
  unit: string;
  qty: number;
  cost: number;
  amount: number;
  expiry: string | null;
}

export interface Purchase {
  id: number;
  supplier_id: number;
  supplier: string;
  bill_no: string;
  ts: string;
  total: number;
  paid: number;
  mode: string;
  cancelled: boolean;
  lines: PurchaseLine[];
}

export interface CustomerProfile {
  customer: Pick<Customer, "id" | "name" | "phone" | "gstin" | "address" | "credit_limit">;
  stats: { visits: number; spent: number; last: string | null };
  points: number;
  balance: number;
  bills: { id: number; invoice_no: string; ts: string; total: number; credit: number }[];
  top: { name: string; unit: string; qty: number; amount: number }[];
}

export interface StaffUser {
  email: string;
  id: number;
  name: string;
  role: Role;
  active: boolean;
}

/* ---------- reports (phase 4) ---------- */

export interface PayMix {
  cash: number;
  upi: number;
  card: number;
  credit: number;
}

export interface NamedAmount {
  name: string;
  amount: number;
  profit: number;
}

export interface HourRow {
  hour: number;
  bills: number;
  amount: number;
}

export interface TopItem {
  item_id?: number;
  name: string;
  unit: string;
  qty: number;
  amount: number;
  profit: number;
}

export interface ReorderRow {
  id: number;
  name: string;
  unit: string;
  stock: number;
  min_stock: number;
  per_day: number;
  days_left: number | null;
  order: number;
  cost: number;
}

export interface ExpiringRow {
  id: number;
  item_id: number;
  name: string;
  unit: string;
  stock: number;
  qty: number;
  expiry: string;
  supplier: string;
}

export interface Dashboard {
  days_count: number;
  today: number;
  yesterday: number;
  today_profit: number;
  days: { date: string; total: number; bills: number; profit: number }[];
  period_total: number;
  period_bills: number;
  average_bill: number;
  payments: PayMix & { bills: number };
  payment_mix: PayMix;
  categories: NamedAmount[];
  hours: HourRow[];
  top_items: TopItem[];
  reorder: number;
  low_stock: ReorderRow[];
  expiring: number;
  expiring_list: ExpiringRow[];
  receivable: number;
  open_shifts: { name: string; opened: string }[];
}

export interface TaxRow {
  gst_rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  amount: number;
}

export interface Report {
  from: string;
  to: string;
  sales: PayMix & {
    bills: number;
    total: number;
    discount: number;
    taxable: number;
    cgst: number;
    sgst: number;
  };
  returns: {
    total: number;
    cash: number;
    upi: number;
    credit: number;
    taxable: number;
    cgst: number;
    sgst: number;
  };
  collected: Record<string, number>;
  paid_out: Record<string, number>;
  profit: number;
  expenses: number;
  expense_breakdown: { category: string; mode: string; amount: number }[];
  net_profit: number;
  cash_in_hand: number;
  gst: TaxRow[];
  hsn: (TaxRow & { hsn: string; unit: string; qty: number })[];
  top: TopItem[];
  cashiers: {
    name: string;
    counter: string;
    bills: number;
    total: number;
    cash: number;
  }[];
  purchases: number;
  stock_value: number;
  receivable: number;
  payable: number;
}

export interface Analytics {
  categories: NamedAmount[];
  brands: NamedAmount[];
  hours: HourRow[];
  months: { month: string; amount: number; profit: number }[];
  customers: {
    id: number;
    name: string;
    phone: string;
    bills: number;
    amount: number;
  }[];
  dead: {
    id: number;
    name: string;
    unit: string;
    stock: number;
    value: number;
  }[];
}

export interface DaybookEntry {
  ts: string;
  kind: string;
  mode: string;
  ref: string;
  amount: number;
}

export interface AuditRow {
  id: number;
  ts: string;
  action: string;
  detail: string;
  user: string;
}

// ---------- subscription ----------

export type FeatureKey = "credit" | "register" | "reports" | "purchase" | "loyalty" | "stocktake" | "reorder" | "display" | "import" | "analytics" | "audit";
export type Phase = "trial" | "active" | "grace" | "locked";

export interface SubscriptionStatus {
  phase: Phase;
  suspended: boolean;
  trial: boolean;
  plan_name: string;
  features: FeatureKey[];
  expires_at: string;
  days_left: number;
  grace_left: number;
  waiting: boolean;
  rejected: { order_no: string; reason: string } | null;
  admin_managed: boolean;
}

export interface Plan {
  id: number;
  code: string;
  name: string;
  tagline: string;
  price: number;
  period_days: number;
  features: FeatureKey[];
  max_users: number;
  max_items: number;
  max_counters: number;
  level: number;
  popular: boolean;
  active: boolean;
}

export interface SubscriptionState {
  plan: Plan;
  phase: Phase;
  suspended: boolean;
  trial: boolean;
  starts_at: string;
  expires_at: string;
  days_left: number;
  grace_left: number;
}

export type OrderStatus = "created" | "submitted" | "approved" | "rejected" | "cancelled";

export interface Quote {
  plan_id: number;
  plan_name: string;
  period_days: number;
  price: number;
  credit: number;
  discount: number;
  coupon_code: string;
  amount: number;
}

export interface SubscriptionOrder extends Quote {
  id: number;
  order_no: string;
  invoice_no: string | null;
  gst_bp: number;
  status: OrderStatus;
  utr: string;
  note: string;
  reason: string;
  user_name: string;
  created_at: string;
  submitted_at: string | null;
  decided_at: string | null;
  decided_by: string;
}

export interface FeatureInfo {
  key: FeatureKey;
  label: string;
}

export interface SubscriptionOverview {
  state: SubscriptionState;
  usage: { users: number; items: number; counters: number };
  plans: Plan[];
  features: FeatureInfo[];
  always: string[];
  open: SubscriptionOrder | null;
  orders: SubscriptionOrder[];
  can_pay: boolean;
  pay: { upi_id: string; payee: string; qr_image: string };
  contact: { phone: string; whatsapp: string };
}

export interface SubscriptionInvoice {
  order: SubscriptionOrder;
  taxable: number;
  gst: number;
  vendor: { name: string; gstin: string; address: string };
  shop: { name: string; address: string; gstin: string };
}
