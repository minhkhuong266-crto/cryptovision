"use client";

import { useState, useSyncExternalStore } from "react";
import { CheckCircle2, Copy, Download, MoreVertical, PlusSquare, Share, Smartphone } from "lucide-react";
import { DocSection, DocShell } from "@/components/layout/DocShell";
import { useInstallState } from "@/components/pwa/InstallBanner";
import { APP_NAME } from "@/lib/config";

const noop = () => () => {};

/** Trình duyệt nhúng trong ứng dụng khác (Zalo, Facebook, Messenger...) không có mục "Thêm vào MH chính". */
function inAppBrowser() {
  return /FBAN|FBAV|FB_IAB|Instagram|Zalo|Line\/|TikTok|Messenger/i.test(navigator.userAgent);
}

function Step({ n, icon, children }: { n: number; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="!ml-0 flex list-none items-start gap-3 rounded-xl border border-border bg-card p-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand/20 text-sm font-bold text-brand">{n}</span>
      <div className="min-w-0 flex-1 text-text">{children}</div>
      <span className="shrink-0 text-muted">{icon}</span>
    </li>
  );
}

export default function InstallPage() {
  const { env, canPrompt, install } = useInstallState();
  const embedded = useSyncExternalStore(noop, inAppBrowser, () => false);
  const url = useSyncExternalStore(noop, () => window.location.origin + window.location.pathname.replace(/install\/?$/, ""), () => "");
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <DocShell title={`Cài ${APP_NAME} lên điện thoại`}>
      {env === "standalone" ? (
        <div className="flex items-center gap-3 rounded-xl border border-up/40 bg-up/10 p-4 t-up">
          <CheckCircle2 size={22} className="shrink-0" />
          <div><b className="!text-inherit">Bạn đang dùng bản đã cài.</b> Không cần làm gì thêm.</div>
        </div>
      ) : (
        <p className="text-muted">
          Ứng dụng cài trực tiếp từ trình duyệt – không cần App Store, không tốn dung lượng đáng kể. Sau khi cài, {APP_NAME} có biểu tượng riêng trên màn hình chính và mở toàn màn hình như một ứng dụng thật.
        </p>
      )}

      {embedded && (
        <div className="rounded-xl border border-ref/40 bg-ref/10 p-3 text-ref">
          Bạn đang mở liên kết bên trong một ứng dụng khác (Zalo, Facebook, Messenger...). Hãy bấm <b className="!text-inherit">⋯</b> → <b className="!text-inherit">Mở bằng Safari</b> (hoặc sao chép liên kết bên dưới rồi dán vào Safari) thì mới cài được.
        </div>
      )}

      {url && (
        <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-2 pl-3">
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{url}</span>
          <button className="btn-ghost shrink-0 text-xs" onClick={copy}><Copy size={14} /> {copied ? "Đã sao chép" : "Sao chép liên kết"}</button>
        </div>
      )}

      <DocSection title="iPhone / iPad (Safari)">
        <ol className="space-y-2">
          <Step n={1} icon={<Smartphone size={18} />}>Mở liên kết ứng dụng bằng <b>Safari</b> (Chrome trên iPhone cũng được, từ iOS 16.4).</Step>
          <Step n={2} icon={<Share size={18} />}>Bấm nút <b>Chia sẻ</b> – hình ô vuông có mũi tên hướng lên, ở thanh dưới cùng của Safari.</Step>
          <Step n={3} icon={<PlusSquare size={18} />}>Kéo xuống, chọn <b>Thêm vào MH chính</b> (Add to Home Screen).</Step>
          <Step n={4} icon={<CheckCircle2 size={18} />}>Bấm <b>Thêm</b>. Biểu tượng {APP_NAME} xuất hiện trên màn hình chính – mở từ đó để dùng toàn màn hình.</Step>
        </ol>
        <p className="text-xs">Không thấy mục “Thêm vào MH chính”? Kéo hết danh sách → <b>Sửa tác vụ</b> → bật mục đó. Yêu cầu iOS 15 trở lên.</p>
      </DocSection>

      <DocSection title="Android (Chrome)">
        {canPrompt ? (
          <button className="btn-primary" onClick={() => void install()}><Download size={16} /> Cài đặt ngay</button>
        ) : (
          <ol className="space-y-2">
            <Step n={1} icon={<MoreVertical size={18} />}>Mở liên kết bằng <b>Chrome</b>, bấm nút <b>⋮</b> ở góc trên bên phải.</Step>
            <Step n={2} icon={<Download size={18} />}>Chọn <b>Cài đặt ứng dụng</b> (hoặc <b>Thêm vào màn hình chính</b>) rồi xác nhận.</Step>
          </ol>
        )}
      </DocSection>

      <DocSection title="Máy tính (Chrome / Edge)">
        <p>Bấm biểu tượng <b>Cài đặt</b> ở cuối thanh địa chỉ, hoặc menu <b>⋮</b> → <b>Truyền, lưu và chia sẻ</b> → <b>Cài đặt trang dưới dạng ứng dụng</b>.</p>
      </DocSection>

      <DocSection title="Cần biết">
        <ul className="space-y-1">
          <li>Bản cài là ứng dụng web (PWA): luôn tự cập nhật bản mới nhất mỗi lần mở khi có mạng, không cần cập nhật thủ công.</li>
          <li>Không có tài khoản, không cần đăng nhập. Danh mục, danh sách theo dõi và cảnh báo lưu <b>ngay trên máy này</b>; muốn chuyển sang máy khác thì dùng mục Sao lưu trong màn hình Danh mục.</li>
          <li>Trên iPhone, bản đã cài có bộ nhớ riêng, tách với Safari: danh mục nhập trong Safari không tự sang bản đã cài.</li>
          <li>Cần mạng để xem số liệu. Khi mất mạng ứng dụng vẫn mở được khung giao diện và báo đang ngoại tuyến.</li>
          <li>Gỡ cài đặt: giữ biểu tượng → <b>Xóa ứng dụng</b>. Dữ liệu lưu trên máy sẽ mất theo – hãy sao lưu trước.</li><li>Cảnh báo chỉ được kiểm tra khi ứng dụng đang mở; ứng dụng không gửi được thông báo khi đã tắt.</li>
        </ul>
      </DocSection>
    </DocShell>
  );
}
