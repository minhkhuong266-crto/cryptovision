import { LayoutDashboard, Radar, Activity, Fish, Briefcase, Database, Gem, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; desc: string; icon: LucideIcon; mobile?: boolean };

export const NAV: NavItem[] = [
  { href: "/", label: "Tổng quan", desc: "Sức khỏe thị trường, chu kỳ, tín hiệu mới", icon: LayoutDashboard, mobile: true },
  { href: "/radar", label: "Radar", desc: "Chấm điểm và lọc coin", icon: Radar, mobile: true },
  { href: "/derivs", label: "Phái sinh", desc: "Funding, vị thế mở, long/short", icon: Activity, mobile: true },
  { href: "/whales", label: "Ví lớn", desc: "Ví lớn Hyperliquid, stablecoin, DEX, doanh thu giao thức", icon: Fish, mobile: true },
  { href: "/pro", label: "Cao cấp", desc: "Quyền chọn, kỳ hạn, on-chain, chu kỳ, thanh lý trực tiếp", icon: Gem, mobile: true },
  { href: "/portfolio", label: "Danh mục", desc: "Danh mục, theo dõi và cảnh báo lưu trên máy", icon: Briefcase, mobile: true },
  { href: "/sources", label: "Nguồn dữ liệu", desc: "Dữ liệu lấy từ đâu và giới hạn", icon: Database },
];
