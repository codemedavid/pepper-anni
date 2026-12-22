// Every admin tool on the dashboard home, grouped by job so the page reads like a workspace instead of
// one long list of buttons. Keywords make the "Find a tool" search forgiving.
import type { LucideIcon } from 'lucide-react';
import {
  BarChart3,
  BookOpen,
  CreditCard,
  FolderOpen,
  HelpCircle,
  Mail,
  MapPin,
  Package,
  Plus,
  Settings,
  Shield,
  ShoppingCart,
  Star,
  Tag,
  Truck,
  Warehouse,
} from 'lucide-react';

export type AdminView =
  | 'dashboard'
  | 'products'
  | 'categories'
  | 'payments'
  | 'inventory'
  | 'orders'
  | 'shipping'
  | 'packaging'
  | 'coa'
  | 'faq'
  | 'settings'
  | 'promo-codes'
  | 'couriers'
  | 'protocols'
  | 'protocol-emails'
  | 'reviews'
  | 'analytics'
  | 'business';

/** A tool either opens a view or starts the "add product" flow. */
export type AdminTarget = Exclude<AdminView, 'dashboard' | 'business'> | 'add-product';

export interface AdminTool {
  target: AdminTarget;
  label: string;
  hint: string;
  Icon: LucideIcon;
  keywords?: string;
}

export type GroupTone = 'brand' | 'emerald' | 'sky' | 'violet';

export interface AdminToolGroup {
  id: string;
  title: string;
  description: string;
  tone: GroupTone;
  tools: AdminTool[];
}

export const ADMIN_TOOL_GROUPS: AdminToolGroup[] = [
  {
    id: 'orders',
    title: 'Orders & payments',
    description: 'Day-to-day selling',
    tone: 'brand',
    tools: [
      { target: 'orders', label: 'Orders', hint: 'Confirm, ship & track', Icon: ShoppingCart, keywords: 'tracking jnt status cancel' },
      { target: 'analytics', label: 'Sales Analytics', hint: 'Classic revenue report', Icon: BarChart3, keywords: 'revenue report' },
      { target: 'promo-codes', label: 'Promo Codes', hint: 'Discount codes', Icon: Tag, keywords: 'discount voucher coupon' },
      { target: 'payments', label: 'Payment Methods', hint: 'GCash, banks & QR', Icon: CreditCard, keywords: 'gcash maya bpi bdo qr' },
    ],
  },
  {
    id: 'catalog',
    title: 'Catalog',
    description: 'What customers can buy',
    tone: 'emerald',
    tools: [
      { target: 'products', label: 'Products', hint: 'Edit, price & publish', Icon: Package, keywords: 'peptides items variations' },
      { target: 'add-product', label: 'Add Product', hint: 'Create a new item', Icon: Plus, keywords: 'new create' },
      { target: 'inventory', label: 'Inventory', hint: 'Stock & vials sold', Icon: Warehouse, keywords: 'stock vials' },
      { target: 'categories', label: 'Categories', hint: 'Organize the menu', Icon: FolderOpen, keywords: 'groups menu' },
      { target: 'coa', label: 'Lab Results', hint: 'Certificates of analysis', Icon: Shield, keywords: 'coa certificate purity' },
    ],
  },
  {
    id: 'shipping',
    title: 'Shipping',
    description: 'Getting orders to customers',
    tone: 'sky',
    tools: [
      { target: 'packaging', label: 'Product Packaging', hint: 'Pouch & box capacities and rates', Icon: Package, keywords: 'presets shipping jnt bulk' },
      { target: 'shipping', label: 'Shipping Rates', hint: 'Fees by location', Icon: MapPin, keywords: 'delivery fee location' },
      { target: 'couriers', label: 'Couriers', hint: 'Delivery partners', Icon: Truck, keywords: 'jnt lbc lalamove' },
    ],
  },
  {
    id: 'content',
    title: 'Content & site',
    description: 'Guides, help and settings',
    tone: 'violet',
    tools: [
      { target: 'protocols', label: 'Protocols', hint: 'Peptide guides', Icon: BookOpen, keywords: 'dosing guide' },
      { target: 'protocol-emails', label: 'Protocol Emails', hint: 'Delivery status & resend', Icon: Mail, keywords: 'email posthog resend' },
      { target: 'faq', label: 'FAQ', hint: 'Questions & answers', Icon: HelpCircle, keywords: 'help questions' },
      { target: 'reviews', label: 'Reviews', hint: 'Customer review wall', Icon: Star, keywords: 'testimonials' },
      { target: 'settings', label: 'Site Settings', hint: 'Store name, banners & more', Icon: Settings, keywords: 'logo banner popup site' },
    ],
  },
];

const normalize = (s: string): string => s.toLowerCase().trim();

/** Groups whose tools match the query (label, hint or keywords); empty groups are dropped. */
export function filterToolGroups(groups: AdminToolGroup[], query: string): AdminToolGroup[] {
  const q = normalize(query);
  if (!q) return groups;
  return groups
    .map((g) => ({
      ...g,
      tools: g.tools.filter((t) => normalize(`${t.label} ${t.hint} ${t.keywords ?? ''} ${g.title}`).includes(q)),
    }))
    .filter((g) => g.tools.length > 0);
}
