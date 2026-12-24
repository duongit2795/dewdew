# Dewdew

Trình duyệt web cho Windows, macOS và Linux, xây trên Electron (engine Chromium).

- **Tab:** kéo thả, nhân đôi, tắt tiếng, mở lại tab vừa đóng, khôi phục phiên trước
- **Thanh địa chỉ:** gợi ý từ dấu trang và lịch sử; chọn Google, Bing, DuckDuckGo hoặc Cốc Cốc
- **Dấu trang:** thanh dấu trang, đổi tên, nhập và xuất file HTML của Chrome, Safari, Firefox, Opera
- **Lịch sử, tải xuống, tìm trong trang, phóng to, in, lưu trang, xem PDF**
- **Riêng tư:** cửa sổ riêng tư, chặn quảng cáo và trình theo dõi, hỏi trước khi cấp quyền
- **Giao diện** sáng và tối

## Chạy

```sh
npm install
npm start
```

## Tạo file cài đặt

`npm run dist` tạo file cho hệ điều hành đang dùng, trong thư mục `dist/`. Để có đủ `.exe`, `.dmg` và `.AppImage`, chạy workflow **Build** ở tab Actions trên GitHub.

Các file này chưa được ký, nên Windows và macOS sẽ cảnh báo khi mở lần đầu.

## Kiểm tra

```sh
npm test           # logic
npm run test:e2e   # chạy trình duyệt thật; Linux không màn hình: xvfb-run -a npm run test:e2e
```

## Phím tắt (macOS dùng Cmd thay Ctrl, trừ khi ghi khác)

| Phím | Việc |
|---|---|
| Ctrl+T / Ctrl+W / Ctrl+Shift+T | Mở / đóng / mở lại tab |
| Ctrl+Tab / Ctrl+Shift+Tab | Tab kế tiếp / trước (macOS cũng dùng Ctrl) |
| Ctrl+1..8 / Ctrl+9 | Tab theo vị trí / tab cuối |
| Ctrl+N / Ctrl+Shift+N | Cửa sổ mới / cửa sổ riêng tư |
| Ctrl+L | Tới thanh địa chỉ |
| Ctrl+F, F3 | Tìm trong trang |
| Ctrl+R, F5 / Ctrl+Shift+R | Tải lại / tải lại bỏ qua bộ nhớ đệm |
| Alt+← / Alt+→ | Quay lại / tiến tới (macOS: Cmd+[ / Cmd+]) |
| Ctrl++ / Ctrl+- / Ctrl+0 | Phóng to / thu nhỏ / cỡ thật |
| Ctrl+D | Lưu hoặc bỏ dấu trang |
| Ctrl+Shift+O / Ctrl+H / Ctrl+J | Dấu trang / lịch sử (macOS: Cmd+Y) / tải xuống (macOS: Alt+Cmd+L) |
| Ctrl+S / Ctrl+P | Lưu trang / in |
| F11 | Toàn màn hình (macOS: Ctrl+Cmd+F) |
| Ctrl+Shift+I, F12 | Công cụ nhà phát triển (macOS: Alt+Cmd+I) |

## Cấu trúc

- `src/main.js`: khởi động, dữ liệu chung, session, lệnh từ giao diện
- `src/window.js`: một cửa sổ và các lệnh của nó
- `src/tabs.js`: các tab trong cửa sổ, mỗi tab là một `WebContentsView`
- `src/menu.js`: menu, phím tắt, menu chuột phải
- `src/history.js`, `bookmarks.js`, `downloads.js`, `settings.js`: dữ liệu, lưu bằng `store.js`
- `src/adblock.js`, `permissions.js`, `address.js`, `user-agent.js`
- `src/ui/`: giao diện; `pages.js` vẽ các trang nội bộ `dewdew://`

Trang web chạy trong sandbox, không có preload và không gọi được Node.js. Nên cập nhật Electron đều đặn để nhận bản vá bảo mật của Chromium.

## Chưa hỗ trợ

Tiện ích mở rộng của Chrome, trình quản lý mật khẩu, đồng bộ giữa các máy, video có DRM (Netflix), tự động cập nhật.
