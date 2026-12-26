# CryptoVision

Ứng dụng web cá nhân để theo dõi và chấm điểm thị trường crypto từ **dữ liệu công khai**. Cài được lên iPhone/Android như một ứng dụng (PWA), không cần App Store, không cần tài khoản, không cần máy chủ riêng.

> Điểm, tín hiệu và các mức giá trong ứng dụng được sinh tự động theo công thức cố định. Chúng có thể sai và **không phải khuyến nghị đầu tư**.

## Có gì bên trong

| Màn hình | Nội dung |
| --- | --- |
| **Tổng quan** | Sức khỏe thị trường 0–100, giá BTC/ETH, vốn hóa, độ thống trị BTC, chỉ số Sợ hãi và Tham lam, funding bình quân, DVOL, tổng cung stablecoin, bản tin tự động, độ rộng thị trường, tín hiệu mới, nhóm ngành, chu kỳ Bitcoin theo MVRV |
| **Giá trực tiếp** | Giá future và giá giao ngay nhảy từng giây qua luồng WebSocket của Binance, kèm chênh lệch future – giao ngay; nến cuối trên biểu đồ tự chạy. Tắt/bật bằng nút "Trực tiếp" trên thanh trên cùng | có giá trị giao dịch phái sinh lớn nhất; 9 bộ lọc sẵn (điểm cao, sắp bùng nổ, mạnh hơn BTC, có tín hiệu, quá bán, funding âm, đòn bẩy nóng...) |
| **Trang coin** | Biểu đồ nến 1 giờ/4 giờ/ngày/tuần, điểm theo 6 tiêu chí, tín hiệu kèm mức vào – cắt lỗ – mục tiêu, funding và vị thế mở trên 4 sàn, long/short, vùng thanh lý ước tính, vị thế của ví lớn, doanh thu giao thức. **Công cụ nâng cao**: sổ lệnh (độ sâu, tường lệnh), CVD giao ngay so với future, vùng giá theo khối lượng (POC), lệnh lớn trực tiếp, kiểm chứng tín hiệu trên quá khứ |
| **Phái sinh** | So sánh funding giữa Binance, Bybit, Hyperliquid; vị thế mở và cách đọc quan hệ giá – vị thế mở |
| **Cao cấp** | Quyền chọn BTC/ETH (put/call, max pain, vị thế mở và gamma theo mức giá, biến động kỳ vọng theo kỳ hạn), đường cong kỳ hạn, Coinbase premium và Kimchi premium, on-chain BTC/ETH (ra vào sàn, dự trữ trên sàn, giá thực hiện, MVRV, Puell, hash rate), chỉ báo chu kỳ (Mayer, Pi Cycle, MA 200 tuần), thanh lý trực tiếp |
| **Ví lớn** | 50 ví lãi nhiều nhất trên Hyperliquid đang cầm gì và vừa thay đổi gì, hồ sơ một ví bất kỳ, nhóm trader vốn nhỏ lãi đều (tín hiệu mở/đóng lệnh gần tức thời, so với nhóm ví lớn, kết quả từ lúc theo dõi kể cả người đã thua), tổng cung stablecoin, pool DEX nổi bật, giao thức thu phí nhiều nhất, định giá P/F và P/S |
| **Danh mục** | Danh mục, danh sách theo dõi, cảnh báo giá/funding/điểm và sao lưu – tất cả lưu trên máy |

## Cách hoạt động

```
Trình duyệt của bạn ──gọi trực tiếp──▶ Binance (REST + WebSocket), Bybit, OKX, Hyperliquid, Deribit,
        │                              Coinbase, Upbit, CoinGecko, alternative.me, Coin Metrics,
        │                              GeckoTerminal, Frankfurter
        │  tính chỉ báo, điểm, tín hiệu ngay trên máy (src/core)
        ▼
   GitHub Pages (trang tĩnh)  ◀──đọc JSON── nhánh `data` ◀── GitHub Actions chạy mỗi giờ
                                                              (scripts/snapshot.mjs: ví lớn Hyperliquid,
                                                               phí giao thức và stablecoin từ DefiLlama)
```

- Không có máy chủ, không có cơ sở dữ liệu, không có khóa bí mật nào trong kho.
- Dữ liệu cá nhân (danh mục, theo dõi, cảnh báo) chỉ nằm trong bộ nhớ trình duyệt của máy bạn.
- Phần tính toán nằm ở `src/core` (thuần TypeScript, có kiểm thử trong `tests/`).

## Chạy trên máy

Cần Node.js 22 trở lên.

```bash
npm install
npm run snapshot      # tạo public/data/*.json cho màn hình Ví lớn (mất khoảng 1 phút)
npm run dev           # http://localhost:3000
```

Các lệnh khác: `npm test` (kiểm thử phần lõi), `npm run typecheck`, `npm run lint`, `npm run build:pages` (dựng bản tĩnh vào `out/`), `npm run preview:pages` (xem thử bản tĩnh).

## Đưa lên GitHub Pages

1. Đẩy mã lên nhánh `main` của một kho công khai.
2. Trong kho: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Workflow *Phát hành ứng dụng lên GitHub Pages* tự dựng và phát hành; workflow *Chụp dữ liệu theo lịch* tự chạy mỗi giờ và ghi vào nhánh `data`.

Mở link của trang bằng Safari trên iPhone → nút Chia sẻ → **Thêm vào MH chính**.

## Giới hạn

- Nến ngày đóng lúc 07:00 giờ Việt Nam; nến hôm nay chưa đóng nên điểm và tín hiệu còn đổi trong ngày.
- Các nguồn miễn phí có giới hạn số lượt gọi; khi bị giới hạn, phần tương ứng báo lỗi và thử lại sau.
- Nơi nào chặn Binance thì phần lớn ứng dụng không có số liệu.
- Vùng thanh lý là mô hình ước tính, không phải lệnh thật.
- Cảnh báo chỉ được kiểm tra khi ứng dụng đang mở (không có máy chủ để gửi thông báo đẩy).
- Giá trực tiếp dùng khoảng 5–8 KB mỗi giây (cỡ 20–30 MB mỗi giờ) khi đang mở ứng dụng; ứng dụng tự ngắt luồng khi chuyển sang ứng dụng khác, và có thể tắt hẳn bằng nút "Trực tiếp".
- Thanh lý trực tiếp và lệnh lớn chỉ tính từ lúc mở trang, không có lịch sử. Sổ lệnh là ảnh chụp hiện tại, không có bản đồ nhiệt theo thời gian.
- Gamma quyền chọn là ước tính theo giả định về phía nhà tạo lập; số on-chain là tổng các sàn, trễ khoảng một ngày.
- Chưa có: lịch mở khóa token, dòng tiền ETF, tâm lý mạng xã hội, nhãn ví – các nguồn miễn phí không cung cấp.
- Không có dữ liệu on-chain độc quyền (nhãn ví, dòng tiền của từng sàn, nhóm người giữ dài hạn...) của các dịch vụ trả phí.
- GitHub có thể tạm dừng workflow chạy theo lịch của kho công khai nếu kho không có hoạt động trong 60 ngày; khi đó vào tab Actions bật lại.

## Nguồn dữ liệu

Binance (Futures và Spot), Bybit, OKX, Hyperliquid, Deribit, Coinbase, Upbit, CoinGecko, alternative.me, Coin Metrics (bản cộng đồng), DefiLlama, GeckoTerminal, Frankfurter. Dữ liệu thuộc về các nguồn đó; ứng dụng chỉ đọc qua giao diện công khai của họ để dùng cho mục đích cá nhân. Chi tiết từng nguồn dùng vào việc gì: màn hình **Nguồn dữ liệu** trong ứng dụng.
