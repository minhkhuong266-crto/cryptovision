import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Nguồn dữ liệu" };

const SOURCES: { name: string; site: string; use: string; how: string }[] = [
  { name: "Binance Futures", site: "binance.com", use: "Giá, nến, khối lượng, funding, vị thế mở, tỷ lệ long/short, mua bán chủ động của hợp đồng vĩnh cửu USDT; sổ lệnh, lệnh khớp lớn và lệnh thanh lý", how: "Gọi trực tiếp; giá, nến cuối, lệnh lớn và thanh lý chạy qua luồng trực tiếp (WebSocket)" },
  { name: "Binance Spot", site: "binance.com", use: "Giá giao ngay để so với future, sổ lệnh giao ngay, mua bán chủ động (CVD giao ngay), nến dài hạn của Bitcoin cho chỉ báo chu kỳ", how: "Gọi trực tiếp; giá chạy qua luồng trực tiếp (WebSocket)" },
  { name: "Bybit", site: "bybit.com", use: "Funding và vị thế mở để so sánh giữa các sàn", how: "Trình duyệt gọi trực tiếp" },
  { name: "OKX", site: "okx.com", use: "Funding và vị thế mở để so sánh giữa các sàn", how: "Trình duyệt gọi trực tiếp" },
  { name: "Hyperliquid", site: "hyperliquid.xyz", use: "Funding, vị thế mở; bảng xếp hạng, vị thế đang mở và thay đổi vị thế của các ví lớn; hồ sơ một ví bất kỳ (vị thế, đường tài sản, lệnh gần nhất); nhóm trader vốn nhỏ lãi đều và vị thế của họ", how: "Trực tiếp (funding, hồ sơ ví, vị thế trader nhỏ mỗi phút) và ảnh chụp mỗi giờ (ví lớn, danh sách trader nhỏ)" },
  { name: "Deribit", site: "deribit.com", use: "DVOL; toàn bộ bảng quyền chọn BTC/ETH (put/call, max pain, gamma, biến động kỳ vọng) và giá các hợp đồng có kỳ hạn", how: "Trình duyệt gọi trực tiếp" },
  { name: "Coinbase", site: "coinbase.com", use: "Giá BTC/ETH theo USD để tính Coinbase premium", how: "Trình duyệt gọi trực tiếp" },
  { name: "Upbit", site: "upbit.com", use: "Giá BTC và USDT theo won để tính Kimchi premium", how: "Trình duyệt gọi trực tiếp" },
  { name: "Frankfurter", site: "frankfurter.dev", use: "Tỷ giá USD/KRW tham chiếu của ngân hàng trung ương (cập nhật mỗi ngày làm việc)", how: "Trình duyệt gọi trực tiếp" },
  { name: "CoinGecko", site: "coingecko.com", use: "Vốn hóa toàn thị trường, độ thống trị BTC, tên coin, vốn hóa (dùng cả cho định giá P/F, P/S), khoảng cách tới đỉnh lịch sử", how: "Trình duyệt gọi trực tiếp" },
  { name: "alternative.me", site: "alternative.me", use: "Chỉ số Sợ hãi và Tham lam", how: "Trình duyệt gọi trực tiếp" },
  { name: "Coin Metrics (bản cộng đồng)", site: "coinmetrics.io", use: "MVRV, dòng tiền ra vào sàn, dự trữ trên sàn, địa chỉ hoạt động, phát hành, hash rate của BTC/ETH (trễ khoảng một ngày)", how: "Trình duyệt gọi trực tiếp" },
  { name: "DefiLlama", site: "defillama.com", use: "Phí và doanh thu giao thức, tổng cung stablecoin", how: "Ảnh chụp mỗi giờ" },
  { name: "GeckoTerminal", site: "geckoterminal.com", use: "Các pool DEX đang được chú ý", how: "Trình duyệt gọi trực tiếp" },
];

export default function SourcesPage() {
  return (
    <>
      <PageHeader title="Nguồn dữ liệu và giới hạn" desc="Ứng dụng không có máy chủ riêng. Mọi con số đến từ các nguồn công khai dưới đây, không cần khóa truy cập." />
      <Card padded={false} title="Dữ liệu lấy từ đâu">
        <div className="overflow-x-auto">
          <table className="table-base [&_td]:whitespace-normal">
            <thead><tr><th>Nguồn</th><th>Dùng cho</th><th>Cách lấy</th></tr></thead>
            <tbody>{SOURCES.map((s) => <tr key={s.name}><td className="!whitespace-nowrap"><b>{s.name}</b><div className="text-xs text-muted">{s.site}</div></td><td>{s.use}</td><td className="text-muted">{s.how}</td></tr>)}</tbody>
          </table>
        </div>
      </Card>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card title="Cách ứng dụng tính toán">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted [&_b]:text-text">
            <li><b>Nhóm được chấm điểm</b>: 60 hợp đồng crypto có giá trị giao dịch 24 giờ lớn nhất trên Binance Futures (bỏ hợp đồng cổ phiếu, hàng hóa và stablecoin). Coin khác vẫn xem được qua ô tìm kiếm.</li>
            <li><b>Điểm 0–100</b>: 6 tiêu chí – xu hướng giá 25, động lượng so với Bitcoin 20, dòng tiền 15, phái sinh 15, thanh khoản 10, an toàn 15. Thiếu số liệu ở tiêu chí nào thì tiêu chí đó nhận mức trung tính và ghi rõ.</li>
            <li><b>Tín hiệu</b>: 5 luật cố định trên nến ngày (vượt nền, điều chỉnh trong xu hướng tăng, quá bán có nến hồi, gãy hỗ trợ, đòn bẩy quá nóng). Mức cắt lỗ và mục tiêu suy ra từ biên độ dao động trung bình.</li>
            <li><b>Sức khỏe thị trường</b>: xu hướng Bitcoin 25%, độ rộng 20%, dòng tiền 15%, phái sinh 15%, tâm lý 10%, biến động 15%.</li>
            <li><b>Vùng thanh lý</b>: mô hình ước tính từ khối lượng và vị thế mở với giả định về đòn bẩy; không phải dữ liệu lệnh thật.</li>
            <li>Không có phần nào dùng mô hình học máy hay mô hình ngôn ngữ. Mã nguồn công khai trong kho GitHub của ứng dụng.</li>
          </ul>
        </Card>
        <Card title="Giới hạn cần biết">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted [&_b]:text-text">
            <li>Nến ngày đóng lúc 07:00 giờ Việt Nam. Nến hôm nay chưa đóng nên điểm và tín hiệu còn đổi trong ngày; khối lượng của nến hôm nay lấy theo 24 giờ gần nhất.</li>
            <li>Bảng điểm tính lại sau mỗi 10–15 phút khi ứng dụng đang mở; giá và funding cập nhật 30–60 giây một lần.</li>
            <li>Ảnh chụp ví lớn, doanh thu giao thức và stablecoin do GitHub tính theo lịch mỗi giờ, có thể trễ hơn khi GitHub bận.</li>
            <li>Các nguồn miễn phí có giới hạn số lượt gọi. Khi bị giới hạn, phần tương ứng báo lỗi và tự thử lại sau; các phần khác vẫn chạy.</li>
            <li>Một số mạng hoặc quốc gia chặn Binance; khi đó phần lớn ứng dụng không có số liệu.</li>
            <li>Số liệu on-chain chuyên sâu (dòng tiền vào ra sàn, nhãn ví, lợi nhuận theo nhóm người nắm giữ) là dữ liệu độc quyền của các dịch vụ trả phí, ứng dụng này không có.</li>
            <li>Cảnh báo chỉ được kiểm tra khi ứng dụng đang mở. Danh mục, danh sách theo dõi và cảnh báo chỉ lưu trên máy bạn, không đồng bộ giữa các thiết bị.</li>
          </ul>
        </Card>
      </div>

      <Card className="mt-3" title="Không phải khuyến nghị đầu tư">
        <p className="text-sm text-muted">Điểm, tín hiệu, mức giá và nhận xét trong ứng dụng được sinh tự động theo công thức cố định từ dữ liệu công khai; chúng có thể sai, trễ hoặc thiếu. Ứng dụng không đặt lệnh, không giữ tiền, không kết nối sàn hay ví. Giao dịch crypto, đặc biệt là phái sinh có đòn bẩy, có thể làm mất toàn bộ vốn. Bạn tự chịu trách nhiệm về quyết định của mình.</p>
      </Card>
    </>
  );
}
